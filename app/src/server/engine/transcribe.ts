/**
 * GPU transcription from the UI: spawns the existing `scripts/transcribe_gpu.py`
 * (resumable, GPU→CPU fallback, glossary, writes the .vtt the MCP reuses) — the
 * same "Node drives a CLI" pattern as gallery-dl. One run at a time across all
 * profiles (single GPU); the rest wait queued. Progress is read from disk.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { ROOT, assertSafeSegment } from "@/server/paths";
import { buildEnv } from "@/server/engine/ffmpeg";
import { markTranscribeResult, pendingTranscriptionIds } from "@/server/db/repository";
import type { TranscribeJobStatus } from "@/lib/types";

export type TranscribeCmd = (account: string) => { bin: string; args: string[] };

const SCRIPT = join(ROOT, "scripts", "transcribe_gpu.py");
const python = () => process.env.PYTHON_BIN || "python";
const defaultCmd: TranscribeCmd = (account) => ({ bin: python(), args: [SCRIPT, account] });

const RE_VIDEO_ERROR = /^\s*ERROR /;

interface Job extends TranscribeJobStatus {
  child: ChildProcess | null;
  /** Videos pending when the run started — progress and failures are measured against these. */
  startIds: Set<string>;
}

export class TranscribeRunner {
  private jobs = new Map<string, Job>();
  private queue: string[] = [];

  constructor(
    private cmd: TranscribeCmd = defaultCmd,
    private pendingIds: (account: string) => string[] = pendingTranscriptionIds,
    /** A run that went through every video records which of them failed / succeeded. */
    private onFinished: (account: string, failedIds: string[], okIds: string[]) => void = markTranscribeResult,
  ) {}

  get(account: string): TranscribeJobStatus | null {
    const j = this.jobs.get(account);
    if (!j) return null;
    // Live only while running; queued has nothing yet and a finished run is frozen.
    const done = j.status === "running" ? j.total - this.stillPending(j) : j.done;
    return {
      account: j.account,
      status: j.status,
      total: j.total,
      done,
      errors: j.errors,
      startedAt: j.startedAt,
      message: j.message,
    };
  }

  start(account: string): TranscribeJobStatus {
    assertSafeSegment(account);
    const cur = this.jobs.get(account);
    if (cur && (cur.status === "running" || cur.status === "queued")) return this.get(account)!;
    const busy = [...this.jobs.values()].some((j) => j.status === "running");
    this.jobs.set(account, {
      account,
      status: "queued",
      total: 0,
      done: 0,
      errors: 0,
      startedAt: null,
      message: null,
      child: null,
      startIds: new Set(),
    });
    if (busy) this.queue.push(account);
    else this.run(account);
    return this.get(account)!;
  }

  stop(account: string): TranscribeJobStatus | null {
    const j = this.jobs.get(account);
    if (!j) return null;
    if (j.status === "queued") {
      this.queue = this.queue.filter((a) => a !== account);
      j.status = "stopped";
    } else if (j.status === "running") {
      this.freeze(j);
      j.status = "stopped"; // set first: the close handler keeps it
      j.child?.kill();
    }
    return this.get(account);
  }

  /** Profile deleted: kill/dequeue its run and forget it (a queued run would recreate its manifest). */
  remove(account: string): void {
    this.stop(account);
    this.jobs.delete(account);
  }

  private stillPending(j: Job): number {
    return this.pendingIds(j.account).filter((id) => j.startIds.has(id)).length;
  }

  /** Freezes progress; returns this run's videos still without a transcript. */
  private freeze(j: Job): string[] {
    const left = this.pendingIds(j.account).filter((id) => j.startIds.has(id));
    j.done = j.total - left.length;
    return left;
  }

  private run(account: string): void {
    const j = this.jobs.get(account)!;
    j.status = "running";
    j.startIds = new Set(this.pendingIds(account));
    j.total = j.startIds.size;
    j.startedAt = Date.now();
    let stderrTail = "";
    const finish = (status: TranscribeJobStatus["status"], message: string | null) => {
      if (j.status !== "running") return; // stopped, or already finished (error + close both fire)
      const failed = this.freeze(j);
      if (status === "done") {
        // Only a complete run knows what failed; stopped/crashed runs leave the record as it was.
        const left = new Set(failed);
        try {
          this.onFinished(account, failed, [...j.startIds].filter((id) => !left.has(id)));
        } catch (e) {
          // Unsaved failures would be forgotten: say so instead of reporting a clean run.
          status = "error";
          message = `could not record the result: ${(e as Error).message}`;
        }
      }
      j.status = status;
      j.message = message;
      j.child = null;
      this.next();
    };

    const { bin, args } = this.cmd(account);
    let child: ChildProcess;
    try {
      child = spawn(bin, args, { cwd: ROOT, env: buildEnv(), windowsHide: true });
    } catch (e) {
      finish("error", (e as Error).message);
      return;
    }
    j.child = child;
    // Line by line (like galleryDl's stdout): a pipe chunk can end mid-line.
    if (child.stderr) {
      createInterface({ input: child.stderr }).on("line", (line) => {
        if (RE_VIDEO_ERROR.test(line)) j.errors += 1;
        stderrTail = `${stderrTail}${line}\n`.slice(-400);
      });
    }
    child.stdout?.resume(); // progress comes from disk; drain so the pipe never blocks
    child.on("error", (e) => finish("error", e.message));
    child.on("close", (code) => {
      if (j.status === "stopped") return this.next();
      finish(code === 0 ? "done" : "error", code === 0 ? null : `exit ${code}: ${stderrTail.trim()}`);
    });
  }

  private next(): void {
    if ([...this.jobs.values()].some((j) => j.status === "running")) return;
    const account = this.queue.shift();
    if (account) this.run(account);
  }
}

/**
 * Is step ① possible on this machine? The script must be there (it isn't in the
 * Docker image) and the interpreter must import faster-whisper. When it isn't,
 * the UI says so and step ② is not locked behind it.
 */
export function canTranscribe(
  o: { bin: string; args: string[]; script: string } = {
    bin: python(),
    args: ["-c", "import faster_whisper"],
    script: SCRIPT,
  },
): Promise<boolean> {
  if (!existsSync(o.script)) return Promise.resolve(false);
  return new Promise((resolve) => {
    try {
      const c = spawn(o.bin, o.args, { env: buildEnv(), windowsHide: true, stdio: "ignore" });
      c.on("error", () => resolve(false));
      c.on("close", (code) => resolve(code === 0));
    } catch {
      resolve(false);
    }
  });
}

let available: Promise<boolean> | null = null;
/** Cached for the server's life (like notesHealth): install faster-whisper → restart the app. */
export const transcribeAvailable = (): Promise<boolean> => (available ??= canTranscribe());

// Singleton that survives Next dev HMR (bump the key when the class shape changes).
const g = globalThis as typeof globalThis & { __skbTranscribeRunnerV3?: TranscribeRunner };
export const transcribeRunner: TranscribeRunner = (g.__skbTranscribeRunnerV3 ??= new TranscribeRunner());

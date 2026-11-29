/**
 * GPU transcription from the UI: spawns the existing `scripts/transcribe_gpu.py`
 * (resumable, GPU→CPU fallback, glossary, writes the .vtt the MCP reuses) — the
 * same "Node drives a CLI" pattern as gallery-dl. One run at a time across all
 * profiles (single GPU); the rest wait queued. Progress is read from disk.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { ROOT, assertSafeSegment } from "@/server/paths";
import { buildEnv } from "@/server/engine/ffmpeg";
import { pendingTranscriptionIds } from "@/server/db/repository";
import type { TranscribeJobStatus } from "@/lib/types";

export type TranscribeCmd = (account: string) => { bin: string; args: string[] };

const defaultCmd: TranscribeCmd = (account) => ({
  bin: process.env.PYTHON_BIN || "python",
  args: [join(ROOT, "scripts", "transcribe_gpu.py"), account],
});

const RE_VIDEO_ERROR = /^\s*ERROR /;

interface Job extends TranscribeJobStatus {
  child: ChildProcess | null;
}

export class TranscribeRunner {
  private jobs = new Map<string, Job>();
  private queue: string[] = [];

  constructor(
    private cmd: TranscribeCmd = defaultCmd,
    private pending: (account: string) => number = (a) => pendingTranscriptionIds(a).length,
  ) {}

  get(account: string): TranscribeJobStatus | null {
    const j = this.jobs.get(account);
    if (!j) return null;
    const done = j.status === "queued" ? 0 : Math.min(j.total, Math.max(0, j.total - this.pending(account)));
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
      j.status = "stopped"; // set first: the close handler keeps it
      j.child?.kill();
    }
    return this.get(account);
  }

  private run(account: string): void {
    const j = this.jobs.get(account)!;
    j.status = "running";
    j.total = this.pending(account);
    j.startedAt = Date.now();
    let stderrTail = "";
    const finish = (status: TranscribeJobStatus["status"], message: string | null) => {
      if (j.status !== "running") return; // stopped, or already finished (error + close both fire)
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
    child.stderr?.setEncoding("utf-8");
    child.stderr?.on("data", (chunk: string) => {
      for (const line of chunk.split(/\r?\n/)) if (RE_VIDEO_ERROR.test(line)) j.errors += 1;
      stderrTail = (stderrTail + chunk).slice(-400);
    });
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

// Singleton that survives Next dev HMR.
const g = globalThis as typeof globalThis & { __skbTranscribeRunner?: TranscribeRunner };
export const transcribeRunner: TranscribeRunner = (g.__skbTranscribeRunner ??= new TranscribeRunner());

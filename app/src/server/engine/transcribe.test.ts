import { describe, expect, it, vi } from "vitest";
import { canTranscribe, TranscribeRunner } from "@/server/engine/transcribe";

// Real child processes: `node -e <script>` stands in for transcribe_gpu.py.
const SCRIPTS: Record<string, string> = {
  ok: `console.error("  ERROR 42: corrupt file"); process.exit(0)`,
  crash: `console.error("Traceback: ModuleNotFoundError: faster_whisper"); process.exit(2)`,
  slow: `setTimeout(() => {}, 600)`,
  quick: `process.exit(0)`,
  // One ERROR line delivered in two stderr chunks (pipes don't respect line boundaries).
  split: `process.stderr.write("  ERR"); setTimeout(() => { process.stderr.write("OR 7: bad\\n"); process.exit(0); }, 150)`,
};
const node = (a: string) => ({ bin: process.execPath, args: ["-e", SCRIPTS[a]] });
const ids = (n: number) => Array.from({ length: n }, (_, i) => `v${i}`);
const pending = (n: number) => () => ids(n);
// Tests never write to a real manifest (the default recorder would).
const noRecord = () => {};
const settled = (r: TranscribeRunner, a: string) =>
  vi.waitFor(() => expect(r.get(a)?.status).toMatch(/done|error|stopped/), { timeout: 5000 });

describe("TranscribeRunner", () => {
  it("a clean exit is done; per-video ERROR lines are counted, not fatal", async () => {
    const r = new TranscribeRunner(node, pending(3), noRecord);
    expect(r.start("ok").status).toBe("running");
    await settled(r, "ok");
    expect(r.get("ok")).toMatchObject({ status: "done", total: 3, errors: 1 });
  });

  it("an ERROR line split across two output chunks is still counted once", async () => {
    const r = new TranscribeRunner(node, pending(1), noRecord);
    r.start("split");
    await settled(r, "split");
    expect(r.get("split")?.errors).toBe(1);
  });

  it("a non-zero exit is an error carrying the reason — never a silent done", async () => {
    const r = new TranscribeRunner(node, pending(3), noRecord);
    r.start("crash");
    await settled(r, "crash");
    expect(r.get("crash")?.status).toBe("error");
    expect(r.get("crash")?.message).toMatch(/faster_whisper/);
  });

  it("a missing interpreter is an error", async () => {
    const r = new TranscribeRunner(() => ({ bin: "definitely-not-python-xyz", args: [] }), pending(3), noRecord);
    r.start("x");
    await settled(r, "x");
    expect(r.get("x")?.status).toBe("error");
    expect(r.get("x")?.message).toMatch(/definitely-not-python-xyz.*ENOENT/);
  });

  it("runs one at a time (single GPU): the second waits queued, then runs", async () => {
    const r = new TranscribeRunner(node, pending(1), noRecord);
    r.start("slow");
    expect(r.start("quick").status).toBe("queued");
    await settled(r, "slow");
    await settled(r, "quick");
    expect(r.get("quick")?.status).toBe("done");
  });

  it("stop kills the running one and lets the queue move on", async () => {
    const r = new TranscribeRunner(node, pending(1), noRecord);
    r.start("slow");
    r.start("quick");
    expect(r.stop("slow")?.status).toBe("stopped");
    await settled(r, "quick");
    expect(r.get("slow")?.status).toBe("stopped");
    expect(r.get("quick")?.status).toBe("done");
  });

  it("while running, done = videos of this run that got a transcript (new downloads don't count)", () => {
    let left = ["a", "b", "c", "d"];
    const r = new TranscribeRunner(node, () => left, noRecord);
    r.start("slow");
    left = ["c", "d", "new1"]; // a, b transcribed; new1 downloaded mid-run
    expect(r.get("slow")).toMatchObject({ total: 4, done: 2 });
    r.stop("slow");
  });

  it("a finished run freezes its progress (later disk changes do not rewrite it)", async () => {
    let left = ["a", "b", "c"];
    const r = new TranscribeRunner(node, () => left, noRecord);
    r.start("quick");
    left = ["c", "new1"]; // c failed; new1 arrived during the run → not a failure
    await settled(r, "quick");
    expect(r.get("quick")).toMatchObject({ status: "done", total: 3, done: 2 });
    left = []; // frozen: later disk changes don't rewrite a finished run
    expect(r.get("quick")).toMatchObject({ done: 2 });
  });

  it("a finished run records its result: this run's failures and successes (new downloads untouched)", async () => {
    let left = ["a", "b", "c"];
    const recorded = vi.fn();
    const r = new TranscribeRunner(node, () => left, recorded);
    r.start("quick");
    left = ["c", "new1"];
    await settled(r, "quick");
    expect(recorded).toHaveBeenCalledTimes(1);
    expect(recorded).toHaveBeenCalledWith("quick", ["c"], ["a", "b"]);
  });

  it("a run whose result can't be saved is an error with the reason — not a silent done", async () => {
    const locked = () => {
      throw new Error("database is locked");
    };
    const r = new TranscribeRunner(node, pending(2), locked);
    r.start("quick");
    await settled(r, "quick");
    expect(r.get("quick")).toMatchObject({
      status: "error",
      message: "could not record the result: database is locked",
    });
  });

  it("a stopped or failed run records nothing (it didn't go through every video)", async () => {
    const recorded = vi.fn();
    const r = new TranscribeRunner(node, pending(2), recorded);
    r.start("slow");
    r.stop("slow");
    r.start("crash");
    await settled(r, "crash");
    expect(r.get("crash")?.status).toBe("error");
    expect(recorded).not.toHaveBeenCalled();
  });

  it("remove drops a queued profile before it runs (deleted profile)", async () => {
    const spawned: string[] = [];
    const r = new TranscribeRunner((a) => (spawned.push(a), node(a)), pending(1), noRecord);
    r.start("slow");
    r.start("quick");
    r.remove("quick");
    expect(r.get("quick")).toBeNull();
    await settled(r, "slow");
    expect(spawned).toEqual(["slow"]);
  });

  it("remove kills a running profile and forgets it", async () => {
    const r = new TranscribeRunner(node, pending(1), noRecord);
    r.start("slow");
    r.start("quick");
    r.remove("slow");
    expect(r.get("slow")).toBeNull();
    await settled(r, "quick"); // the queue moves on
  });
});

describe("canTranscribe (is ① possible on this machine?)", () => {
  const here = process.execPath; // any existing file stands in for the script
  it("true when the script exists and the interpreter can import faster-whisper", async () => {
    expect(await canTranscribe({ bin: process.execPath, args: ["-e", "process.exit(0)"], script: here })).toBe(true);
  });
  it("false when faster-whisper isn't importable (exit ≠ 0)", async () => {
    expect(await canTranscribe({ bin: process.execPath, args: ["-e", "process.exit(1)"], script: here })).toBe(false);
  });
  it("false when the script isn't there (e.g. the Docker image)", async () => {
    expect(await canTranscribe({ bin: process.execPath, args: ["-e", "process.exit(0)"], script: "/nope/x.py" })).toBe(false);
  });
  it("false when there's no interpreter", async () => {
    expect(await canTranscribe({ bin: "definitely-not-python-xyz", args: [], script: here })).toBe(false);
  });
});

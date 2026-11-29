import { describe, expect, it, vi } from "vitest";
import { TranscribeRunner } from "@/server/engine/transcribe";

// Real child processes: `node -e <script>` stands in for transcribe_gpu.py.
const SCRIPTS: Record<string, string> = {
  ok: `console.error("  ERROR 42: corrupt file"); process.exit(0)`,
  crash: `console.error("Traceback: ModuleNotFoundError: faster_whisper"); process.exit(2)`,
  slow: `setTimeout(() => {}, 600)`,
  quick: `process.exit(0)`,
};
const node = (a: string) => ({ bin: process.execPath, args: ["-e", SCRIPTS[a]] });
const pending = (n: number) => () => n;
const settled = (r: TranscribeRunner, a: string) =>
  vi.waitFor(() => expect(r.get(a)?.status).toMatch(/done|error|stopped/), { timeout: 5000 });

describe("TranscribeRunner", () => {
  it("a clean exit is done; per-video ERROR lines are counted, not fatal", async () => {
    const r = new TranscribeRunner(node, pending(3));
    expect(r.start("ok").status).toBe("running");
    await settled(r, "ok");
    expect(r.get("ok")).toMatchObject({ status: "done", total: 3, errors: 1 });
  });

  it("a non-zero exit is an error carrying the reason — never a silent done", async () => {
    const r = new TranscribeRunner(node, pending(3));
    r.start("crash");
    await settled(r, "crash");
    expect(r.get("crash")?.status).toBe("error");
    expect(r.get("crash")?.message).toMatch(/faster_whisper/);
  });

  it("a missing interpreter is an error", async () => {
    const r = new TranscribeRunner(() => ({ bin: "definitely-not-python-xyz", args: [] }), pending(3));
    r.start("x");
    await settled(r, "x");
    expect(r.get("x")?.status).toBe("error");
    expect(r.get("x")?.message).toBeTruthy();
  });

  it("runs one at a time (single GPU): the second waits queued, then runs", async () => {
    const r = new TranscribeRunner(node, pending(1));
    r.start("slow");
    expect(r.start("quick").status).toBe("queued");
    await settled(r, "slow");
    await settled(r, "quick");
    expect(r.get("quick")?.status).toBe("done");
  });

  it("stop kills the running one and lets the queue move on", async () => {
    const r = new TranscribeRunner(node, pending(1));
    r.start("slow");
    r.start("quick");
    expect(r.stop("slow")?.status).toBe("stopped");
    await settled(r, "quick");
    expect(r.get("slow")?.status).toBe("stopped");
    expect(r.get("quick")?.status).toBe("done");
  });

  it("done = total minus what is still pending", () => {
    let left = 10;
    const r = new TranscribeRunner(node, () => left);
    r.start("slow");
    left = 6;
    expect(r.get("slow")).toMatchObject({ total: 10, done: 4 });
    r.stop("slow");
  });
});

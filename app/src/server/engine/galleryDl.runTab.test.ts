import { describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";

vi.mock("node:child_process", () => ({ spawn: vi.fn() }));
vi.mock("@/server/db/repository", () => ({ getAccount: () => null, upsertItem: vi.fn() }));
vi.mock("@/server/engine/thumbnails", () => ({ ensureThumb: vi.fn(), thumbPathFor: vi.fn() }));

import { spawn } from "node:child_process";
import { upsertItem } from "@/server/db/repository";
import { runTab } from "@/server/engine/galleryDl";
import type { JobEvent } from "@/server/engine/progress";

function fakeChild() {
  const c = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough };
  c.stdout = new PassThrough();
  c.stderr = new PassThrough();
  return c;
}

function start(signal: AbortSignal) {
  const child = fakeChild();
  vi.mocked(spawn).mockReturnValue(child as never);
  const events: JobEvent[] = [];
  const done = runTab({
    account: "a",
    saveDir: "/dl/a",
    cookiesPath: "c.txt",
    tab: "reels",
    mediaTypes: ["video"],
    force: true, // skips seedArchive (no fs)
    signal,
    emit: (e) => events.push(e),
  });
  return { child, events, done };
}

const spawnFailedLogged = (events: JobEvent[]) =>
  events.some((e) => e.t === "log" && /spawn failed/.test(e.msg));

describe("runTab error accounting", () => {
  it("pressing Stop (abort) is not an error", async () => {
    const ac = new AbortController();
    const { child, events, done } = start(ac.signal);
    ac.abort();
    // What Node does when the spawn signal aborts: 'error' (AbortError), then 'close'.
    child.emit("error", Object.assign(new Error("The operation was aborted"), { name: "AbortError" }));
    child.emit("close", null);
    expect((await done).errors).toBe(0);
    expect(spawnFailedLogged(events)).toBe(false);
  });

  it("a file gallery-dl actually downloaded is recorded as a fresh file (clears a known transcription failure)", async () => {
    const { child, done } = start(new AbortController().signal);
    child.stdout.write("/dl/a/reels/77.mp4\n");
    child.stdout.write("# /dl/a/reels/78.mp4\n"); // already there → skipped, not re-recorded
    child.stdout.end();
    await new Promise((r) => setTimeout(r, 20));
    child.emit("close", 0);
    await done;
    expect(vi.mocked(upsertItem).mock.calls.map((c) => [c[1].postId, c[1].freshFile])).toEqual([["77", true]]);
  });

  it("a real spawn failure is still an error", async () => {
    const { child, events, done } = start(new AbortController().signal);
    child.emit("error", Object.assign(new Error("spawn python ENOENT"), { code: "ENOENT" }));
    child.emit("close", -4058);
    expect((await done).errors).toBe(1);
    expect(spawnFailedLogged(events)).toBe(true);
  });
});

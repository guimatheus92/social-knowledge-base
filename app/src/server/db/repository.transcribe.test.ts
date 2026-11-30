import { describe, it, expect, vi, afterAll } from "vitest";

// Throwaway repo root BEFORE the repository is imported (real node:sqlite + real fs).
const ROOT = vi.hoisted(() => {
  const base = (process.env.TEMP || process.env.TMP || process.env.TMPDIR || "/tmp").replace(/\\/g, "/");
  const dir = `${base}/skb-ttest-${process.pid}`;
  process.env.SKB_ROOT = dir;
  return dir;
});

// Real fs, with readdirSync observable (to prove the transcripts listing is cached).
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return { ...fs, readdirSync: vi.fn(fs.readdirSync), statSync: vi.fn(fs.statSync) };
});

import { mkdirSync, readdirSync, statSync, utimesSync, writeFileSync } from "node:fs";
import {
  getCounts,
  getTranscriptionCounts,
  markRead,
  pendingTranscriptionIds,
  upsertAccount,
  upsertItem,
} from "@/server/db/repository";
import { closeAll } from "@/server/db/sqlite";

const ACC = "ttest";
const TDIR = `${ROOT}/downloads/${ACC}/transcripts`;
const transcriptReads = () =>
  vi.mocked(readdirSync).mock.calls.filter((c) => String(c[0]).replace(/\\/g, "/").endsWith("/transcripts")).length;
const settle = () => {
  const past = new Date(Date.now() - 60_000);
  utimesSync(TDIR, past, past);
};
const video = (id: string) =>
  upsertItem(ACC, { postId: id, mediaType: "video", origin: "reel", relPath: `downloads/${ACC}/reels/${id}.mp4`, status: "downloaded" });
afterAll(() => closeAll());

describe("pendingTranscriptionIds", () => {
  it("is the downloaded videos without transcripts/<id>.txt — the script's own skip rule", () => {
    upsertAccount({ account: ACC, savePath: `${ROOT}/downloads/${ACC}` });
    for (const id of ["a", "b", "c", "r"]) {
      upsertItem(ACC, { postId: id, mediaType: "video", origin: "reel", relPath: `downloads/${ACC}/reels/${id}.mp4`, status: "downloaded" });
    }
    upsertItem(ACC, { postId: "img", mediaType: "image", origin: "post", relPath: `downloads/${ACC}/posts/img.jpg`, status: "downloaded" });
    markRead(ACC, "r", new Date().toISOString(), `notes/${ACC}/videos/r.md`); // noted → not pending

    // No transcripts dir yet → every downloaded video is pending.
    expect(pendingTranscriptionIds(ACC).sort()).toEqual(["a", "b", "c"]);

    mkdirSync(TDIR, { recursive: true });
    writeFileSync(`${TDIR}/a.txt`, ""); // silent clips get an empty .txt too
    expect(pendingTranscriptionIds(ACC).sort()).toEqual(["b", "c"]);
    expect(getTranscriptionCounts(ACC).untranscribedVideos).toBe(2);
  });

  it("re-reads the transcripts folder only when it changes (5 s polls stay cheap)", () => {
    settle(); // the folder last changed a minute ago → a listing taken now can be trusted
    pendingTranscriptionIds(ACC);
    const before = transcriptReads();
    pendingTranscriptionIds(ACC);
    getTranscriptionCounts(ACC);
    expect(transcriptReads()).toBe(before);

    writeFileSync(`${TDIR}/b.txt`, ""); // a video got transcribed → the folder changed
    expect(pendingTranscriptionIds(ACC)).toEqual(["c"]);
    expect(transcriptReads()).toBe(before + 1);
  });

  it("screens that don't show it don't pay for it: getCounts never lists the folder", () => {
    const before = transcriptReads();
    writeFileSync(`${TDIR}/c.txt`, "");
    getCounts(ACC);
    expect(transcriptReads()).toBe(before);
    expect(getCounts(ACC)).not.toHaveProperty("untranscribedVideos");
  });

  it("a transcript written in the same timestamp tick as the last listing is still seen", () => {
    video("f");
    const tick = new Date(Date.now() - 500); // the folder just changed (whole ms: survives a round trip)
    utimesSync(TDIR, tick, tick);
    pendingTranscriptionIds(ACC); // listed right after that change
    writeFileSync(`${TDIR}/f.txt`, "");
    utimesSync(TDIR, tick, tick); // …and the new file landed in the same tick: the folder mtime didn't move
    expect(statSync(TDIR).mtimeMs).toBe(tick.getTime());
    expect(pendingTranscriptionIds(ACC)).not.toContain("f");
  });

  it("an unreadable transcripts folder is an error, not 'nothing transcribed' (only a missing one is)", () => {
    vi.mocked(statSync).mockImplementationOnce(() => {
      throw Object.assign(new Error("EACCES: permission denied, stat"), { code: "EACCES" });
    });
    expect(() => pendingTranscriptionIds(ACC)).toThrow(/EACCES/);
  });
});

describe("recorded transcription failures (survive a restart: they live in the manifest)", () => {
  it("a recorded failure counts only while the video is still untranscribed; a later success clears it", async () => {
    const { markTranscribeResult } = await import("@/server/db/repository");
    for (const id of ["d", "e"]) {
      upsertItem(ACC, { postId: id, mediaType: "video", origin: "reel", relPath: `downloads/${ACC}/reels/${id}.mp4`, status: "downloaded" });
    }
    markTranscribeResult(ACC, ["d"], []);
    expect(getTranscriptionCounts(ACC)).toEqual({ untranscribedVideos: 2, transcribeFailedVideos: 1 });

    markTranscribeResult(ACC, [], ["d"]); // retried and it worked
    expect(getTranscriptionCounts(ACC).transcribeFailedVideos).toBe(0);

    markTranscribeResult(ACC, ["e"], []);
    writeFileSync(`${TDIR}/e.txt`, ""); // transcribed some other way (e.g. the terminal)
    expect(getTranscriptionCounts(ACC)).toEqual({ untranscribedVideos: 1, transcribeFailedVideos: 0 });
  });

  it("downloading a failed video again clears its mark (a fresh file isn't a known failure)", async () => {
    const { markTranscribeResult } = await import("@/server/db/repository");
    video("g");
    markTranscribeResult(ACC, ["g"], []);
    expect(getTranscriptionCounts(ACC)).toEqual({ untranscribedVideos: 2, transcribeFailedVideos: 1 }); // d (never failed) + g

    // re-downloaded (e.g. restored by link) → a new file deserves a new try
    upsertItem(ACC, { postId: "g", mediaType: "video", origin: "reel", relPath: `downloads/${ACC}/reels/g.mp4`, status: "downloaded", freshFile: true });
    expect(getTranscriptionCounts(ACC)).toEqual({ untranscribedVideos: 2, transcribeFailedVideos: 0 });
  });

  it("re-recording an item without a new file (e.g. re-running the manifest import) keeps its mark", async () => {
    const { markTranscribeResult } = await import("@/server/db/repository");
    video("h");
    markTranscribeResult(ACC, ["h"], []);
    video("h"); // same item upserted again, no download
    expect(getTranscriptionCounts(ACC).transcribeFailedVideos).toBe(1);
  });

  it("a recorded failure survives reopening the manifest (an app restart forgets everything in memory)", async () => {
    const { markTranscribeResult } = await import("@/server/db/repository");
    video("k");
    const before = getTranscriptionCounts(ACC).transcribeFailedVideos;
    markTranscribeResult(ACC, ["k"], []);
    closeAll(); // every connection dropped, as on a restart
    expect(getTranscriptionCounts(ACC).transcribeFailedVideos).toBe(before + 1);
  });
});

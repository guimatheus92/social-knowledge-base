import { describe, it, expect, vi, afterAll } from "vitest";

// Throwaway repo root BEFORE the repository is imported (real node:sqlite + real fs).
const ROOT = vi.hoisted(() => {
  const base = (process.env.TEMP || process.env.TMP || process.env.TMPDIR || "/tmp").replace(/\\/g, "/");
  const dir = `${base}/skb-ttest-${process.pid}`;
  process.env.SKB_ROOT = dir;
  return dir;
});

import { mkdirSync, writeFileSync } from "node:fs";
import { getCounts, markRead, pendingTranscriptionIds, upsertAccount, upsertItem } from "@/server/db/repository";
import { closeAll } from "@/server/db/sqlite";

const ACC = "ttest";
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

    mkdirSync(`${ROOT}/downloads/${ACC}/transcripts`, { recursive: true });
    writeFileSync(`${ROOT}/downloads/${ACC}/transcripts/a.txt`, ""); // silent clips get an empty .txt too
    expect(pendingTranscriptionIds(ACC).sort()).toEqual(["b", "c"]);
    expect(getCounts(ACC).untranscribedVideos).toBe(2);
  });
});

import { afterAll, describe, expect, it, vi } from "vitest";

// Throwaway repo root BEFORE anything imports paths/repository (real node:sqlite).
const ROOT = vi.hoisted(() => {
  const base = (process.env.TEMP || process.env.TMP || process.env.TMPDIR || "/tmp").replace(/\\/g, "/");
  const dir = `${base}/skb-summary-${process.pid}`;
  process.env.SKB_ROOT = dir;
  return dir;
});

import { upsertAccount, upsertItem } from "@/server/db/repository";
import { closeAll } from "@/server/db/sqlite";
import { accountSummary } from "@/server/accountSummary";

afterAll(() => closeAll());

describe("accountSummary (one shape for every /api/accounts response)", () => {
  it("carries counts with the transcription fields, the download job and the transcription status", () => {
    upsertAccount({ account: "sum", savePath: `${ROOT}/downloads/sum` });
    upsertItem("sum", { postId: "v1", mediaType: "video", origin: "reel", relPath: "downloads/sum/reels/v1.mp4", status: "downloaded" });
    const s = accountSummary("sum");
    expect(s?.account).toBe("sum");
    expect(s?.counts.untranscribedVideos).toBe(1);
    expect(s).toHaveProperty("job", null);
    expect(s).toHaveProperty("transcribe", null);
  });

  it("is null for an unknown profile", () => {
    expect(accountSummary("nobody")).toBeNull();
  });
});

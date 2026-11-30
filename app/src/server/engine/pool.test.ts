import { describe, expect, it } from "vitest";
import { runWithLimit } from "@/server/engine/pool";

const tick = () => new Promise((r) => setTimeout(r, 5));

describe("runWithLimit", () => {
  it("processes every item with at most `limit` running at once", async () => {
    let live = 0;
    let peak = 0;
    const seen: number[] = [];
    await runWithLimit([1, 2, 3, 4, 5, 6, 7], 3, new AbortController().signal, async (n) => {
      live += 1;
      peak = Math.max(peak, live);
      await tick();
      seen.push(n);
      live -= 1;
    });
    expect(seen.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(peak).toBe(3);
  });

  it("starts nothing new once aborted", async () => {
    const ac = new AbortController();
    const seen: number[] = [];
    await runWithLimit([1, 2, 3, 4, 5], 1, ac.signal, async (n) => {
      seen.push(n);
      if (n === 2) ac.abort();
      await tick();
    });
    expect(seen).toEqual([1, 2]);
  });
});

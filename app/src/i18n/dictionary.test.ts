import { describe, expect, it } from "vitest";
import { messages } from "@/i18n/dictionary";

describe("i18n dictionary", () => {
  it("English has exactly the Portuguese keys (a missing one silently shows Portuguese)", () => {
    const pt = Object.keys(messages.pt).sort();
    const en = Object.keys(messages.en).sort();
    expect(en.filter((k) => !pt.includes(k))).toEqual([]);
    expect(pt.filter((k) => !en.includes(k))).toEqual([]);
  });
});

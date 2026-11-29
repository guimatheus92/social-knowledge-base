import { describe, expect, it } from "vitest";
import { notesLocked } from "@/lib/transcribeGate";
import type { TranscribeJobStatus } from "@/lib/types";

const run = (status: TranscribeJobStatus["status"]): TranscribeJobStatus => ({
  account: "a",
  status,
  total: 5,
  done: 0,
  errors: 0,
  startedAt: null,
  message: null,
});

describe("notesLocked (② waits for ①)", () => {
  it("open when nothing is left to transcribe", () => expect(notesLocked(0, null)).toBe(false));
  it("locked while videos still need a transcript", () => expect(notesLocked(5, null)).toBe(true));
  it("locked while transcription runs", () => expect(notesLocked(5, run("running"))).toBe(true));
  it("locked while queued, even with nothing pending", () => expect(notesLocked(0, run("queued"))).toBe(true));
  it("open after a finished run even if some videos failed (never stuck forever)", () =>
    expect(notesLocked(5, run("done"))).toBe(false));
  it("still locked after a stopped run", () => expect(notesLocked(5, run("stopped"))).toBe(true));
  it("still locked after a failed run (python missing, script crash)", () =>
    expect(notesLocked(5, run("error"))).toBe(true));
});

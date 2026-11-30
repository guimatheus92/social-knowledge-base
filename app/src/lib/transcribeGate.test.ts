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
  it("open when nothing is left to transcribe", () => expect(notesLocked(0, 0, null)).toBe(false));
  it("locked while videos still need a transcript", () => expect(notesLocked(5, 0, null)).toBe(true));
  it("locked while transcription runs", () => expect(notesLocked(5, 0, run("running"))).toBe(true));
  it("locked while queued, even with nothing pending", () => expect(notesLocked(0, 0, run("queued"))).toBe(true));
  it("open when all that's left are recorded failures — even right after a restart (no run in memory)", () =>
    expect(notesLocked(2, 2, null)).toBe(false));
  it("locked again when new videos arrive after a finished run (e.g. New posts)", () =>
    expect(notesLocked(12, 0, run("done"))).toBe(true));
  it("locked when new videos arrive on top of known failures", () => expect(notesLocked(3, 2, null)).toBe(true));
  it("still locked after a stopped run", () => expect(notesLocked(5, 0, run("stopped"))).toBe(true));
  it("still locked after a failed run (script crash)", () => expect(notesLocked(5, 0, run("error"))).toBe(true));
  it("open when transcription isn't possible here (no faster-whisper / Docker) — notes must not be blocked", () =>
    expect(notesLocked(5, 0, null, false)).toBe(false));
});

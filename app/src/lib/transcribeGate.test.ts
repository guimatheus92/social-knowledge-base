import { describe, expect, it } from "vitest";
import { notesLocked } from "@/lib/transcribeGate";
import type { TranscribeJobStatus } from "@/lib/types";

const run = (status: TranscribeJobStatus["status"], leftover = 0): TranscribeJobStatus => ({
  account: "a",
  status,
  total: 5,
  done: 0,
  leftover,
  errors: 0,
  startedAt: null,
  message: null,
});

describe("notesLocked (② waits for ①)", () => {
  it("open when nothing is left to transcribe", () => expect(notesLocked(0, null)).toBe(false));
  it("locked while videos still need a transcript", () => expect(notesLocked(5, null)).toBe(true));
  it("locked while transcription runs", () => expect(notesLocked(5, run("running"))).toBe(true));
  it("locked while queued, even with nothing pending", () => expect(notesLocked(0, run("queued"))).toBe(true));
  it("open after a finished run when what's left is exactly its failures (never stuck forever)", () =>
    expect(notesLocked(2, run("done", 2))).toBe(false));
  it("locked again when new videos arrive after a finished run (e.g. New posts)", () =>
    expect(notesLocked(12, run("done", 0))).toBe(true));
  it("locked when new videos arrive on top of known failures", () =>
    expect(notesLocked(3, run("done", 2))).toBe(true));
  it("still locked after a stopped run", () => expect(notesLocked(5, run("stopped"))).toBe(true));
  it("still locked after a failed run (script crash)", () => expect(notesLocked(5, run("error"))).toBe(true));
  it("open when transcription isn't possible here (no faster-whisper / Docker) — notes must not be blocked", () =>
    expect(notesLocked(5, null, false)).toBe(false));
});

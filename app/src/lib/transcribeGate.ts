import type { TranscribeJobStatus } from "@/lib/types";

/**
 * Step ② (notes) waits for step ① (transcription): notes made without a transcript
 * fall back to the MCP's weaker CPU Whisper — and once noted, a video is never
 * GPU-transcribed. A finished run unlocks when what's left is exactly its own
 * failures (so a corrupt file can't lock notes forever), but new downloads after it
 * lock again. When ① isn't possible on this machine, ② isn't held hostage.
 */
export function notesLocked(pending: number, t: TranscribeJobStatus | null, available = true): boolean {
  if (t?.status === "running" || t?.status === "queued") return true;
  if (!available || pending === 0) return false;
  return !(t?.status === "done" && pending <= t.leftover);
}

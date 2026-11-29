import type { TranscribeJobStatus } from "@/lib/types";

/**
 * Step ② (notes) waits for step ① (transcription): notes made without a transcript
 * fall back to the MCP's weaker CPU Whisper. A finished run unlocks even if some
 * videos failed, so a corrupt file can't keep notes locked forever.
 */
export function notesLocked(pending: number, t: TranscribeJobStatus | null): boolean {
  if (t?.status === "running" || t?.status === "queued") return true;
  return pending > 0 && t?.status !== "done";
}

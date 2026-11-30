import type { TranscribeJobStatus } from "@/lib/types";

/**
 * Step ② (notes) waits for step ① (transcription): notes made without a transcript
 * fall back to the MCP's weaker CPU Whisper — and once noted, a video is never
 * GPU-transcribed. Videos a finished run already failed on (recorded in the manifest,
 * so this survives a restart) don't hold notes back; any other untranscribed video
 * does. When ① isn't possible on this machine, ② isn't held hostage.
 */
export function notesLocked(
  pending: number,
  failed: number,
  t: TranscribeJobStatus | null,
  available = true,
): boolean {
  if (t?.status === "running" || t?.status === "queued") return true;
  return available && pending - failed > 0;
}

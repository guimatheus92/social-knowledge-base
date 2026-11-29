# Transcription follow-ups — design (short)

Follow-up to `2026-11-28-transcribe-step-design.md` (PR #15): the six minor issues its final review deferred.
No version bump. Full sweep (precedent, reading log, inventory) and execution table:
`docs/superpowers/plans/2026-11-29-transcribe-followups.md`.

## Why
- Failures were forgotten on restart, so a video that always fails re-locked step ② after every restart.
- "Transcribe all" stopped at the first profile that failed to start and was locked while any profile ran.
- Pressing Stop on a download counted one error per tab; an `ERROR` line split across output chunks was missed.
- The transcripts folder was re-read on every 5 s poll; single-profile API responses lacked the transcription status.

## Decisions (user)
- Failures live in the **profile DB**: `item.transcribe_failed_at` (idempotent migration, like the `category` column).
- When only known failures remain, ① reads **"✓ All transcribed · ⚠ N failed [Retry]"**; only ② is highlighted.
- **"Transcribe all" stays clickable** while a profile runs and queues only profiles not running/queued (new work only;
  known failures are retried from the card).
- The transcripts listing is **cached by the folder's mtime**, and screens that don't show it don't compute it.

## Rule (supersedes the session-only rule of the 2026-11-28 spec)
Step ② is locked iff a transcription is running/queued for the profile, or (transcription is available on this
machine and) some untranscribed video is **not** a recorded failure. A run that ends `done` records its failures
(its videos still without a transcript) and clears the mark of the ones that succeeded; stopped/failed runs record
nothing.

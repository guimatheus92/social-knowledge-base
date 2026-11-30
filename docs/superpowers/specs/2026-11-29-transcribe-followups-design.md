# Transcription follow-ups — design (short)

Follow-up to `2026-11-28-transcribe-step-design.md` (PR #15): the six minor issues its final review deferred.
No version bump. Plan (tasks, review focus, sweep record):
`docs/superpowers/plans/2026-11-29-transcribe-followups.md`.

## Why
- Failures were forgotten on restart, so a video that always fails re-locked step ② after every restart.
- "Transcribe all" stopped at the first profile that failed to start and was locked while any profile ran.
- Pressing Stop on a download counted one error per tab; an `ERROR` line split across output chunks was missed.
- The transcripts folder was re-read on every 5 s poll; single-profile API responses lacked the transcription status.

## Decisions (user)
- Failures live in the **profile DB**: `item.transcribe_failed_at` (idempotent migration, like the `category` column).
- When only known failures remain, ① reads **"✓ All transcribed · ⚠ N failed [Retry]"**; only ② is highlighted.
- **"Transcribe all" stays clickable** while a profile runs and queues the profiles with new videos not running/queued.
  A run takes all of a profile's untranscribed videos, so its known failures are retried too and the count includes
  them; a profile with only known failures is retried from its card (decided on PR #17 review).
- The transcripts listing is **cached by the folder's mtime**, and screens that don't show it don't compute it.

## Rule (supersedes the session-only rule of the 2026-11-28 spec)
Step ② is locked iff a transcription is running/queued for the profile, or (transcription is available on this
machine and) some untranscribed video is **not** a recorded failure. A run that ends `done` records its failures
(its videos still without a transcript) and clears the mark of the ones that succeeded; stopped/failed runs record
nothing. If that record can't be saved (e.g. the manifest is locked by another program), the run ends as an
**error** with the reason instead of `done` (decided on PR #17 review). Only a file gallery-dl actually downloads
clears a mark; re-recording an item (e.g. re-running the manifest import) keeps it.

# Transcribe step in the app UI — design (short)

## Why
After a download the user saw only "Generate missing notes" and couldn't tell that
transcription (GPU, `scripts/transcribe_gpu.py`, terminal-only) must come first.
Notes generated before transcription fall back to the MCP's Whisper `small` on CPU
(slower, worse). Goal: transcription becomes a button **and** the order is impossible
to get wrong.

## Goals / non-goals / anti-goals
- Goal: per-profile "① Transcribe → ② Generate notes", step 2 locked until step 1 is done.
- Goal: same order in the Bulk row.
- Non-goal: auto-transcribe after download; editing Whisper model/beam from the UI.
- Anti-goal: two unnumbered buttons side by side (the confusion we're fixing); a lock
  that can stay closed forever.

## Approaches
- **Chosen — spawn the existing script** (`PYTHON_BIN scripts/transcribe_gpu.py <account>`),
  same "Node drives a CLI" pattern as gallery-dl/notes. Already resumable, GPU→CPU fallback,
  glossary, writes the `.vtt` the MCP reuses.
- Rejected: reimplement in Node (no faster-whisper for Node); transcribe via the MCP
  (Whisper `small` on CPU — the thing we're avoiding).
- UX picked by the user: **numbered steps** (vs one "Process videos" button, vs automatic
  transcription after download).

## Design
**UI (AccountCard)** — the "Notes" row becomes a section "After downloading":
```
 ① Transcribe     [▶ Transcribe (255)]            idle, pending > 0
 ① Transcribing   40/255 · 03:12   [■ Stop]       running (or "Queued" if another profile has the GPU)
 ① Transcribed ✓                                   pending = 0
        ↓
 ② Generate notes  [PT-BR ▾] [✦ Generate notes (255)]   locked → tooltip "Transcribe first (step 1)"
```
Numbered badges + connector make the order visual; the language selector belongs to ②.

**Lock rule (pure fn, tested):** ② is enabled iff transcription is not running/queued AND
(`pending === 0` OR the last transcription run of this profile finished). The second clause
covers videos that fail every time (corrupt file): run ① once more → it finishes → ② unlocks,
and ① shows "N failed".
> **Superseded** by `2026-11-29-transcribe-followups-design.md`: failures are recorded in the manifest
> (`item.transcribe_failed_at`), so this no longer resets on a server restart.

**Pending** = video items with `status='downloaded'` and no `transcripts/<id>.txt` — exactly the
script's own skip rule. Computed in the account summary (`counts.untranscribedVideos`) with one
`readdirSync` of the transcripts dir per account.

**Engine** — `server/engine/transcribe.ts`, `TranscribeRunner` singleton (mirrors `notesRunner`):
`start/stop/get(account)`; **one transcription at a time globally** (single GPU) — others wait as
`queued`. Progress: `total` = pending at start, `done` = total − current pending (re-read on poll),
`errors` = stderr lines `ERROR <id>`. Spawn uses `buildEnv()`; spawn failure / non-zero exit →
`error` with the message (no silent "done").

**API** — `POST|GET|DELETE /api/accounts/[account]/transcribe` (same shape as `/notes`).
**Bulk row** — "① Transcribe all (N)" (starts each profile; the runner queues them) before
"② Generate all notes", which follows the same lock across the listed profiles.
**i18n** — PT + EN strings. **Docs** — README "Using the app" table: step 2 becomes the button.

## Left to the builder
Exact spacing/icons within DESIGN.md tokens; poll interval (3s like notes).

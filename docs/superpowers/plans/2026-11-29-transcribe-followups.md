# Transcription Follow-ups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Status:** executed on `fix/transcribe-followups` (PR #17). Boxes are ticked with the commit that did each task; Task 13 is the PR review round.

**Goal:** Fix the six minor issues PR #15's final review deferred, in one PR, without a version bump.

**Architecture:** One shared `accountSummary()` builds every `/api/accounts` response. Transcription counts split from the DB-only `getCounts` and read a transcripts-folder listing cached by the folder's mtime. Transcription failures are persisted per video in the profile's SQLite manifest (`item.transcribe_failed_at`), written by the runner when a run finishes, and the ① → ② gate reads them from there instead of from memory.

**Tech Stack:** Next.js 16 (node runtime) + TypeScript, `node:sqlite`, vitest + jsdom + Testing Library, Playwright (smoke), Python `scripts/transcribe_gpu.py` (unchanged).

**Spec:** [`docs/superpowers/specs/2026-11-29-transcribe-followups-design.md`](../specs/2026-11-29-transcribe-followups-design.md)

## Global Constraints

- One PR for the six deferred minors of #15; **no version bump** (`app/package.json` stays `0.3.0`).
- Work in a worktree from `origin/main`; never touch the main checkout, real `manifests/` or `downloads/`, or port 3000 (the user's app).
- Existing manifests upgrade in place: a new column is added on open and rows are kept.
- Every UI string exists in PT **and** EN (a missing EN key silently shows Portuguese).
- UI follows `DESIGN.md`: status is never color-only; numbers in mono.
- Each behavior change is TDD: the test is watched failing before the code that makes it pass.

## Review Focus

1. **Folder mtime "racy clean":** a transcript written in the same mtime tick as the last listing must still be seen, not cached away. Test: `repository.transcribe.test.ts` › "a transcript written in the same timestamp tick as the last listing is still seen" (Task 4).
2. **Restart:** known failures must survive a restart (nothing in memory) and keep ② unlocked. Tests: `repository.transcribe.test.ts` › "a recorded failure survives reopening the manifest…" (Task 13); `transcribeGate.test.ts` › "open when all that's left are recorded failures — even right after a restart" and `TranscribeControl.test.tsx` › "known failures survive a restart…" (Task 7).
3. **Stop vs. a real spawn failure:** pressing Stop is not an error; a missing binary still is. Tests: `galleryDl.runTab.test.ts` › "pressing Stop (abort) is not an error" and "a real spawn failure is still an error" (Task 3).
4. **Partial bulk start:** one profile failing to start doesn't stop the others, and the failure is reported. Test: `NetworkBulkBar.test.tsx` › "one profile failing to start doesn't stop the others, and the failure is reported" (Task 8).
5. **Transcription unavailable** (Docker image, no faster-whisper): notes must stay usable. Tests: `transcribeGate.test.ts` › "open when transcription isn't possible here…"; `TranscribeControl.test.tsx` › "transcription not possible here…" (Task 7).

## Files

| File | Responsibility |
|---|---|
| `app/src/server/accountSummary.ts` (new) | the one `AccountSummary` builder for `/api/accounts*` |
| `app/src/server/db/repository.ts` | DB-only `getCounts`; cached `transcribedIds`; `getTranscriptionCounts`, `markTranscribeResult`; `ItemInput.freshFile` |
| `app/src/server/db/schema.ts`, `sqlite.ts` | `item.transcribe_failed_at`; column migrations |
| `app/src/server/engine/transcribe.ts` | runner: readline stderr, records results on `done` |
| `app/src/server/engine/galleryDl.ts` | abort ≠ error; downloaded files are `freshFile` |
| `app/src/lib/types.ts`, `lib/transcribeGate.ts` | `TranscriptionCounts`; `notesLocked(pending, failed, t, available)` |
| `app/src/components/account/{TranscribeControl,ProcessingSteps,NetworkBulkBar}.tsx` | step ① states; bulk "Transcribe all" |
| `app/src/i18n/dictionary.ts` | new keys PT/EN |

Test commands run from `app/`: one file `npx vitest run <file>`; everything `npm run lint && npm run typecheck && npm test && npm run build`; Python `ruff check scripts/` from the repo root.

---

### Task 1: One summary for every `/api/accounts` response (#6)

**Files:** Create `app/src/server/accountSummary.ts`, `app/src/server/accountSummary.test.ts`. Modify `app/src/app/api/accounts/route.ts`, `app/src/app/api/accounts/[account]/route.ts`.

**Interfaces:** Produces `accountSummary(account: string): AccountSummary | null` = `{ ...getAccount, counts: { ...getCounts, ...getTranscriptionCounts }, job: jobManager.get, transcribe: transcribeRunner.get }`; `null` for an unknown profile.

- [x] Write `accountSummary.test.ts` (temp `SKB_ROOT`): "carries counts with the transcription fields, the download job and the transcription status"; "is null for an unknown profile".
- [x] Run `npx vitest run src/server/accountSummary.test.ts` → FAIL (module not found).
- [x] Implement; list = `listAccountNames().map(accountSummary).filter(s => s !== null)`; POST/GET/PATCH return `accountSummary(account)`.
- [x] Run → PASS. Commit `1707c02`.

### Task 2: Count an ERROR line split across two stderr chunks (#2)

**Files:** Modify `app/src/server/engine/transcribe.ts`; Test `transcribe.test.ts`.

- [x] Test "an ERROR line split across two output chunks is still counted once" (child writes `"  ERR"`, then `"OR 7: bad\n"`) → expect `errors === 1`.
- [x] Run → FAIL (`expected +0 to be 1`).
- [x] Read stderr with `createInterface({ input: child.stderr })`; count `/^\s*ERROR /` per line; keep a 400-char tail for the error message.
- [x] Run → PASS. Commit `afa63a1`.

### Task 3: Stopping a download is not an error (#3)

**Files:** Modify `app/src/server/engine/galleryDl.ts` (`runTab`, `child.on("error")`); Create `galleryDl.runTab.test.ts`.

- [x] Tests "pressing Stop (abort) is not an error" (aborted signal + `AbortError` → `errors === 0`, no "spawn failed" log) and "a real spawn failure is still an error" (`ENOENT` → `errors === 1`).
- [x] Run → the Stop test FAILS (`expected 1 to be +0`).
- [x] Count/log the error only when `!o.signal.aborted`.
- [x] Run → PASS. Commit `e2072d6`.

### Task 4: List the transcripts folder only when it changes, only where shown (#1)

**Files:** Modify `repository.ts`, `lib/types.ts`, `accountSummary.ts`; Test `repository.transcribe.test.ts` (mocks `readdirSync` to count listings).

**Interfaces:** `getCounts(account): Counts` (DB-only, no `untranscribedVideos`); `getTranscriptionCounts(account): TranscriptionCounts`; `pendingTranscriptionIds(account): string[]`; `AccountSummary.counts: Counts & TranscriptionCounts`.

- [x] Tests: "re-reads the transcripts folder only when it changes (5 s polls stay cheap)"; "screens that don't show it don't pay for it: getCounts never lists the folder"; "a transcript written in the same timestamp tick as the last listing is still seen".
- [x] Run → FAIL (extra `readdirSync` calls).
- [x] Cache `{ mtimeMs, listedAt, ids }` per account; trust it only if the folder mtime is unchanged **and** `listedAt − mtimeMs > 2000` ms; a missing folder = nothing transcribed.
- [x] Run → PASS. Commit `ad48e15` (the racy-tick guard: `3761d52`).

### Task 5: Persist transcription failures in the manifest (#5a)

**Files:** Modify `schema.ts` (`item.transcribe_failed_at TEXT`), `sqlite.ts` (migrations as `[table, column]` pairs), `repository.ts`; Tests `repository.transcribe.test.ts`, new `sqlite.migration.test.ts`.

**Interfaces:** `markTranscribeResult(account, failedIds: string[], okIds: string[]): void` (one transaction: failed → now, ok → NULL); `TranscriptionCounts.transcribeFailedVideos` = pending videos with a mark.

- [x] Tests: "a recorded failure counts only while the video is still untranscribed; a later success clears it"; "a manifest created before transcribe_failed_at gains the column on open, rows intact".
- [x] Run → FAIL. Implement. Run → PASS. Commit `0fc2700`.

### Task 6: A finished run records its failures (#5b)

**Files:** Modify `transcribe.ts`, `lib/types.ts` (drop `leftover`); Test `transcribe.test.ts`.

**Interfaces:** `new TranscribeRunner(cmd?, pendingIds?, onFinished = markTranscribeResult)`; `onFinished(account, failedIds, okIds)` is called only when a run ends `done`. Tests always pass a `noRecord` recorder (never the real manifest).

- [x] Tests: "a finished run records its result: this run's failures and successes (new downloads untouched)"; "a stopped or failed run records nothing (it didn't go through every video)".
- [x] Run → FAIL. Implement `freeze(j)` (this run's still-pending ids) + `onFinished` on `done`. Run → PASS. Commit `2c6c37e`.

### Task 7: Known failures don't hold notes back, even after a restart (#5c)

**Files:** Modify `lib/transcribeGate.ts`, `ProcessingSteps.tsx`, `TranscribeControl.tsx`, `i18n/dictionary.ts`; Tests `transcribeGate.test.ts`, `ProcessingSteps.test.tsx`, `TranscribeControl.test.tsx`.

**Interfaces:** `notesLocked(pending: number, failed: number, t: TranscribeJobStatus | null, available = true): boolean` — locked iff running/queued, or `available && pending − failed > 0`. `TranscribeControl` props `{ account, pending, failed, hasVideos, status, available }`. Keys `transcribe.retry`, new neutral `transcribe.failedTip`.

- [x] Tests: gate "open when all that's left are recorded failures — even right after a restart (no run in memory)", "locked when new videos arrive on top of known failures", "open when transcription isn't possible here…"; control "only known failures left → done with a warning and a Retry, not a big Transcribe button", "known failures survive a restart…", "new videos on top of known failures → Transcribe (all) plus the failure count"; steps "only known failures left (e.g. right after a restart) → ① done with the warning, ② unlocked".
- [x] Run → FAIL. Implement: only known failures left → "✓ All transcribed · ⚠ N failed [Retry]". Run → PASS. Commit `f9e0b9e` (Retry's crash note in both branches: `3761d52`).

### Task 8: "Transcribe all" keeps going and stays usable (#4)

**Files:** Modify `NetworkBulkBar.tsx`, `i18n/dictionary.ts` (`bulk.transcribeStarted`, `bulk.transcribeFailed`); Test `NetworkBulkBar.test.tsx`.

- [x] Tests: "one profile failing to start doesn't stop the others, and the failure is reported"; "stays clickable while a profile transcribes and queues only the profiles not already in line"; "only known failures left → no bulk transcribe (Retry lives on the card)"; "nothing new to queue while one runs → shown busy and disabled".
- [x] Run → FAIL (3 cases). Implement per-profile try/catch + one toast, like `downloadAll`. Run → PASS. Commit `533cc87`.

### Task 9: PT/EN dictionaries have the same keys

**Files:** Create `app/src/i18n/dictionary.test.ts`.

- [x] Test "English has exactly the Portuguese keys (a missing one silently shows Portuguese)" → PASS; tamper (delete one EN key) → FAIL. Commit `7c28daa`.

### Task 10: Docs

**Files:** `README.md` (Using the app, rows 2–3 + the Bulk sentence), `CLAUDE.md` (Engine line), the spec above, and a "Superseded" note in `specs/2026-11-28-transcribe-step-design.md`.

- [x] `grep` finds no session-only failure rule left. Commit `52a51b4`.

### Task 11: Verify

- [x] `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` (Turbopack warnings same as `main`), `ruff check scripts/` → green.
- [x] Runtime on a scratch `SKB_ROOT`, port ≠ 3000: a real GPU run with one missing file → "✓ All transcribed · 1 failed · Retry", ② unlocked; a new video re-locks ②; after a restart the failure is still there.
- [x] `/validate` full suite, with e2e via a scratch Playwright config on another port → PASS.

### Task 12: Whole-branch review, one fix pass

- [x] Fresh reviewer; Critical/Important fixed RED→GREEN: racy cache, silent failed Retry, failed tooltip copy, HMR singleton key, re-download keeps the mark. Commit `3761d52`.

### Task 13: PR #17 review round

**Interfaces:** `ItemInput.freshFile?: boolean` (only gallery-dl's real downloads set it).

- [x] "a run whose result can't be saved is an error with the reason — not a silent done" RED (`status: "done"`) → GREEN. Commit `c14dfcf`.
- [x] "a profile with new videos is queued whole: the count includes its known failures (they're retried too)" RED (`(3)`) → GREEN (`(5)`); README/spec wording. Commit `d186c82`.
- [x] "re-recording an item without a new file (e.g. re-running the manifest import) keeps its mark" + "a file gallery-dl actually downloaded is recorded as a fresh file…" RED → GREEN. Commit `7c9e391`.
- [x] "an upgrade that fails for a real reason (not 'already there') stops with the profile, table and column" RED → GREEN (`PRAGMA table_info`, then `ALTER` only for missing columns). Commit `6129acc`.
- [x] "an unreadable transcripts folder is an error, not 'nothing transcribed' (only a missing one is)" RED → GREEN. Commit `5706686`.
- [x] Exact missing-interpreter assertion, test comments, `getTranscriptionCounts` comment, "a recorded failure survives reopening the manifest". Commit `65f68f9`.

---

## Appendix — decisions and sweep record

**Decisions (answered by the user):** failures live in the **profile DB** (`item.transcribe_failed_at`); with only known failures left, ① is **done with a warning** and only ② is highlighted; "Transcribe all" is **clickable while a profile runs** and queues the profiles with new videos that aren't in line; the folder listing is **cached by mtime and computed only where shown**. On review: a queued profile's known failures are **retried with it and counted**; a result that can't be saved is **shown as an error**. My single-path calls: readline (#2), abort ≠ error (#3), one shared summary (#6), the i18n parity test.

**Precedent:** copied #1's `downloadAll` (per-profile try/catch, one toast), #2's column migration (now with a test), #3's "don't compute what the screen doesn't show", #15's `summary()` (promoted to one helper), and gallery-dl's readline. Not copied: #15's in-memory `leftover` gate (replaced by the persisted mark).

**Inventory:** code as in *Files*; tests added where none existed (summary helper, migration, PT/EN parity); docs README/CLAUDE.md/specs; no generated contracts (hand-written `lib/types.ts`, the SQLite schema, the `manifests/<acc>.json` export — the Python scripts `SELECT` explicit columns, so the new one is safe); no Storybook.

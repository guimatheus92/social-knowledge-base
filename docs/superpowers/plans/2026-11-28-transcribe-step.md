# Transcribe step in the UI — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A per-profile "① Transcribe → ② Generate notes" flow in the app, step 2 locked until step 1 is done, same order in the Bulk row.

**Architecture:** A `TranscribeRunner` singleton spawns the existing `scripts/transcribe_gpu.py` (one at a time — single GPU); its status rides on the accounts summary (polled every 5 s by `useAccounts`). A pure gate function decides when notes unlock; the card renders numbered steps.

**Tech Stack:** Next.js 16 (node runtime), TypeScript, node:sqlite, Vitest (+ jsdom/testing-library), Tailwind 4 / shadcn (Base UI).

**Spec:** `docs/superpowers/specs/2026-11-28-transcribe-step-design.md`

## Global Constraints
- Pending = video items with `status='downloaded'` and no `downloads/<account>/transcripts/<id>.txt` (the script's own skip rule).
- One transcription process at a time across all profiles; others `queued`.
- Spawn via `buildEnv()` and `process.env.PYTHON_BIN || "python"`, cwd = `ROOT`.
- Spawn failure / non-zero exit → status `error` with a message — never a silent `done`.
- Gate: notes enabled iff transcription not `running|queued` AND (`pending === 0` OR last run status `done`).
- Strings in PT and EN (`src/i18n/dictionary.ts`), design tokens per `DESIGN.md`.

## Review Focus
- Python missing / script crash → step 1 shows the error and step 2 stays locked (test in Task 2).
- Two profiles started back-to-back → second shows "queued", starts when first ends (test in Task 2).
- A video that always fails → after a finished run, notes unlock and step 1 shows "N failed" (gate test, Task 3).
- Server restart mid-run → status lost; pending recomputed from disk, step 1 offers "Transcribe (N)" again (covered by Task 1: pending is disk-derived).
- Stop pressed → process killed, status `stopped`, notes still locked while pending > 0 (Task 2 + Task 3).

---

### Task 0: Branch + commit the session's earlier fixes
- [ ] `git switch -c feat/transcribe-step`; commit separately: (a) PATH/env + job error status (`ffmpeg.ts`, `ffmpeg.test.ts`, `jobManager.ts` errors line), (b) posts/reels dedupe (`galleryDl.ts`, `galleryDl.test.ts`, `jobManager.ts` skipReels), (c) docs (README, CLAUDE.md, app/README.md, spec, plan).

### Task 1: Pending transcription count
**Files:** Modify `app/src/server/db/repository.ts` (`getCounts`), `app/src/lib/types.ts` (`Counts`). Test: `app/src/server/db/repository.transcribe.test.ts`.
**Produces:** `pendingTranscriptionIds(account: string): string[]` (repository); `Counts.untranscribedVideos: number`.
- [ ] Test: temp `SKB_ROOT`, account with 3 downloaded videos + 1 read video, write `transcripts/a.txt` → `pendingTranscriptionIds` = the 2 others; `getCounts().untranscribedVideos === 2`.
- [ ] Run → FAIL. Implement (one `readdirSync` of the transcripts dir into a Set; missing dir = empty). Run → PASS. Commit.

### Task 2: TranscribeRunner + API
**Files:** Create `app/src/server/engine/transcribe.ts`, `app/src/app/api/accounts/[account]/transcribe/route.ts`; modify `app/src/app/api/accounts/route.ts` (add `transcribe: transcribeRunner.get(name)`), `app/src/lib/types.ts`, `app/src/lib/api.ts`. Test: `app/src/server/engine/transcribe.test.ts`.
**Produces:**
- `interface TranscribeJobStatus { account; status: "idle"|"queued"|"running"|"done"|"stopped"|"error"; total: number; done: number; errors: number; startedAt: number|null; message: string|null }`
- `class TranscribeRunner { constructor(cmd?: (account) => { bin: string; args: string[] }); start(a); stop(a); get(a): TranscribeJobStatus|null }`, singleton `transcribeRunner` on globalThis.
- `AccountSummary.transcribe: TranscribeJobStatus | null`; `api.startTranscribe/stopTranscribe(account)`.
- Progress: `total` = pending at start; `done` = `total − pendingNow` (clamped ≥0) computed in `get()`; `errors` = stderr lines matching `/^\s*ERROR /`.
- [ ] Tests (cmd injected = `process.execPath` + `-e` script): exits 0 with one `ERROR x` on stderr → `done`, errors 1; exits 2 → `error` + message; bad binary → `error`; start A (slow) then B → B `queued`, then `running`/`done` after A; `stop(A)` → `stopped`.
- [ ] Run → FAIL; implement; run → PASS; tsc clean. Commit.

### Task 3: Notes gate
**Files:** Create `app/src/lib/transcribeGate.ts` + `.test.ts`.
**Produces:** `notesLocked(pending: number, t: TranscribeJobStatus | null): boolean`.
- [ ] Tests: (0,null)→false; (5,null)→true; (5,running)→true; (0,queued)→true; (5,done)→false; (5,stopped)→true; (5,error)→true.
- [ ] FAIL → implement → PASS. Commit.

### Task 4: Card UI — numbered steps
**Files:** Create `app/src/components/account/TranscribeControl.tsx`; modify `AccountCard.tsx` (Notes row → "After downloading" section with ① TranscribeControl, connector, ② NotesControl), `NotesControl.tsx` (`locked?: boolean` → button disabled, tooltip "Transcribe first (step 1)"), `dictionary.ts` (PT+EN: `steps.title`, `transcribe.*`, `notes.lockedTip`). Test: `app/src/components/account/TranscribeControl.test.tsx`.
- [ ] Test (jsdom): pending 255 idle → button "Transcrever (255)"; running 40/255 → shows "40/255" + Stop; pending 0 → "Transcrito ✓"; done with errors 2 → "2 falharam".
- [ ] FAIL → implement → PASS. Commit.

### Task 5: Bulk row
**Files:** Modify `NetworkBulkBar.tsx` + dictionary.
- [ ] "① Transcrever todos (N)" (loops `api.startTranscribe` over accounts with pending > 0) before "② Gerar todas as notas", which is disabled with the same tooltip when `accounts.some(a => notesLocked(a.counts.untranscribedVideos, a.transcribe))`. tsc + tests green. Commit.

### Task 6: Docs + verification + PR
- [ ] README "Using the app" table: step 2 = **① Transcrever** button (terminal stays as an alternative); CLAUDE.md App section mentions the runner.
- [ ] `npm run test`, `npx tsc --noEmit`, `npm run lint`; live: card shows steps, start transcription on a real profile, progress advances, notes locked meanwhile.
- [ ] Whole-branch review (fresh reviewer), fix, push, `gh pr create`.

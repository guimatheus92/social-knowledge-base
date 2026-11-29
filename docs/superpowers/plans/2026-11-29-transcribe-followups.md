# Transcription follow-ups (the 6 deferred minors from PR #15) — Plan

## Context
PR #15 (① Transcribe → ② Generate notes) merged as `f01ba46`. Its final review deferred 6 minor issues; the
user wants all of them in ONE new PR, **no version bump** (package.json stays 0.3.0). Product view:
1. the screen re-reads the whole transcripts folder every 5 s (19k files on milhasaovivo) — wasted work;
2. an "ERROR" line split across two output chunks isn't counted;
3. pressing Stop on a download records one "error" per tab;
4. "Transcribe all" stops at the first profile that fails to start, and is locked while any profile transcribes;
5. failures are forgotten on restart → a corrupt video re-locks ② after every restart;
6. create/edit profile responses lack the transcription status.

## Sweep
### 1. Precedent (`gh api` on remote `main`: `f01ba46` #15, deps #8–#12, #14, #7…; PRs on same files: #1 #2 #3 #15)
| Source | Copy | Don't copy (why) |
|---|---|---|
| #1 `downloadAll` (NetworkBulkBar) | per-profile try/catch + one toast listing failures | — |
| #2 idempotent column migration (`sqlite.ts` ALTER loop) | same pattern, extended to the `item` table | #2 had no migration test → add one |
| #3 "cheap even for thousands" (`listItemIds`) | don't compute what the screen doesn't show | — |
| #15 `[account]/route.ts` `summary()` | promote to one shared helper for list/POST/GET/PATCH | in-memory `leftover` gate (→ persisted) |
| `galleryDl.ts` stdout `createInterface` | same readline for transcribe stderr | — |
Light-theme worktree `feat/app-light-theme`: 0 commits ahead of base → no conflict risk.

### 2. Reading Log
| Doc | Fact from the start | Fact from the end |
|---|---|---|
| `app/AGENTS.md` (required for app files) | "This is NOT the Next.js you know" — read `node_modules/next/dist/docs` first | block re-added by `next dev` (`generate-agent-files.js`) |
| Next `01-getting-started/15-route-handlers.md` | Route Handlers use Web `Request`/`Response` | `RouteContext<'/users/[id]'>` types `ctx`; types from dev/build/typegen |
| Next `03-file-conventions/route.md` | `export async function GET(){ return Response.json(…) }` | v15: `context.params` is a Promise; GET dynamic by default |
| `.claude/skills/validate-recipe` (used by /validate) | Next 16 in `app/`; Python = ruff only | gotchas: :3000 is the user's app (e2e would test it), worktree remove needs `\\?\`, headless en-US; "82 tests, verified e90b668" (stale) |
| `.claude/skills/impeccable` SKILL.md | setup = context.mjs + register reference | `hooks` manages the design detector |
| impeccable `reference/product.md` | "When design SERVES the product" | "Consistency over surprise" |
| `scripts/CLAUDE.md` | each script = one resumable step | transcription resumes via existing sidecar; reads `status='downloaded'` |
| `CLAUDE.md` (root) | "Read before acting" | `.mcp.json` applies on restart; SQLite manifest = source of truth |
| `DESIGN.md` / `PRODUCT.md` | media is the hero / register = product | status never color-only; numbers in mono |

### 3. Inventory
| Area | What changes |
|---|---|
| Code | `server/engine/{transcribe,galleryDl}.ts`, `server/db/{repository,sqlite,schema}.ts`, `lib/{types,transcribeGate}.ts`, `components/account/{NetworkBulkBar,ProcessingSteps,TranscribeControl}.tsx`, `app/api/accounts/route.ts`, `app/api/accounts/[account]/route.ts`, new `server/accountSummary.ts` |
| Tests/specs | touched engine/component files all have specs → new cases. **No** route tests, **no** migration test, **no** PT/EN parity test exist → add a summary-helper test, a migration test, a parity test |
| Docs/skills | README §Using the app (L105–110), CLAUDE.md L80, spec 2026-11-28 L38–40 (session-only rule) → new short spec + "superseded by" line; i18n `transcribe.failedTip` PT L320 / EN L644; validate-recipe test count (local, untracked → outside the PR) |
| Generated contracts | none generated. Hand-written: `lib/types.ts`, SQLite schema (new `item` column, idempotent — the user's existing manifests), `manifests/<acc>.json` (new field; Python scripts `SELECT` explicit columns → safe), i18n PT/EN (EN missing silently falls back to PT) |
| Storybook | none — no Storybook in the project |

## Decisions (answered by the user)
| # | Question | Choice |
|---|---|---|
| 5 | where failures are remembered | **profile DB** — `item.transcribe_failed_at`, idempotent migration |
| 5 | ① when only known failures remain | **done with warning**: "✓ All transcribed · ⚠ N failed [Retry]", only ② highlighted |
| 4 | "Transcribe all" while a profile runs | **clickable**: queues only profiles not running/queued |
| 1 | folder re-read cost | **cache by folder mtime + stop computing where not shown** |
Single-path calls (mine): #2 readline; #3 abort ≠ error; #6 shared helper; Bulk queues only profiles with **new**
pending work (known failures are retried per card); add the i18n parity test.

## Design per item
- **#6** `server/accountSummary.ts` → `accountSummary(name): AccountSummary | null` =
  `{...getAccount, counts: {...getCounts, ...getTranscriptionCounts}, job: jobManager.get, transcribe: transcribeRunner.get}`;
  used by `GET/POST /api/accounts` and `GET/PATCH /api/accounts/[account]` (replaces the local `summary()`).
- **#1** `Counts` back to DB-only; new `TranscriptionCounts {untranscribedVideos, transcribeFailedVideos}` via
  `getTranscriptionCounts(account)`; `AccountSummary.counts: Counts & TranscriptionCounts`. Transcripts-folder listing
  cached per account keyed by the folder `mtimeMs` (one `statSync`; `readdirSync` only on change; missing = empty);
  `pendingTranscriptionIds` reuses it. `/api/disk`, `/stats`, deletion, importManifest keep DB-only `getCounts`;
  `exportJson` snapshots both.
- **#2** `transcribe.ts` stderr via `createInterface`; count `/^\s*ERROR /` per full line; keep last lines as tail.
- **#3** `galleryDl.ts` `runTab` `child.on("error")`: if `o.signal.aborted` → no "spawn failed" log, no error count
  (still `tab_done` + resolve).
- **#5** `schema.ts` `item.transcribe_failed_at TEXT`; `sqlite.ts` migration loop → `(table, column)` pairs;
  `repository.markTranscribeResult(account, failedIds, okIds)` (failed → now, ok → NULL). `TranscribeRunner` 3rd
  injectable `onFinished(account, failedIds, okIds)` (default repo fn), called only on `done`. Drop `leftover` from
  `TranscribeJobStatus` (single source = DB). Gate `notesLocked(pending, failed, t, available)`: locked iff
  running/queued, or `available && pending − failed > 0`. UI: `unknown = pending − failed`; ① ✓ when
  `unknown === 0 && !transcribing`; `TranscribeControl`: "✓ All transcribed · ⚠ N failed [Retry]" when
  `unknown === 0 && failed > 0`; else "Transcribe (pending)" + "N failed". i18n `transcribe.retry` + new `failedTip`.
- **#4** like `downloadAll`: per-profile try/catch, toast `bulk.transcribeFailed`, success toast "N queued"; enabled while
  others run; N = Σ new pending of profiles not running/queued; N = 0 while something runs → spinner, disabled.
- **Guards** `i18n/dictionary.test.ts` (EN keys === PT keys); migration test (old `item` table → open → column added, rows intact).

## Execution (worktree from origin/main; commit per step; loop until green)
| # | Step | Done when |
|---|---|---|
| 0 | `git fetch origin`; `git worktree add ../instagram-knowledge-base-followups -b fix/transcribe-followups origin/main`; `cd app && npm ci`; save this plan + short spec under `docs/superpowers/{plans,specs}/2026-11-29-transcribe-followups*.md` | base `npm test` green |
| 1 | #6 summary helper + 4 routes (TDD, temp `SKB_ROOT`) | RED→GREEN |
| 2 | #2 readline (TDD: one ERROR line in two chunks → 1) | RED→GREEN |
| 3 | #3 abort ≠ error (TDD: mocked spawn AbortError + aborted signal → 0 errors) | RED→GREEN |
| 4 | #1 counts split + mtime cache (TDD: 2nd call no readdir; new file → recount) | RED→GREEN |
| 5 | #5a column + migration + `markTranscribeResult` + failed count (TDD + migration test) | RED→GREEN |
| 6 | #5b runner `onFinished` on `done` only; drop `leftover` (TDD) | RED→GREEN |
| 7 | #5c gate + `ProcessingSteps`/`TranscribeControl` + i18n (TDD) | RED→GREEN |
| 8 | #4 Bulk bar (TDD: one start fails → others queued + toast; clickable while one runs) | RED→GREEN |
| 9 | i18n parity test | GREEN |
| 10 | Docs: README §Using the app, CLAUDE.md L80, new spec + "superseded by" in 2026-11-28 spec | no stale copy (grep) |
| 11 | Loop: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `ruff check scripts/` | all green |
| 12 | Runtime (recipe Tier 3): `PORT=3100 SKB_ROOT=<scratch>` synthetic profile (1 real clip + 1 row whose file is missing = always fails) → ① → "✓ · ⚠ 1 failed", ② unlocked → restart → still unlocked; Bulk clickable while running. User's :3000 untouched | screenshots + API JSON |
| 13 | `/validate` (Skill `validate`) full suite incl. e2e via a scratch Playwright config on another port | green verdict |
| 14 | Fresh whole-branch reviewer; one fix pass (each fix RED→GREEN) | Critical/Important = 0 |
| 15 | Push; `gh pr create` (no version bump); wait CI | 3/3 green → notify user |
| 16 | Local only: update validate-recipe test count; offer worktree removal (`Remove-Item -LiteralPath "\\?\…"`) | — |

## Verification
Per-step unit/integration tests; `npm run lint && npm run typecheck && npm test && npm run build`; `ruff check scripts/`;
step-12 runtime check on a scratch root (real manifests never touched); `/validate`; CI on the PR.

/**
 * The one shape every /api/accounts response returns for a profile — list, create,
 * read, edit — so no caller ever sees a profile without its counts, its download
 * job or its transcription status.
 */
import * as repo from "@/server/db/repository";
import { jobManager } from "@/server/engine/jobManager";
import { transcribeRunner } from "@/server/engine/transcribe";
import type { AccountSummary } from "@/lib/types";

export function accountSummary(account: string): AccountSummary | null {
  const a = repo.getAccount(account);
  if (!a) return null;
  return {
    ...a,
    counts: { ...repo.getCounts(account), ...repo.getTranscriptionCounts(account) },
    job: jobManager.get(account),
    transcribe: transcribeRunner.get(account),
  };
}

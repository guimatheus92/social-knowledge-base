"use client";
import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Loader2, Lock, Square } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { StepMarker } from "@/components/account/ProcessingSteps";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { notesLocked } from "@/lib/transcribeGate";
import { useT } from "@/i18n/I18nProvider";
import type { AccountSummary } from "@/lib/types";

/** Network-level bulk actions: download every profile, generate every missing note. */
export function NetworkBulkBar({
  accounts,
  cookiesPath,
}: {
  accounts: AccountSummary[];
  cookiesPath: string;
}) {
  const t = useT();
  const qc = useQueryClient();

  const { data: health } = useQuery({
    queryKey: ["notes-health"],
    queryFn: api.notesHealth,
    staleTime: Infinity,
  });
  const { data: bulk } = useQuery({
    queryKey: ["bulk-notes"],
    queryFn: api.bulkNotesStatus,
    refetchInterval: (q) => (q.state.data?.status === "running" ? 3000 : false),
  });

  // Refresh the cards/counts when a bulk run ends.
  useEffect(() => {
    if (bulk && (bulk.status === "done" || bulk.status === "stopped" || bulk.status === "error")) {
      qc.invalidateQueries({ queryKey: ["accounts"] });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-run when bulk.status changes, not on every bulk field
  }, [bulk?.status, qc]);

  const unnotedVideos = accounts.reduce((n, a) => n + a.counts.unnotedVideos, 0);
  const unnotedAccounts = accounts.filter((a) => a.counts.unnotedVideos > 0).map((a) => a.account);
  const { data: tHealth } = useQuery({
    queryKey: ["transcribe-health"],
    queryFn: api.transcribeHealth,
    staleTime: Infinity,
  });
  const canTranscribe = tHealth?.available ?? true;
  const inLine = (a: AccountSummary) => a.transcribe?.status === "running" || a.transcribe?.status === "queued";
  // Profiles with new videos; a run takes all of a profile's untranscribed videos, so its known
  // failures are retried too and counted. Profiles with only known failures: Retry on their card.
  const newWork = (a: AccountSummary) => a.counts.untranscribedVideos - a.counts.transcribeFailedVideos;
  const toQueue = accounts.filter((a) => !inLine(a) && newWork(a) > 0);
  const toQueueVideos = toQueue.reduce((n, a) => n + a.counts.untranscribedVideos, 0);
  const transcribing = accounts.some(inLine);
  // ② waits for ① on every profile that still has notes to make.
  const notesBlocked = accounts.some(
    (a) =>
      a.counts.unnotedVideos > 0 &&
      notesLocked(a.counts.untranscribedVideos, a.counts.transcribeFailedVideos, a.transcribe, canTranscribe),
  );

  const transcribeAll = useMutation({
    // The runner queues them (one profile on the GPU at a time); like downloadAll, one
    // profile failing to start doesn't stop the rest — it's reported at the end.
    mutationFn: async () => {
      let started = 0;
      const failed: string[] = [];
      for (const a of toQueue) {
        try {
          await api.startTranscribe(a.account);
          started += 1;
        } catch {
          failed.push(a.account);
        }
      }
      return { started, failed };
    },
    onSuccess: ({ started, failed }) => {
      if (started > 0) toast.success(t("bulk.transcribeStarted", { n: started }));
      if (failed.length > 0) {
        toast.error(t("bulk.transcribeFailed", { accounts: failed.map((a) => `@${a}`).join(", ") }));
      }
      qc.invalidateQueries({ queryKey: ["accounts"] });
    },
  });

  const downloadAll = useMutation({
    mutationFn: async () => {
      if (!cookiesPath) throw new Error(t("cardc.cookiesRequired"));
      let started = 0;
      const failed: string[] = [];
      // The job manager serializes by cookies, so these queue and run in turn.
      for (const a of accounts) {
        try {
          await api.startJob({
            account: a.account,
            cookiesPath,
            tabs: a.tabs,
            media: a.mediaTypes,
            parallelism: a.parallelism,
            mode: "full",
          });
          started += 1;
        } catch {
          failed.push(a.account); // don't abort the rest, but surface it below
        }
      }
      return { started, failed };
    },
    onSuccess: ({ started, failed }) => {
      if (started > 0) toast.success(t("bulk.downloadStarted", { n: started }));
      if (failed.length > 0) {
        toast.error(t("bulk.downloadFailed", { accounts: failed.map((a) => `@${a}`).join(", ") }));
      }
      qc.invalidateQueries({ queryKey: ["accounts"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const notesAll = useMutation({
    mutationFn: () => api.startBulkNotes(unnotedAccounts),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["bulk-notes"] }),
    onError: (e) => toast.error((e as Error).message),
  });
  const stopNotes = useMutation({
    mutationFn: () => api.stopBulkNotes(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["bulk-notes"] }),
  });

  const running = bulk?.status === "running";

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card/40 px-3 py-2">
      <span className="mr-1 text-xs font-medium text-muted-foreground">{t("bulk.label")}</span>

      <Button
        variant="outline"
        size="sm"
        onClick={() => downloadAll.mutate()}
        disabled={downloadAll.isPending || !cookiesPath}
      >
        {downloadAll.isPending ? <Loader2 className="animate-spin" /> : <Download />}
        {t("bulk.downloadAll")} ({accounts.length})
      </Button>

      {canTranscribe && (toQueueVideos > 0 || transcribing) && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="outline"
                size="sm"
                onClick={() => transcribeAll.mutate()}
                disabled={transcribeAll.isPending || toQueueVideos === 0}
              >
                {transcribeAll.isPending || toQueueVideos === 0 ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <StepMarker n={1} state="active" className="size-4 text-[10px]" />
                )}
                {t("bulk.transcribeAll")}
                {toQueueVideos > 0 && ` (${toQueueVideos})`}
              </Button>
            }
          />
          <TooltipContent>{t("transcribe.startTip")}</TooltipContent>
        </Tooltip>
      )}

      {health?.available &&
        (running ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin text-coral" />
            <span className="tabular-nums">
              {bulk.done}/{bulk.total}
              {bulk.currentAccount ? ` · @${bulk.currentAccount}` : ""} ({bulk.accountsDone}/
              {bulk.totalAccounts})
            </span>
            <Button variant="outline" size="sm" onClick={() => stopNotes.mutate()}>
              <Square />
              {t("notes.stop")}
            </Button>
          </div>
        ) : unnotedVideos > 0 ? (
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => notesAll.mutate()}
              disabled={notesAll.isPending || notesBlocked}
            >
              {notesAll.isPending ? (
                <Loader2 className="animate-spin" />
              ) : (
                <StepMarker n={2} state={notesBlocked ? "locked" : "active"} className="size-4 text-[10px]" />
              )}
              {t("bulk.notesAll")} ({unnotedVideos})
            </Button>
            {notesBlocked && (
              <Tooltip>
                <TooltipTrigger
                  render={<span className="inline-flex items-center gap-1 text-xs text-muted-foreground" />}
                >
                  <Lock className="size-3.5" />
                  {t("notes.locked")}
                </TooltipTrigger>
                <TooltipContent>{t("notes.lockedTip")}</TooltipContent>
              </Tooltip>
            )}
          </>
        ) : null)}
    </div>
  );
}

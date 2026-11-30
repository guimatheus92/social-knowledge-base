"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, AudioLines, Check, Clock, Loader2, RotateCcw, Square } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ElapsedTimer } from "@/components/account/ElapsedTimer";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { useT } from "@/i18n/I18nProvider";
import type { TranscribeJobStatus } from "@/lib/types";

/** Step ①: GPU transcription of the profile's videos (status rides on the accounts poll). */
export function TranscribeControl({
  account,
  pending,
  failed,
  hasVideos,
  status,
  available,
}: {
  account: string;
  /** Downloaded videos without a transcript. */
  pending: number;
  /** Of those, the ones a finished run already failed on (from the manifest — survives restarts). */
  failed: number;
  hasVideos: boolean;
  status: TranscribeJobStatus | null;
  /** Python + faster-whisper + the script are on this machine (not in the Docker image). */
  available: boolean;
}) {
  const t = useT();
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["accounts"] });
  const start = useMutation({
    mutationFn: () => api.startTranscribe(account),
    onSuccess: refresh,
    onError: (e) => toast.error((e as Error).message),
  });
  const stop = useMutation({ mutationFn: () => api.stopTranscribe(account), onSuccess: refresh });

  if (status?.status === "running") {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin text-coral" />
        <span className="font-mono tabular-nums text-foreground">
          {status.done}/{status.total}
        </span>
        <ElapsedTimer elapsedSeconds={0} startedAt={status.startedAt} running />
        <Button variant="outline" size="sm" onClick={() => stop.mutate()} disabled={stop.isPending}>
          <Square />
          {t("transcribe.stop")}
        </Button>
      </div>
    );
  }

  if (status?.status === "queued") {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Clock className="size-3.5" />
        <span>{t("transcribe.queued")}</span>
        <Button variant="ghost" size="sm" onClick={() => stop.mutate()} disabled={stop.isPending}>
          {t("transcribe.cancel")}
        </Button>
      </div>
    );
  }

  if (!available && pending > 0) {
    return (
      <Tooltip>
        <TooltipTrigger render={<span className="text-xs text-muted-foreground" />}>
          {t("transcribe.unavailable")}
        </TooltipTrigger>
        <TooltipContent className="max-w-sm">{t("transcribe.unavailableTip")}</TooltipContent>
      </Tooltip>
    );
  }

  if (pending === 0) {
    return hasVideos ? (
      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        <Check className="size-3.5 text-emerald-700 dark:text-emerald-400" />
        {t("transcribe.allDone")}
      </span>
    ) : (
      <span className="text-xs text-muted-foreground">{t("transcribe.none")}</span>
    );
  }

  const failedNote = failed > 0 && (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex items-center gap-1 text-xs text-chart-5" />}>
        <AlertTriangle className="size-3.5" />
        {t("transcribe.failed", { n: failed })}
      </TooltipTrigger>
      <TooltipContent className="max-w-sm">{t("transcribe.failedTip")}</TooltipContent>
    </Tooltip>
  );

  // The last run crashed (python/CUDA/script): shown in both branches, so a failed Retry isn't silent.
  const errorNote = status?.status === "error" && (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex items-center gap-1 text-xs text-destructive" />}>
        <AlertTriangle className="size-3.5" />
        {t("transcribe.error")}
      </TooltipTrigger>
      <TooltipContent className="max-w-sm font-mono text-[11px]">{status.message}</TooltipContent>
    </Tooltip>
  );

  // Only known failures left: step ① is done — say so, warn, and keep a quiet Retry.
  if (pending === failed) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <Check className="size-3.5 text-emerald-700 dark:text-emerald-400" />
          {t("transcribe.allDone")}
        </span>
        {failedNote}
        <Button variant="ghost" size="sm" onClick={() => start.mutate()} disabled={start.isPending}>
          {start.isPending ? <Loader2 className="animate-spin" /> : <RotateCcw />}
          {t("transcribe.retry")}
        </Button>
        {errorNote}
      </div>
    );
  }

  // New videos need a transcript: the start button, plus known failures and why the last run ended.
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Tooltip>
        <TooltipTrigger
          render={
            <Button variant="outline" size="sm" onClick={() => start.mutate()} disabled={start.isPending}>
              {start.isPending ? <Loader2 className="animate-spin" /> : <AudioLines />}
              {t("transcribe.start")} ({pending})
            </Button>
          }
        />
        <TooltipContent>{t("transcribe.startTip")}</TooltipContent>
      </Tooltip>
      {failedNote}
      {errorNote}
    </div>
  );
}

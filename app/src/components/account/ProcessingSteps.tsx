"use client";
import { useId, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";

import { NotesControl } from "@/components/account/NotesControl";
import { TranscribeControl } from "@/components/account/TranscribeControl";
import { api } from "@/lib/api";
import { notesLocked } from "@/lib/transcribeGate";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/I18nProvider";
import type { AccountSummary } from "@/lib/types";

export type StepState = "active" | "done" | "locked" | "idle";

/** "After downloading: ① Transcribe → ② Generate notes" — the order is the UI. */
export function ProcessingSteps({ summary }: { summary: AccountSummary }) {
  const t = useT();
  const headingId = useId();
  const c = summary.counts;
  const tr = summary.transcribe;
  const hasVideos = c.unnotedVideos + c.notedVideos > 0;
  const pending = c.untranscribedVideos;
  const failed = c.transcribeFailedVideos;
  const { data: health } = useQuery({
    queryKey: ["transcribe-health"],
    queryFn: api.transcribeHealth,
    staleTime: Infinity,
  });
  const available = health?.available ?? true; // until known, keep ② waiting (the safe side)
  const locked = notesLocked(pending, failed, tr, available);
  const transcribing = tr?.status === "running" || tr?.status === "queued";

  // ① is done once every video has a transcript or a recorded failure (the warning stays on ①).
  const step1: StepState =
    !hasVideos || (!available && pending > 0) ? "idle" : pending - failed === 0 && !transcribing ? "done" : "active";
  const step2: StepState =
    c.unnotedVideos === 0 ? (c.notedVideos > 0 ? "done" : "idle") : locked ? "locked" : "active";

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2.5 border-t border-border pt-3">
      <h3 id={headingId} className="text-sm font-medium text-muted-foreground">
        {t("steps.title")}
      </h3>
      <ol className="relative flex flex-col gap-3">
        {/* Connector between the two markers (sits behind them). */}
        <span aria-hidden className="absolute top-3 bottom-3 left-3 w-px bg-border" />
        <Step n={1} state={step1} label={t("steps.transcribe")}>
          <TranscribeControl
            account={summary.account}
            pending={pending}
            failed={failed}
            hasVideos={hasVideos}
            status={tr}
            available={available}
          />
        </Step>
        <Step n={2} state={step2} label={t("steps.notes")}>
          <NotesControl
            account={summary.account}
            unnoted={c.unnotedVideos}
            noted={c.notedVideos}
            noteLanguage={summary.noteLanguage}
            locked={locked}
          />
        </Step>
      </ol>
    </section>
  );
}

function Step({ n, state, label, children }: { n: number; state: StepState; label: string; children: ReactNode }) {
  const quiet = state === "locked" || state === "idle";
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <StepMarker n={n} state={state} />
      <span className={cn("w-32 shrink-0 text-sm", quiet ? "text-muted-foreground" : "text-foreground")}>
        {label}
      </span>
      {children}
    </li>
  );
}

/** Numbered marker: coral = the next thing to do, ✓ = done, muted = locked / nothing to do. */
export function StepMarker({ n, state, className }: { n: number; state: StepState; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative z-10 flex size-6 shrink-0 items-center justify-center rounded-full border bg-card font-mono text-xs tabular-nums transition-colors duration-200",
        state === "done" && "border-emerald-600/40 text-emerald-700 dark:border-emerald-400/40 dark:text-emerald-400",
        state === "active" && "border-coral/70 text-coral",
        (state === "locked" || state === "idle") && "border-border text-muted-foreground",
        className,
      )}
    >
      {state === "done" ? <Check className="size-3.5" /> : n}
    </span>
  );
}

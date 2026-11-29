// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider } from "@/i18n/I18nProvider";
import { TranscribeControl } from "@/components/account/TranscribeControl";
import type { TranscribeJobStatus } from "@/lib/types";

const job = (over: Partial<TranscribeJobStatus>): TranscribeJobStatus => ({
  account: "acme",
  status: "running",
  total: 255,
  done: 0,
  errors: 0,
  startedAt: Date.now(),
  message: null,
  ...over,
});

function renderControl(
  pending: number,
  status: TranscribeJobStatus | null,
  { failed = 0, hasVideos = true, available = true } = {},
) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider>
        <TranscribeControl
          account="acme"
          pending={pending}
          failed={failed}
          hasVideos={hasVideos}
          status={status}
          available={available}
        />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

describe("TranscribeControl (step ①)", () => {
  it("idle with pending videos → a Transcribe button with the count", () => {
    renderControl(255, null);
    expect(screen.getByRole("button", { name: /(transcribe|transcrever) \(255\)/i })).toBeTruthy();
  });

  it("running → live progress and a Stop button, no start button", () => {
    renderControl(215, job({ done: 40 }));
    expect(screen.getByText("40/255")).toBeTruthy();
    expect(screen.getByRole("button", { name: /stop|parar/i })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /(transcribe|transcrever) \(/i })).toBeNull();
  });

  it("queued → says it is waiting for the GPU, with a cancel", () => {
    renderControl(255, job({ status: "queued" }));
    expect(screen.getByText(/queued|na fila/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /cancel|cancelar/i })).toBeTruthy();
  });

  it("nothing pending → all transcribed", () => {
    renderControl(0, job({ status: "done", done: 255 }));
    expect(screen.getByText(/all transcribed|tudo transcrito/i)).toBeTruthy();
  });

  it("only known failures left → done with a warning and a Retry, not a big Transcribe button", () => {
    renderControl(2, job({ status: "done", done: 253 }), { failed: 2 });
    expect(screen.getByText(/all transcribed|tudo transcrito/i)).toBeTruthy();
    expect(screen.getByText(/2 (failed|falharam)/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /retry|tentar de novo/i })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /(transcribe|transcrever) \(/i })).toBeNull();
  });

  it("known failures survive a restart (no run in memory) — read from the manifest", () => {
    renderControl(2, null, { failed: 2 });
    expect(screen.getByText(/2 (failed|falharam)/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /retry|tentar de novo/i })).toBeTruthy();
  });

  it("new videos on top of known failures → Transcribe (all) plus the failure count", () => {
    renderControl(5, null, { failed: 2 });
    expect(screen.getByRole("button", { name: /(transcribe|transcrever) \(5\)/i })).toBeTruthy();
    expect(screen.getByText(/2 (failed|falharam)/i)).toBeTruthy();
  });

  it("a failed run (e.g. python missing) → says it failed, button stays to retry", () => {
    renderControl(255, job({ status: "error", message: "spawn python ENOENT" }));
    expect(screen.getByText(/^(failed|falhou)$/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /(transcribe|transcrever) \(255\)/i })).toBeTruthy();
  });

  it("a Retry that crashes says so — not just the old failure count", () => {
    renderControl(2, job({ status: "error", message: "exit 1: CUDA error" }), { failed: 2 });
    expect(screen.getByText(/^(failed|falhou)$/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /retry|tentar de novo/i })).toBeTruthy();
  });

  it("transcription not possible here (no faster-whisper / Docker) → says so, no start button", () => {
    renderControl(255, null, { available: false });
    expect(screen.getByText(/transcription not set up|transcrição não configurada/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /(transcribe|transcrever) \(/i })).toBeNull();
  });

  it("a profile without videos → nothing to transcribe", () => {
    renderControl(0, null, { hasVideos: false });
    expect(screen.getByText(/no videos to transcribe|nenhum vídeo para transcrever/i)).toBeTruthy();
  });
});

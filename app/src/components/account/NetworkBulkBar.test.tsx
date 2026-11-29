// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider } from "@/i18n/I18nProvider";
import { NetworkBulkBar } from "@/components/account/NetworkBulkBar";
import type { AccountSummary } from "@/lib/types";

vi.mock("@/lib/api", () => ({
  api: {
    notesHealth: async () => ({ available: true }),
    transcribeHealth: async () => ({ available: true }),
    bulkNotesStatus: async () => ({ status: "idle", accounts: [], done: 0, total: 0 }),
  },
}));

const acc = (account: string, unnoted: number, untranscribed: number) =>
  ({
    account,
    counts: { unnotedVideos: unnoted, notedVideos: 0, untranscribedVideos: untranscribed, transcribeFailedVideos: 0 },
    transcribe: null,
  }) as unknown as AccountSummary;

function renderBar(accounts: AccountSummary[]) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider>
        <NetworkBulkBar accounts={accounts} cookiesPath="c.txt" />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

describe("NetworkBulkBar order", () => {
  it("offers ① Transcribe all first, and ② Generate all notes waits while any profile has untranscribed videos", async () => {
    renderBar([acc("milhas", 9593, 0), acc("voe", 255, 255)]);
    expect(screen.getByRole("button", { name: /(transcribe all|transcrever todos) \(255\)/i })).toBeTruthy();
    const notes = await screen.findByRole("button", { name: /generate all notes|gerar todas as notas/i });
    expect(notes).toHaveProperty("disabled", true);
    expect(screen.getByText(/unlocks after step 1|libera após a etapa 1/i)).toBeTruthy();
  });

  it("everything transcribed → no transcribe button and notes are enabled", async () => {
    renderBar([acc("milhas", 9593, 0)]);
    expect(screen.queryByRole("button", { name: /transcribe all|transcrever todos/i })).toBeNull();
    const notes = await screen.findByRole("button", { name: /generate all notes|gerar todas as notas/i });
    expect(notes).toHaveProperty("disabled", false);
  });
});

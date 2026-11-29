// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider } from "@/i18n/I18nProvider";
import { ProcessingSteps } from "@/components/account/ProcessingSteps";
import type { AccountSummary } from "@/lib/types";

vi.mock("@/lib/api", () => ({
  api: {
    notesHealth: async () => ({ available: true }),
    transcribeHealth: async () => ({ available: true }),
    getConfig: async () => ({ noteLanguage: "en" }),
    notesStatus: async () => ({ status: "idle", total: 0, done: 0, errors: 0 }),
  },
}));

function summary(counts: Partial<AccountSummary["counts"]>): AccountSummary {
  return {
    account: "acme",
    counts: { unnotedVideos: 255, notedVideos: 0, untranscribedVideos: 255, transcribeFailedVideos: 0, ...counts },
    transcribe: null,
    noteLanguage: null,
  } as unknown as AccountSummary;
}

function renderSteps(s: AccountSummary) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider>
        <ProcessingSteps summary={s} />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

describe("ProcessingSteps", () => {
  it("is an ordered list: ① transcribe before ② notes, and ② is locked while ① has work", async () => {
    renderSteps(summary({}));
    const [first, second] = screen.getAllByRole("listitem");
    expect(within(first).getByText(/^(transcribe|transcrever)$/i)).toBeTruthy();
    expect(within(second).getByText(/^(generate notes|gerar notas)$/i)).toBeTruthy();
    expect(await within(second).findByText(/unlocks after step 1|libera após a etapa 1/i)).toBeTruthy();
  });

  it("once everything is transcribed, ① shows done and ② unlocks", async () => {
    renderSteps(summary({ untranscribedVideos: 0 }));
    const [first, second] = screen.getAllByRole("listitem");
    expect(within(first).queryByText("1")).toBeNull(); // the number becomes a check
    expect(within(first).getByText(/all transcribed|tudo transcrito/i)).toBeTruthy();
    const btn = await within(second).findByRole("button", { name: /generate missing notes|gerar notas faltantes/i });
    expect(btn).toHaveProperty("disabled", false);
  });

  it("only known failures left (e.g. right after a restart) → ① done with the warning, ② unlocked", async () => {
    renderSteps(summary({ untranscribedVideos: 2, transcribeFailedVideos: 2 }));
    const [first, second] = screen.getAllByRole("listitem");
    expect(within(first).queryByText("1")).toBeNull(); // done marker, not the active number
    expect(within(first).getByText(/2 (failed|falharam)/i)).toBeTruthy();
    const btn = await within(second).findByRole("button", { name: /generate missing notes|gerar notas faltantes/i });
    expect(btn).toHaveProperty("disabled", false);
  });
});

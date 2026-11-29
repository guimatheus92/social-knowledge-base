// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider } from "@/i18n/I18nProvider";
import { NotesControl } from "@/components/account/NotesControl";

vi.mock("@/lib/api", () => ({
  api: {
    notesHealth: async () => ({ available: true }),
    getConfig: async () => ({ noteLanguage: "en" }),
    notesStatus: async () => ({ status: "idle", total: 0, done: 0, errors: 0 }),
  },
}));

function renderNotes(locked: boolean) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider>
        <NotesControl account="acme" unnoted={255} noted={0} noteLanguage={null} locked={locked} />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

describe("NotesControl (step ②)", () => {
  it("locked → the generate button is disabled and says why, without hovering", async () => {
    renderNotes(true);
    const btn = await screen.findByRole("button", { name: /generate missing notes|gerar notas faltantes/i });
    expect(btn).toHaveProperty("disabled", true);
    expect(screen.getByText(/unlocks after step 1|libera após a etapa 1/i)).toBeTruthy();
  });

  it("unlocked → the generate button is enabled", async () => {
    renderNotes(false);
    const btn = await screen.findByRole("button", { name: /generate missing notes|gerar notas faltantes/i });
    expect(btn).toHaveProperty("disabled", false);
    expect(screen.queryByText(/unlocks after step 1|libera após a etapa 1/i)).toBeNull();
  });
});

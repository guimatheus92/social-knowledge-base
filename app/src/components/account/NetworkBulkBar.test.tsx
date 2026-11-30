// @vitest-environment jsdom
import { beforeEach, describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider } from "@/i18n/I18nProvider";
import { NetworkBulkBar } from "@/components/account/NetworkBulkBar";
import type { AccountSummary, TranscribeJobStatus } from "@/lib/types";

const { startTranscribe, toastError, toastSuccess } = vi.hoisted(() => ({
  startTranscribe: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  api: {
    notesHealth: async () => ({ available: true }),
    transcribeHealth: async () => ({ available: true }),
    bulkNotesStatus: async () => ({ status: "idle", accounts: [], done: 0, total: 0 }),
    startTranscribe,
  },
}));
vi.mock("sonner", () => ({ toast: { error: toastError, success: toastSuccess } }));

const running: TranscribeJobStatus = {
  account: "x",
  status: "running",
  total: 5,
  done: 1,
  errors: 0,
  startedAt: 1,
  message: null,
};

const acc = (
  account: string,
  unnoted: number,
  untranscribed: number,
  { failed = 0, transcribe = null as TranscribeJobStatus | null } = {},
) =>
  ({
    account,
    counts: {
      unnotedVideos: unnoted,
      notedVideos: 0,
      untranscribedVideos: untranscribed,
      transcribeFailedVideos: failed,
    },
    transcribe,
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

const transcribeAllBtn = () => screen.queryByRole("button", { name: /transcribe all|transcrever todos/i });

beforeEach(() => {
  startTranscribe.mockReset().mockResolvedValue({});
  toastError.mockReset();
  toastSuccess.mockReset();
});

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
    expect(transcribeAllBtn()).toBeNull();
    const notes = await screen.findByRole("button", { name: /generate all notes|gerar todas as notas/i });
    expect(notes).toHaveProperty("disabled", false);
  });
});

describe("Transcribe all", () => {
  it("one profile failing to start doesn't stop the others, and the failure is reported", async () => {
    startTranscribe.mockImplementation(async (a: string) => {
      if (a === "bad") throw new Error("boom");
      return {};
    });
    renderBar([acc("bad", 10, 5), acc("good", 10, 3)]);
    await userEvent.click(transcribeAllBtn()!);
    await vi.waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(startTranscribe.mock.calls.map((c) => c[0])).toEqual(["bad", "good"]);
    expect(String(toastError.mock.calls[0][0])).toMatch(/@bad/);
  });

  it("stays clickable while a profile transcribes and queues only the profiles not already in line", async () => {
    renderBar([acc("busy", 10, 5, { transcribe: running }), acc("new", 10, 3)]);
    const btn = screen.getByRole("button", { name: /(transcribe all|transcrever todos) \(3\)/i });
    expect(btn).toHaveProperty("disabled", false);
    await userEvent.click(btn);
    await vi.waitFor(() => expect(startTranscribe).toHaveBeenCalledTimes(1));
    expect(startTranscribe).toHaveBeenCalledWith("new");
  });

  it("a profile with new videos is queued whole: the count includes its known failures (they're retried too)", () => {
    renderBar([acc("mixed", 10, 5, { failed: 2 })]);
    expect(screen.getByRole("button", { name: /(transcribe all|transcrever todos) \(5\)/i })).toBeTruthy();
  });

  it("only known failures left → no bulk transcribe (Retry lives on the card)", () => {
    renderBar([acc("x", 2, 2, { failed: 2 })]);
    expect(transcribeAllBtn()).toBeNull();
  });

  it("nothing new to queue while one runs → shown busy and disabled", () => {
    renderBar([acc("busy", 10, 5, { transcribe: running })]);
    expect(transcribeAllBtn()).toHaveProperty("disabled", true);
  });
});

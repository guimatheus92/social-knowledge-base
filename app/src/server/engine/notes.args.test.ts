import { afterEach, describe, expect, it } from "vitest";
import { noteArgs, notesConcurrency } from "@/server/engine/notes";

const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

afterEach(() => {
  delete process.env.NOTES_MODEL;
  delete process.env.NOTES_CONCURRENCY;
});

describe("noteArgs (headless note session)", () => {
  it("uses Sonnet by default — notes don't need Opus", () => {
    expect(after(noteArgs(), "--model")).toBe("sonnet");
  });

  it("NOTES_MODEL overrides the model", () => {
    process.env.NOTES_MODEL = "opus";
    expect(after(noteArgs(), "--model")).toBe("opus");
  });

  it("loads ONLY the project's MCP and settings (user plugins/hooks/MCPs cost ~30% more context per turn)", () => {
    const a = noteArgs();
    expect(a).toContain("--strict-mcp-config");
    expect(after(a, "--mcp-config")).toBe(".mcp.json");
    expect(after(a, "--setting-sources")).toBe("project,local");
  });

  it("stays non-interactive with only the note tools pre-approved", () => {
    const a = noteArgs();
    expect(a[0]).toBe("-p");
    expect(after(a, "--permission-mode")).toBe("acceptEdits");
    expect(after(a, "--allowedTools")).toContain("mcp__video-analyzer__analyze_video");
  });
});

describe("notesConcurrency", () => {
  it("defaults to 3 parallel notes", () => expect(notesConcurrency()).toBe(3));
  it("NOTES_CONCURRENCY sets it", () => {
    process.env.NOTES_CONCURRENCY = "6";
    expect(notesConcurrency()).toBe(6);
  });
  it("never below 1 (bad values fall back to the default)", () => {
    process.env.NOTES_CONCURRENCY = "0";
    expect(notesConcurrency()).toBe(1);
    process.env.NOTES_CONCURRENCY = "abc";
    expect(notesConcurrency()).toBe(3);
  });
});

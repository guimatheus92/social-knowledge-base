import { afterAll, describe, expect, it, vi } from "vitest";

// Throwaway repo root BEFORE paths/sqlite are imported.
const ROOT = vi.hoisted(() => {
  const base = (process.env.TEMP || process.env.TMP || process.env.TMPDIR || "/tmp").replace(/\\/g, "/");
  const dir = `${base}/skb-migrate-${process.pid}`;
  process.env.SKB_ROOT = dir;
  return dir;
});

import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { closeAll, openDb } from "@/server/db/sqlite";

afterAll(() => closeAll());

describe("manifest migration", () => {
  it("a manifest created before transcribe_failed_at gains the column on open, rows intact", () => {
    mkdirSync(`${ROOT}/manifests`, { recursive: true });
    // The item table exactly as it was before this column existed (PR #15 schema).
    const old = new DatabaseSync(`${ROOT}/manifests/old.db`);
    old.exec(`CREATE TABLE item (
      post_id TEXT PRIMARY KEY, media_type TEXT NOT NULL, origin TEXT NOT NULL, rel_path TEXT,
      file_size INTEGER, duration_s REAL, width INTEGER, height INTEGER, caption TEXT, posted_at TEXT,
      thumb_path TEXT, status TEXT NOT NULL DEFAULT 'pending', retries INTEGER NOT NULL DEFAULT 0,
      downloaded_at TEXT, read_at TEXT, note_path TEXT, error TEXT, download_ms INTEGER)`);
    old.exec("INSERT INTO item(post_id, media_type, origin, status) VALUES ('p1', 'video', 'reel', 'downloaded')");
    old.close();

    const db = openDb("old");
    const cols = (db.prepare("PRAGMA table_info(item)").all() as { name: string }[]).map((c) => c.name);
    expect(cols).toContain("transcribe_failed_at");
    expect(db.prepare("SELECT post_id, status FROM item").all()).toEqual([{ post_id: "p1", status: "downloaded" }]);
  });
});

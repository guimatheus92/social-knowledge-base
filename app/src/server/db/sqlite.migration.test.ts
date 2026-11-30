import { afterAll, describe, expect, it, vi } from "vitest";

// Throwaway repo root BEFORE paths/sqlite are imported.
const ROOT = vi.hoisted(() => {
  const base = (process.env.TEMP || process.env.TMP || process.env.TMPDIR || "/tmp").replace(/\\/g, "/");
  const dir = `${base}/skb-migrate-${process.pid}`;
  process.env.SKB_ROOT = dir;
  return dir;
});

// Real node:sqlite, except an ALTER can be made to fail like a broken disk would.
const failAlter = vi.hoisted(() => ({ on: false }));
vi.mock("node:sqlite", async (importOriginal) => {
  const m = await importOriginal<typeof import("node:sqlite")>();
  class DatabaseSync extends m.DatabaseSync {
    exec(sql: string) {
      if (failAlter.on && sql.startsWith("ALTER TABLE item")) throw new Error("disk I/O error");
      return super.exec(sql);
    }
  }
  return { ...m, DatabaseSync };
});

import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { closeAll, openDb } from "@/server/db/sqlite";

afterAll(() => closeAll());

function oldManifest(name: string) {
  mkdirSync(`${ROOT}/manifests`, { recursive: true });
  // The item table exactly as it was before this column existed (PR #15 schema).
  const old = new DatabaseSync(`${ROOT}/manifests/${name}.db`);
  old.exec(`CREATE TABLE item (
      post_id TEXT PRIMARY KEY, media_type TEXT NOT NULL, origin TEXT NOT NULL, rel_path TEXT,
      file_size INTEGER, duration_s REAL, width INTEGER, height INTEGER, caption TEXT, posted_at TEXT,
      thumb_path TEXT, status TEXT NOT NULL DEFAULT 'pending', retries INTEGER NOT NULL DEFAULT 0,
      downloaded_at TEXT, read_at TEXT, note_path TEXT, error TEXT, download_ms INTEGER)`);
  old.close();
}

describe("manifest migration", () => {
  it("an upgrade that fails for a real reason (not 'already there') stops with the profile, table and column", () => {
    oldManifest("broken");
    failAlter.on = true;
    try {
      expect(() => openDb("broken")).toThrow(/broken.*item\.transcribe_failed_at.*disk I\/O error/);
    } finally {
      failAlter.on = false;
    }
    // Not cached half-upgraded: the next open retries and succeeds.
    const cols = (openDb("broken").prepare("PRAGMA table_info(item)").all() as { name: string }[]).map((c) => c.name);
    expect(cols).toContain("transcribe_failed_at");
  });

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

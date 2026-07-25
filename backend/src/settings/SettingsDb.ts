import Database from "better-sqlite3";
import { existsSync, mkdirSync, readFileSync } from "fs";
import { join } from "path";

export interface SettingsRow {
  key: string;
  value_json: string;
  updated_at: number;
  updated_by: string;
}

export interface SettingsChangeLogRow {
  id: number;
  setting_key: string;
  path: string;
  old_value_json: string | null;
  new_value_json: string;
  actor: string;
  source: string;
  created_at: number;
}

export class SettingsDb {
  private db: Database.Database;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    const dbPath = join(dataDir, "settings.db");
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY NOT NULL,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        updated_by TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS settings_changelog (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        setting_key TEXT NOT NULL,
        path TEXT NOT NULL,
        old_value_json TEXT,
        new_value_json TEXT NOT NULL,
        actor TEXT NOT NULL,
        source TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_settings_changelog_created ON settings_changelog(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_settings_changelog_key ON settings_changelog(setting_key);
    `);
  }

  countSettings(): number {
    const row = this.db.prepare("SELECT COUNT(*) AS c FROM settings").get() as { c: number };
    return row.c;
  }

  get(key: string): unknown | undefined {
    const row = this.db.prepare("SELECT value_json FROM settings WHERE key = ?").get(key) as
      | { value_json: string }
      | undefined;
    if (!row) return undefined;
    return JSON.parse(row.value_json) as unknown;
  }

  listKeys(): string[] {
    const rows = this.db.prepare("SELECT key FROM settings ORDER BY key").all() as { key: string }[];
    return rows.map((r) => r.key);
  }

  upsert(key: string, value: unknown, actor: string): void {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO settings (key, value_json, updated_at, updated_by)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = excluded.updated_at,
           updated_by = excluded.updated_by`
      )
      .run(key, JSON.stringify(value), now, actor);
  }

  appendChangelog(entry: Omit<SettingsChangeLogRow, "id">): void {
    this.db
      .prepare(
        `INSERT INTO settings_changelog
         (setting_key, path, old_value_json, new_value_json, actor, source, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.setting_key,
        entry.path,
        entry.old_value_json,
        entry.new_value_json,
        entry.actor,
        entry.source,
        entry.created_at
      );
  }

  listChangelog(limit = 100, offset = 0): SettingsChangeLogRow[] {
    return this.db
      .prepare(
        `SELECT id, setting_key, path, old_value_json, new_value_json, actor, source, created_at
         FROM settings_changelog ORDER BY id DESC LIMIT ? OFFSET ?`
      )
      .all(limit, offset) as SettingsChangeLogRow[];
  }

  countChangelog(): number {
    const row = this.db.prepare("SELECT COUNT(*) AS c FROM settings_changelog").get() as { c: number };
    return row.c;
  }
}

export function readLegacyAdminStoreSettings(dataDir: string): unknown | undefined {
  const legacyPath = join(dataDir, "admin-store.json");
  if (!existsSync(legacyPath)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(legacyPath, "utf8")) as { settings?: unknown };
    return parsed.settings;
  } catch {
    return undefined;
  }
}

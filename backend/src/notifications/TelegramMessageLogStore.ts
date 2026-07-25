import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../data");
const STORE_FILE = join(DATA_DIR, "telegram-message-log.json");
const MAX_ENTRIES = 20_000;

export type TelegramMessageDeliveryStatus = "sent" | "failed";
export type TelegramMessageSource =
  | "broadcast"
  | "jackpot"
  | "system"
  | "bot"
  | "support"
  | "event";

export type TelegramMessageTrigger = "manual" | "scheduled" | "event" | "bot";

export interface TelegramMessageLogEntry {
  id: string;
  sentAt: number;
  playerId: string;
  recipientName: string;
  recipientChatId: string;
  contentPreview: string;
  status: TelegramMessageDeliveryStatus;
  source: TelegramMessageSource;
  sourceId?: string;
  sourceTitle?: string;
  templateId?: string;
  trigger?: TelegramMessageTrigger;
  errorMessage?: string;
}

interface PersistedLog {
  entries: TelegramMessageLogEntry[];
}

function load(): PersistedLog {
  mkdirSync(DATA_DIR, { recursive: true });
  if (!existsSync(STORE_FILE)) return { entries: [] };
  try {
    const raw = JSON.parse(readFileSync(STORE_FILE, "utf8")) as PersistedLog;
    return { entries: Array.isArray(raw.entries) ? raw.entries : [] };
  } catch {
    return { entries: [] };
  }
}

export function stripTelegramHtmlPreview(html: string, maxLen = 240): string {
  const plain = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (plain.length <= maxLen) return plain;
  return `${plain.slice(0, maxLen - 1)}…`;
}

export class TelegramMessageLogStore {
  private store: PersistedLog;

  constructor() {
    this.store = load();
  }

  private persist(): void {
    if (this.store.entries.length > MAX_ENTRIES) {
      this.store.entries = this.store.entries.slice(0, MAX_ENTRIES);
    }
    writeFileSync(STORE_FILE, JSON.stringify(this.store, null, 2), "utf8");
  }

  append(entry: Omit<TelegramMessageLogEntry, "id">): TelegramMessageLogEntry {
    const record: TelegramMessageLogEntry = { id: randomUUID(), ...entry };
    this.store.entries.unshift(record);
    this.persist();
    return record;
  }

  appendMany(entries: Array<Omit<TelegramMessageLogEntry, "id">>): void {
    if (entries.length === 0) return;
    const stamped = entries.map((entry) => ({ id: randomUUID(), ...entry }));
    this.store.entries.unshift(...stamped);
    this.persist();
  }

  list(options: {
    limit?: number;
    offset?: number;
    status?: TelegramMessageDeliveryStatus;
    source?: TelegramMessageSource;
    sourceId?: string;
    playerId?: string;
    templateId?: string;
    trigger?: TelegramMessageTrigger;
  } = {}): { items: TelegramMessageLogEntry[]; total: number } {
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
    const offset = Math.max(options.offset ?? 0, 0);
    let rows = [...this.store.entries];
    if (options.status) rows = rows.filter((e) => e.status === options.status);
    if (options.source) rows = rows.filter((e) => e.source === options.source);
    if (options.sourceId) rows = rows.filter((e) => e.sourceId === options.sourceId);
    if (options.playerId) rows = rows.filter((e) => e.playerId === options.playerId);
    if (options.templateId) rows = rows.filter((e) => e.templateId === options.templateId);
    if (options.trigger) rows = rows.filter((e) => e.trigger === options.trigger);
    const total = rows.length;
    return { items: rows.slice(offset, offset + limit), total };
  }

  stats(): { total: number; sent: number; failed: number; last24h: number } {
    const dayAgo = Date.now() - 86_400_000;
    let sent = 0;
    let failed = 0;
    let last24h = 0;
    for (const entry of this.store.entries) {
      if (entry.status === "sent") sent += 1;
      else failed += 1;
      if (entry.sentAt >= dayAgo) last24h += 1;
    }
    return { total: this.store.entries.length, sent, failed, last24h };
  }

  allEntries(): TelegramMessageLogEntry[] {
    return this.store.entries;
  }
}

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import type { PlayerRegistry } from "./PlayerRegistry.js";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../data");
const STORE_FILE = join(DATA_DIR, "registration-attempts.json");
const MAX_ATTEMPTS = 20_000;

export type RegistrationFailureReason =
  | "invalid_phone"
  | "duplicate_phone"
  | "invalid_name"
  | "invalid_session"
  | "network_error"
  | "server_error"
  | "api_timeout"
  | "wrong_contact_user"
  | "no_phone_in_contact"
  | "missing_init";

export type RegistrationAttemptStatus = "success" | "failed";
export type RegistrationAttemptSource = "bot" | "mini_app" | "api";

export interface RegistrationAttempt {
  id: string;
  timestamp: number;
  playerId: string | null;
  telegramUserId: number | null;
  playerName: string;
  phone: string | null;
  status: RegistrationAttemptStatus;
  failureReason: RegistrationFailureReason | null;
  failureDetail: string | null;
  source: RegistrationAttemptSource;
}

interface Persisted {
  attempts: RegistrationAttempt[];
  seededFromRegistry: boolean;
}

export interface RegistrationReportQuery {
  from?: number;
  to?: number;
  status?: "all" | "success" | "failed";
  limit?: number;
  offset?: number;
}

export interface RegistrationReportSummary {
  total: number;
  successful: number;
  failed: number;
  successRate: number;
}

function newId(): string {
  return `reg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export class RegistrationAttemptStore {
  private store: Persisted;

  constructor() {
    if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
    if (existsSync(STORE_FILE)) {
      try {
        const raw = JSON.parse(readFileSync(STORE_FILE, "utf-8")) as Persisted;
        this.store = {
          attempts: Array.isArray(raw.attempts) ? raw.attempts : [],
          seededFromRegistry: Boolean(raw.seededFromRegistry),
        };
      } catch {
        this.store = { attempts: [], seededFromRegistry: false };
      }
    } else {
      this.store = { attempts: [], seededFromRegistry: false };
      this.persist();
    }
  }

  private persist(): void {
    writeFileSync(STORE_FILE, JSON.stringify(this.store, null, 2), "utf-8");
  }

  /** One-time backfill of successful registrations already in PlayerRegistry. */
  seedFromRegistry(registry: PlayerRegistry): void {
    if (this.store.seededFromRegistry) return;
    const existing = new Set(
      this.store.attempts
        .filter((a) => a.status === "success" && a.playerId)
        .map((a) => a.playerId as string)
    );
    for (const player of registry.list()) {
      if (player.isBot) continue;
      if (existing.has(player.playerId)) continue;
      this.store.attempts.push({
        id: newId(),
        timestamp: player.registeredAt,
        playerId: player.playerId,
        telegramUserId: player.telegramUserId,
        playerName: [player.firstName, player.lastName].filter(Boolean).join(" ") || player.playerId,
        phone: player.phone,
        status: "success",
        failureReason: null,
        failureDetail: null,
        source: "bot",
      });
    }
    this.store.attempts.sort((a, b) => b.timestamp - a.timestamp);
    this.store.attempts = this.store.attempts.slice(0, MAX_ATTEMPTS);
    this.store.seededFromRegistry = true;
    this.persist();
  }

  record(input: {
    playerId?: string | null;
    telegramUserId?: number | null;
    playerName: string;
    phone?: string | null;
    status: RegistrationAttemptStatus;
    failureReason?: RegistrationFailureReason | null;
    failureDetail?: string | null;
    source: RegistrationAttemptSource;
  }): RegistrationAttempt {
    const attempt: RegistrationAttempt = {
      id: newId(),
      timestamp: Date.now(),
      playerId: input.playerId ?? null,
      telegramUserId: input.telegramUserId ?? null,
      playerName: input.playerName.trim() || "Unknown",
      phone: input.phone ?? null,
      status: input.status,
      failureReason: input.status === "failed" ? input.failureReason ?? "server_error" : null,
      failureDetail: input.status === "failed" ? input.failureDetail ?? null : null,
      source: input.source,
    };
    this.store.attempts.unshift(attempt);
    if (this.store.attempts.length > MAX_ATTEMPTS) {
      this.store.attempts = this.store.attempts.slice(0, MAX_ATTEMPTS);
    }
    this.persist();

    if (attempt.status === "failed") {
      console.warn(
        `[registration] FAILED reason=${attempt.failureReason} phone=${attempt.phone ?? "n/a"} name=${attempt.playerName} detail=${attempt.failureDetail ?? ""} source=${attempt.source}`
      );
    } else {
      console.info(
        `[registration] OK player=${attempt.playerId} phone=${attempt.phone} name=${attempt.playerName} source=${attempt.source}`
      );
    }

    return attempt;
  }

  getById(id: string): RegistrationAttempt | undefined {
    return this.store.attempts.find((a) => a.id === id);
  }

  list(query: RegistrationReportQuery = {}): {
    attempts: RegistrationAttempt[];
    summary: RegistrationReportSummary;
    total: number;
    limit: number;
    offset: number;
    hasMore: boolean;
  } {
    const from = query.from ?? 0;
    const to = query.to ?? Number.MAX_SAFE_INTEGER;
    const status = query.status ?? "all";
    const limit = Math.min(5_000, Math.max(1, query.limit ?? 1_000));
    const offset = Math.max(0, query.offset ?? 0);

    let filtered = this.store.attempts.filter((a) => a.timestamp >= from && a.timestamp <= to);
    if (status === "success" || status === "failed") {
      filtered = filtered.filter((a) => a.status === status);
    }

    const successful = filtered.filter((a) => a.status === "success").length;
    const failed = filtered.filter((a) => a.status === "failed").length;
    const total = filtered.length;
    const successRate = total > 0 ? Math.round((successful / total) * 10000) / 100 : 0;
    const page = filtered.slice(offset, offset + limit);

    return {
      attempts: page,
      summary: { total, successful, failed, successRate },
      total,
      limit,
      offset,
      hasMore: offset + page.length < total,
    };
  }

  toCsv(query: RegistrationReportQuery = {}): string {
    const { attempts, summary } = this.list({ ...query, limit: 5_000 });
    const escape = (v: string | number | null | undefined) => {
      const s = String(v ?? "");
      return `"${s.replace(/"/g, '""')}"`;
    };
    const header = ["Name", "Phone", "Status", "Registration Date", "Failure Reason", "Source", "Player ID"];
    const rows = attempts.map((a) =>
      [
        a.playerName,
        a.phone ?? "",
        a.status,
        new Date(a.timestamp).toISOString(),
        a.failureReason ?? "",
        a.source,
        a.playerId ?? "",
      ]
        .map(escape)
        .join(",")
    );
    const summaryLines = [
      "",
      `"Total attempts",${summary.total}`,
      `"Successful",${summary.successful}`,
      `"Failed",${summary.failed}`,
      `"Success rate (%)",${summary.successRate}`,
    ];
    return [header.join(","), ...rows, ...summaryLines].join("\n");
  }
}

export function failureReasonLabel(reason: RegistrationFailureReason | null): string {
  switch (reason) {
    case "invalid_phone":
      return "Invalid phone format";
    case "duplicate_phone":
      return "Duplicate phone number";
    case "invalid_name":
      return "Invalid name";
    case "invalid_session":
      return "Invalid Telegram session";
    case "network_error":
      return "Network error";
    case "server_error":
      return "Server error";
    case "api_timeout":
      return "API timeout";
    case "wrong_contact_user":
      return "Shared someone else's contact";
    case "no_phone_in_contact":
      return "Contact had no phone number";
    case "missing_init":
      return "Missing Telegram init data";
    default:
      return "";
  }
}

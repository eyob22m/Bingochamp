import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import type { JackpotPayoutRecord } from "./types.js";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../data");
const STORE_FILE = join(DATA_DIR, "jackpot-store.json");
const MAX_PAYOUT_HISTORY = 50;

interface PersistedRollingJackpotStore {
  version: 2;
  poolEtb: number;
  cycleGame: number;
  cycleNumber: number;
  payouts: JackpotPayoutRecord[];
  notifyPlayerIds: string[];
}

function newId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function emptyStore(): PersistedRollingJackpotStore {
  return {
    version: 2,
    poolEtb: 0,
    cycleGame: 0,
    cycleNumber: 0,
    payouts: [],
    notifyPlayerIds: [],
  };
}

function loadStore(): PersistedRollingJackpotStore {
  mkdirSync(DATA_DIR, { recursive: true });
  if (!existsSync(STORE_FILE)) return emptyStore();
  try {
    const raw = JSON.parse(readFileSync(STORE_FILE, "utf8")) as Record<string, unknown>;
    if (raw.version === 2) {
      const store = raw as unknown as PersistedRollingJackpotStore;
      return {
        version: 2,
        poolEtb: Number(store.poolEtb) || 0,
        cycleGame: Number(store.cycleGame) || 0,
        cycleNumber: Number(store.cycleNumber) || 0,
        payouts: Array.isArray(store.payouts) ? store.payouts : [],
        notifyPlayerIds: Array.isArray(store.notifyPlayerIds) ? store.notifyPlayerIds : [],
      };
    }
    // Migrate legacy session-based store.
    return {
      ...emptyStore(),
      notifyPlayerIds: Array.isArray(raw.notifyPlayerIds)
        ? (raw.notifyPlayerIds as string[])
        : [],
    };
  } catch {
    return emptyStore();
  }
}

export class JackpotStore {
  private store: PersistedRollingJackpotStore;

  constructor() {
    this.store = loadStore();
    if (!existsSync(STORE_FILE)) this.persist();
  }

  private persist(): void {
    writeFileSync(STORE_FILE, JSON.stringify(this.store, null, 2), "utf-8");
  }

  getPoolEtb(): number {
    return this.store.poolEtb;
  }

  getCycleGame(): number {
    return this.store.cycleGame;
  }

  getCycleNumber(): number {
    return this.store.cycleNumber;
  }

  addToPool(amount: number): number {
    if (amount <= 0) return this.store.poolEtb;
    this.store.poolEtb = Math.round((this.store.poolEtb + amount) * 100) / 100;
    this.persist();
    return this.store.poolEtb;
  }

  /** Increment games in current cycle; returns new cycleGame count. */
  incrementCycleGame(): number {
    this.store.cycleGame += 1;
    this.persist();
    return this.store.cycleGame;
  }

  recordPayout(record: Omit<JackpotPayoutRecord, "id">): JackpotPayoutRecord {
    const full: JackpotPayoutRecord = { ...record, id: newId("jpp") };
    this.store.payouts.unshift(full);
    this.store.payouts = this.store.payouts.slice(0, MAX_PAYOUT_HISTORY);
    this.store.poolEtb = 0;
    this.store.cycleGame = 0;
    this.store.cycleNumber += 1;
    this.persist();
    return full;
  }

  getLastPayout(): JackpotPayoutRecord | null {
    return this.store.payouts[0] ?? null;
  }

  listRecentPayouts(limit = 10): JackpotPayoutRecord[] {
    return this.store.payouts.slice(0, limit);
  }

  registerNotifyPlayer(playerId: string): void {
    if (!this.store.notifyPlayerIds.includes(playerId)) {
      this.store.notifyPlayerIds.push(playerId);
      if (this.store.notifyPlayerIds.length > 50_000) {
        this.store.notifyPlayerIds = this.store.notifyPlayerIds.slice(-50_000);
      }
      this.persist();
    }
  }

  listNotifyPlayerIds(): string[] {
    return [...this.store.notifyPlayerIds];
  }
}

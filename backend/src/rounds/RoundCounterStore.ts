import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../data");
const STORE_FILE = join(DATA_DIR, "round-counter.json");

interface PersistedRoundCounters {
  rooms: Record<string, { roundNumber: number; updatedAt: number }>;
}

function loadStore(): PersistedRoundCounters {
  mkdirSync(DATA_DIR, { recursive: true });
  if (!existsSync(STORE_FILE)) return { rooms: {} };
  try {
    const raw = JSON.parse(readFileSync(STORE_FILE, "utf8")) as PersistedRoundCounters;
    return { rooms: raw.rooms ?? {} };
  } catch {
    return { rooms: {} };
  }
}

/** Persistent per-room round counter — survives server restarts. */
export class RoundCounterStore {
  private store: PersistedRoundCounters;

  constructor() {
    this.store = loadStore();
  }

  private persist(): void {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(STORE_FILE, JSON.stringify(this.store, null, 2), "utf8");
  }

  listRoomIds(): string[] {
    return Object.keys(this.store.rooms);
  }

  get(roomId: string): number {
    const saved = this.store.rooms[roomId]?.roundNumber;
    return saved && saved > 0 ? saved : 1;
  }

  set(roomId: string, roundNumber: number): void {
    const next = Math.max(1, Math.round(roundNumber));
    this.store.rooms[roomId] = { roundNumber: next, updatedAt: Date.now() };
    this.persist();
  }

  /** Advance to the next round (call when a round ends and lobby reopens). */
  advance(roomId: string): number {
    const next = this.get(roomId) + 1;
    this.set(roomId, next);
    return next;
  }
}

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import type { RoomConfig } from "../types.js";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../data");
const STORE_FILE = join(DATA_DIR, "room-configs.json");

export interface PersistedRoomMeta {
  config: RoomConfig;
  paused: boolean;
  archived: boolean;
  updatedAt: number;
}

interface PersistedRoomConfigs {
  rooms: Record<string, PersistedRoomMeta>;
}

function loadStore(): PersistedRoomConfigs {
  mkdirSync(DATA_DIR, { recursive: true });
  if (!existsSync(STORE_FILE)) return { rooms: {} };
  try {
    const raw = JSON.parse(readFileSync(STORE_FILE, "utf8")) as PersistedRoomConfigs;
    return { rooms: raw.rooms ?? {} };
  } catch {
    return { rooms: {} };
  }
}

/** Persistent per-room configuration — survives server restarts. */
export class RoomConfigStore {
  private store: PersistedRoomConfigs;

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

  has(roomId: string): boolean {
    return Boolean(this.store.rooms[roomId]);
  }

  get(roomId: string): PersistedRoomMeta | null {
    const entry = this.store.rooms[roomId];
    if (!entry) return null;
    return {
      config: { ...entry.config },
      paused: entry.paused ?? false,
      archived: entry.archived ?? false,
      updatedAt: entry.updatedAt,
    };
  }

  set(roomId: string, meta: Omit<PersistedRoomMeta, "updatedAt">): void {
    this.store.rooms[roomId] = {
      config: { ...meta.config },
      paused: meta.paused,
      archived: meta.archived,
      updatedAt: Date.now(),
    };
    this.persist();
  }
}

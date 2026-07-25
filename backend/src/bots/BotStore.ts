import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../data");
const STORE_FILE = join(DATA_DIR, "bot-profiles.json");

export interface BotProfile {
  id: string;
  playerId: string;
  name: string;
  enabled: boolean;
  defaultCardCount: number;
  winProbability: number;
  balanceTopUpAmount: number;
  autoTopUpEnabled: boolean;
  enabledRoomIds: string[];
  createdAt: number;
  updatedAt: number;
}

interface PersistedBotStore {
  bots: BotProfile[];
}

function loadStore(): PersistedBotStore {
  mkdirSync(DATA_DIR, { recursive: true });
  if (!existsSync(STORE_FILE)) return { bots: [] };
  try {
    const raw = JSON.parse(readFileSync(STORE_FILE, "utf8")) as PersistedBotStore;
    return { bots: Array.isArray(raw.bots) ? raw.bots : [] };
  } catch {
    return { bots: [] };
  }
}

function saveStore(store: PersistedBotStore): void {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), "utf8");
}

function newBotId(): string {
  return `bot_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export class BotStore {
  private store: PersistedBotStore;

  constructor() {
    this.store = loadStore();
  }

  private persist(): void {
    saveStore(this.store);
  }

  list(): BotProfile[] {
    return [...this.store.bots].sort((a, b) => a.name.localeCompare(b.name));
  }

  get(id: string): BotProfile | undefined {
    return this.store.bots.find((bot) => bot.id === id);
  }

  getByPlayerId(playerId: string): BotProfile | undefined {
    return this.store.bots.find((bot) => bot.playerId === playerId);
  }

  create(input: {
    name: string;
    enabled?: boolean;
    defaultCardCount: number;
    winProbability: number;
    balanceTopUpAmount?: number;
    autoTopUpEnabled?: boolean;
    enabledRoomIds?: string[];
  }): BotProfile {
    const id = newBotId();
    const now = Date.now();
    const bot: BotProfile = {
      id,
      playerId: id,
      name: input.name.trim(),
      enabled: input.enabled ?? true,
      defaultCardCount: Math.max(1, Math.min(5, Math.round(input.defaultCardCount))),
      winProbability: Math.max(0, Math.min(1, input.winProbability)),
      balanceTopUpAmount: Math.max(0, Math.round(input.balanceTopUpAmount ?? 250)),
      autoTopUpEnabled: input.autoTopUpEnabled ?? false,
      enabledRoomIds: [...new Set((input.enabledRoomIds ?? []).map((roomId) => roomId.trim()).filter(Boolean))],
      createdAt: now,
      updatedAt: now,
    };
    this.store.bots.push(bot);
    this.persist();
    return bot;
  }

  update(id: string, input: Partial<Omit<BotProfile, "id" | "playerId" | "createdAt" | "updatedAt">>): BotProfile | null {
    const bot = this.get(id);
    if (!bot) return null;
    if (typeof input.name === "string") bot.name = input.name.trim() || bot.name;
    if (typeof input.enabled === "boolean") bot.enabled = input.enabled;
    if (typeof input.defaultCardCount === "number") {
      bot.defaultCardCount = Math.max(1, Math.min(5, Math.round(input.defaultCardCount)));
    }
    if (typeof input.winProbability === "number") {
      bot.winProbability = Math.max(0, Math.min(1, input.winProbability));
    }
    if (typeof input.balanceTopUpAmount === "number") {
      bot.balanceTopUpAmount = Math.max(0, Math.round(input.balanceTopUpAmount));
    }
    if (typeof input.autoTopUpEnabled === "boolean") {
      bot.autoTopUpEnabled = input.autoTopUpEnabled;
    }
    if (Array.isArray(input.enabledRoomIds)) {
      bot.enabledRoomIds = [...new Set(input.enabledRoomIds.map((roomId) => roomId.trim()).filter(Boolean))];
    }
    bot.updatedAt = Date.now();
    this.persist();
    return bot;
  }

  delete(id: string): BotProfile | null {
    const index = this.store.bots.findIndex((bot) => bot.id === id);
    if (index < 0) return null;
    const [removed] = this.store.bots.splice(index, 1);
    this.persist();
    return removed;
  }
}

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { normalizePlayerName, normalizePlayerPhone } from "./phone.js";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../data");
const STORE_FILE = join(DATA_DIR, "player-registry.json");

export interface RegisteredPlayer {
  playerId: string;
  telegramUserId: number;
  phone: string;
  firstName: string;
  lastName?: string;
  username?: string;
  registeredAt: number;
  isBot?: boolean;
  botProfileId?: string;
}

interface PersistedRegistry {
  players: Record<string, RegisteredPlayer>;
}

export class DuplicatePhoneError extends Error {
  readonly code = "duplicate_phone" as const;
  constructor(readonly existingPlayerId: string) {
    super("This phone number is already registered to another Telegram account.");
    this.name = "DuplicatePhoneError";
  }
}

export class InvalidPhoneError extends Error {
  readonly code = "invalid_phone" as const;
  constructor() {
    super("Invalid Ethiopian phone number. Use 0912345678, 912345678, or +251912345678.");
    this.name = "InvalidPhoneError";
  }
}

export class InvalidNameError extends Error {
  readonly code = "invalid_name" as const;
  constructor() {
    super("Please provide a valid player name.");
    this.name = "InvalidNameError";
  }
}

export class PlayerRegistry {
  private store: PersistedRegistry;

  constructor() {
    if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
    if (existsSync(STORE_FILE)) {
      this.store = JSON.parse(readFileSync(STORE_FILE, "utf-8")) as PersistedRegistry;
    } else {
      this.store = { players: {} };
      this.persist();
    }
  }

  private persist(): void {
    writeFileSync(STORE_FILE, JSON.stringify(this.store, null, 2), "utf-8");
  }

  isRegistered(playerId: string): boolean {
    return Boolean(this.store.players[playerId]);
  }

  get(playerId: string): RegisteredPlayer | undefined {
    return this.store.players[playerId];
  }

  findByPhone(phone: string): RegisteredPlayer | undefined {
    const normalized = normalizePlayerPhone(phone) ?? phone.trim();
    if (!normalized) return undefined;
    return Object.values(this.store.players).find((p) => p.phone === normalized);
  }

  register(input: {
    telegramUserId: number;
    phone: string;
    firstName: string;
    lastName?: string;
    username?: string;
  }): RegisteredPlayer {
    const playerId = `tg_${input.telegramUserId}`;
    const phone = normalizePlayerPhone(input.phone);
    if (!phone) throw new InvalidPhoneError();

    const firstName = normalizePlayerName(input.firstName);
    if (!firstName) throw new InvalidNameError();

    const lastName = input.lastName ? normalizePlayerName(input.lastName) ?? undefined : undefined;

    const existingPhone = this.findByPhone(phone);
    if (existingPhone && existingPhone.telegramUserId !== input.telegramUserId) {
      throw new DuplicatePhoneError(existingPhone.playerId);
    }

    const record: RegisteredPlayer = {
      playerId,
      telegramUserId: input.telegramUserId,
      phone,
      firstName,
      lastName,
      username: input.username?.trim() || undefined,
      registeredAt: this.store.players[playerId]?.registeredAt ?? Date.now(),
    };
    this.store.players[playerId] = record;
    this.persist();
    return record;
  }

  createBot(input: {
    playerId: string;
    botProfileId: string;
    name: string;
    telegramUserId: number;
  }): RegisteredPlayer {
    const firstName = normalizePlayerName(input.name);
    if (!firstName) throw new InvalidNameError();

    const record: RegisteredPlayer = {
      playerId: input.playerId,
      telegramUserId: input.telegramUserId,
      phone: `bot:${input.botProfileId}`,
      firstName,
      lastName: undefined,
      username: undefined,
      registeredAt: this.store.players[input.playerId]?.registeredAt ?? Date.now(),
      isBot: true,
      botProfileId: input.botProfileId,
    };
    this.store.players[input.playerId] = record;
    this.persist();
    return record;
  }

  updateBot(playerId: string, input: { name?: string; botProfileId?: string }): RegisteredPlayer | null {
    const existing = this.store.players[playerId];
    if (!existing?.isBot) return null;
    const firstName = input.name === undefined ? existing.firstName : normalizePlayerName(input.name);
    if (!firstName) throw new InvalidNameError();
    const updated: RegisteredPlayer = {
      ...existing,
      firstName,
      botProfileId: input.botProfileId ?? existing.botProfileId,
      phone: `bot:${input.botProfileId ?? existing.botProfileId ?? playerId}`,
      isBot: true,
    };
    this.store.players[playerId] = updated;
    this.persist();
    return updated;
  }

  delete(playerId: string): boolean {
    if (!this.store.players[playerId]) return false;
    delete this.store.players[playerId];
    this.persist();
    return true;
  }

  isBot(playerId: string): boolean {
    return Boolean(this.store.players[playerId]?.isBot);
  }

  list(): RegisteredPlayer[] {
    return Object.values(this.store.players).sort((a, b) => b.registeredAt - a.registeredAt);
  }
}

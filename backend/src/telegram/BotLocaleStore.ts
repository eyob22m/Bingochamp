import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import type { TelegramLocale } from "../notifications/telegramTemplates.js";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../data");
const STORE_FILE = join(DATA_DIR, "bot-locale-preferences.json");

interface PersistedBotLocales {
  preferences: Record<string, TelegramLocale>;
}

export class BotLocaleStore {
  private store: PersistedBotLocales;

  constructor() {
    mkdirSync(DATA_DIR, { recursive: true });
    if (existsSync(STORE_FILE)) {
      this.store = JSON.parse(readFileSync(STORE_FILE, "utf-8")) as PersistedBotLocales;
    } else {
      this.store = { preferences: {} };
      this.persist();
    }
  }

  private persist(): void {
    writeFileSync(STORE_FILE, JSON.stringify(this.store, null, 2), "utf-8");
  }

  private key(telegramUserId: number): string {
    return String(telegramUserId);
  }

  get(telegramUserId: number): TelegramLocale | undefined {
    return this.store.preferences[this.key(telegramUserId)];
  }

  set(telegramUserId: number, locale: TelegramLocale): void {
    this.store.preferences[this.key(telegramUserId)] = locale;
    this.persist();
  }

  /** Stored preference wins; otherwise default Amharic (players can switch via lang buttons). */
  resolve(telegramUserId: number, _telegramLanguageCode?: string): TelegramLocale {
    const stored = this.get(telegramUserId);
    if (stored) return stored;
    return "am";
  }
}

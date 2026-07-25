import type { SettingsChange, SettingsService } from "../settings/SettingsService.js";
import { SettingsMissingError, SettingsValidationError } from "../settings/errors.js";

const BOT_API = "https://api.telegram.org";

interface TgUpdate {
  update_id: number;
  message?: {
    message_id: number;
    text?: string;
    chat: { id: number };
    from?: { id: number; username?: string; first_name?: string };
  };
}

export class TelegramSettingsBot {
  private offset = 0;
  private running = false;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly botToken: string,
    private readonly settings: SettingsService,
    private readonly adminChatIds: Set<string>
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.poll();
    this.timer = setInterval(() => void this.poll(), 1500);
  }

  stop(): void {
    this.running = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async poll(): Promise<void> {
    if (!this.running) return;
    try {
      const url = `${BOT_API}/bot${this.botToken}/getUpdates?timeout=0&offset=${this.offset}`;
      const res = await fetch(url);
      if (!res.ok) return;
      const data = (await res.json()) as { ok: boolean; result: TgUpdate[] };
      if (!data.ok || !data.result?.length) return;
      for (const update of data.result) {
        this.offset = update.update_id + 1;
        await this.handleUpdate(update);
      }
    } catch {
      // retry on next tick
    }
  }

  private async handleUpdate(update: TgUpdate): Promise<void> {
    const msg = update.message;
    if (!msg?.text || !msg.from) return;
    const chatId = String(msg.chat.id);
    const text = msg.text.trim();

    if (!text.startsWith("/")) return;

    const [command, ...rest] = text.split(/\s+/);
    const args = rest.join(" ").trim();

    if (command === "/start") {
      await this.reply(
        chatId,
        "Bingo Champ settings bot.\n\n/set &lt;path&gt; &lt;value&gt; — update a setting\n/get &lt;path&gt; — read a setting\n/missing — list missing required keys\n/changelog [n] — recent changes"
      );
      return;
    }

    if (!this.isAdmin(chatId, msg.from.id)) {
      await this.reply(chatId, "Unauthorized.");
      return;
    }

    try {
      if (command === "/missing") {
        const missing = this.settings.getMissingKeys();
        await this.reply(
          chatId,
          missing.length === 0 ? "All required settings are present." : `Missing:\n${missing.join("\n")}`
        );
        return;
      }

      if (command === "/changelog") {
        const limit = Math.min(50, Math.max(1, Number(args) || 10));
        const rows = this.settings.listChangelog(limit);
        if (rows.length === 0) {
          await this.reply(chatId, "No changes logged yet.");
          return;
        }
        const lines = rows.map(
          (r: SettingsChange) =>
            `#${r.id} ${r.path} by ${r.actor} (${r.source})\n  ${JSON.stringify(r.oldValue)} → ${JSON.stringify(r.newValue)}`
        );
        await this.reply(chatId, lines.join("\n\n").slice(0, 4000));
        return;
      }

      if (command === "/get") {
        if (!args) {
          await this.reply(chatId, "Usage: /get &lt;path&gt;");
          return;
        }
        const value = this.settings.getPath(args);
        await this.reply(chatId, `${args} = ${JSON.stringify(value)}`);
        return;
      }

      if (command === "/set") {
        const space = args.indexOf(" ");
        if (space <= 0) {
          await this.reply(chatId, "Usage: /set &lt;path&gt; &lt;value&gt;\nExample: /set platform.maxCardsPerPlayer 4");
          return;
        }
        const path = args.slice(0, space).trim();
        const valueRaw = args.slice(space + 1).trim();
        const actor = msg.from.username ? `@${msg.from.username}` : `tg:${msg.from.id}`;
        this.settings.setPath(path, valueRaw, actor, "telegram");
        const updated = this.settings.getPath(path.includes(".") ? path : path);
        await this.reply(chatId, `Saved ${path} = ${JSON.stringify(updated)}`);
        return;
      }

      await this.reply(chatId, "Unknown command. Try /start");
    } catch (err: unknown) {
      const message =
        err instanceof SettingsMissingError || err instanceof SettingsValidationError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Settings error";
      await this.reply(chatId, `Error: ${message}`);
      this.settings.reportError(`Telegram /set from ${chatId}: ${message}`);
    }
  }

  private isAdmin(chatId: string, userId: number): boolean {
    if (this.adminChatIds.size === 0) return false;
    return this.adminChatIds.has(chatId) || this.adminChatIds.has(String(userId));
  }

  private async reply(chatId: string, text: string): Promise<void> {
    await fetch(`${BOT_API}/bot${this.botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML" }),
    });
  }
}

export function parseTelegramAdminIds(raw: string | undefined): Set<string> {
  const ids = new Set<string>();
  if (!raw) return ids;
  for (const part of raw.split(/[,\s]+/)) {
    const t = part.trim();
    if (t) ids.add(t);
  }
  return ids;
}

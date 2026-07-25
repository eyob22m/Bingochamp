const BOT_API = "https://api.telegram.org";

export function telegramChatIdFromPlayerId(playerId: string): string | null {
  if (!playerId.startsWith("tg_")) return null;
  const id = playerId.slice(3);
  return /^\d+$/.test(id) ? id : null;
}

export interface TelegramSendOptions {
  disableNotification?: boolean;
  disablePreview?: boolean;
}

export interface TelegramMediaPayload {
  buffer: Buffer;
  mime: string;
  fileName: string;
  kind: "image" | "document" | "video";
}

export interface BroadcastDeliveryItem {
  playerId: string;
  chatId: string;
  ok: boolean;
}

export interface BroadcastDeliveryResult {
  sent: number;
  failed: number;
  deliveries: BroadcastDeliveryItem[];
}

export type TelegramMessageText = string | ((playerId: string) => string);

function resolveTelegramText(text: TelegramMessageText, playerId: string): string {
  return typeof text === "function" ? text(playerId) : text;
}

export class TelegramNotifier {
  constructor(private readonly botToken: string | undefined) {}

  get enabled(): boolean {
    return Boolean(this.botToken);
  }

  async sendMessage(chatId: string, text: string, options: TelegramSendOptions = {}): Promise<boolean> {
    if (!this.botToken) return false;
    try {
      const res = await fetch(`${BOT_API}/bot${this.botToken}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          parse_mode: "HTML",
          disable_web_page_preview: options.disablePreview ?? true,
          disable_notification: options.disableNotification ?? false,
        }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  private async sendMedia(
    method: "sendPhoto" | "sendDocument" | "sendVideo",
    field: "photo" | "document" | "video",
    chatId: string,
    media: TelegramMediaPayload,
    caption: string,
    options: TelegramSendOptions = {}
  ): Promise<boolean> {
    if (!this.botToken) return false;
    try {
      const form = new FormData();
      form.append("chat_id", chatId);
      form.append(
        field,
        new Blob([Uint8Array.from(media.buffer)], { type: media.mime }),
        media.fileName
      );
      if (caption.trim()) {
        form.append("caption", caption);
        form.append("parse_mode", "HTML");
      }
      form.append("disable_notification", String(options.disableNotification ?? false));
      if (method === "sendPhoto" || method === "sendVideo") {
        // no extra fields
      }
      const res = await fetch(`${BOT_API}/bot${this.botToken}/${method}`, {
        method: "POST",
        body: form,
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async sendToChat(
    chatId: string,
    text: string,
    media: TelegramMediaPayload | null,
    options: TelegramSendOptions = {}
  ): Promise<boolean> {
    if (media) {
      if (media.kind === "image") {
        return this.sendMedia("sendPhoto", "photo", chatId, media, text, options);
      }
      if (media.kind === "video") {
        return this.sendMedia("sendVideo", "video", chatId, media, text, options);
      }
      return this.sendMedia("sendDocument", "document", chatId, media, text, options);
    }
    return this.sendMessage(chatId, text, options);
  }

  async broadcastToPlayerIds(
    playerIds: string[],
    text: TelegramMessageText,
    media: TelegramMediaPayload | null = null,
    options: TelegramSendOptions = {}
  ): Promise<BroadcastDeliveryResult> {
    const uniqueIds = [...new Set(playerIds)];
    const deliveries: BroadcastDeliveryItem[] = [];
    let sent = 0;
    for (const playerId of uniqueIds) {
      const chatId = telegramChatIdFromPlayerId(playerId);
      if (!chatId) {
        deliveries.push({ playerId, chatId: "", ok: false });
        continue;
      }
      const messageText = resolveTelegramText(text, playerId);
      const ok = await this.sendToChat(chatId, messageText, media, options);
      deliveries.push({ playerId, chatId, ok });
      if (ok) sent += 1;
      await sleep(media ? 80 : 35);
    }
    return {
      sent,
      failed: deliveries.length - sent,
      deliveries,
    };
  }

  async savePreparedReferralShare(options: {
    telegramUserId: number;
    htmlMessage: string;
    title?: string;
    /** Bot profile photo file_id on Telegram servers — required for reliable delivery. */
    photoFileId: string;
  }): Promise<string | null> {
    if (!this.botToken) return null;
    try {
      const res = await fetch(`${BOT_API}/bot${this.botToken}/savePreparedInlineMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: options.telegramUserId,
          result: {
            type: "photo",
            id: `referral-${options.telegramUserId}-${Date.now()}`,
            photo_file_id: options.photoFileId,
            title: options.title ?? "Join Bingo Champ",
            description: "Invite friends and earn bonus",
            caption: options.htmlMessage,
            parse_mode: "HTML",
            show_caption_above_media: true,
          },
          allow_user_chats: true,
          allow_bot_chats: false,
          allow_group_chats: true,
          allow_channel_chats: false,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; result?: { id?: string }; description?: string };
      if (!data.ok) {
        console.warn("[TelegramNotifier] savePreparedReferralShare failed:", data.description ?? "unknown");
      }
      return data.ok && data.result?.id ? data.result.id : null;
    } catch (err) {
      console.warn("[TelegramNotifier] savePreparedReferralShare error:", err);
      return null;
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

import type { BroadcastDeliveryItem } from "./TelegramNotifier.js";
import {
  stripTelegramHtmlPreview,
  type TelegramMessageLogEntry,
  type TelegramMessageLogStore,
  type TelegramMessageSource,
  type TelegramMessageTrigger,
} from "./TelegramMessageLogStore.js";

export interface PlayerNameLookup {
  playerId: string;
  username?: string;
  firstName?: string;
  lastName?: string;
}

export function recipientDisplayName(
  playerId: string,
  playersById: Map<string, PlayerNameLookup>
): string {
  const player = playersById.get(playerId);
  if (!player) return playerId;
  if (player.username) return `@${player.username}`;
  const name = [player.firstName, player.lastName].filter(Boolean).join(" ").trim();
  return name || playerId;
}

export function buildDeliveryLogEntries(options: {
  deliveries: BroadcastDeliveryItem[];
  playersById: Map<string, PlayerNameLookup>;
  html: string | ((playerId: string) => string);
  source: TelegramMessageSource;
  sourceId?: string;
  sourceTitle?: string;
  templateId?: string;
  trigger?: TelegramMessageTrigger;
  sentAt?: number;
}): Array<Omit<TelegramMessageLogEntry, "id">> {
  const sentAt = options.sentAt ?? Date.now();
  const resolveHtml = (playerId: string) =>
    typeof options.html === "function" ? options.html(playerId) : options.html;
  return options.deliveries.map((item) => ({
    sentAt,
    playerId: item.playerId,
    recipientName: recipientDisplayName(item.playerId, options.playersById),
    recipientChatId: item.chatId || "—",
    contentPreview: stripTelegramHtmlPreview(resolveHtml(item.playerId)),
    status: item.ok ? "sent" : "failed",
    source: options.source,
    sourceId: options.sourceId,
    sourceTitle: options.sourceTitle,
    templateId: options.templateId,
    trigger: options.trigger,
    errorMessage: item.ok ? undefined : "Telegram delivery failed",
  }));
}

export function appendTelegramDeliveries(
  messageLog: TelegramMessageLogStore,
  options: Parameters<typeof buildDeliveryLogEntries>[0]
): void {
  const entries = buildDeliveryLogEntries(options);
  if (entries.length === 0) return;
  messageLog.appendMany(entries);
}

export function appendSingleTelegramDelivery(
  messageLog: TelegramMessageLogStore,
  options: {
    playerId: string;
    chatId: string;
    ok: boolean;
    html: string;
    source: TelegramMessageSource;
    sourceId?: string;
    sourceTitle?: string;
    templateId?: string;
    trigger?: TelegramMessageTrigger;
    playersById: Map<string, PlayerNameLookup>;
    sentAt?: number;
  }
): void {
  appendTelegramDeliveries(messageLog, {
    deliveries: [{ playerId: options.playerId, chatId: options.chatId, ok: options.ok }],
    playersById: options.playersById,
    html: options.html,
    source: options.source,
    sourceId: options.sourceId,
    sourceTitle: options.sourceTitle,
    templateId: options.templateId,
    trigger: options.trigger,
    sentAt: options.sentAt,
  });
}

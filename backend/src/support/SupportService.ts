import type { PlayerRegistry } from "../players/PlayerRegistry.js";
import type { WalletStore } from "../wallet/WalletStore.js";
import type { SupportMessage, SupportStore } from "./SupportStore.js";
import type { TelegramTemplateStore } from "../notifications/TelegramTemplateStore.js";
import type { TelegramMessageLogStore } from "../notifications/TelegramMessageLogStore.js";
import type { TelegramLocale } from "../notifications/telegramTemplates.js";
import { appendSingleTelegramDelivery } from "../notifications/logTelegramDelivery.js";
import type { BotLocaleStore } from "../telegram/BotLocaleStore.js";
import {
  readSupportAttachmentFile,
  saveSupportAttachment,
  type SavedSupportAttachment,
} from "./attachments.js";
import { escapeHtml } from "../telegram/supportRelay.js";

const BOT_API = "https://api.telegram.org";

export interface SupportServiceConfig {
  botToken?: string;
  supportGroupId?: string;
  supportAgentIds: Set<string>;
  templateStore?: TelegramTemplateStore;
  messageLog?: TelegramMessageLogStore;
  localeStore?: BotLocaleStore;
}

export class SupportService {
  constructor(
    private readonly store: SupportStore,
    private readonly players: PlayerRegistry,
    private readonly wallet: WalletStore,
    private readonly config: SupportServiceConfig
  ) {}

  private playerLocale(playerChatId: string): TelegramLocale {
    const userId = Number(playerChatId);
    if (this.config.localeStore && Number.isFinite(userId)) {
      return this.config.localeStore.resolve(userId);
    }
    return "am";
  }

  get enabled(): boolean {
    return Boolean(this.config.supportGroupId?.trim() && this.config.botToken);
  }

  isSupportAgent(userId: number): boolean {
    if (this.config.supportAgentIds.size === 0) return true;
    return this.config.supportAgentIds.has(String(userId));
  }

  listMessages(playerId: string, since = 0): SupportMessage[] {
    return this.store.listMessages(playerId, since);
  }

  getAllMessages(playerId: string): SupportMessage[] {
    return this.store.getAllMessages(playerId);
  }

  getTicketStatus(playerId: string): "open" | "closed" | null {
    const chatId = playerChatIdFromPlayerId(playerId);
    if (!chatId) return null;
    if (this.store.getOpenTicket(chatId)) return "open";
    if (this.store.getAllMessages(playerId).length === 0) return null;
    return "closed";
  }

  async sendPlayerMessage(input: {
    playerId: string;
    telegramUserId: number;
    playerName: string;
    username?: string;
    text: string;
    channel: "app" | "telegram";
  }): Promise<{ ok: boolean; error?: string; message?: SupportMessage }> {
    const text = input.text.trim().slice(0, 2000);
    if (!text) return { ok: false, error: "Message is empty" };
    if (!this.enabled || !this.config.supportGroupId) {
      return { ok: false, error: "Support is not available right now" };
    }

    const playerChatId = String(input.telegramUserId);
    const ticket = this.store.getOrCreateOpenTicket({
      playerChatId,
      telegramUserId: input.telegramUserId,
      playerId: input.playerId,
      playerName: input.playerName,
    });

    const message = this.store.addMessage({
      ticketId: ticket.id,
      playerId: input.playerId,
      from: "player",
      text,
    });

    if (input.channel === "telegram") {
      this.store.enterSupportMode(playerChatId);
    }

    const relayOk = await this.relayPlayerMessageToGroup({
      ticket,
      playerChatId,
      playerId: input.playerId,
      playerName: input.playerName,
      username: input.username,
      text,
      channel: input.channel,
    });

    if (!relayOk) {
      return { ok: false, error: "Could not reach support team. Try again shortly." };
    }

    return { ok: true, message };
  }

  async sendPlayerAttachment(input: {
    playerId: string;
    telegramUserId: number;
    playerName: string;
    username?: string;
    fileBase64: string;
    fileMime: string;
    fileName?: string;
    caption?: string;
    channel: "app" | "telegram";
  }): Promise<{ ok: boolean; error?: string; message?: SupportMessage }> {
    if (!this.enabled || !this.config.supportGroupId) {
      return { ok: false, error: "Support is not available right now" };
    }

    let saved: SavedSupportAttachment;
    try {
      saved = saveSupportAttachment({
        playerId: input.playerId,
        fileBase64: input.fileBase64,
        mime: input.fileMime,
        fileName: input.fileName,
      });
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "Invalid file" };
    }

    const playerChatId = String(input.telegramUserId);
    const ticket = this.store.getOrCreateOpenTicket({
      playerChatId,
      telegramUserId: input.telegramUserId,
      playerId: input.playerId,
      playerName: input.playerName,
    });

    const label = input.caption?.trim() || `📎 ${saved.fileName}`;
    const message = this.store.addMessage({
      ticketId: ticket.id,
      playerId: input.playerId,
      from: "player",
      text: label,
      attachmentId: saved.id,
      attachmentMime: saved.mime,
      attachmentName: saved.fileName,
      attachmentKind: saved.kind,
    });

    if (input.channel === "telegram") {
      this.store.enterSupportMode(playerChatId);
    }

    const relayOk = await this.relayPlayerAttachmentToGroup({
      ticket,
      playerChatId,
      playerId: input.playerId,
      playerName: input.playerName,
      username: input.username,
      channel: input.channel,
      saved,
      caption: label,
    });

    if (!relayOk) {
      return { ok: false, error: "Could not reach support team. Try again shortly." };
    }

    return { ok: true, message };
  }

  async handleAgentGroupReply(input: {
    replyToMessageId: number;
    replyMessageId: number;
    agentUserId: number;
    agentLabel: string;
    text: string;
  }): Promise<{ handled: boolean; warn?: string }> {
    if (!this.isSupportAgent(input.agentUserId)) {
      return { handled: false };
    }

    const playerChatId = this.store.resolvePlayerChat(input.replyToMessageId);
    if (!playerChatId) {
      return { handled: true, warn: "ticket_not_found" };
    }

    const text = input.text.trim();
    if (text.toLowerCase() === "/close") {
      await this.closeTicket(playerChatId, input.agentLabel, input.replyMessageId);
      return { handled: true };
    }

    if (!text) {
      return { handled: true, warn: "empty" };
    }

    await this.deliverAgentReply(playerChatId, text);
    return { handled: true };
  }

  async deliverAgentReply(playerChatId: string, text: string): Promise<void> {
    const openTicket = this.store.getOpenTicket(playerChatId);
    const playerId = openTicket?.playerId ?? `tg_${playerChatId}`;
    const ticketId = openTicket?.id ?? 0;

    this.store.addMessage({
      ticketId,
      playerId,
      from: "support",
      text,
    });

    if (this.config.botToken) {
      const rendered = this.config.templateStore?.render(
        "support_agent_reply_to_player",
        { agentReply: escapeHtml(text) },
        { locale: this.playerLocale(playerChatId) }
      );
      const messageText =
        rendered?.text || `💬 <b>Support</b>:\n\n${escapeHtml(text)}`;
      const ok = await sendTelegramMessage(
        this.config.botToken,
        playerChatId,
        messageText
      );
      this.logPlayerDelivery(playerId, playerChatId, ok, messageText, "support_agent_reply_to_player");
    }
  }

  private logPlayerDelivery(
    playerId: string,
    chatId: string,
    ok: boolean,
    html: string,
    templateId: string
  ): void {
    if (!this.config.messageLog) return;
    appendSingleTelegramDelivery(this.config.messageLog, {
      playerId,
      chatId,
      ok,
      html,
      source: "support",
      templateId,
      trigger: "event",
      playersById: new Map(this.players.list().map((p) => [p.playerId, p])),
    });
  }

  async closeTicket(
    playerChatId: string,
    agentLabel: string,
    replyMessageId?: number
  ): Promise<void> {
    const closed = this.store.closeTicket(playerChatId);
    if (!closed) return;

    this.store.addMessage({
      ticketId: closed.id,
      playerId: closed.playerId,
      from: "system",
      text: `Ticket #${closed.id} closed. Send a new message anytime if you need more help.`,
    });

    if (this.config.botToken) {
      const rendered = this.config.templateStore?.render(
        "support_ticket_closed_player",
        { ticketId: String(closed.id) },
        { locale: this.playerLocale(playerChatId) }
      );
      const messageText =
        rendered?.text ||
        `✅ Support ticket #${closed.id} is closed.\n\nIf you need more help, send /support anytime.`;
      const ok = await sendTelegramMessage(
        this.config.botToken,
        playerChatId,
        messageText
      );
      this.logPlayerDelivery(
        closed.playerId,
        playerChatId,
        ok,
        messageText,
        "support_ticket_closed_player"
      );
    }

    if (replyMessageId && this.config.supportGroupId && this.config.botToken) {
      const groupRendered = this.config.templateStore?.render(
        "support_ticket_closed_group",
        { ticketId: String(closed.id), agentLabel: escapeHtml(agentLabel) },
        { locale: "en" }
      );
      await sendTelegramMessageGetId(
        this.config.botToken,
        this.config.supportGroupId,
        groupRendered?.text || `✅ Ticket #${closed.id} closed by ${escapeHtml(agentLabel)}.`,
        replyMessageId
      );
    }
  }

  private async ensureTicketHeader(input: {
    ticket: { id: number; anchorMessageId: number | null };
    playerChatId: string;
    playerId: string;
    playerName: string;
    username?: string;
    channel: "app" | "telegram";
  }): Promise<number | null> {
    if (input.ticket.anchorMessageId) return input.ticket.anchorMessageId;

    const groupId = this.config.supportGroupId!;
    const token = this.config.botToken!;
    const registered = this.players.isRegistered(input.playerId);
    const balance = this.wallet.getBalance(input.playerId);
    const pendingDeposits = this.wallet.getSnapshot(input.playerId).pendingDeposits.length;

    const usernameSuffix = input.username ? ` (@${escapeHtml(input.username)})` : "";
    const pendingLine =
      pendingDeposits > 0
        ? ` | Pending deposits: ${pendingDeposits}`
        : "";

    const rendered = this.config.templateStore?.render(
      "support_ticket_header",
      {
        ticketId: String(input.ticket.id),
        playerName: escapeHtml(input.playerName),
        username: usernameSuffix,
        phone: escapeHtml(input.playerId),
        registered: registered ? "yes" : "no",
        balance: String(balance),
        pendingDeposits: pendingLine,
        channel: input.channel === "app" ? "Mini App" : "Telegram bot",
      },
      { locale: "en" }
    );

    const header =
      rendered?.text ||
      `🎫 <b>Support #${input.ticket.id}</b>\n` +
        `Player: ${escapeHtml(input.playerName)}${usernameSuffix}\n` +
        `ID: <code>${escapeHtml(input.playerId)}</code>\n` +
        `Registered: ${registered ? "yes" : "no"}\n` +
        `Balance: <b>${balance} ETB</b>${pendingLine}\n` +
        `Channel: ${input.channel === "app" ? "Mini App" : "Telegram bot"}\n\n` +
        `<i>Reply to this thread to answer the player. Send /close when resolved.</i>`;

    const headerId = await sendTelegramMessageGetId(token, groupId, header);
    if (!headerId) return null;
    this.store.setTicketAnchor(input.ticket.id, headerId);
    return headerId;
  }

  private async relayPlayerMessageToGroup(input: {
    ticket: { id: number; anchorMessageId: number | null };
    playerChatId: string;
    playerId: string;
    playerName: string;
    username?: string;
    text: string;
    channel: "app" | "telegram";
  }): Promise<boolean> {
    const groupId = this.config.supportGroupId!;
    const token = this.config.botToken!;

    const replyToId = await this.ensureTicketHeader(input);
    if (!replyToId) return false;

    const relayRendered = this.config.templateStore?.render(
      "support_player_relay",
      {
        playerName: escapeHtml(input.playerName),
        playerMessage: escapeHtml(input.text),
      },
      { locale: "en" }
    );
    const relayText =
      relayRendered?.text ||
      `👤 <b>${escapeHtml(input.playerName)}</b>:\n${escapeHtml(input.text)}`;
    const relayId = await sendTelegramMessageGetId(token, groupId, relayText, replyToId);
    if (relayId) {
      this.store.registerRoute(relayId, input.playerChatId);
    }
    return Boolean(relayId);
  }

  private async relayPlayerAttachmentToGroup(input: {
    ticket: { id: number; anchorMessageId: number | null };
    playerChatId: string;
    playerId: string;
    playerName: string;
    username?: string;
    channel: "app" | "telegram";
    saved: SavedSupportAttachment;
    caption: string;
  }): Promise<boolean> {
    const groupId = this.config.supportGroupId!;
    const token = this.config.botToken!;

    const replyToId = await this.ensureTicketHeader(input);
    if (!replyToId) return false;

    const file = readSupportAttachmentFile(input.saved.id);
    if (!file) return false;

    const caption =
      `👤 <b>${escapeHtml(input.playerName)}</b>\n${escapeHtml(input.caption)}`;
    const relayId = await sendTelegramMediaGetId(token, groupId, {
      kind: input.saved.kind,
      buffer: file.buffer,
      mime: file.mime,
      fileName: input.saved.fileName,
      caption,
      replyToMessageId: replyToId,
    });
    if (relayId) {
      this.store.registerRoute(relayId, input.playerChatId);
    }
    return Boolean(relayId);
  }
}

export function playerChatIdFromPlayerId(playerId: string): string | null {
  if (!playerId.startsWith("tg_")) return null;
  const id = playerId.slice(3);
  return /^\d+$/.test(id) ? id : null;
}

async function sendTelegramMessage(token: string, chatId: string, text: string): Promise<boolean> {
  return Boolean(await sendTelegramMessageGetId(token, chatId, text));
}

async function sendTelegramMessageGetId(
  token: string,
  chatId: string,
  text: string,
  replyToMessageId?: number
): Promise<number | null> {
  try {
    const body: Record<string, unknown> = {
      chat_id: chatId,
      text,
      parse_mode: "HTML",
    };
    if (replyToMessageId) body.reply_to_message_id = replyToMessageId;

    const res = await fetch(`${BOT_API}/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok: boolean; result?: { message_id: number } };
    return data.ok ? (data.result?.message_id ?? null) : null;
  } catch {
    return null;
  }
}

async function sendTelegramMediaGetId(
  token: string,
  chatId: string,
  input: {
    kind: "image" | "document";
    buffer: Buffer;
    mime: string;
    fileName: string;
    caption: string;
    replyToMessageId?: number;
  }
): Promise<number | null> {
  try {
    const method = input.kind === "image" ? "sendPhoto" : "sendDocument";
    const field = input.kind === "image" ? "photo" : "document";
    const form = new FormData();
    form.append("chat_id", chatId);
    form.append("caption", input.caption);
    form.append("parse_mode", "HTML");
    if (input.replyToMessageId) {
      form.append("reply_to_message_id", String(input.replyToMessageId));
    }
    const blob = new Blob([Uint8Array.from(input.buffer)], { type: input.mime });
    form.append(field, blob, input.fileName);

    const res = await fetch(`${BOT_API}/bot${token}/${method}`, {
      method: "POST",
      body: form,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok: boolean; result?: { message_id: number } };
    return data.ok ? (data.result?.message_id ?? null) : null;
  } catch {
    return null;
  }
}

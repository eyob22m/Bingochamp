import type { SettingsChange, SettingsService } from "../settings/SettingsService.js";
import { SettingsMissingError, SettingsValidationError } from "../settings/errors.js";
import type { PlayerRegistry } from "../players/PlayerRegistry.js";
import { DuplicatePhoneError, InvalidNameError, InvalidPhoneError } from "../players/PlayerRegistry.js";
import { normalizePlayerPhone } from "../players/phone.js";
import type { RegistrationAttemptStore } from "../players/RegistrationAttemptStore.js";
import type { WalletStore } from "../wallet/WalletStore.js";
import type { ReferralStore } from "../referrals/ReferralStore.js";
import type { SupportStore } from "../support/SupportStore.js";
import type { SupportService } from "../support/SupportService.js";
import type { TelegramTemplateStore } from "../notifications/TelegramTemplateStore.js";
import type { TelegramLocale } from "../notifications/telegramTemplates.js";
import type { TelegramMessageLogStore } from "../notifications/TelegramMessageLogStore.js";
import { appendSingleTelegramDelivery } from "../notifications/logTelegramDelivery.js";
import type { BotLocaleStore } from "./BotLocaleStore.js";
import { escapeHtml, isPrivateChat, parseTelegramIdSet } from "./supportRelay.js";
import { BotWalletSessions } from "./BotWalletSessions.js";
import { BotWalletFlow } from "./BotWalletFlow.js";
import type { PaymentAccount } from "../paymentAccounts.js";
import type { DepositVerificationService } from "../payments/DepositVerificationService.js";
import type { DepositRequest, WithdrawalRequest, WalletSnapshot } from "../wallet/types.js";
import {
  extractFirstBcAttachment,
  prepareTelegramCaption,
} from "../broadcast/mediaMarkers.js";
import { readBroadcastAttachmentFile } from "../broadcast/attachments.js";

const BOT_API = "https://api.telegram.org";

interface TgUser {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
  language_code?: string;
}

interface TgContact {
  phone_number: string;
  user_id?: number;
  first_name?: string;
  last_name?: string;
}

interface TgMessage {
  message_id: number;
  text?: string;
  chat: { id: number };
  from?: TgUser;
  contact?: TgContact;
  reply_to_message?: { message_id: number };
}

interface TgCallbackQuery {
  id: string;
  from: TgUser;
  message?: { chat: { id: number }; message_id: number };
  data?: string;
}

interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  callback_query?: TgCallbackQuery;
}

export class TelegramBot {
  private offset = 0;
  private running = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly walletSessions = new BotWalletSessions();
  private walletFlow: BotWalletFlow | null = null;

  constructor(
    private readonly botToken: string,
    private readonly settings: SettingsService,
    private readonly adminChatIds: Set<string>,
    private readonly players: PlayerRegistry,
    private readonly wallet: WalletStore,
    private readonly webAppUrl: string,
    private readonly supportStore: SupportStore,
    private readonly supportService: SupportService,
    private readonly supportGroupId: string | undefined,
    private readonly referralStore?: ReferralStore,
    private readonly templateStore?: TelegramTemplateStore,
    private readonly messageLog?: TelegramMessageLogStore,
    private readonly localeStore?: BotLocaleStore,
    private registrationAttempts?: RegistrationAttemptStore
  ) {}

  setRegistrationAttemptStore(store: RegistrationAttemptStore): void {
    this.registrationAttempts = store;
  }

  /** Wire chatbox deposit/withdraw to the same wallet + SMS verification as the mini app. */
  configureWalletFlow(deps: {
    getPaymentAccounts: () => PaymentAccount[];
    getPayoutRules: () => {
      minDeposit: number;
      maxDeposit: number;
      minWithdrawal: number;
      maxWithdrawal: number;
      withdrawalFeePercent: number;
      depositsEnabled?: boolean;
      withdrawalsEnabled?: boolean;
      minDepositToUnlock?: number;
    };
    depositVerification?: DepositVerificationService;
    onDepositCreated?: (request: DepositRequest) => void;
    onWithdrawalCreated?: (request: WithdrawalRequest) => void;
    notifyPlayer?: (playerId: string, snapshot: WalletSnapshot) => void;
  }): void {
    this.walletFlow = new BotWalletFlow({
      wallet: this.wallet,
      players: this.players,
      sessions: this.walletSessions,
      getPaymentAccounts: deps.getPaymentAccounts,
      getPayoutRules: deps.getPayoutRules,
      depositVerification: deps.depositVerification,
      onDepositCreated: deps.onDepositCreated,
      onWithdrawalCreated: deps.onWithdrawalCreated,
      notifyPlayer: deps.notifyPlayer,
      reply: (chatId, html, opts) => this.reply(chatId, html, opts),
    });
  }

  /** Called when SMS gateway auto-approves a deposit (shared with mini app). */
  async notifyDepositCredited(playerId: string, snapshot: WalletSnapshot): Promise<void> {
    await this.walletFlow?.notifyDepositResult(playerId, snapshot, true);
  }

  private get supportEnabled(): boolean {
    return Boolean(this.supportGroupId?.trim());
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.configureBot();
    void this.poll();
    this.timer = setInterval(() => void this.poll(), 1500);
    if (this.supportEnabled) {
      console.log(`Telegram support relay → group ${this.supportGroupId}`);
    }
  }

  stop(): void {
    this.running = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private resolveLocale(from?: TgUser): TelegramLocale {
    if (!from) return "am";
    if (this.localeStore) {
      return this.localeStore.resolve(from.id, from.language_code);
    }
    return "am";
  }

  private buildUrlContext(startPayload?: string) {
    return {
      playUrl: this.buildAppLink("/", startPayload),
      depositUrl: this.buildAppLink("/", "deposit"),
      withdrawUrl: this.buildAppLink("/", "withdraw"),
      jackpotUrl: this.buildAppLink("/", "jackpot"),
      trendsUrl: this.buildAppLink("/", "trends"),
      profileUrl: this.buildAppLink("/", "profile"),
      walletUrl: this.buildAppLink("/", "wallet"),
    };
  }

  private renderTemplate(
    templateId: string,
    vars: Record<string, string | number>,
    locale: TelegramLocale,
    startPayload?: string
  ) {
    if (this.templateStore) {
      return this.templateStore.render(templateId, vars, {
        locale,
        supportEnabled: this.supportEnabled,
        urlContext: this.buildUrlContext(startPayload),
      });
    }
    return { text: "" };
  }

  private async sendRendered(
    chatId: string,
    templateId: string,
    vars: Record<string, string | number>,
    locale: TelegramLocale,
    startPayload?: string
  ): Promise<void> {
    const rendered = this.renderTemplate(templateId, vars, locale, startPayload);
    if (!rendered.text) return;
    const result = await this.sendHtmlOrMedia(chatId, rendered.text, {
      replyMarkup: rendered.replyMarkup,
    });
    const ok = result !== null;
    if (this.messageLog) {
      const playerId = `tg_${chatId}`;
      appendSingleTelegramDelivery(this.messageLog, {
        playerId,
        chatId,
        ok,
        html: prepareTelegramCaption(rendered.text),
        source: "bot",
        templateId,
        trigger: "bot",
        playersById: new Map(this.players.list().map((p) => [p.playerId, p])),
      });
    }
  }

  private async configureBot(): Promise<void> {
    const commands = [
      { command: "start", description: "Open Bingo Champ" },
      { command: "menu", description: "Show menu buttons" },
      { command: "deposit", description: "Deposit via chat" },
      { command: "withdraw", description: "Withdraw via chat" },
      { command: "balance", description: "Check wallet balance" },
      { command: "cancel", description: "Cancel deposit/withdraw" },
      { command: "support", description: "Contact support team" },
    ];
    await this.api("setMyCommands", { commands });
    await this.api("setChatMenuButton", {
      menu_button: {
        type: "web_app",
        text: "🎮 Play Bingo",
        web_app: { url: this.buildAppLink("/") },
      },
    });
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
    if (update.callback_query) {
      await this.handleCallback(update.callback_query);
      return;
    }
    const msg = update.message;
    if (!msg?.from) return;

    const chatId = String(msg.chat.id);

    if (this.supportEnabled && chatId === this.supportGroupId) {
      await this.handleSupportGroupMessage(msg);
      return;
    }

    if (!isPrivateChat(chatId)) return;

    const userId = msg.from.id;

    if (msg.contact) {
      await this.handleContact(chatId, msg.from, msg.contact);
      return;
    }

    const text = msg.text?.trim() ?? "";

    if (text.startsWith("/")) {
      await this.handlePlayerCommand(chatId, userId, msg.from, text);
      return;
    }

    // Allow typing a phone number when the reply-keyboard Share button is missing/hidden.
    if (!this.players.isRegistered(`tg_${userId}`)) {
      const typedPhone = extractEthiopianPhone(text);
      if (typedPhone) {
        await this.registerPlayer(chatId, msg.from, typedPhone);
        return;
      }
      // Any other text from unregistered users → re-show share keyboard.
      await this.sendSharePhonePrompt(chatId, msg.from);
      return;
    }

    if (this.walletFlow?.hasActiveSession(chatId)) {
      const handled = await this.walletFlow.handleMessage(
        chatId,
        `tg_${userId}`,
        this.playerDisplayName(msg.from),
        text,
        this.resolveLocale(msg.from)
      );
      if (handled) return;
    }

    if (this.supportStore.isInSupportMode(chatId)) {
      await this.forwardPlayerSupportMessage(chatId, userId, msg.from, text);
      return;
    }

    // Typing in chat without a button → open deposit (amount, SMS, or plain text).
    if (this.walletFlow && text.length > 0) {
      await this.walletFlow.handleFreeTextAsDeposit(
        chatId,
        `tg_${userId}`,
        this.playerDisplayName(msg.from),
        text,
        this.resolveLocale(msg.from)
      );
      return;
    }

    await this.sendPlayerMenu(chatId, userId, msg.from, msg.from.first_name ?? "Player");
  }

  private async handlePlayerCommand(
    chatId: string,
    userId: number,
    from: TgUser,
    text: string
  ): Promise<void> {
    const parts = text.split(/\s+/);
    /** Telegram often sends `/deposit@MyBot` — strip the @bot suffix. */
    const lower = (parts[0] ?? "").toLowerCase().replace(/@\w+$/, "");
    const startPayload = parts.slice(1).join(" ").trim();
    const locale = this.resolveLocale(from);

    if (lower === "/support") {
      this.walletFlow?.cancel(chatId);
      await this.enterSupportMode(chatId, from);
      return;
    }

    if (lower === "/cancel") {
      if (this.walletFlow?.hasActiveSession(chatId)) {
        this.walletFlow.cancel(chatId);
        await this.reply(
          chatId,
          locale === "am" ? "ተሰርዟል። /menu ይጠቀሙ።" : "Cancelled. Use /menu anytime."
        );
      } else {
        await this.reply(
          chatId,
          locale === "am" ? "ምንም ንቁ ጥያቄ የለም።" : "Nothing to cancel."
        );
      }
      return;
    }

    if (lower === "/deposit") {
      this.supportStore.exitSupportMode(chatId);
      if (!this.walletFlow) {
        await this.sendRendered(chatId, "bot_unknown_command", {}, locale);
        return;
      }
      await this.walletFlow.startDeposit(chatId, `tg_${userId}`, locale);
      return;
    }

    if (lower === "/withdraw") {
      this.supportStore.exitSupportMode(chatId);
      if (!this.walletFlow) {
        await this.sendRendered(chatId, "bot_unknown_command", {}, locale);
        return;
      }
      await this.walletFlow.startWithdraw(chatId, `tg_${userId}`, locale);
      return;
    }

    if (lower === "/start" || lower === "/menu") {
      this.walletFlow?.cancel(chatId);
      if (startPayload?.toLowerCase() === "support") {
        await this.enterSupportMode(chatId, from);
        return;
      }

      if (startPayload?.startsWith("ref_") && this.referralStore) {
        const refereeId = `tg_${userId}`;
        this.referralStore.attachReferrer(refereeId, startPayload, this.wallet);
      }

      this.supportStore.exitSupportMode(chatId);

      // Deep link from mini app: show share-phone keyboard last so it stays visible.
      if (startPayload?.toLowerCase() === "register" && !this.players.isRegistered(`tg_${userId}`)) {
        await this.sendPlayerMenu(chatId, userId, from, from.first_name ?? "Player", true);
        await this.sendSharePhonePrompt(chatId, from);
        return;
      }

      await this.sendPlayerMenu(chatId, userId, from, from.first_name ?? "Player", false, startPayload || undefined);
      return;
    }

    if (lower === "/balance") {
      await this.sendBalance(chatId, userId, from);
      return;
    }

    if (this.isAdmin(chatId, userId)) {
      await this.handleAdminCommand(chatId, text, from);
    } else if (lower === "/set" || lower === "/get" || lower === "/missing" || lower === "/changelog") {
      await this.sendRendered(chatId, "bot_admin_only", {}, locale);
    } else {
      await this.sendRendered(chatId, "bot_unknown_command", {}, locale);
    }
  }

  private async enterSupportMode(chatId: string, from: TgUser): Promise<void> {
    const locale = this.resolveLocale(from);
    if (!this.supportEnabled) {
      await this.sendRendered(chatId, "bot_support_unavailable", {}, locale);
      return;
    }

    this.supportStore.enterSupportMode(chatId);
    const name = this.playerDisplayName(from);
    await this.sendRendered(
      chatId,
      "bot_support_enter",
      {
        firstName: escapeHtml(name),
        username: from.username ? `@${escapeHtml(from.username)}` : "",
        phone: "",
      },
      locale
    );
  }

  private async forwardPlayerSupportMessage(
    chatId: string,
    userId: number,
    from: TgUser,
    text: string
  ): Promise<void> {
    if (!this.supportEnabled) return;
    const locale = this.resolveLocale(from);

    const result = await this.supportService.sendPlayerMessage({
      playerId: `tg_${userId}`,
      telegramUserId: userId,
      playerName: this.playerDisplayName(from),
      username: from.username,
      text,
      channel: "telegram",
    });

    if (!result.ok) {
      await this.sendRendered(chatId, "bot_support_relay_failed", {}, locale);
      return;
    }

    await this.sendRendered(chatId, "bot_support_sent_ack", {}, locale);
  }

  private async handleSupportGroupMessage(msg: TgMessage): Promise<void> {
    if (!this.supportGroupId || !msg.from) return;

    const text = msg.text?.trim() ?? "";
    const replyToId = msg.reply_to_message?.message_id;
    if (!replyToId) {
      if (text.startsWith("/")) return;
      await this.sendGroupTemplate(this.supportGroupId, "support_group_reply_hint", {}, msg.message_id);
      return;
    }

    const result = await this.supportService.handleAgentGroupReply({
      replyToMessageId: replyToId,
      replyMessageId: msg.message_id,
      agentUserId: msg.from.id,
      agentLabel: this.agentLabel(msg.from),
      text,
    });

    if (!result.handled) return;

    if (result.warn === "ticket_not_found") {
      await this.sendGroupTemplate(
        this.supportGroupId,
        "support_group_ticket_not_found",
        {},
        msg.message_id
      );
      return;
    }

    if (result.warn === "empty") {
      await this.sendGroupTemplate(this.supportGroupId, "support_group_text_only", {}, msg.message_id);
      return;
    }

    if (text && text.toLowerCase() !== "/close") {
      await this.sendGroupTemplate(this.supportGroupId, "support_group_sent_ack", {}, msg.message_id);
    }
  }

  private async sendGroupTemplate(
    chatId: string,
    templateId: string,
    vars: Record<string, string | number>,
    replyToMessageId: number
  ): Promise<void> {
    const rendered = this.renderTemplate(templateId, vars, "en");
    await this.sendMessageGetId(chatId, rendered.text, { replyToMessageId });
  }

  private async handleContact(chatId: string, from: TgUser, contact: TgContact): Promise<void> {
    const locale = this.resolveLocale(from);
    const playerName = [from.first_name, from.last_name].filter(Boolean).join(" ") || "Player";
    if (contact.user_id && contact.user_id !== from.id) {
      this.registrationAttempts?.record({
        playerId: `tg_${from.id}`,
        telegramUserId: from.id,
        playerName,
        phone: contact.phone_number?.trim() || null,
        status: "failed",
        failureReason: "wrong_contact_user",
        failureDetail: "Shared a contact that does not belong to this Telegram user",
        source: "bot",
      });
      await this.sendRendered(chatId, "bot_contact_wrong_user", {}, locale);
      return;
    }

    const phone = contact.phone_number?.trim();
    if (!phone) {
      this.registrationAttempts?.record({
        playerId: `tg_${from.id}`,
        telegramUserId: from.id,
        playerName,
        phone: null,
        status: "failed",
        failureReason: "no_phone_in_contact",
        failureDetail: "Telegram contact payload had no phone_number",
        source: "bot",
      });
      await this.sendRendered(chatId, "bot_contact_no_phone", {}, locale);
      await this.sendSharePhonePrompt(chatId, from);
      return;
    }

    await this.registerPlayer(chatId, from, phone, contact.first_name, contact.last_name);
  }

  private async registerPlayer(
    chatId: string,
    from: TgUser,
    phone: string,
    contactFirstName?: string,
    contactLastName?: string
  ): Promise<void> {
    const locale = this.resolveLocale(from);
    const playerName =
      [contactFirstName ?? from.first_name, contactLastName ?? from.last_name].filter(Boolean).join(" ") ||
      "Player";
    const normalized = normalizePlayerPhone(phone);
    if (!normalized) {
      this.registrationAttempts?.record({
        playerId: `tg_${from.id}`,
        telegramUserId: from.id,
        playerName,
        phone,
        status: "failed",
        failureReason: "invalid_phone",
        failureDetail: "Phone failed Ethiopian mobile format validation",
        source: "bot",
      });
      await this.reply(
        chatId,
        locale === "am"
          ? "ትክክለኛ የኢትዮጵያ ስልክ ቁጥር ያስገቡ። ምሳሌዎች፡ <code>0912345678</code>፣ <code>912345678</code>፣ <code>+251912345678</code>።"
          : "Please send a valid Ethiopian mobile number. Examples: <code>0912345678</code>, <code>912345678</code>, <code>+251912345678</code>."
      );
      await this.sendSharePhonePrompt(chatId, from);
      return;
    }

    let record;
    try {
      record = this.players.register({
        telegramUserId: from.id,
        phone: normalized,
        firstName: contactFirstName ?? from.first_name ?? "Player",
        lastName: contactLastName ?? from.last_name,
        username: from.username,
      });
    } catch (err) {
      if (err instanceof DuplicatePhoneError) {
        this.registrationAttempts?.record({
          playerId: `tg_${from.id}`,
          telegramUserId: from.id,
          playerName,
          phone: normalized,
          status: "failed",
          failureReason: "duplicate_phone",
          failureDetail: err.message,
          source: "bot",
        });
        await this.reply(
          chatId,
          locale === "am"
            ? `ይህ ስልክ ቁጥር (<code>${escapeHtml(normalized)}</code>) አስቀድሞ በሌላ ቴሌግራም መለያ ተመዝግቧል። የራስዎን ስልክ ያጋሩ ወይም ድጋፍን ያነጋግሩ።`
            : `Phone <code>${escapeHtml(normalized)}</code> is already registered to another Telegram account. Share your own number, or contact support.`
        );
        await this.sendSharePhonePrompt(chatId, from);
        return;
      }
      if (err instanceof InvalidPhoneError) {
        this.registrationAttempts?.record({
          playerId: `tg_${from.id}`,
          telegramUserId: from.id,
          playerName,
          phone,
          status: "failed",
          failureReason: "invalid_phone",
          failureDetail: err.message,
          source: "bot",
        });
        await this.sendSharePhonePrompt(chatId, from);
        return;
      }
      if (err instanceof InvalidNameError) {
        this.registrationAttempts?.record({
          playerId: `tg_${from.id}`,
          telegramUserId: from.id,
          playerName,
          phone: normalized,
          status: "failed",
          failureReason: "invalid_name",
          failureDetail: err.message,
          source: "bot",
        });
        await this.reply(
          chatId,
          locale === "am" ? "ትክክለኛ ስም ያስገቡ።" : "Please provide a valid name."
        );
        await this.sendSharePhonePrompt(chatId, from);
        return;
      }
      this.registrationAttempts?.record({
        playerId: `tg_${from.id}`,
        telegramUserId: from.id,
        playerName,
        phone: normalized,
        status: "failed",
        failureReason: "server_error",
        failureDetail: err instanceof Error ? err.message : "Unknown registration error",
        source: "bot",
      });
      throw err;
    }

    this.registrationAttempts?.record({
      playerId: record.playerId,
      telegramUserId: from.id,
      playerName: [record.firstName, record.lastName].filter(Boolean).join(" "),
      phone: record.phone,
      status: "success",
      source: "bot",
    });

    this.wallet.ensurePlayerBalance(record.playerId);

    await this.sendRendered(
      chatId,
      "bot_welcome_registered",
      {
        firstName: escapeHtml(record.firstName),
        phone: escapeHtml(normalized),
        username: from.username ? `@${escapeHtml(from.username)}` : "",
        balance: String(this.wallet.getBalance(record.playerId)),
      },
      locale
    );
    await this.sendPlayerMenu(chatId, from.id, from, record.firstName, true);
  }

  private async sendSharePhonePrompt(chatId: string, from: TgUser): Promise<void> {
    const locale = this.resolveLocale(from);
    const rendered = this.renderTemplate("bot_share_phone_prompt", {}, locale);
    const shareLabel = locale === "am" ? "📱 ስልክ ያጋሩ" : "📱 Share phone";
    const text =
      rendered.text ||
      (locale === "am"
        ? "📱 <b>በስልክዎ ይመዝገቡ</b>\n\nከታች ያለውን <b>ስልክ ያጋሩ</b> ይጫኑ፣ ወይም ቁጥርዎን ይጻፉ።"
        : "📱 <b>Register with your phone</b>\n\nTap <b>Share phone</b> below, or type your number.");
    const replyMarkup = {
      keyboard: [[{ text: shareLabel, request_contact: true }]],
      resize_keyboard: true,
      one_time_keyboard: false,
      is_persistent: true,
      input_field_placeholder:
        locale === "am" ? "ስልክ ያጋሩ ወይም ቁጥር ይጻፉ" : "Share phone or type your number",
    };

    for (let attempt = 0; attempt < 3; attempt++) {
      const result = await this.apiCall<{ message_id: number }>("sendMessage", {
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        reply_markup: replyMarkup,
      });
      if (result) {
        if (this.messageLog) {
          appendSingleTelegramDelivery(this.messageLog, {
            playerId: `tg_${from.id}`,
            chatId,
            ok: true,
            html: text,
            source: "bot",
            templateId: "bot_share_phone_prompt",
            trigger: "bot",
            playersById: new Map(this.players.list().map((p) => [p.playerId, p])),
          });
        }
        return;
      }
      await sleep(400 * (attempt + 1));
    }

    // Last-resort fallback through reply() helper.
    await this.reply(chatId, text, { requestContact: true });
  }

  private async handleCallback(query: TgCallbackQuery): Promise<void> {
    const chatId = query.message ? String(query.message.chat.id) : String(query.from.id);
    const data = query.data ?? "";

    if (data === "lang:en" || data === "lang:am") {
      const locale: TelegramLocale = data === "lang:en" ? "en" : "am";
      this.localeStore?.set(query.from.id, locale);
      await this.api("answerCallbackQuery", {
        callback_query_id: query.id,
        text: locale === "en" ? "✓ English" : "✓ አማርኛ",
      });
      const registered = this.players.isRegistered(`tg_${query.from.id}`);
      await this.sendPlayerMenu(
        chatId,
        query.from.id,
        query.from,
        query.from.first_name ?? "Player",
        registered,
        undefined,
        query.message?.message_id
      );
      return;
    }

    await this.api("answerCallbackQuery", { callback_query_id: query.id });

    if (data === "share_phone" || data === "register") {
      await this.sendSharePhonePrompt(chatId, query.from);
      return;
    }

    if (data === "menu") {
      this.supportStore.exitSupportMode(chatId);
      await this.sendPlayerMenu(
        chatId,
        query.from.id,
        query.from,
        query.from.first_name ?? "Player",
        false,
        undefined,
        query.message?.message_id
      );
      return;
    }

    if (data === "support") {
      await this.enterSupportMode(chatId, query.from);
      return;
    }

    if (data === "balance") {
      await this.sendBalance(chatId, query.from.id, query.from);
      return;
    }

    if (data === "deposit") {
      this.supportStore.exitSupportMode(chatId);
      if (!this.walletFlow) {
        await this.reply(chatId, "Deposit is temporarily unavailable. Try /deposit later.");
        return;
      }
      await this.walletFlow.startDeposit(chatId, `tg_${query.from.id}`, this.resolveLocale(query.from));
      return;
    }

    if (data === "withdraw") {
      this.supportStore.exitSupportMode(chatId);
      if (!this.walletFlow) {
        await this.reply(chatId, "Withdraw is temporarily unavailable. Try /withdraw later.");
        return;
      }
      await this.walletFlow.startWithdraw(chatId, `tg_${query.from.id}`, this.resolveLocale(query.from));
      return;
    }
  }

  private async sendPlayerMenu(
    chatId: string,
    telegramUserId: number | TgUser,
    from: TgUser,
    firstName: string,
    skipRegisterPrompt = false,
    startPayload?: string,
    editMessageId?: number
  ): Promise<void> {
    if (startPayload?.toLowerCase() === "support") {
      return;
    }

    const userId = typeof telegramUserId === "number" ? telegramUserId : telegramUserId.id;
    const locale = this.resolveLocale(from);
    const playerId = `tg_${userId}`;
    const registered = this.players.isRegistered(playerId);
    const balance = this.wallet.getBalance(playerId);
    const record = this.players.get(playerId);

    const templateId = registered ? "bot_menu_registered" : "bot_menu_unregistered";
    const rendered = this.renderTemplate(
      templateId,
      {
        firstName: escapeHtml(firstName),
        username: from.username ? `@${escapeHtml(from.username)}` : "",
        phone: record?.phone ? escapeHtml(record.phone) : "",
        balance: String(balance),
        game_status: "—",
      },
      locale,
      startPayload
    );

    const result = editMessageId
      ? await this.apiCall<boolean>("editMessageText", {
          chat_id: chatId,
          message_id: editMessageId,
          text: prepareTelegramCaption(rendered.text) || "…",
          parse_mode: "HTML",
          reply_markup: rendered.replyMarkup ?? { inline_keyboard: [] },
        })
      : await this.sendHtmlOrMedia(chatId, rendered.text, {
          replyMarkup: rendered.replyMarkup ?? { inline_keyboard: [] },
        });
    if (this.messageLog) {
      appendSingleTelegramDelivery(this.messageLog, {
        playerId,
        chatId,
        ok: result !== null,
        html: prepareTelegramCaption(rendered.text),
        source: "bot",
        templateId,
        trigger: "bot",
        playersById: new Map(this.players.list().map((p) => [p.playerId, p])),
      });
    }

    if (!registered && !skipRegisterPrompt) {
      // Contact keyboard must be a separate message (can't mix with inline menu buttons).
      await this.sendSharePhonePrompt(chatId, from);
    }
  }

  private async sendBalance(chatId: string, telegramUserId: number, from: TgUser): Promise<void> {
    const locale = this.resolveLocale(from);
    const playerId = `tg_${telegramUserId}`;
    if (!this.players.isRegistered(playerId)) {
      await this.sendSharePhonePrompt(chatId, from);
      return;
    }
    const snap = this.wallet.getSnapshot(playerId);
    const record = this.players.get(playerId);
    const pending = snap.pendingDeposits.length;
    const pendingDeposits =
      pending > 0
        ? locale === "am"
          ? `\nበመጠባበቅ ላይ ያሉ ተቀማጮች፡ ${pending}`
          : `\nPending deposits: ${pending}`
        : "";
    await this.sendRendered(
      chatId,
      "bot_balance",
      {
        balance: String(snap.balance),
        pendingDeposits,
        username: record?.username ? `@${escapeHtml(record.username)}` : "",
        phone: record?.phone ? escapeHtml(record.phone) : "",
      },
      locale
    );
  }

  private async handleAdminCommand(chatId: string, text: string, from: TgUser): Promise<void> {
    const [rawCommand, ...rest] = text.split(/\s+/);
    const command = (rawCommand ?? "").toLowerCase().replace(/@\w+$/, "");
    const args = rest.join(" ").trim();

    try {
      if (command === "/start") {
        await this.reply(
          chatId,
          "Bingo Champ <b>admin</b> commands:\n\n/set &lt;path&gt; &lt;value&gt;\n/get &lt;path&gt;\n/missing\n/changelog [n]"
        );
        return;
      }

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
          await this.reply(chatId, "Usage: /set &lt;path&gt; &lt;value&gt;");
          return;
        }
        const path = args.slice(0, space).trim();
        const valueRaw = args.slice(space + 1).trim();
        const actor = from.username ? `@${from.username}` : `tg:${from.id}`;
        this.settings.setPath(path, valueRaw, actor, "telegram");
        const updated = this.settings.getPath(path);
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

  private playerDisplayName(from: TgUser): string {
    const full = [from.first_name, from.last_name].filter(Boolean).join(" ").trim();
    return full || from.username || "Player";
  }

  private agentLabel(from: TgUser): string {
    return from.username ? `@${from.username}` : this.playerDisplayName(from);
  }

  private buildAppLink(path = "/", startPayload?: string): string {
    const root = this.webAppUrl.replace(/\/$/, "");
    const url = new URL(path.startsWith("/") ? `${root}${path}` : `${root}/${path}`);

    const payload = startPayload?.trim();
    if (!payload) return url.toString();

    if (payload.startsWith("ref_")) {
      url.searchParams.set("ref", payload);
      return url.toString();
    }

    switch (payload.toLowerCase()) {
      case "register":
        url.searchParams.set("register", "1");
        break;
      case "wallet":
      case "deposit":
        url.searchParams.set("tab", "wallet");
        url.searchParams.set("action", "deposit");
        break;
      case "withdraw":
        url.searchParams.set("tab", "wallet");
        url.searchParams.set("action", "withdraw");
        break;
      case "jackpot":
        url.searchParams.set("tab", "jackpot");
        break;
      case "trends":
      case "leaderboard":
        url.searchParams.set("tab", "trends");
        break;
      case "profile":
        url.searchParams.set("tab", "profile");
        break;
      default:
        break;
    }

    return url.toString();
  }

  private async reply(
    chatId: string,
    text: string,
    opts?: { requestContact?: boolean; replyMarkup?: Record<string, unknown> }
  ): Promise<void> {
    const reply_markup = opts?.requestContact
      ? {
          keyboard: [[{ text: "📱 Share phone", request_contact: true }]],
          resize_keyboard: true,
          one_time_keyboard: false,
          is_persistent: true,
        }
      : opts?.replyMarkup;

    await this.api("sendMessage", {
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      ...(reply_markup ? { reply_markup } : {}),
    });
  }

  private async sendMessageGetId(
    chatId: string,
    text: string,
    opts?: { replyToMessageId?: number }
  ): Promise<number | null> {
    const body: Record<string, unknown> = {
      chat_id: chatId,
      text,
      parse_mode: "HTML",
    };
    if (opts?.replyToMessageId) {
      body.reply_to_message_id = opts.replyToMessageId;
    }
    const result = await this.apiCall<{ message_id: number }>("sendMessage", body);
    return result?.message_id ?? null;
  }

  private async sendHtmlOrMedia(
    chatId: string,
    rawHtml: string,
    opts?: { replyMarkup?: unknown }
  ): Promise<{ message_id: number } | boolean | null> {
    const media = extractFirstBcAttachment(rawHtml);
    const text = prepareTelegramCaption(rawHtml);
    if (!text && !media) return null;

    if (media) {
      const file = readBroadcastAttachmentFile(media.id);
      if (file) {
        const form = new FormData();
        form.append("chat_id", chatId);
        const isVideo = media.kind === "video";
        const isDoc = media.kind === "document";
        const method = isVideo ? "sendVideo" : isDoc ? "sendDocument" : "sendPhoto";
        const field = isVideo ? "video" : isDoc ? "document" : "photo";
        form.append(
          field,
          new Blob([Uint8Array.from(file.buffer)], { type: file.mime }),
          media.fileName || file.fileName
        );
        if (text) {
          // Telegram caption limit is 1024 chars
          form.append("caption", text.slice(0, 1024));
          form.append("parse_mode", "HTML");
        }
        if (opts?.replyMarkup) {
          form.append("reply_markup", JSON.stringify(opts.replyMarkup));
        }
        return this.apiForm<{ message_id: number }>(method, form);
      }
    }

    if (!text) return null;
    return this.apiCall<{ message_id: number }>("sendMessage", {
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      ...(opts?.replyMarkup ? { reply_markup: opts.replyMarkup } : {}),
    });
  }

  private async api(method: string, body: Record<string, unknown>): Promise<void> {
    await this.apiCall(method, body);
  }

  private async apiForm<T>(method: string, form: FormData): Promise<T | null> {
    try {
      const res = await fetch(`${BOT_API}/bot${this.botToken}/${method}`, {
        method: "POST",
        body: form,
      });
      const data = (await res.json()) as { ok: boolean; result?: T; description?: string };
      if (!data.ok) {
        console.error(`Telegram ${method} failed:`, data.description ?? res.status);
        return null;
      }
      return data.result ?? null;
    } catch (err) {
      console.error(`Telegram ${method} error:`, err);
      return null;
    }
  }

  private async apiCall<T>(method: string, body: Record<string, unknown>): Promise<T | null> {
    try {
      const res = await fetch(`${BOT_API}/bot${this.botToken}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { ok: boolean; result?: T; description?: string };
      if (!data.ok) {
        console.warn(`[telegram-bot] ${method} failed:`, data.description ?? res.status);
        return null;
      }
      return data.result ?? null;
    } catch (err) {
      console.warn(`[telegram-bot] ${method} error:`, err instanceof Error ? err.message : err);
      return null;
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractEthiopianPhone(text: string): string | null {
  const compact = text.replace(/[^\d+]/g, "");
  return normalizePlayerPhone(compact);
}

export function parseTelegramAdminIds(raw: string | undefined): Set<string> {
  return parseTelegramIdSet(raw);
}

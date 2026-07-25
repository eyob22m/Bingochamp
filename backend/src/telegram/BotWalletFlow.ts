import type { PaymentAccount } from "../paymentAccounts.js";
import { toPlayerPaymentConfig } from "../paymentAccounts.js";
import type { DepositVerificationService } from "../payments/DepositVerificationService.js";
import { extractTransactionReference } from "../payments/verification-engine/transactionReference.js";
import { parseCbeIncomingSms } from "../payments/sms/cbeParser.js";
import { parseTelebirrIncomingSms } from "../payments/sms/telebirrParser.js";
import type { PlayerRegistry } from "../players/PlayerRegistry.js";
import type { WalletStore } from "../wallet/WalletStore.js";
import type { DepositRequest, PaymentMethod, WithdrawalRequest, WalletSnapshot } from "../wallet/types.js";
import type { TelegramLocale } from "../notifications/telegramTemplates.js";
import { escapeHtml } from "./supportRelay.js";
import { BotWalletSessions, type BotWalletSession } from "./BotWalletSessions.js";

export interface BotWalletFlowDeps {
  wallet: WalletStore;
  players: PlayerRegistry;
  sessions: BotWalletSessions;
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
  reply: (
    chatId: string,
    html: string,
    opts?: { replyMarkup?: Record<string, unknown> }
  ) => Promise<void>;
  notifyPlayer?: (playerId: string, snapshot: WalletSnapshot) => void;
}

function normalizeWithdrawPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("251") && digits.length >= 12) return digits.slice(-9);
  if (digits.startsWith("0") && digits.length >= 10) return digits.slice(-9);
  return digits.slice(-9);
}

function formatDisplayPhone(phone: string): string {
  const local = normalizeWithdrawPhone(phone);
  if (local.length === 9 && local.startsWith("9")) return `0${local}`;
  return phone.trim();
}

function parseAmount(text: string): number | null {
  const cleaned = text.replace(/,/g, "").trim();
  const match = /(?:^|\s)(\d+(?:\.\d{1,2})?)(?:\s|$)/.exec(cleaned);
  if (!match?.[1]) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value);
}

function inferDepositMethod(text: string): PaymentMethod | null {
  const trimmed = text.trim();
  if (parseTelebirrIncomingSms(trimmed)) return "TeleBirr";
  if (parseCbeIncomingSms(trimmed)) return "CBE";
  if (/telebirr|ethio\s*telecom|ethiotelecom|ቴሌብር/i.test(trimmed)) return "TeleBirr";
  if (/\bcbe\b|commercial\s+bank|combank|\bFT\d{5,}/i.test(trimmed)) return "CBE";

  const bare = trimmed.replace(/\s+/g, "");
  if (/^FT\d{5,}/i.test(bare)) return "CBE";
  if (/^[A-Z]{2}\d{2}[A-Z0-9]{4,}/i.test(bare)) return "TeleBirr";

  const telebirr = extractTransactionReference(trimmed, "telebirr");
  const cbe = extractTransactionReference(trimmed, "cbe");
  if (telebirr && !cbe) return "TeleBirr";
  if (cbe && !telebirr) return "CBE";
  if (telebirr?.source === "telebirr_sms") return "TeleBirr";
  if (cbe?.source === "cbe_sms") return "CBE";
  return null;
}

function parseMethodChoice(text: string): PaymentMethod | null {
  const lower = text.trim().toLowerCase();
  if (lower === "1" || lower.includes("telebirr") || lower.includes("tele") || lower === "t") {
    return "TeleBirr";
  }
  if (lower === "2" || lower.includes("cbe") || lower === "c") {
    return "CBE";
  }
  return null;
}

function looksLikeDepositProof(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 6) return false;
  if (inferDepositMethod(trimmed)) return true;
  if (extractTransactionReference(trimmed, "telebirr")) return true;
  if (extractTransactionReference(trimmed, "cbe")) return true;
  return /transaction|txn|ref\.?\s*no|ደረሰኝ|ተላልፏል|transferred|you have paid|successfully/i.test(
    trimmed
  );
}

function depositInstructionsHtml(accounts: PaymentAccount[], locale: TelegramLocale): string {
  const config = toPlayerPaymentConfig(accounts);
  const lines: string[] = [];
  if (locale === "am") {
    lines.push("<b>ተቀማጭ / Deposit</b>");
    lines.push("");
    lines.push("ከታች ወደ አንዱ መለያ ገንዘብ ይላኩ፣ ከዚያ መጠኑን ይላኩ።");
    lines.push("ቁጥሩን ለመቅዳት፡ ቁጥሩን ይንኩ ወይም <b>Copy</b> ይጫኑ።");
  } else {
    lines.push("<b>Deposit</b>");
    lines.push("");
    lines.push("Send money to one of these accounts, then reply with the amount.");
    lines.push("To copy a number: tap it, or use the <b>Copy</b> button below.");
  }

  for (const acct of config.accounts) {
    lines.push("");
    lines.push(`<b>${escapeHtml(acct.label)}</b>`);
    // Number alone in <code> so Telegram shows tap-to-copy.
    lines.push(`<code>${escapeHtml(acct.account.trim())}</code>`);
    if (acct.name) lines.push(`👤 ${escapeHtml(acct.name)}`);
  }

  lines.push("");
  if (locale === "am") {
    lines.push("መጠን ይላኩ (ለምሳሌ <code>100</code>)");
    lines.push("ለመሰረዝ፡ /cancel");
  } else {
    lines.push("Reply with the amount (e.g. <code>100</code>).");
    lines.push("Cancel anytime: /cancel");
  }
  return lines.join("\n");
}

/** One-tap clipboard buttons (Telegram copy_text). */
function depositCopyKeyboard(
  accounts: PaymentAccount[],
  locale: TelegramLocale
): { inline_keyboard: Array<Array<Record<string, unknown>>> } {
  const config = toPlayerPaymentConfig(accounts);
  const rows: Array<Array<Record<string, unknown>>> = [];
  for (const acct of config.accounts) {
    const number = acct.account.trim().slice(0, 256);
    if (!number) continue;
    const prefix = locale === "am" ? "📋 Copy" : "📋 Copy";
    rows.push([
      {
        text: `${prefix} ${acct.label}`.slice(0, 64),
        copy_text: { text: number },
      },
    ]);
  }
  return { inline_keyboard: rows };
}

/**
 * Chatbox deposit/withdraw flow — reuses WalletStore + DepositVerificationService
 * (same path as the mini app).
 */
export class BotWalletFlow {
  constructor(private readonly deps: BotWalletFlowDeps) {}

  hasActiveSession(chatId: string): boolean {
    return Boolean(this.deps.sessions.get(chatId));
  }

  cancel(chatId: string): void {
    this.deps.sessions.clear(chatId);
  }

  async startDeposit(chatId: string, playerId: string, locale: TelegramLocale): Promise<void> {
    if (this.deps.getPayoutRules().depositsEnabled === false) {
      await this.deps.reply(
        chatId,
        "⚠️ Deposits are currently unavailable. Please try again later."
      );
      return;
    }
    if (!this.deps.players.isRegistered(playerId)) {
      await this.deps.reply(
        chatId,
        locale === "am"
          ? "መጀመሪያ ስልክዎን ያጋሩ (/start → Share phone)።"
          : "Please register first: open /start and share your phone contact."
      );
      return;
    }

    const accounts = this.deps.getPaymentAccounts().filter((a) => a.visible && a.account.trim());
    if (accounts.length === 0) {
      await this.deps.reply(
        chatId,
        locale === "am" ? "ተቀማጭ መለያ አልተዋቀረም። ድጋፍን ያነጋግሩ።" : "Deposit accounts are not configured. Contact support."
      );
      return;
    }

    this.deps.sessions.set(chatId, { step: "deposit_amount" });
    await this.deps.reply(chatId, depositInstructionsHtml(accounts, locale), {
      replyMarkup: depositCopyKeyboard(accounts, locale),
    });
  }

  /**
   * Free-text chat (no Deposit button): open deposit, and if they already sent
   * an amount or SMS/txn, continue from that message.
   */
  async handleFreeTextAsDeposit(
    chatId: string,
    playerId: string,
    fromName: string,
    text: string,
    locale: TelegramLocale
  ): Promise<void> {
    const trimmed = text.trim();
    const amountOnly = parseAmount(trimmed);
    const looksLikeProof = looksLikeDepositProof(trimmed);

    if (looksLikeProof) {
      await this.startDeposit(chatId, playerId, locale);
      const session = this.deps.sessions.get(chatId);
      if (!session) return;
      this.deps.sessions.set(chatId, { ...session, proofText: trimmed });
      await this.deps.reply(
        chatId,
        locale === "am"
          ? "SMS/የግብይት ቁጥር ተቀብለናል። አሁን መጠኑን ይላኩ (ለምሳሌ <code>100</code>)።"
          : "Got your SMS/transaction ID. Now reply with the amount (e.g. <code>100</code>)."
      );
      return;
    }

    await this.startDeposit(chatId, playerId, locale);
    if (amountOnly != null) {
      await this.handleMessage(chatId, playerId, fromName, trimmed, locale);
    }
  }

  async startWithdraw(chatId: string, playerId: string, locale: TelegramLocale): Promise<void> {
    const rules = this.deps.getPayoutRules();
    if (rules.withdrawalsEnabled === false) {
      await this.deps.reply(
        chatId,
        "⚠️ Withdrawals are currently unavailable. Please try again later."
      );
      return;
    }
    const unlockMin =
      typeof rules.minDepositToUnlock === "number" && Number.isFinite(rules.minDepositToUnlock)
        ? Math.max(0, Math.round(rules.minDepositToUnlock))
        : 100;
    if (!this.deps.wallet.hasUnlockedWithdrawals(playerId, unlockMin)) {
      const snap = this.deps.wallet.getSnapshot(playerId);
      await this.deps.reply(
        chatId,
        locale === "am"
          ? [
              "🔒 <b>ሽልማት ተቆልፏል!</b>",
              "",
              `በዋሌትዎ <b>${snap.withdrawableBalance}</b> ብር አለ። ገንዘብዎን ለመክፈት አሁን የመጀመሪያ ተቀማጭ ያድርጉ!`,
              "",
              "🎁 ቦነስ፡ 30% የተቀማጭ ማትች በራስ-ሰር!",
              "",
              `ተቀማጭ ለመጀመር /deposit ይላኩ (ዝቅተኛ ${unlockMin} ብር)።`,
            ].join("\n")
          : [
              "🔒 <b>Winnings Locked!</b>",
              "",
              `You have <b>${snap.withdrawableBalance}</b> Birr waiting in your wallet. Make your first deposit now to unlock your cash instantly!`,
              "",
              "🎁 Bonus: We will give you 30% deposit Match automatically!",
              "",
              `Send /deposit to claim (min ${unlockMin} ETB).`,
            ].join("\n")
      );
      return;
    }
    const profile = this.deps.players.get(playerId);
    if (!profile?.phone?.trim()) {
      await this.deps.reply(
        chatId,
        locale === "am"
          ? "መጀመሪያ ስልክዎን ያጋሩ (/start → Share phone)።"
          : "Please register first: open /start and share your phone contact."
      );
      return;
    }

    const snap = this.deps.wallet.getSnapshot(playerId);
    this.deps.sessions.set(chatId, { step: "withdraw_amount" });
    await this.deps.reply(
      chatId,
      locale === "am"
        ? [
            "<b>ማውጣት / Withdraw</b>",
            "",
            `ሊወጣ የሚችል ቀሪ፡ <b>${snap.withdrawableBalance}</b> ብር`,
            `ገንዘብ የሚላከው ወደ የተመዘገበ ስልክዎ ብቻ፡ <code>${escapeHtml(formatDisplayPhone(profile.phone))}</code>`,
            "",
            `መጠን ይላኩ (ዝቅተኛ ${rules.minWithdrawal} ብር)።`,
            "ለመሰረዝ፡ /cancel",
          ].join("\n")
        : [
            "<b>Withdraw</b>",
            "",
            `Withdrawable: <b>${snap.withdrawableBalance}</b> ETB`,
            `Payouts go only to your registered phone: <code>${escapeHtml(formatDisplayPhone(profile.phone))}</code>`,
            "",
            `Reply with the amount (min ${rules.minWithdrawal} ETB).`,
            "Cancel anytime: /cancel",
          ].join("\n")
    );
  }

  async handleMessage(
    chatId: string,
    playerId: string,
    fromName: string,
    text: string,
    locale: TelegramLocale
  ): Promise<boolean> {
    const session = this.deps.sessions.get(chatId);
    if (!session) return false;

    const lower = text.trim().toLowerCase();
    if (lower === "/cancel" || lower === "cancel") {
      this.deps.sessions.clear(chatId);
      await this.deps.reply(
        chatId,
        locale === "am" ? "ተሰርዟል። /menu ይጠቀሙ።" : "Cancelled. Use /menu anytime."
      );
      return true;
    }

    switch (session.step) {
      case "deposit_amount":
        await this.onDepositAmount(chatId, playerId, fromName, session, text, locale);
        return true;
      case "deposit_proof":
        await this.onDepositProof(chatId, playerId, fromName, session, text, locale);
        return true;
      case "deposit_method":
        await this.onDepositMethod(chatId, playerId, fromName, session, text, locale);
        return true;
      case "withdraw_amount":
        await this.onWithdrawAmount(chatId, playerId, session, text, locale);
        return true;
      case "withdraw_phone":
        await this.onWithdrawPhone(chatId, playerId, session, text, locale);
        return true;
      default:
        return false;
    }
  }

  async notifyDepositResult(playerId: string, snapshot: WalletSnapshot, approved: boolean): Promise<void> {
    const chatId = playerId.startsWith("tg_") ? playerId.slice(3) : "";
    if (!/^\d+$/.test(chatId)) return;
    if (approved) {
      await this.deps.reply(
        chatId,
        `✅ Deposit verified.\nWallet balance: <b>${snapshot.balance}</b> ETB`
      );
    }
  }

  private async onDepositAmount(
    chatId: string,
    playerId: string,
    fromName: string,
    session: BotWalletSession,
    text: string,
    locale: TelegramLocale
  ): Promise<void> {
    const amount = parseAmount(text);
    const rules = this.deps.getPayoutRules();
    if (amount == null) {
      await this.deps.reply(
        chatId,
        locale === "am" ? "ትክክለኛ መጠን ይላኩ (ለምሳሌ 100)።" : "Please send a valid amount (e.g. 100)."
      );
      return;
    }
    if (amount < rules.minDeposit || amount > rules.maxDeposit) {
      await this.deps.reply(
        chatId,
        locale === "am"
          ? `መጠኑ ከ ${rules.minDeposit} እስከ ${rules.maxDeposit} ብር መሆን አለበት።`
          : `Amount must be between ${rules.minDeposit} and ${rules.maxDeposit} ETB.`
      );
      return;
    }

    const next: BotWalletSession = { ...session, step: "deposit_proof", amount, updatedAt: Date.now() };
    this.deps.sessions.set(chatId, next);

    // Player already pasted SMS/txn before the amount — finish deposit now.
    if (session.proofText?.trim()) {
      await this.onDepositProof(chatId, playerId, fromName, next, session.proofText, locale);
      return;
    }

    await this.deps.reply(
      chatId,
      locale === "am"
        ? [
            `መጠን፡ <b>${amount}</b> ብር`,
            "",
            "የ Telebirr/CBE SMS ወይም የግብይት ቁጥር ይላኩ።",
            "Send Telebirr/CBE SMS or transaction ID.",
          ].join("\n")
        : [
            `Amount: <b>${amount}</b> ETB`,
            "",
            "Send Telebirr/CBE SMS or transaction ID.",
          ].join("\n")
    );
  }

  private async onDepositProof(
    chatId: string,
    playerId: string,
    fromName: string,
    session: BotWalletSession,
    text: string,
    locale: TelegramLocale
  ): Promise<void> {
    const proof = text.trim();
    if (proof.length < 4) {
      await this.deps.reply(
        chatId,
        locale === "am"
          ? "ሙሉ SMS ወይም የግብይት ቁጥር ይላኩ።"
          : "Please paste the full SMS or transaction ID."
      );
      return;
    }

    const method = inferDepositMethod(proof);
    if (!method) {
      this.deps.sessions.set(chatId, {
        ...session,
        step: "deposit_method",
        proofText: proof,
      });
      await this.deps.reply(
        chatId,
        locale === "am"
          ? "የትኛውን መንገድ ነው?\n1) TeleBirr\n2) CBE"
          : "Which payment method?\n1) TeleBirr\n2) CBE"
      );
      return;
    }

    await this.submitDeposit(chatId, playerId, fromName, session.amount!, method, proof, locale);
  }

  private async onDepositMethod(
    chatId: string,
    playerId: string,
    fromName: string,
    session: BotWalletSession,
    text: string,
    locale: TelegramLocale
  ): Promise<void> {
    const method = parseMethodChoice(text);
    if (!method || !session.proofText || !session.amount) {
      await this.deps.reply(
        chatId,
        locale === "am" ? "1 ወይም 2 ይምረጡ (TeleBirr / CBE)።" : "Reply with 1 or 2 (TeleBirr / CBE)."
      );
      return;
    }
    await this.submitDeposit(chatId, playerId, fromName, session.amount, method, session.proofText, locale);
  }

  private async submitDeposit(
    chatId: string,
    playerId: string,
    fromName: string,
    amount: number,
    method: PaymentMethod,
    transactionReference: string,
    locale: TelegramLocale
  ): Promise<void> {
    const allowed = toPlayerPaymentConfig(this.deps.getPaymentAccounts()).accounts.map((a) => a.method);
    if (!allowed.includes(method)) {
      await this.deps.reply(
        chatId,
        locale === "am" ? "ይህ የክፍያ መንገድ አይገኝም።" : "That payment method is not available."
      );
      return;
    }

    try {
      const request = this.deps.wallet.createDepositRequest(
        {
          playerId,
          playerName: fromName,
          amount,
          method,
          transactionReference,
        },
        this.deps.getPayoutRules()
      );
      this.deps.depositVerification?.schedule(request.id);
      this.deps.onDepositCreated?.(request);
      this.deps.sessions.clear(chatId);

      const snap = this.deps.wallet.getSnapshot(playerId);
      // If already auto-approved synchronously (rare), report credited.
      const stillPending = this.deps.wallet.getDepositRequest(request.id)?.status === "pending";
      if (!stillPending) {
        this.deps.notifyPlayer?.(playerId, snap);
        await this.deps.reply(
          chatId,
          locale === "am"
            ? `✅ ተቀማጭ ተረጋግጧል።\nቀሪ ሂሳብ፡ <b>${snap.balance}</b> ብር`
            : `✅ Deposit verified.\nWallet balance: <b>${snap.balance}</b> ETB`
        );
        return;
      }

      await this.deps.reply(
        chatId,
        locale === "am"
          ? [
              "✅ ተቀማጭ ጥያቄ ተቀብሏል።",
              `መጠን፡ <b>${amount}</b> ብር · ${escapeHtml(method)}`,
              "በ SMS እየተረጋገጠ ነው — ሲሳካ ቀሪ ሂሳብዎ በራስ-ሰር ይጨምራል።",
            ].join("\n")
          : [
              "✅ Deposit submitted.",
              `Amount: <b>${amount}</b> ETB · ${escapeHtml(method)}`,
              "Verifying against merchant SMS — your wallet will credit automatically when matched.",
            ].join("\n")
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "Deposit failed.";
      await this.deps.reply(chatId, `❌ ${escapeHtml(message)}`);
    }
  }

  private async onWithdrawAmount(
    chatId: string,
    playerId: string,
    session: BotWalletSession,
    text: string,
    locale: TelegramLocale
  ): Promise<void> {
    const amount = parseAmount(text);
    const rules = this.deps.getPayoutRules();
    if (amount == null) {
      await this.deps.reply(
        chatId,
        locale === "am" ? "ትክክለኛ መጠን ይላኩ (ለምሳሌ 100)።" : "Please send a valid amount (e.g. 100)."
      );
      return;
    }
    if (amount < rules.minWithdrawal || amount > rules.maxWithdrawal) {
      await this.deps.reply(
        chatId,
        locale === "am"
          ? `መጠኑ ከ ${rules.minWithdrawal} እስከ ${rules.maxWithdrawal} ብር መሆን አለበት።`
          : `Amount must be between ${rules.minWithdrawal} and ${rules.maxWithdrawal} ETB.`
      );
      return;
    }

    const profile = this.deps.players.get(playerId);
    const phone = profile?.phone ? formatDisplayPhone(profile.phone) : "";
    this.deps.sessions.set(chatId, { ...session, step: "withdraw_phone", amount });
    await this.deps.reply(
      chatId,
      locale === "am"
        ? [
            `መጠን፡ <b>${amount}</b> ብር`,
            "",
            `የ Telebirr ስልክ ቁጥርዎን ያረጋግጡ (የተመዘገበ፡ <code>${escapeHtml(phone)}</code>)።`,
            "ተመሳሳይ ቁጥር ይላኩ ወይም /cancel።",
          ].join("\n")
        : [
            `Amount: <b>${amount}</b> ETB`,
            "",
            `Confirm your Telebirr phone (registered: <code>${escapeHtml(phone)}</code>).`,
            "Reply with that number, or /cancel.",
          ].join("\n")
    );
  }

  private async onWithdrawPhone(
    chatId: string,
    playerId: string,
    session: BotWalletSession,
    text: string,
    locale: TelegramLocale
  ): Promise<void> {
    const profile = this.deps.players.get(playerId);
    if (!profile?.phone?.trim() || !session.amount) {
      this.deps.sessions.clear(chatId);
      await this.deps.reply(
        chatId,
        locale === "am" ? "ክፍለ-ጊዜ አልተገኘም። /withdraw ይጀምሩ።" : "Session expired. Start again with /withdraw."
      );
      return;
    }

    const registeredNorm = normalizeWithdrawPhone(profile.phone);
    const submittedNorm = normalizeWithdrawPhone(text);
    if (!submittedNorm || submittedNorm.length < 9 || submittedNorm !== registeredNorm) {
      await this.deps.reply(
        chatId,
        locale === "am"
          ? `ማውጣት የሚቻለው ወደ የተመዘገበ ስልክ ብቻ ነው፡ <code>${escapeHtml(formatDisplayPhone(profile.phone))}</code>`
          : `Withdrawals can only go to your registered phone: <code>${escapeHtml(formatDisplayPhone(profile.phone))}</code>`
      );
      return;
    }

    const payoutReceiver = formatDisplayPhone(profile.phone);
    try {
      const ok = this.deps.wallet.withdraw(
        playerId,
        session.amount,
        "TeleBirr",
        payoutReceiver,
        this.deps.getPayoutRules()
      );
      if (!ok) {
        await this.deps.reply(
          chatId,
          locale === "am" ? "በቂ ሊወጣ የሚችል ቀሪ የለም።" : "Insufficient withdrawable balance."
        );
        return;
      }
      const pending = this.deps.wallet.listOpenWithdrawals().find((w) => w.playerId === playerId);
      if (pending) this.deps.onWithdrawalCreated?.(pending);
      this.deps.sessions.clear(chatId);
      const snap = this.deps.wallet.getSnapshot(playerId);
      this.deps.notifyPlayer?.(playerId, snap);
      await this.deps.reply(
        chatId,
        locale === "am"
          ? [
              "✅ የማውጣት ጥያቄ ተልኳል።",
              `መጠን፡ <b>${session.amount}</b> ብር → <code>${escapeHtml(payoutReceiver)}</code>`,
              "በእጅ ክፍያ እየተጠበቀ ነው — ሲከፈል ሁኔታው Paid ይሆናል።",
            ].join("\n")
          : [
              "✅ Withdrawal request submitted.",
              `Amount: <b>${session.amount}</b> ETB → <code>${escapeHtml(payoutReceiver)}</code>`,
              "Pending manual payout — status becomes Paid when the merchant payment is verified.",
            ].join("\n")
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "Withdraw failed.";
      await this.deps.reply(chatId, `❌ ${escapeHtml(message)}`);
    }
  }
}

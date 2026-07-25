import { Router, type Request, type Response } from "express";
import type { WalletStore } from "./WalletStore.js";
import type { PaymentConfig } from "./types.js";
import type { DepositVerificationService } from "../payments/DepositVerificationService.js";
import type { ReferralStore } from "../referrals/ReferralStore.js";
import { buildReferralMentionHtml } from "../referrals/referralLinks.js";
import type { TelegramNotifier } from "../notifications/TelegramNotifier.js";
import { getBotInfo, ensureBotPhotoFileId } from "../telegram/botInfo.js";
import { escapeTelegramHtml } from "../broadcast/compose.js";
import type { DepositRequest, WithdrawalRequest } from "./types.js";
import { verifyInitData } from "../telegramAuth.js";
import type { PlayerRegistry } from "../players/PlayerRegistry.js";

export interface WalletEventHooks {
  onDepositCreated?: (request: DepositRequest) => void;
  onWithdrawalCreated?: (request: WithdrawalRequest, playerName?: string) => void;
}

export interface PayoutRulesSlice {
  minDeposit: number;
  maxDeposit: number;
  minWithdrawal: number;
  maxWithdrawal: number;
  withdrawalFeePercent: number;
  depositsEnabled?: boolean;
  withdrawalsEnabled?: boolean;
  minDepositToUnlock?: number;
}

export const DEPOSITS_DISABLED_MESSAGE =
  "⚠️ Deposits are currently unavailable. Please try again later.";
export const WITHDRAWALS_DISABLED_MESSAGE =
  "⚠️ Withdrawals are currently unavailable. Please try again later.";

/** Normalize Ethiopian mobiles to last 9 digits (9XXXXXXXX) for comparison. */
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

function adminAuth(adminSecret: string) {
  return (req: Request, res: Response, next: () => void) => {
    const key = req.header("x-admin-key");
    if (!adminSecret || key !== adminSecret) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    next();
  };
}

export function createWalletRouter(
  store: WalletStore,
  paymentConfig: PaymentConfig | (() => PaymentConfig),
  adminSecret: string,
  payoutRules?: PayoutRulesSlice | (() => PayoutRulesSlice),
  verification?: DepositVerificationService,
  hooks?: WalletEventHooks,
  referralStore?: ReferralStore,
  botToken?: string,
  telegramNotifier?: TelegramNotifier,
  playerRegistry?: PlayerRegistry
): Router {
  const router = Router();
  const getConfig = () => (typeof paymentConfig === "function" ? paymentConfig() : paymentConfig);
  const getPayoutRules = () =>
    typeof payoutRules === "function" ? payoutRules() : payoutRules ?? {
      minDeposit: 10,
      maxDeposit: 50000,
      minWithdrawal: 50,
      maxWithdrawal: 25000,
      withdrawalFeePercent: 0,
    };

  router.get("/config", (_req, res) => {
    const rules = getPayoutRules();
    res.json({ ...getConfig(), payoutRules: rules });
  });

  router.get("/", (req, res) => {
    const playerId = String(req.query.playerId ?? "");
    if (!playerId) {
      res.status(400).json({ error: "playerId required" });
      return;
    }
    const rules = getPayoutRules();
    const unlockMin =
      typeof rules.minDepositToUnlock === "number" && Number.isFinite(rules.minDepositToUnlock)
        ? Math.max(0, Math.round(rules.minDepositToUnlock))
        : 100;
    const snap = store.getSnapshot(playerId);
    res.json({
      ...snap,
      minDepositToUnlock: unlockMin,
      withdrawalsUnlocked: store.hasUnlockedWithdrawals(playerId, unlockMin),
    });
  });

  router.post("/referral/attach", (req, res) => {
    if (!referralStore) {
      res.status(503).json({ error: "Referrals unavailable." });
      return;
    }
    try {
      const { playerId, referralCode, initData } = req.body as {
        playerId?: string;
        referralCode?: string;
        initData?: string;
      };
      if (!referralCode?.trim().startsWith("ref_")) {
        res.status(400).json({ error: "referralCode required." });
        return;
      }

      let refereeId = playerId?.trim() ?? "";
      if (initData && botToken) {
        const verified = verifyInitData(initData, botToken);
        if (verified) refereeId = `tg_${verified.user.id}`;
      }
      if (!refereeId.startsWith("tg_")) {
        res.status(400).json({ error: "playerId or valid initData required." });
        return;
      }

      const result = referralStore.attachReferrer(refereeId, referralCode, store);
      if (!result.ok) {
        res.status(400).json({ error: result.error ?? "Could not attach referral." });
        return;
      }
      const referralConfig = referralStore.getPublicConfig();
      res.json({
        ok: true,
        referrerId: result.referrerId,
        minDepositEtb: referralConfig.minDepositEtb,
        bonusEtb: referralConfig.bonusEtb,
        referralBonusEnabled: referralConfig.enabled,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed" });
    }
  });

  router.post("/referral/share", async (req, res) => {
    if (!telegramNotifier?.enabled) {
      res.status(503).json({ error: "Telegram share unavailable." });
      return;
    }
    try {
      const { initData, shareText } = req.body as { initData?: string; shareText?: string };
      if (!initData || !botToken) {
        res.status(400).json({ error: "initData required." });
        return;
      }
      const verified = verifyInitData(initData, botToken);
      if (!verified) {
        res.status(401).json({ error: "Invalid Telegram session." });
        return;
      }

      const playerId = `tg_${verified.user.id}`;
      const bot = getBotInfo();
      if (!bot?.username) {
        res.status(503).json({ error: "Bot username not configured." });
        return;
      }

      const mention = buildReferralMentionHtml(playerId, {
        botUsername: bot.username,
        miniAppShortName: bot.miniAppShortName,
      });
      if (!mention) {
        res.status(400).json({ error: "Referral share not available for this account." });
        return;
      }

      const intro = shareText?.trim() ? escapeTelegramHtml(shareText.trim()) : "Join me on Bingo Champ!";
      const htmlMessage = `${intro}\n\n${mention}`;
      const photoFileId = botToken ? await ensureBotPhotoFileId(botToken) : null;
      if (!photoFileId) {
        res.status(502).json({ error: "Bot profile photo unavailable." });
        return;
      }
      const preparedId = await telegramNotifier.savePreparedReferralShare({
        telegramUserId: verified.user.id,
        htmlMessage,
        title: "Join Bingo Champ",
        photoFileId,
      });
      if (!preparedId) {
        res.status(502).json({ error: "Could not prepare Telegram share." });
        return;
      }

      res.json({ preparedId, botHandle: `@${bot.username.replace(/^@/, "")}` });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed" });
    }
  });

  router.get("/referral/stats", (req, res) => {
    if (!referralStore) {
      res.status(503).json({ error: "Referrals unavailable." });
      return;
    }
    const playerId = String(req.query.playerId ?? "");
    if (!playerId) {
      res.status(400).json({ error: "playerId required" });
      return;
    }
    const referralConfig = referralStore.getPublicConfig();
    res.json({
      ...referralStore.getStats(playerId),
      minDepositEtb: referralConfig.minDepositEtb,
      bonusEtb: referralConfig.bonusEtb,
      referralBonusEnabled: referralConfig.enabled,
      referralCode: playerId.replace(/^tg_/, "ref_"),
    });
  });

  router.post("/deposit-request", (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || undefined;
    try {
      const rules = getPayoutRules();
      if (rules.depositsEnabled === false) {
        res.status(503).json({ error: DEPOSITS_DISABLED_MESSAGE });
        return;
      }
      const { playerId, playerName, amount, method, proofBase64, proofMime, transactionReference, referralCode, initData, deviceId } = req.body as {
        playerId?: string;
        playerName?: string;
        amount?: number;
        method?: string;
        proofBase64?: string;
        proofMime?: string;
        transactionReference?: string;
        referralCode?: string;
        initData?: string;
        deviceId?: string;
      };

      if (!playerId || !playerName || !amount || !method) {
        res.status(400).json({ error: "Missing required fields." });
        return;
      }

      if (referralStore && referralCode?.trim().startsWith("ref_")) {
        let refereeId = playerId;
        if (initData && botToken) {
          const verified = verifyInitData(initData, botToken);
          if (verified) refereeId = `tg_${verified.user.id}`;
        }
        referralStore.attachReferrer(refereeId, referralCode.trim(), store);
      }
      const txRef = typeof transactionReference === "string" ? transactionReference.trim() : "";
      if (!txRef) {
        res.status(400).json({ error: "Transaction reference is required." });
        return;
      }
      const playerConfig = getConfig();
      const allowedMethods = playerConfig.accounts?.map((a) => a.method) ?? [];
      if (!allowedMethods.includes(method)) {
        res.status(400).json({ error: "Invalid or unavailable payment method." });
        return;
      }

      const request = store.createDepositRequest(
        {
          playerId,
          playerName,
          amount: Number(amount),
          method,
          proofBase64,
          proofMime,
          transactionReference: txRef,
          ip: clientIp,
          deviceId: typeof deviceId === "string" ? deviceId.trim() : undefined,
        },
        rules
      );

      verification?.schedule(request.id);
      hooks?.onDepositCreated?.(request);

      res.status(201).json({
        request,
        snapshot: store.getSnapshot(playerId),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Deposit request failed.";
      const body = req.body as { playerId?: string; amount?: number; method?: string; transactionReference?: string; deviceId?: string };
      if (body.playerId && body.amount && body.method) {
        store.recordDepositAttempt({
          playerId: body.playerId,
          amount: Number(body.amount),
          method: body.method,
          transactionReference: typeof body.transactionReference === "string" ? body.transactionReference : undefined,
          ip: clientIp,
          deviceId: typeof body.deviceId === "string" ? body.deviceId.trim() : undefined,
          success: false,
          reason: message,
        });
        if (message.includes("Invalid or already used")) {
          store.recordSecurityEvent({
            type: "fraud_alert",
            playerId: body.playerId,
            detail: `Rejected deposit: ${message}`,
            ip: clientIp,
            deviceId: typeof body.deviceId === "string" ? body.deviceId.trim() : undefined,
          });
        }
      }
      res.status(400).json({ error: message });
    }
  });

  router.get("/proof/:requestId", (req, res) => {
    const path = store.getProofPath(req.params.requestId);
    if (!path) {
      res.status(404).json({ error: "Proof not found" });
      return;
    }
    res.sendFile(path);
  });

  router.post("/adjust", (_req, res) => {
    res.status(403).json({
      error: "Direct balance adjustment is disabled. Wallet changes go through deposits, withdrawals, and game settlement.",
    });
  });

  router.post("/withdraw", (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || undefined;
    try {
      const rules = getPayoutRules();
      if (rules.withdrawalsEnabled === false) {
        res.status(503).json({ error: WITHDRAWALS_DISABLED_MESSAGE });
        return;
      }
      const unlockMin =
        typeof rules.minDepositToUnlock === "number" && Number.isFinite(rules.minDepositToUnlock)
          ? Math.max(0, Math.round(rules.minDepositToUnlock))
          : 100;
      const { playerId, amount, method, receiverNumber, initData, deviceId } = req.body as {
        playerId?: string;
        amount?: number;
        method?: string;
        receiverNumber?: string;
        initData?: string;
        deviceId?: string;
      };
      if (!playerId || !amount || !method) {
        res.status(400).json({ error: "Missing required fields." });
        return;
      }
      if (!store.hasUnlockedWithdrawals(playerId, unlockMin)) {
        res.status(403).json({
          error:
            "🔒 Winnings Locked! Make your first deposit now to unlock your cash instantly!",
        });
        return;
      }
      const rounded = Math.round(Number(amount));
      if (rounded > 1000) {
        if (!initData || !botToken) {
          res.status(403).json({
            error: "Two-factor verification required for withdrawals over 1,000 ETB. Re-open the app from Telegram and try again.",
          });
          return;
        }
        const verified = verifyInitData(initData, botToken);
        if (!verified || `tg_${verified.user.id}` !== playerId) {
          store.recordSecurityEvent({
            type: "fraud_alert",
            playerId,
            detail: `Withdrawal 2FA failed for ${rounded} ETB`,
            ip: clientIp,
            deviceId: typeof deviceId === "string" ? deviceId.trim() : undefined,
          });
          res.status(403).json({ error: "Two-factor verification failed. Open Bingo Champ from Telegram and retry." });
          return;
        }
      }
      const receiver = String(receiverNumber ?? "").trim();
      const profile = playerRegistry?.get(playerId);
      if (!profile?.phone?.trim()) {
        res.status(403).json({
          error: "Please register first and share your phone contact in the bot before withdrawing.",
        });
        return;
      }
      const registeredPhone = profile.phone.trim();
      const registeredNorm = normalizeWithdrawPhone(registeredPhone);
      if (!registeredNorm || registeredNorm.length < 9) {
        res.status(400).json({ error: "Your registered phone number is invalid. Contact support." });
        return;
      }
      if (receiver) {
        const submittedNorm = normalizeWithdrawPhone(receiver);
        if (submittedNorm !== registeredNorm) {
          res.status(400).json({
            error: `Withdrawals can only be sent to your registered phone number (${formatDisplayPhone(registeredPhone)}).`,
          });
          return;
        }
      }
      // Always pay out to the registered phone — ignore alternate client values.
      const payoutReceiver = formatDisplayPhone(registeredPhone);
      const ok = store.withdraw(playerId, Number(amount), method, payoutReceiver, rules);
      if (!ok) {
        res.status(400).json({ error: "Insufficient balance." });
        return;
      }
      const pending = store.listOpenWithdrawals().find((w) => w.playerId === playerId);
      if (pending) hooks?.onWithdrawalCreated?.(pending);

      const snap = store.getSnapshot(playerId);
      res.json({
        snapshot: {
          ...snap,
          minDepositToUnlock: unlockMin,
          withdrawalsUnlocked: true,
        },
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Withdraw failed." });
    }
  });

  const admin = Router();
  admin.use(adminAuth(adminSecret));

  admin.get("/deposits", (req, res) => {
    const status = req.query.status as "pending" | "approved" | "rejected" | undefined;
    res.json(store.listDeposits(status));
  });

  admin.post("/deposits/:id/approve", (req, res) => {
    try {
      const request = verification
        ? verification.approveDepositAsAdmin(req.params.id)
        : store.reviewDeposit(req.params.id, true);
      res.json({ request, snapshot: store.getSnapshot(request.playerId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Approve failed." });
    }
  });

  admin.post("/deposits/:id/reject", (req, res) => {
    try {
      const { note } = req.body as { note?: string };
      const request = store.reviewDeposit(req.params.id, false, note);
      res.json({ request, snapshot: store.getSnapshot(request.playerId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Reject failed." });
    }
  });

  admin.get("/security-events", (_req, res) => {
    res.json({ items: store.listSecurityEvents(200) });
  });

  admin.get("/deposit-attempts", (req, res) => {
    const playerId = typeof req.query.playerId === "string" ? req.query.playerId : undefined;
    res.json({ items: store.listDepositAttempts(playerId, 200) });
  });

  router.use("/admin", admin);

  return router;
}

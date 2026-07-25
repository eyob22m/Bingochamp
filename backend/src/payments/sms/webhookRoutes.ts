import { Router, type Request, type Response } from "express";
import type { AdminStore } from "../../admin/AdminStore.js";
import type { ReceivedTransfersStore } from "../received-transfers/ReceivedTransfersStore.js";
import {
  parseIncomingCreditSms,
  parseOutgoingPayoutSms,
  paymentVerificationToSenderRules,
  senderAllowedForGateway,
} from "./parseIncomingSms.js";
import type { DepositVerificationService } from "../DepositVerificationService.js";
import type { ReceivedTransferStatus } from "../received-transfers/types.js";
import type { GatewayHeartbeatStore } from "./GatewayHeartbeatStore.js";
import type { WalletStore } from "../../wallet/WalletStore.js";
import type { WalletSnapshot } from "../../wallet/types.js";
import {
  GATEWAY_APK_VERSION_CODE,
  GATEWAY_APK_VERSION_NAME,
  getGatewayApkMeta,
  resolveGatewayApkPath,
} from "./gatewayApk.js";

export type PayoutVerifiedHandler = (playerId: string, snapshot: WalletSnapshot) => void;

const MAX_SMS_AGE_MS = 72 * 60 * 60 * 1000;
const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;

function verifyGatewaySecret(gatewaySecret: string, req: Request, res: Response): boolean {
  if (!gatewaySecret) {
    res.status(503).json({ error: "SMS gateway secret not configured on server." });
    return false;
  }
  const provided =
    req.header("x-sms-gateway-secret") ||
    req.header("authorization")?.replace(/^Bearer\s+/i, "").trim() ||
    "";
  if (provided !== gatewaySecret) {
    res.status(401).json({ error: "Unauthorized" });
    return false;
  }
  return true;
}

function extractSmsPayload(body: Record<string, unknown>): {
  text: string;
  sender: string;
  receivedAt: number;
  deviceId?: string;
  simSubscriptionId?: number;
} | null {
  const text =
    (typeof body.message === "string" && body.message) ||
    (typeof body.body === "string" && body.body) ||
    (typeof body.text === "string" && body.text) ||
    "";
  if (!text.trim()) return null;

  const sender =
    (typeof body.sender === "string" && body.sender) ||
    (typeof body.from === "string" && body.from) ||
    (typeof body.originatingAddress === "string" && body.originatingAddress) ||
    "";

  const receivedAt =
    typeof body.timestamp === "number"
      ? body.timestamp
      : typeof body.receivedAt === "number"
        ? body.receivedAt
        : Date.now();

  const deviceId =
    (typeof body.deviceId === "string" && body.deviceId) ||
    (typeof body.device_id === "string" && body.device_id) ||
    undefined;

  const simSubscriptionId =
    typeof body.simSubscriptionId === "number"
      ? body.simSubscriptionId
      : typeof body.sim_subscription_id === "number"
        ? body.sim_subscription_id
        : undefined;

  return { text: text.trim(), sender: sender.trim(), receivedAt, deviceId, simSubscriptionId };
}

function validateSmsTimestamp(receivedAt: number, res: Response): boolean {
  const now = Date.now();
  if (receivedAt < now - MAX_SMS_AGE_MS) {
    res.status(202).json({ ok: true, ignored: true, reason: "SMS timestamp too old (replay rejected)" });
    return false;
  }
  if (receivedAt > now + MAX_FUTURE_SKEW_MS) {
    res.status(202).json({ ok: true, ignored: true, reason: "SMS timestamp in the future" });
    return false;
  }
  return true;
}

function extractApkParsed(body: Record<string, unknown>): {
  provider: "telebirr" | "cbe";
  txnId: string;
  amountEtb: number;
} | null {
  const txnRaw =
    (typeof body.parsedTxnId === "string" && body.parsedTxnId) ||
    (typeof body.txnId === "string" && body.txnId) ||
    "";
  const txnId = txnRaw.trim().toUpperCase().replace(/[^A-Z0-9]+$/g, "");
  const amountRaw =
    typeof body.parsedAmountEtb === "number"
      ? body.parsedAmountEtb
      : typeof body.amountEtb === "number"
        ? body.amountEtb
        : typeof body.parsedAmount === "number"
          ? body.parsedAmount
          : NaN;
  const providerRaw =
    (typeof body.parsedProvider === "string" && body.parsedProvider) ||
    (typeof body.provider === "string" && body.provider) ||
    "";
  const provider = providerRaw.toLowerCase() === "cbe" ? "cbe" : providerRaw.toLowerCase() === "telebirr" ? "telebirr" : null;
  if (!txnId || txnId.length < 4 || !Number.isFinite(amountRaw) || amountRaw <= 0 || !provider) {
    return null;
  }
  return { provider, txnId, amountEtb: Math.round(amountRaw * 100) / 100 };
}

function handleInbound(
  receivedTransfers: ReceivedTransfersStore,
  adminStore: AdminStore,
  gatewaySecret: string,
  depositVerification: DepositVerificationService | undefined,
  walletStore: WalletStore | undefined,
  onPayoutVerified: PayoutVerifiedHandler | undefined,
  req: Request,
  res: Response
): void {
  if (!verifyGatewaySecret(gatewaySecret, req, res)) return;
  const payload = extractSmsPayload(req.body as Record<string, unknown>);
  if (!payload) {
    res.status(400).json({ error: "SMS body required (message, body, or text)." });
    return;
  }

  if (!validateSmsTimestamp(payload.receivedAt, res)) return;

  const deviceId = payload.deviceId?.trim();
  if (!deviceId) {
    res.status(400).json({ error: "deviceId required — re-pair gateway app or update to latest APK" });
    return;
  }

  const settings = adminStore.getSettings().paymentVerification;
  const senderRules = paymentVerificationToSenderRules(settings);

  if (!senderAllowedForGateway(payload.sender, senderRules)) {
    res.status(202).json({ ok: true, ignored: true, reason: "Sender not in allowed Telebirr/CBE list" });
    return;
  }

  // Outbound payout SMS — verify manual Telebirr withdrawal after merchant pays
  const outbound = parseOutgoingPayoutSms(payload.text, payload.sender, senderRules);
  if (outbound && walletStore) {
    if (walletStore.isPayoutTxnIdUsed(outbound.txnId)) {
      const existing = walletStore.findWithdrawalByPayoutTxnId(outbound.txnId);
      console.warn("[payout-sms] duplicate_txn_blocked", {
        txnId: outbound.txnId,
        existingWithdrawalId: existing?.id,
        deviceId,
        at: new Date().toISOString(),
      });
      adminStore.addSecurityEvent({
        type: "fraud_alert",
        severity: "high",
        message: `Duplicate Telebirr payout Txn ${outbound.txnId} blocked (already used on withdrawal ${existing?.id ?? "?"})`,
        playerId: existing?.playerId,
        createdAt: Date.now(),
      });
      res.status(202).json({
        ok: true,
        ignored: true,
        type: "withdrawal_payout",
        matched: false,
        duplicate: true,
        reason: "Duplicate transaction ID — already used for a paid withdrawal.",
        txnId: outbound.txnId,
        amountEtb: outbound.amountEtb,
      });
      return;
    }

    // Match by phone + amount only; txnId is stored on approve and used only for duplicate blocking.
    const matched = walletStore.matchOutboundPayoutSms({
      deviceId,
      amountEtb: outbound.amountEtb,
      receiverPhone: outbound.receiverPhone,
    });
    if (matched) {
      if (matched.status !== "approved") {
        const reviewed = walletStore.reviewWithdrawal(
          matched.id,
          true,
          "Auto-verified from merchant Telebirr SMS",
          outbound.txnId
        );
        const matchedAt = Date.now();
        console.info("[payout-sms] matched", {
          withdrawalId: reviewed.id,
          playerId: reviewed.playerId,
          amountEtb: outbound.amountEtb,
          txnId: outbound.txnId,
          receiverPhone: outbound.receiverPhone,
          transferredAt: outbound.transferredAt,
          deviceId,
          matchedAt,
          matchedAtIso: new Date(matchedAt).toISOString(),
        });
        adminStore.addAudit({
          adminId: "sms-gateway",
          adminEmail: "gateway@system",
          action: "approve_withdrawal",
          targetType: "withdrawal",
          targetId: reviewed.id,
          metadata: {
            source: "telebirr_outbound_sms",
            txnId: outbound.txnId,
            amountEtb: outbound.amountEtb,
            receiverPhone: outbound.receiverPhone,
            transferredAt: outbound.transferredAt,
            deviceId,
            matchedAt,
          },
        });
        onPayoutVerified?.(reviewed.playerId, walletStore.getSnapshot(reviewed.playerId));
      }
      res.status(200).json({
        ok: true,
        type: "withdrawal_payout",
        matched: true,
        withdrawalId: matched.id,
        txnId: outbound.txnId,
        amountEtb: outbound.amountEtb,
        provider: outbound.provider,
        transferredAt: outbound.transferredAt,
      });
      return;
    }
    res.status(202).json({
      ok: true,
      ignored: true,
      type: "withdrawal_payout",
      matched: false,
      reason: "Transaction not found. Verify phone/amount or wait for SMS.",
      txnId: outbound.txnId,
      amountEtb: outbound.amountEtb,
      receiverPhone: outbound.receiverPhone,
    });
    return;
  }

  const apkParsed = extractApkParsed(req.body as Record<string, unknown>);
  const serverParsed = parseIncomingCreditSms(payload.text, payload.sender, senderRules);
  const parsed = serverParsed ?? apkParsed;
  if (!parsed) {
    console.warn("[sms-unrecognized] gateway SMS not parsed", {
      sender: payload.sender,
      deviceId,
      text: payload.text,
    });
    // Parse failures are not fraud — do not spam the admin fraud feed.
    res.status(202).json({
      ok: true,
      ignored: true,
      reason: "Unrecognized SMS format. Logged for review.",
    });
    return;
  }

  if (apkParsed && serverParsed && apkParsed.txnId !== serverParsed.txnId) {
    console.info("[deposit-verify] apk_server_txn_mismatch", {
      apkTxnId: apkParsed.txnId,
      serverTxnId: serverParsed.txnId,
      sender: payload.sender,
    });
  }

  const storeTxnId = serverParsed?.txnId ?? apkParsed?.txnId ?? parsed.txnId;
  const storeAmount = serverParsed?.amountEtb ?? apkParsed?.amountEtb ?? parsed.amountEtb;

  const { inserted, transfer } = receivedTransfers.insertFromGateway({
    provider: parsed.provider,
    txnId: storeTxnId,
    amountEtb: storeAmount,
    rawSmsBody: payload.text,
    smsSender: payload.sender || undefined,
    receivedAt: payload.receivedAt,
    sourceDevice: deviceId,
    parsedBy: serverParsed ? "server" : "gateway_apk",
  });

  if (inserted) {
    depositVerification?.scheduleMatching(storeTxnId);
    if (serverParsed && apkParsed && serverParsed.txnId !== apkParsed.txnId) {
      depositVerification?.scheduleMatching(apkParsed.txnId);
    }
  } else if (transfer.status === "unclaimed") {
    depositVerification?.scheduleMatching(transfer.txnId);
  }

  res.status(inserted ? 201 : 200).json({
    ok: true,
    ignored: false,
    stored: true,
    inserted,
    parsed: {
      transaction_id: transfer.txnId,
      amount: transfer.amountEtb,
      bank: transfer.provider,
      sender: "sender" in (serverParsed ?? {}) ? serverParsed?.sender : undefined,
    },
    provider: transfer.provider,
    txnId: transfer.txnId,
    amountEtb: transfer.amountEtb,
    status: transfer.status,
    security: "high",
  });
}

export function createSmsWebhookRouter(
  receivedTransfers: ReceivedTransfersStore,
  adminStore: AdminStore,
  gatewaySecret: string,
  depositVerification?: DepositVerificationService,
  heartbeatStore?: GatewayHeartbeatStore,
  walletStore?: WalletStore,
  onPayoutVerified?: PayoutVerifiedHandler
): Router {
  const router = Router();

  router.post("/inbound", (req, res) => {
    handleInbound(
      receivedTransfers,
      adminStore,
      gatewaySecret,
      depositVerification,
      walletStore,
      onPayoutVerified,
      req,
      res
    );
  });

  router.get("/dashboard", (req, res) => {
    if (!verifyGatewaySecret(gatewaySecret, req, res)) return;
    if (!walletStore) {
      res.status(503).json({ error: "Wallet store unavailable." });
      return;
    }
    const stats = walletStore.getGatewayDashboardStats();
    const deviceId = typeof req.query.deviceId === "string" ? req.query.deviceId : undefined;
    const heartbeat = deviceId
      ? heartbeatStore?.list().find((d) => d.deviceId === deviceId)
      : undefined;
    const devices = heartbeatStore?.listWithStatus() ?? [];
    res.json({
      ok: true,
      ...stats,
      autoPayoutEnabled: false,
      autoPayoutMaxEtb: 0,
      manualWithdrawalsOnly: true,
      securityMode: "high",
      registeredDevices: devices.length,
      devices,
      serverTime: Date.now(),
      deviceOnline: heartbeat && heartbeatStore ? heartbeatStore.isOnline(heartbeat) : undefined,
    });
  });

  router.post("/payout-claim/:id", (req, res) => {
    if (!verifyGatewaySecret(gatewaySecret, req, res)) return;
    if (!walletStore) {
      res.status(503).json({ error: "Wallet store unavailable." });
      return;
    }
    const body = req.body as { deviceId?: string };
    const deviceId = (body.deviceId ?? req.header("x-gateway-device-id") ?? "").trim();
    if (!deviceId) {
      res.status(400).json({ error: "deviceId required" });
      return;
    }
    try {
      const withdrawal = walletStore.claimWithdrawalForPayout(req.params.id, deviceId);
      res.json({
        ok: true,
        withdrawal: {
          id: withdrawal.id,
          amount: withdrawal.amount,
          method: withdrawal.method,
          receiverNumber: withdrawal.receiverNumber,
          status: withdrawal.status,
          claimedByDeviceId: withdrawal.claimedByDeviceId,
        },
      });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : "Claim failed" });
    }
  });

  router.post("/payout-release/:id", (req, res) => {
    if (!verifyGatewaySecret(gatewaySecret, req, res)) return;
    if (!walletStore) {
      res.status(503).json({ error: "Wallet store unavailable." });
      return;
    }
    const body = req.body as { deviceId?: string };
    const deviceId = (body.deviceId ?? req.header("x-gateway-device-id") ?? "").trim();
    if (!deviceId) {
      res.status(400).json({ error: "deviceId required" });
      return;
    }
    try {
      const withdrawal = walletStore.releaseWithdrawalClaim(req.params.id, deviceId);
      res.json({
        ok: true,
        withdrawal: {
          id: withdrawal.id,
          status: withdrawal.status,
        },
      });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : "Release failed" });
    }
  });

  router.post("/heartbeat", (req, res) => {
    if (!verifyGatewaySecret(gatewaySecret, req, res)) return;
    if (!heartbeatStore) {
      res.status(503).json({ error: "Heartbeat store unavailable." });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const deviceId = typeof body.deviceId === "string" ? body.deviceId.trim() : "";
    if (!deviceId) {
      res.status(400).json({ error: "deviceId required" });
      return;
    }
    const simIds = Array.isArray(body.simSubscriptionIds)
      ? (body.simSubscriptionIds as unknown[]).filter((v): v is number => typeof v === "number")
      : undefined;
    const device = heartbeatStore.record(deviceId, {
      deviceLabel: typeof body.deviceLabel === "string" ? body.deviceLabel : undefined,
      appVersion: typeof body.appVersion === "string" ? body.appVersion : undefined,
      simSlot: typeof body.simSlot === "number" ? body.simSlot : undefined,
      simSubscriptionId:
        typeof body.simSubscriptionId === "number" ? body.simSubscriptionId : undefined,
      simSubscriptionIds: simIds,
      gatewayEnabled: typeof body.gatewayEnabled === "boolean" ? body.gatewayEnabled : undefined,
      pendingQueue: typeof body.pendingQueue === "number" ? body.pendingQueue : undefined,
      telebirrEnabled: typeof body.telebirrEnabled === "boolean" ? body.telebirrEnabled : undefined,
      cbeEnabled: typeof body.cbeEnabled === "boolean" ? body.cbeEnabled : undefined,
    });
    res.json({ ok: true, device, online: heartbeatStore.isOnline(device) });
  });

  /** @deprecated Use POST /inbound — kept for older gateway configs */
  router.post("/telebirr", (req, res) => {
    handleInbound(
      receivedTransfers,
      adminStore,
      gatewaySecret,
      depositVerification,
      walletStore,
      onPayoutVerified,
      req,
      res
    );
  });

  router.get("/app/update", (req, res) => {
    const meta = getGatewayApkMeta();
    const base = (
      process.env.PUBLIC_URL?.trim() ||
      `${req.protocol}://${req.get("host") ?? ""}`
    ).replace(/\/$/, "");
    res.json({
      ok: true,
      ready: meta.ready,
      versionCode: meta.versionCode,
      versionName: meta.versionName,
      size: meta.size,
      downloadUrl: `${base}/webhooks/sms/app/apk?v=${meta.versionCode}`,
      updateCheckUrl: `${base}/webhooks/sms/app/update`,
    });
  });

  router.get("/app/apk", (_req, res) => {
    const path = resolveGatewayApkPath();
    if (!path) {
      res.status(404).json({
        error: "Gateway APK not built yet. Build sms-gateway-app and copy to admin/public/bingo-champ-gateway.apk",
      });
      return;
    }
    res.download(path, "BingoChamp-Gateway.apk");
  });

  return router;
}


export function buildGatewayPairingPayload(params: {
  publicApiBase: string;
  gatewaySecret: string;
  verification: {
    allowedSmsSenders: string[];
    allowedCbeSenders: string[];
    smsGatewayDeviceLabel: string;
  };
  deviceId?: string;
}) {
  const base = params.publicApiBase.replace(/\/$/, "");
  return {
    v: 3,
    webhookUrl: `${base}/webhooks/sms/inbound`,
    heartbeatUrl: `${base}/webhooks/sms/heartbeat`,
    dashboardUrl: `${base}/webhooks/sms/dashboard`,
    updateCheckUrl: `${base}/webhooks/sms/app/update`,
    apkDownloadUrl: `${base}/webhooks/sms/app/apk`,
    latestVersionCode: GATEWAY_APK_VERSION_CODE,
    latestVersionName: GATEWAY_APK_VERSION_NAME,
    secret: params.gatewaySecret,
    telebirrSenders: params.verification.allowedSmsSenders,
    cbeSenders: params.verification.allowedCbeSenders,
    deviceId: params.deviceId ?? `merchant-${Date.now().toString(36)}`,
    deviceLabel: params.verification.smsGatewayDeviceLabel,
    telebirrEnabled: true,
    cbeEnabled: true,
    simSubscriptionId: -1,
    manualWithdrawalsOnly: true,
    securityMode: "high",
  };
}

export function parseTransferStatus(raw: string | undefined): ReceivedTransferStatus | undefined {
  if (
    raw === "unclaimed" ||
    raw === "claimed" ||
    raw === "expired" ||
    raw === "rejected"
  ) {
    return raw;
  }
  return undefined;
}

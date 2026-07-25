import type { DepositVerificationStatus } from "../../wallet/types.js";

export type VerifyProvider = "telebirr" | "cbe";

export type SmsGatewayAppId = "sms_forwarder" | "macrodroid" | "tasker" | "http_shortcuts" | "custom";

export interface PaymentVerificationSettings {
  enabled: boolean;
  provider: "sms_gateway";
  autoApproveEnabled: boolean;
  amountToleranceEtb: number;
  /** Telebirr short codes accepted from the SMS gateway (e.g. 127). */
  allowedSmsSenders: string[];
  /** CBE sender IDs / labels accepted from the gateway (e.g. CBE, 8080). */
  allowedCbeSenders: string[];
  /** Android app forwarding SMS to the webhook. */
  smsGatewayApp: SmsGatewayAppId;
  /** Friendly label for the merchant phone (shown in admin). */
  smsGatewayDeviceLabel: string;
  /** Unclaimed transfers older than this are expired. */
  claimExpiryHours: number;
}

export interface VerificationContext {
  depositId: string;
  playerId: string;
  amount: number;
  method: string;
  transactionReference?: string;
  provider: VerifyProvider;
}

export interface RuleCheckResult {
  ok: boolean;
  reason?: string;
}

export interface VerificationOutcome {
  status: DepositVerificationStatus;
  providerVerified: boolean;
  extractedTxId?: string;
  extractedAmount?: number;
  verificationNote: string;
  autoApproved: boolean;
}

/** Normalize legacy ShegerPay settings blobs stored before the SMS gateway migration. */
export function normalizePaymentVerificationSettings(raw: unknown): PaymentVerificationSettings {
  const obj =
    typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : ({} as Record<string, unknown>);

  const allowedSmsSenders = Array.isArray(obj.allowedSmsSenders)
    ? obj.allowedSmsSenders.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
    : ["127", "Telebirr"];

  const allowedCbeSenders = Array.isArray(obj.allowedCbeSenders)
    ? obj.allowedCbeSenders.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
    : ["CBE", "8080"];

  const smsGatewayAppRaw = typeof obj.smsGatewayApp === "string" ? obj.smsGatewayApp : "sms_forwarder";
  const smsGatewayApp: PaymentVerificationSettings["smsGatewayApp"] =
    smsGatewayAppRaw === "macrodroid" ||
    smsGatewayAppRaw === "tasker" ||
    smsGatewayAppRaw === "http_shortcuts" ||
    smsGatewayAppRaw === "custom"
      ? smsGatewayAppRaw
      : "sms_forwarder";

  return {
    enabled: Boolean(obj.enabled),
    provider: "sms_gateway",
    autoApproveEnabled: Boolean(obj.autoApproveEnabled),
    amountToleranceEtb:
      typeof obj.amountToleranceEtb === "number" && !Number.isNaN(obj.amountToleranceEtb)
        ? obj.amountToleranceEtb
        : 1,
    allowedSmsSenders: allowedSmsSenders.length > 0 ? allowedSmsSenders : ["127", "Telebirr"],
    allowedCbeSenders: allowedCbeSenders.length > 0 ? allowedCbeSenders : ["CBE", "8080"],
    smsGatewayApp,
    smsGatewayDeviceLabel:
      typeof obj.smsGatewayDeviceLabel === "string" && obj.smsGatewayDeviceLabel.trim()
        ? obj.smsGatewayDeviceLabel.trim()
        : "Merchant SIM phone",
    claimExpiryHours:
      typeof obj.claimExpiryHours === "number" && obj.claimExpiryHours > 0 ? obj.claimExpiryHours : 72,
  };
}

export interface ExternalVerifyResponse {
  verified: boolean;
  reason?: string;
  errorCode?: string;
  status?: string;
  transactionId?: string;
  provider?: string;
}

export type { DepositVerificationStatus };

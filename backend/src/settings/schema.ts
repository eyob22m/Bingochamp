import type { PlatformSettings } from "../admin/types.js";
import { SettingsValidationError } from "./errors.js";
import { normalizePaymentVerificationSettings } from "../payments/verification-engine/types.js";
import { normalizeVoiceCalloutsSettings } from "../voiceCallouts.js";
import { normalizeMiniAppContent } from "../miniAppContent/normalize.js";

export const SETTINGS_TOP_LEVEL_KEYS = [
  "maintenanceMode",
  "maintenanceMessage",
  "maintenanceAllowlist",
  "featureFlags",
  "defaultRoomConfig",
  "gameTimers",
  "payoutRules",
  "platform",
  "notifications",
  "emailNotifications",
  "paymentAccounts",
  "paymentVerification",
  "headerAds",
  "jackpot",
  "leaderboardRewards",
  "winPatterns",
  "voiceCallouts",
  "miniAppContent",
] as const satisfies readonly (keyof PlatformSettings)[];


export type SettingsTopLevelKey = (typeof SETTINGS_TOP_LEVEL_KEYS)[number];

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function reqNum(obj: Record<string, unknown>, key: string, min?: number, max?: number): number {
  const v = obj[key];
  if (typeof v !== "number" || Number.isNaN(v)) {
    throw new SettingsValidationError(`${key} must be a number`);
  }
  if (min !== undefined && v < min) throw new SettingsValidationError(`${key} must be >= ${min}`);
  if (max !== undefined && v > max) throw new SettingsValidationError(`${key} must be <= ${max}`);
  return v;
}

function reqBool(obj: Record<string, unknown>, key: string): boolean {
  const v = obj[key];
  if (typeof v !== "boolean") throw new SettingsValidationError(`${key} must be a boolean`);
  return v;
}

function reqStr(obj: Record<string, unknown>, key: string, minLen = 0): string {
  const v = obj[key];
  if (typeof v !== "string") throw new SettingsValidationError(`${key} must be a string`);
  if (v.length < minLen) throw new SettingsValidationError(`${key} must be at least ${minLen} characters`);
  return v;
}

function reqArr(obj: Record<string, unknown>, key: string): unknown[] {
  const v = obj[key];
  if (!Array.isArray(v)) throw new SettingsValidationError(`${key} must be an array`);
  return v;
}

export function validateTopLevelSection(key: SettingsTopLevelKey, value: unknown): void {
  switch (key) {
    case "maintenanceMode":
      if (typeof value !== "boolean") throw new SettingsValidationError("maintenanceMode must be a boolean");
      return;
    case "maintenanceMessage":
      if (typeof value !== "string") throw new SettingsValidationError("maintenanceMessage must be a string");
      return;
    case "maintenanceAllowlist": {
      if (!Array.isArray(value)) {
        throw new SettingsValidationError("maintenanceAllowlist must be an array of strings");
      }
      for (const item of value) {
        if (typeof item !== "string") {
          throw new SettingsValidationError("maintenanceAllowlist entries must be strings");
        }
        if (item.trim().length > 128) {
          throw new SettingsValidationError("maintenanceAllowlist entries must be at most 128 characters");
        }
      }
      return;
    }
    case "featureFlags": {
      if (!isObject(value)) throw new SettingsValidationError("featureFlags must be an object");
      for (const key of [
        "maintenanceAllowlist",
        "optimisticWalletDebit",
        "lobbyBillingStaleKeyRecovery",
      ] as const) {
        if (value[key] !== undefined && typeof value[key] !== "boolean") {
          throw new SettingsValidationError(`featureFlags.${key} must be a boolean`);
        }
      }
      return;
    }
    case "defaultRoomConfig": {
      if (!isObject(value)) throw new SettingsValidationError("defaultRoomConfig must be an object");
      reqNum(value, "stake", 1);
      const minPlayers = reqNum(value, "minPlayers", 1);
      const maxPlayers = reqNum(value, "maxPlayers", 1);
      if (minPlayers > maxPlayers) {
        throw new SettingsValidationError("defaultRoomConfig.minPlayers cannot exceed maxPlayers");
      }
      reqNum(value, "lobbySeconds", 1);
      reqNum(value, "lockSeconds", 0);
      reqNum(value, "endedResetSeconds", 0);
      reqNum(value, "rakePercent", 0, 1);
      return;
    }
    case "gameTimers": {
      if (!isObject(value)) throw new SettingsValidationError("gameTimers must be an object");
      reqNum(value, "callIntervalMs", 500);
      reqNum(value, "tickIntervalMs", 200);
      return;
    }
    case "payoutRules": {
      if (!isObject(value)) throw new SettingsValidationError("payoutRules must be an object");
      reqNum(value, "minDeposit", 0);
      reqNum(value, "maxDeposit", 1);
      reqNum(value, "minWithdrawal", 0);
      reqNum(value, "maxWithdrawal", 1);
      reqNum(value, "withdrawalFeePercent", 0, 100);
      reqNum(value, "autoApproveDepositLimit", 0);
      if (value.depositsEnabled !== undefined) reqBool(value, "depositsEnabled");
      if (value.withdrawalsEnabled !== undefined) reqBool(value, "withdrawalsEnabled");
      if (value.minDepositToUnlock !== undefined) reqNum(value, "minDepositToUnlock", 0);
      if (value.autoPayoutEnabled !== undefined) reqBool(value, "autoPayoutEnabled");
      if (value.autoPayoutMaxEtb !== undefined) reqNum(value, "autoPayoutMaxEtb", 0);
      return;
    }
    case "platform": {
      if (!isObject(value)) throw new SettingsValidationError("platform must be an object");
      reqStr(value, "platformName", 1);
      reqStr(value, "supportEmail", 3);
      reqStr(value, "currency", 1);
      reqNum(value, "defaultPlayerBalance", 0);
      reqNum(value, "maxCardsPerPlayer", 1, 4);
      if (value.depositBonusEnabled !== undefined) reqBool(value, "depositBonusEnabled");
      if (value.depositBonusPercent !== undefined) reqNum(value, "depositBonusPercent", 0, 100);
      if (value.depositBonusMinAmount !== undefined) reqNum(value, "depositBonusMinAmount", 0);
      if (value.referralBonusEnabled !== undefined) reqBool(value, "referralBonusEnabled");
      if (value.referralBonusAmount !== undefined) reqNum(value, "referralBonusAmount", 0);
      if (value.referralBonusMinDeposit !== undefined) reqNum(value, "referralBonusMinDeposit", 0);
      return;
    }
    case "notifications": {
      if (!isObject(value)) throw new SettingsValidationError("notifications must be an object");
      reqBool(value, "depositAlerts");
      reqBool(value, "withdrawalAlerts");
      reqBool(value, "fraudAlerts");
      reqBool(value, "gameAlerts");
      reqBool(value, "maintenanceAlerts");
      reqBool(value, "securityAlerts");
      reqNum(value, "largeTransactionThreshold", 0);
      return;
    }
    case "emailNotifications": {
      if (!isObject(value)) throw new SettingsValidationError("emailNotifications must be an object");
      reqBool(value, "enabled");
      reqStr(value, "recipientEmail");
      reqStr(value, "smtpHost");
      reqNum(value, "smtpPort", 1);
      reqBool(value, "smtpSecure");
      reqStr(value, "smtpUser");
      reqStr(value, "smtpPass");
      reqStr(value, "fromEmail");
      return;
    }
    case "paymentAccounts": {
      const arr = value;
      if (!Array.isArray(arr)) throw new SettingsValidationError("paymentAccounts must be an array");
      for (const item of arr) {
        if (!isObject(item)) throw new SettingsValidationError("paymentAccounts entries must be objects");
        reqStr(item, "id", 1);
        reqStr(item, "label", 1);
        reqStr(item, "method", 1);
        reqStr(item, "account", 1);
        reqStr(item, "name", 1);
        reqBool(item, "visible");
      }
      return;
    }
    case "paymentVerification": {
      if (!isObject(value)) throw new SettingsValidationError("paymentVerification must be an object");
      const normalized = normalizePaymentVerificationSettings(value);
      const pv = normalized as unknown as Record<string, unknown>;
      reqBool(pv, "enabled");
      if (normalized.provider !== "sms_gateway") {
        throw new SettingsValidationError("paymentVerification.provider must be sms_gateway");
      }
      reqBool(pv, "autoApproveEnabled");
      reqNum(pv, "amountToleranceEtb", 0);
      if (normalized.allowedSmsSenders.length === 0) {
        throw new SettingsValidationError("paymentVerification.allowedSmsSenders must not be empty");
      }
      for (const sender of normalized.allowedSmsSenders) {
        if (typeof sender !== "string" || !sender.trim()) {
          throw new SettingsValidationError("paymentVerification.allowedSmsSenders must be strings");
        }
      }
      if (normalized.allowedCbeSenders.length === 0) {
        throw new SettingsValidationError("paymentVerification.allowedCbeSenders must not be empty");
      }
      for (const sender of normalized.allowedCbeSenders) {
        if (typeof sender !== "string" || !sender.trim()) {
          throw new SettingsValidationError("paymentVerification.allowedCbeSenders must be strings");
        }
      }
      const app = normalized.smsGatewayApp;
      if (
        app !== "sms_forwarder" &&
        app !== "macrodroid" &&
        app !== "tasker" &&
        app !== "http_shortcuts" &&
        app !== "custom"
      ) {
        throw new SettingsValidationError("paymentVerification.smsGatewayApp invalid");
      }
      if (!normalized.smsGatewayDeviceLabel.trim()) {
        throw new SettingsValidationError("paymentVerification.smsGatewayDeviceLabel required");
      }
      reqNum(pv, "claimExpiryHours", 1);
      return;
    }
    case "headerAds": {
      if (!isObject(value)) throw new SettingsValidationError("headerAds must be an object");
      reqBool(value, "enabled");
      reqStr(value, "displayStyle", 1);
      reqNum(value, "slideIntervalMs", 1000);
      if (value.fontFamily !== undefined) {
        const allowed = ["plus-jakarta", "system", "condensed", "serif", "mono"];
        if (typeof value.fontFamily !== "string" || !allowed.includes(value.fontFamily)) {
          throw new SettingsValidationError("headerAds.fontFamily is invalid");
        }
      }
      if (value.fontSizePx !== undefined) {
        reqNum(value, "fontSizePx", 10, 24);
      }
      const slides = reqArr(value, "slides");
      for (const slide of slides) {
        if (!isObject(slide)) throw new SettingsValidationError("headerAds.slides entries must be objects");
        reqStr(slide, "id", 1);
        reqBool(slide, "enabled");
        reqStr(slide, "textEn");
        reqStr(slide, "textAm");
        reqStr(slide, "icon");
        reqStr(slide, "gradient", 1);
        reqNum(slide, "sortOrder", 0);
        if (slide.contexts !== undefined) {
          const contexts = reqArr(slide, "contexts");
          for (const ctx of contexts) {
            if (
              typeof ctx !== "string" ||
              !["lobby", "active", "jackpot", "completed"].includes(ctx)
            ) {
              throw new SettingsValidationError("headerAds.slides.contexts invalid");
            }
          }
        }
        if (slide.lowBalanceOnly !== undefined) reqBool(slide, "lowBalanceOnly");
      }
      return;
    }
    case "jackpot": {
      if (!isObject(value)) throw new SettingsValidationError("jackpot must be an object");
      reqBool(value, "enabled");
      reqNum(value, "gamesPerCycle", 1);
      const pct = reqNum(value, "contributionPercent", 0);
      if (pct > 1) throw new SettingsValidationError("jackpot.contributionPercent must be <= 1");
      return;
    }
    case "leaderboardRewards": {
      if (!isObject(value)) throw new SettingsValidationError("leaderboardRewards must be an object");
      for (const period of ["daily", "weekly"] as const) {
        const p = value[period];
        if (!isObject(p)) throw new SettingsValidationError(`leaderboardRewards.${period} must be an object`);
        reqBool(p, "enabled");
        if (p.mode !== "fixed" && p.mode !== "percent_revenue") {
          throw new SettingsValidationError(`leaderboardRewards.${period}.mode invalid`);
        }
        const winnerCount = reqNum(p, "winnerCount", 1);
        const tiers = reqArr(p, "tiers");
        if (tiers.length < winnerCount) {
          throw new SettingsValidationError(`leaderboardRewards.${period}.tiers too short`);
        }
      }
      return;
    }
    case "winPatterns": {
      if (!isObject(value)) throw new SettingsValidationError("winPatterns must be an object");
      const patterns = reqArr(value, "patterns");
      if (patterns.length === 0) throw new SettingsValidationError("winPatterns.patterns must not be empty");
      return;
    }
    case "voiceCallouts": {
      if (!isObject(value)) throw new SettingsValidationError("voiceCallouts must be an object");
      const normalized = normalizeVoiceCalloutsSettings(value);
      const v = normalized as unknown as Record<string, unknown>;
      reqBool(v, "enabled");
      reqBool(v, "announceBingo");
      reqBool(v, "announceOut");
      if (normalized.voiceSource !== "human") {
        throw new SettingsValidationError("voiceCallouts.voiceSource must be human");
      }
      if (normalized.activeGender !== "male" && normalized.activeGender !== "female") {
        throw new SettingsValidationError("voiceCallouts.activeGender must be male or female");
      }
      if (normalized.callStyle !== "letter-number" && normalized.callStyle !== "number-only") {
        throw new SettingsValidationError("voiceCallouts.callStyle invalid");
      }
      if (!normalized.activeVoiceId?.trim()) {
        throw new SettingsValidationError("voiceCallouts.activeVoiceId required");
      }
      if (!Array.isArray(normalized.voices) || normalized.voices.length === 0) {
        throw new SettingsValidationError("voiceCallouts.voices must be a non-empty array");
      }
      for (const profile of normalized.voices) {
        const p = profile as unknown as Record<string, unknown>;
        if (!isObject(p)) throw new SettingsValidationError("voiceCallouts.voices entry invalid");
        reqStr(p, "id", 1);
        reqStr(p, "label", 1);
        reqStr(p, "voiceId", 1);
        reqStr(p, "audioFolder", 1);
        reqNum(p, "rate", -50, 50);
        reqNum(p, "pitch", -20, 20);
        reqNum(p, "volume", 0, 100);
      }
      return;
    }
    case "miniAppContent": {
      normalizeMiniAppContent(value);
      return;
    }
    default:
      throw new SettingsValidationError(`Unknown settings key: ${key}`);
  }
}


export function validatePlatformSettings(settings: PlatformSettings): void {
  for (const key of SETTINGS_TOP_LEVEL_KEYS) {
    validateTopLevelSection(key, settings[key]);
  }
}

export function parseCliValue(raw: string): unknown {
  const trimmed = raw.trim();
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (trimmed === "null") return null;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    try {
      return JSON.parse(trimmed);
    } catch {
      throw new SettingsValidationError(`Invalid JSON value: ${raw}`);
    }
  }
  return trimmed;
}

export function setAtPath(root: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split(".").filter(Boolean);
  if (parts.length === 0) throw new SettingsValidationError("Path required");
  let cur: Record<string, unknown> = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const seg = parts[i]!;
    const next = cur[seg];
    if (!isObject(next)) throw new SettingsValidationError(`Cannot set ${path}: ${seg} is not an object`);
    cur = next;
  }
  cur[parts[parts.length - 1]!] = value;
}

export function getAtPath(root: unknown, path: string): unknown {
  const parts = path.split(".").filter(Boolean);
  let cur: unknown = root;
  for (const seg of parts) {
    if (!isObject(cur)) return undefined;
    cur = cur[seg];
  }
  return cur;
}

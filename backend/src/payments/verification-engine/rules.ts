import type { ExternalVerifyResponse, RuleCheckResult, VerificationContext } from "./types.js";
import type { VerifyProvider } from "./types.js";
import { resolveTransactionId } from "./transactionReference.js";

export function checkAmountMatch(
  declared: number,
  verified: number | undefined,
  toleranceEtb: number
): RuleCheckResult {
  if (verified === undefined || Number.isNaN(verified)) {
    return { ok: true };
  }
  const diff = Math.abs(declared - verified);
  if (diff <= toleranceEtb) return { ok: true };
  return {
    ok: false,
    reason: `❌ Amount mismatch: you entered ${declared} ETB but the SMS shows ${verified} ETB`,
  };
}

export function checkProviderResponse(
  response: ExternalVerifyResponse,
  ctx: VerificationContext
): RuleCheckResult {
  if (!response.verified) {
    const detail = response.reason ?? response.errorCode ?? response.status ?? "not verified";
    return { ok: false, reason: `Provider rejected payment: ${detail}` };
  }
  if (!response.transactionId) {
    return { ok: false, reason: "Provider verified but no transaction ID returned" };
  }
  if (response.provider && !response.provider.toLowerCase().includes(ctx.provider)) {
    const p = response.provider.toLowerCase();
    const ok =
      (ctx.provider === "cbe" && p.includes("cbe")) ||
      (ctx.provider === "telebirr" && p.includes("tele"));
    if (!ok) {
      return {
        ok: false,
        reason: `Provider mismatch: expected ${ctx.provider}, got ${response.provider}`,
      };
    }
  }
  return { ok: true };
}

export function checkDuplicate(
  transactionId: string | undefined,
  isUsed: (txId: string) => boolean
): RuleCheckResult {
  if (!transactionId) return { ok: true };
  const normalized = transactionId.trim().toUpperCase();
  if (!normalized) return { ok: true };
  if (isUsed(normalized)) {
    return { ok: false, reason: "❌ This transaction ID has already been used." };
  }
  return { ok: true };
}

/** @deprecated Prefer extractTransactionReference — kept for gateway store lookups. */
export function normalizeTransactionId(txId: string, provider?: VerifyProvider): string {
  return resolveTransactionId(txId, provider);
}

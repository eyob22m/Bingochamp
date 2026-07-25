import type { VerifyProvider } from "./types.js";
import { parseCbeIncomingSms } from "../sms/cbeParser.js";
import { parseTelebirrIncomingSms } from "../sms/telebirrParser.js";

export interface ExtractedTransactionReference {
  txnId: string;
  amountEtb?: number;
  source: "telebirr_sms" | "cbe_sms" | "bare_id";
}

/** TeleBirr refs: 2 letters + 2 digits + 4–8 alphanumerics (e.g. DG56KAU5FG). */
const TELEBIRR_ID = /^[A-Z]{2}\d{2}[A-Z0-9]{4,8}$/;

/** CBE refs: FT… or bank-style alphanumeric refs. */
const CBE_FT_ID = /^FT\d{5,}[A-Z0-9]*$/i;
const CBE_REF_ID = /^[A-Z]{2}\d{5,}[A-Z0-9]*$/;

const TELEBIRR_TXN_PATTERNS = [
  /(?:your\s+)?transaction\s+number\s+is\s*([A-Z0-9]{4,})/i,
  /transaction\s+number[:\s]+([A-Z0-9]{4,})/i,
  /(?:your\s+)?txn\s+id\s+is\s*([A-Z0-9]{4,})/i,
  /(?:txn\s*id|transaction\s*(?:number|id|no\.?)|transaction\s*number)(?:\s+is)?[:\s]+([A-Z0-9]{4,})/i,
  /(?:trx\s*id|receipt\s*(?:no\.?|number)?|receipt\s*#)[:\s]+([A-Z0-9]{4,})/i,
  /transactioninfo\.ethiotelecom\.et\/receipt\/([A-Z0-9]{4,})/i,
  /\b(C[A-Z0-9]{8,24})\b/i,
  /\b([A-Z]{2}\d{2}[A-Z0-9]{4,8})\b/,
];

const CBE_TXN_PATTERNS = [
  /(?:ref(?:erence)?|txn(?:\s*id)?)[:\s\-#]*([A-Z0-9]{6,})/i,
  /\b(FT\d{5,}[A-Z0-9]*)\b/i,
  /\b([A-Z]{2}\d{5,}[A-Z0-9]*)\b/,
];

function cleanToken(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]+$/g, "");
}

function isLenientTelebirrId(id: string): boolean {
  return (
    TELEBIRR_ID.test(id) ||
    /^C[A-Z0-9]{8,24}$/i.test(id) ||
    (id.length >= 4 && id.length <= 24 && !/^\d+$/.test(id))
  );
}

function isLenientCbeId(id: string): boolean {
  return CBE_FT_ID.test(id) || CBE_REF_ID.test(id) || (id.length >= 6 && id.length <= 24 && !/^\d+$/.test(id));
}

export function isValidTransactionId(txnId: string, provider: VerifyProvider): boolean {
  const id = cleanToken(txnId);
  if (!id || id.length < 4 || id.length > 24) return false;
  if (/^\d+$/.test(id)) return false;

  if (provider === "telebirr") return isLenientTelebirrId(id);
  if (provider === "cbe") return isLenientCbeId(id);
  return isLenientTelebirrId(id) || isLenientCbeId(id);
}

function extractFromPatterns(text: string, provider: VerifyProvider): string | null {
  const patterns = provider === "cbe" ? CBE_TXN_PATTERNS : TELEBIRR_TXN_PATTERNS;
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (!match?.[1]) continue;
    const id = cleanToken(match[1]);
    if (isValidTransactionId(id, provider)) return id;
  }
  return null;
}

function looksLikeBareReference(text: string): boolean {
  const compact = text.replace(/\s+/g, "");
  return compact.length <= 24 && !text.includes("\n") && text.split(/\s+/).length <= 2;
}

/**
 * Extract a transaction ID from a bare reference or a pasted payment SMS.
 * Uses the same lenient ID rules as merchant SMS ingest parsers.
 */
export function extractTransactionReference(
  raw: string,
  provider: VerifyProvider
): ExtractedTransactionReference | null {
  const text = raw.trim();
  if (!text) return null;

  if (looksLikeBareReference(text)) {
    const id = cleanToken(text.replace(/\s+/g, ""));
    if (isValidTransactionId(id, provider)) {
      return { txnId: id, source: "bare_id" };
    }
  }

  if (provider === "telebirr") {
    const parsed = parseTelebirrIncomingSms(text);
    if (parsed) {
      return {
        txnId: cleanToken(parsed.txnId),
        amountEtb: parsed.amountEtb,
        source: "telebirr_sms",
      };
    }
  }

  if (provider === "cbe") {
    const parsed = parseCbeIncomingSms(text);
    if (parsed) {
      return {
        txnId: cleanToken(parsed.txnId),
        amountEtb: parsed.amountEtb,
        source: "cbe_sms",
      };
    }
  }

  const fromPatterns = extractFromPatterns(text, provider);
  if (!fromPatterns) return null;

  let amountEtb: number | undefined;
  if (text.length > 40) {
    const parsed =
      provider === "telebirr" ? parseTelebirrIncomingSms(text) : parseCbeIncomingSms(text);
    amountEtb = parsed?.amountEtb;
  }

  return {
    txnId: fromPatterns,
    amountEtb,
    source: provider === "cbe" ? "cbe_sms" : "telebirr_sms",
  };
}

/** Resolve txn id from raw player input; tries TeleBirr then CBE when provider is unknown. */
export function resolveTransactionId(raw: string, provider?: VerifyProvider): string {
  if (provider) {
    return extractTransactionReference(raw, provider)?.txnId ?? "";
  }
  for (const p of ["telebirr", "cbe"] as const) {
    const extracted = extractTransactionReference(raw, p);
    if (extracted) return extracted.txnId;
  }
  return "";
}

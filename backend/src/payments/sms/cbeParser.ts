import { isValidTransactionId } from "../verification-engine/transactionReference.js";

export interface CbeSmsParseResult {
  txnId: string;
  amountEtb: number;
}

const AMOUNT_PATTERNS = [
  /credited\s+with\s+(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)/i,
  /(?:account|a\/c)[^\n]{0,80}?credited\s+(?:with\s+)?(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)/i,
  /(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)\s+(?:is\s+)?credited/i,
  /received\s+(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)/i,
  /amount\s*(?:of|:)?\s*(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)/i,
  /(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)/i,
];

const TXN_PATTERNS = [
  /(?:ref(?:erence)?|txn(?:\s*id)?)[:\s\-#]*([A-Z0-9]{6,})/i,
  /\b(FT\d{5,}[A-Z0-9]*)\b/i,
  /\b([A-Z]{2}\d{5,}[A-Z0-9]*)\b/,
];

function parseAmount(raw: string): number | null {
  for (const pattern of AMOUNT_PATTERNS) {
    const match = pattern.exec(raw);
    if (!match?.[1]) continue;
    const value = Number(match[1].replace(/,/g, ""));
    if (Number.isFinite(value) && value > 0) return Math.round(value * 100) / 100;
  }
  return null;
}

function normalizeTxnToken(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]+$/g, "");
}

function isAcceptableSmsTxnId(id: string): boolean {
  if (isValidTransactionId(id, "cbe")) return true;
  if (/^FT\d{5,}[A-Z0-9]*$/i.test(id)) return true;
  if (/^[A-Z]{2}\d{5,}[A-Z0-9]*$/i.test(id)) return true;
  if (id.length >= 6 && id.length <= 24 && !/^\d+$/.test(id)) return true;
  return false;
}

function parseTxnId(raw: string): string | null {
  for (const pattern of TXN_PATTERNS) {
    const match = pattern.exec(raw);
    if (!match?.[1]) continue;
    const normalized = normalizeTxnToken(match[1]);
    if (isAcceptableSmsTxnId(normalized)) return normalized;
  }
  return null;
}

function looksLikeCbeSms(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes("cbe") ||
    lower.includes("commercial bank") ||
    lower.includes("combank") ||
    lower.includes("8080") ||
    /\bFT\d{5,}/i.test(text) ||
    /account[^\n]{0,40}credited/i.test(text)
  );
}

/** Parse an incoming CBE credit SMS body. */
export function parseCbeIncomingSms(body: string): CbeSmsParseResult | null {
  const text = body.replace(/\u00a0/g, " ").trim();
  if (!text) return null;
  if (!looksLikeCbeSms(text)) return null;

  const amountEtb = parseAmount(text);
  const txnId = parseTxnId(text);
  if (!amountEtb || !txnId) return null;

  return { txnId, amountEtb };
}

import { normalizeTransactionId } from "../verification-engine/rules.js";

export interface TelebirrOutboundParseResult {
  txnId: string;
  amountEtb: number;
  /** Full or Telebirr-masked phone, e.g. `0912345678` or `2519****6110` */
  receiverPhone?: string;
  receiverName?: string;
  /** SMS timestamp string when present, e.g. `17/07/2026 10:38:00` */
  transferredAt?: string;
}

/**
 * Primary Telebirr merchant debit pattern (phone may be masked with *):
 * `transferred ETB {amount} to {name} ({phone}) on {date} {time}. Your transaction number is {txnId}.`
 */
const PRIMARY_PATTERN =
  /transferred\s+ETB\s+([\d,]+(?:\.\d{1,2})?)\s+to\s+(.+?)\s*\(((?:\+?251|0)?9[\d*]{8,12})\)\s+on\s+(\d{1,2}\/\d{1,2}\/\d{4}\s+\d{1,2}:\d{2}(?::\d{2})?).*?(?:your\s+)?transaction\s+number\s+is\s+([A-Z0-9]{4,})/is;

const TRANSFER_AMOUNT_RE =
  /(?:transferred|sent|paid|debited)\s+ETB\s+([\d,]+(?:\.\d{1,2})?)/i;

const TXN_PATTERNS = [
  /(?:your\s+)?transaction\s+number\s+is\s+([A-Z0-9]{4,})/i,
  /(?:txn\s*id|transaction\s*(?:number|id|no\.?))(?:\s+is)?[:\s]+([A-Z0-9]{4,})/i,
  /transactioninfo\.ethiotelecom\.et\/receipt\/([A-Z0-9]{4,})/i,
];

/** Full digits or Telebirr-masked phones inside parentheses / word bounds */
const RECEIVER_PHONE_PATTERNS = [
  /\(((?:\+?251|0)?9[\d*]{8,12})\)/,
  /\b((?:\+?251|0)?9[\d*]{8,12})\b/,
  /\b(09\d{8})\b/,
  /\b(2519\d{8})\b/,
  /\b(251\d{9})\b/,
];

const TIMESTAMP_PATTERNS = [
  /\bon\s+(\d{1,2}\/\d{1,2}\/\d{4}\s+\d{1,2}:\d{2}(?::\d{2})?)/i,
  /\bat\s+(\d{1,2}\/\d{1,2}\/\d{4}\s+\d{1,2}:\d{2}(?::\d{2})?)/i,
];

function parseAmountToken(raw: string): number | null {
  const value = Number(raw.replace(/,/g, ""));
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : null;
}

function parseAmount(raw: string): number | null {
  const match = TRANSFER_AMOUNT_RE.exec(raw);
  if (!match?.[1]) return null;
  return parseAmountToken(match[1]);
}

function parseTxnId(raw: string): string | null {
  for (const pattern of TXN_PATTERNS) {
    const match = pattern.exec(raw);
    if (!match?.[1]) continue;
    const normalized = normalizeTransactionId(match[1]);
    if (normalized.length >= 4) return normalized;
  }
  return null;
}

/** Keep digits and * so masked phones like 2519****6110 survive for matching. */
function normalizePhoneToken(raw: string): string | undefined {
  const token = raw.replace(/[^\d*]/g, "");
  if (token.replace(/\*/g, "").length < 4) return undefined;
  if (token.length < 9) return undefined;
  return token;
}

function parseReceiverPhone(raw: string): string | undefined {
  for (const pattern of RECEIVER_PHONE_PATTERNS) {
    const match = pattern.exec(raw);
    if (!match?.[1]) continue;
    const normalized = normalizePhoneToken(match[1]);
    if (normalized) return normalized;
  }
  return undefined;
}

function parseTransferredAt(raw: string): string | undefined {
  for (const pattern of TIMESTAMP_PATTERNS) {
    const match = pattern.exec(raw);
    if (match?.[1]) return match[1].trim();
  }
  return undefined;
}

/** Parse Telebirr outbound transfer / debit confirmation SMS (for withdrawal verification). */
export function parseTelebirrOutboundSms(body: string): TelebirrOutboundParseResult | null {
  const text = body.trim();
  if (!text) return null;
  if (!/(?:transferred|sent|paid|debited|withdrawn)/i.test(text)) return null;
  if (/received\s+ETB/i.test(text)) return null;

  const primary = PRIMARY_PATTERN.exec(text);
  if (primary) {
    const amountEtb = parseAmountToken(primary[1]);
    const txnId = normalizeTransactionId(primary[5]);
    if (amountEtb && txnId.length >= 4) {
      return {
        txnId,
        amountEtb,
        receiverName: primary[2].trim().replace(/\s+/g, " "),
        receiverPhone: normalizePhoneToken(primary[3]),
        transferredAt: primary[4].trim(),
      };
    }
  }

  const amountEtb = parseAmount(text);
  const txnId = parseTxnId(text);
  if (!amountEtb || !txnId) return null;

  return {
    txnId,
    amountEtb,
    receiverPhone: parseReceiverPhone(text),
    transferredAt: parseTransferredAt(text),
  };
}

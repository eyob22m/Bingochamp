import { isValidTransactionId } from "../verification-engine/transactionReference.js";

export interface TelebirrSmsParseResult {
  txnId: string;
  amountEtb: number;
  sender?: string;
  senderPhone?: string;
  receivedAt?: string;
}

const AMOUNT_PATTERNS = [
  // Amharic Telebirr — received amount (before balance line)
  /\([^)]+\)\s+([\d,]+(?:\.\d{1,2})?)\s*ብር/u,
  /([\d,]+(?:\.\d{1,2})?)\s*ብር\s+በ\s+\d{2}\/\d{2}\/\d{4}/u,
  /([\d,]+(?:\.\d{1,2})?)\s*ብር\s+.*?ተቀብለዋል/u,
  // English Telebirr
  /(?:you have )?received\s+(?:a\s+transfer\s+of\s+)?ETB\s*([\d,]+(?:\.\d{1,2})?)/i,
  /(?:you have )?received\s+(?:a\s+transfer\s+of\s+)?(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)/i,
  /(?:you have )?received\s+(?:ETB\s+)?([\d,]+(?:\.\d{1,2})?)\s+birr\b/i,
  /(?:you have )?received\s+(?:ETB\s+)?([\d,]+(?:\.\d{1,2})?)/i,
  /received\s+(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)/i,
  /([\d,]+(?:\.\d{1,2})?)\s*(?:ETB|Birr|Br\.?)\s+(?:has been|was)\s+(?:received|credited)/i,
  /ETB\s*([\d,]+(?:\.\d{1,2})?)\s+(?:has been|was)\s+received/i,
  /credited\s+(?:with\s+)?(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)/i,
  /amount\s*(?:of|:)?\s*(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)/i,
  /(?:ETB|Birr|Br\.?)\s*([\d,]+(?:\.\d{1,2})?)/i,
];

const TXN_PATTERNS = [
  // Amharic: የሂሳብ እንቅስቃሴ ቁጥርዎ DGE9TYWT41
  /የሂሳብ\s+እንቅስቃሴ\s+ቁጥርዎ\s+([A-Z0-9]{4,})/u,
  /ቁጥርዎ\s+([A-Z0-9]{4,})/u,
  // English Telebirr
  /(?:your\s+)?transaction\s+number\s+is\s*([A-Z0-9]{4,})/i,
  /transaction\s+number[:\s]+([A-Z0-9]{4,})/i,
  /(?:your\s+)?txn\s+id\s+is\s*([A-Z0-9]{4,})/i,
  /(?:txn\s*id|transaction\s*(?:number|id|no\.?)|transaction\s*number)(?:\s+is)?[:\s]+([A-Z0-9]{4,})/i,
  /(?:trx\s*id|receipt\s*(?:no\.?|number)?|receipt\s*#)[:\s]+([A-Z0-9]{4,})/i,
  /transactioninfo\.ethiotelecom\.et\/receipt\/([A-Z0-9]{4,})/i,
  /\b(C[A-Z0-9]{8,24})\b/i,
  /\b([A-Z]{2}\d{2}[A-Z0-9]{4,8})\b/,
];

const SENDER_PATTERNS = [
  // Amharic: ከ Eyob Misganaw(2519****6589)
  /ከ\s+(.+?)\s*\((?:\+?251|0)?9[\d*]{8,12}\)/u,
  /ከ\s+((?:\+?251|0)?9[\d*]{8,12})/u,
  // English
  /from\s+(.+?)\s*\((?:\+?251|0)?9[\d*]{8,12}\)/i,
  /from\s+((?:\+?251|0)?9[\d*]{8,12})/i,
  /from\s+([A-Za-z][A-Za-z0-9 .'-]{1,48}?)(?:\s+on|\s+at|[,.]\s*(?:Your|YOUR|Transaction|TRANSACTION|\d{4}-|\d{2}-))/i,
];

const RECEIVED_AT_PATTERN = /(?:በ|on)\s+(\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}:\d{2})/iu;

function normalizeSmsText(raw: string): string {
  return raw
    .replace(/\u00a0/g, " ")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .trim();
}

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

/** Lenient txn id check for SMS ingest — deposit validation stays strict elsewhere. */
function isAcceptableSmsTxnId(id: string): boolean {
  if (isValidTransactionId(id, "telebirr")) return true;
  if (/^C[A-Z0-9]{8,24}$/i.test(id)) return true;
  if (id.length >= 4 && id.length <= 24 && !/^\d+$/.test(id)) return true;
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

function normalizeSenderPhone(raw: string): string | undefined {
  const digits = raw.replace(/[^\d*]/g, "");
  if (digits.length < 9) return undefined;
  return digits.replace(/\*/g, "");
}

function parseSender(raw: string): { sender?: string; senderPhone?: string } {
  for (const pattern of SENDER_PATTERNS) {
    const match = pattern.exec(raw);
    if (!match?.[1]) continue;
    const token = match[1].trim().replace(/\s+/g, " ");
    if (!token) continue;
    if (/^(?:\+?251|0)?9[\d*]{8,12}$/i.test(token.replace(/\s/g, ""))) {
      const phone = normalizeSenderPhone(token);
      return { sender: phone, senderPhone: phone };
    }
    return { sender: token };
  }
  return {};
}

function parseReceivedAt(raw: string): string | undefined {
  const match = RECEIVED_AT_PATTERN.exec(raw);
  return match?.[1]?.trim();
}

/** Parse an incoming Telebirr credit SMS body (English or Amharic UTF-8). */
export function parseTelebirrIncomingSms(body: string): TelebirrSmsParseResult | null {
  const text = normalizeSmsText(body);
  if (!text) return null;

  // Outbound / debit confirmations are handled by telebirrOutboundParser — never ingest as deposits.
  if (/(?:transferred|sent|paid|debited)\s+ETB/i.test(text) && !/received\s+ETB/i.test(text)) {
    return null;
  }

  const amountEtb = parseAmount(text);
  const txnId = parseTxnId(text);
  if (!amountEtb || !txnId) return null;

  const { sender, senderPhone } = parseSender(text);
  const receivedAt = parseReceivedAt(text);
  return { txnId, amountEtb, sender, senderPhone, receivedAt };
}

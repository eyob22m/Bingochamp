import type { VerifyProvider } from "../verification-engine/types.js";
import { parseCbeIncomingSms } from "./cbeParser.js";
import { parseTelebirrIncomingSms } from "./telebirrParser.js";
import { parseTelebirrOutboundSms } from "./telebirrOutboundParser.js";

export interface IncomingSmsParseResult {
  provider: VerifyProvider;
  txnId: string;
  amountEtb: number;
  sender?: string;
  senderPhone?: string;
}

export interface OutgoingPayoutSmsParseResult {
  provider: VerifyProvider;
  txnId: string;
  amountEtb: number;
  receiverPhone?: string;
  receiverName?: string;
  transferredAt?: string;
}

export interface SmsSenderRules {
  telebirrSenders: string[];
  cbeSenders: string[];
}

function senderMatches(sender: string, allowed: string[]): boolean {
  if (allowed.length === 0) return false;
  const normalized = sender.toLowerCase().trim();
  return allowed.some((entry) => {
    const needle = entry.trim().toLowerCase();
    return (
      needle.length > 0 &&
      (normalized === needle || normalized.includes(needle) || needle.includes(normalized))
    );
  });
}

function inferProviderFromSender(sender: string, rules: SmsSenderRules): VerifyProvider | null {
  const telebirr = senderMatches(sender, rules.telebirrSenders);
  const cbe = senderMatches(sender, rules.cbeSenders);
  if (telebirr && !cbe) return "telebirr";
  if (cbe && !telebirr) return "cbe";
  return null;
}

function inferProviderFromBody(body: string): VerifyProvider | null {
  const lower = body.toLowerCase();
  if (
    lower.includes("telebirr") ||
    lower.includes("ethio telecom") ||
    lower.includes("ethiotelecom") ||
    /transactioninfo\.ethiotelecom\.et/i.test(body) ||
    body.includes("ቴሌብር") ||
    body.includes("ተቀብለዋል") ||
    body.includes("ኢትዮ ቴሌኮም") ||
    body.includes("የሂሳብ እንቅስቃሴ")
  ) {
    return "telebirr";
  }
  if (
    lower.includes("cbe") ||
    lower.includes("commercial bank") ||
    lower.includes("combank") ||
    lower.includes("8080") ||
    /\bFT\d{5,}/i.test(body) ||
    /account[^\n]{0,40}credited/i.test(body)
  ) {
    return "cbe";
  }
  return null;
}

/** Detect Telebirr or CBE incoming credit SMS using sender hints and body patterns. */
export function parseIncomingCreditSms(
  body: string,
  sender: string,
  rules: SmsSenderRules
): IncomingSmsParseResult | null {
  const hinted = inferProviderFromSender(sender, rules) ?? inferProviderFromBody(body);

  if (hinted === "telebirr" || !hinted) {
    const telebirr = parseTelebirrIncomingSms(body);
    if (telebirr) return { provider: "telebirr", ...telebirr };
  }

  if (hinted === "cbe" || !hinted) {
    const cbe = parseCbeIncomingSms(body);
    if (cbe) return { provider: "cbe", ...cbe };
  }

  return null;
}

/** Detect outbound payout SMS (Telebirr transfer confirmation) for withdrawal verification. */
export function parseOutgoingPayoutSms(
  body: string,
  sender: string,
  rules: SmsSenderRules
): OutgoingPayoutSmsParseResult | null {
  const hinted = inferProviderFromSender(sender, rules);

  if (hinted === "telebirr" || !hinted) {
    const telebirr = parseTelebirrOutboundSms(body);
    if (telebirr) {
      return {
        provider: "telebirr",
        txnId: telebirr.txnId,
        amountEtb: telebirr.amountEtb,
        receiverPhone: telebirr.receiverPhone,
        receiverName: telebirr.receiverName,
        transferredAt: telebirr.transferredAt,
      };
    }
  }

  return null;
}

export function senderAllowedForGateway(sender: string, rules: SmsSenderRules): boolean {
  return senderMatches(sender, rules.telebirrSenders) || senderMatches(sender, rules.cbeSenders);
}

export function paymentVerificationToSenderRules(pv: {
  allowedSmsSenders: string[];
  allowedCbeSenders: string[];
}): SmsSenderRules {
  return {
    telebirrSenders: pv.allowedSmsSenders,
    cbeSenders: pv.allowedCbeSenders,
  };
}

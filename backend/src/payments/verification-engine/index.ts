import type { ReceivedTransfer } from "../received-transfers/types.js";
import { mapMethodToProvider } from "../paymentMethods.js";
import {
  checkAmountMatch,
  checkDuplicate,
} from "./rules.js";
import { extractTransactionReference } from "./transactionReference.js";
import type {
  PaymentVerificationSettings,
  VerificationContext,
  VerificationOutcome,
} from "./types.js";

export type { PaymentVerificationSettings, VerificationOutcome, DepositVerificationStatus, SmsGatewayAppId } from "./types.js";
export { normalizePaymentVerificationSettings } from "./types.js";
export { mapMethodToProvider } from "../paymentMethods.js";

export interface VerificationEngineDeps {
  getSettings: () => PaymentVerificationSettings;
  getAutoApproveLimit: () => number;
  isTransactionUsed: (txId: string) => boolean;
  findReceivedTransfer: (txnId: string, provider?: VerificationContext["provider"]) => ReceivedTransfer | null;
  claimReceivedTransfer: (
    txnId: string,
    playerId: string,
    depositId: string,
    provider?: VerificationContext["provider"]
  ) => { ok: true; transfer: ReceivedTransfer } | { ok: false; reason: string };
}

export class VerificationEngine {
  constructor(private deps: VerificationEngineDeps) {}

  verify(ctx: VerificationContext): VerificationOutcome {
    const settings = this.deps.getSettings();

    if (!settings.enabled) {
      return {
        status: "manual",
        providerVerified: false,
        verificationNote: "Automatic verification disabled — awaiting admin review",
        autoApproved: false,
      };
    }

    if (ctx.provider !== "telebirr" && ctx.provider !== "cbe") {
      return {
        status: "manual",
        providerVerified: false,
        verificationNote: `SMS gateway verification is not available for ${ctx.method}`,
        autoApproved: false,
      };
    }

    const providerLabel = ctx.provider === "cbe" ? "CBE" : "TeleBirr";

    const rawRef = ctx.transactionReference?.trim() ?? "";
    const extracted = extractTransactionReference(rawRef, ctx.provider);
    if (!extracted) {
      const looksLikeSms =
        rawRef.length > 40 ||
        rawRef.includes("\n") ||
        /received|etb|credited|telebirr|transaction\s+number|ብር|ተቀብለዋል/i.test(rawRef);
      console.info("[deposit-verify] invalid_txn_reference", {
        depositId: ctx.depositId,
        provider: ctx.provider,
        reason: "ID mismatch — could not extract transaction ID from player input",
      });
      return {
        status: "failed",
        providerVerified: false,
        verificationNote: looksLikeSms
          ? "❌ SMS not recognized. Please paste the full Telebirr or CBE SMS."
          : "❌ Transaction ID not found. Please check and try again.",
        autoApproved: false,
      };
    }

    const txnId = extracted.txnId;

    if (extracted.amountEtb !== undefined && extracted.source !== "bare_id") {
      const pastedAmountCheck = checkAmountMatch(
        ctx.amount,
        extracted.amountEtb,
        settings.amountToleranceEtb
      );
      if (!pastedAmountCheck.ok) {
        console.info("[deposit-verify] pasted_amount_mismatch", {
          depositId: ctx.depositId,
          txnId,
          declared: ctx.amount,
          pasted: extracted.amountEtb,
          reason: pastedAmountCheck.reason,
        });
        return {
          status: "failed",
          providerVerified: false,
          extractedTxId: txnId,
          extractedAmount: extracted.amountEtb,
          verificationNote:
            pastedAmountCheck.reason ??
            "❌ Amount mismatch: the amount in your SMS does not match what you entered.",
          autoApproved: false,
        };
      }
    }

    const duplicateCheck = checkDuplicate(txnId, this.deps.isTransactionUsed);
    if (!duplicateCheck.ok) {
      return {
        status: "failed",
        providerVerified: false,
        extractedTxId: txnId,
        verificationNote: duplicateCheck.reason ?? "❌ This transaction ID has already been used.",
        autoApproved: false,
      };
    }

    const transfer = this.deps.findReceivedTransfer(txnId, ctx.provider);
    if (!transfer) {
      console.info("[deposit-verify] transfer_not_found", {
        depositId: ctx.depositId,
        txnId,
        amount: ctx.amount,
        provider: ctx.provider,
        reason: "SMS not delivered or transaction ID mismatch",
      });
      return {
        status: "processing",
        providerVerified: false,
        extractedTxId: txnId,
        verificationNote:
          `Waiting for ${providerLabel} confirmation SMS on the merchant phone — submit will auto-complete when it arrives`,
        autoApproved: false,
      };
    }

    if (transfer.status === "claimed") {
      if (transfer.depositId === ctx.depositId) {
        return this.buildVerifiedOutcome(ctx, transfer, settings, txnId, true);
      }
      return {
        status: "failed",
        providerVerified: false,
        extractedTxId: txnId,
        extractedAmount: transfer.amountEtb,
        verificationNote: "❌ This transaction ID has already been used.",
        autoApproved: false,
      };
    }

    if (transfer.status !== "unclaimed") {
      return {
        status: "failed",
        providerVerified: false,
        extractedTxId: txnId,
        extractedAmount: transfer.amountEtb,
        verificationNote: `Transfer is ${transfer.status} and cannot be used`,
        autoApproved: false,
      };
    }

    const transferProvider = transfer.provider ?? "telebirr";
    if (transferProvider !== ctx.provider) {
      return {
        status: "failed",
        providerVerified: false,
        extractedTxId: txnId,
        extractedAmount: transfer.amountEtb,
        verificationNote: `Transaction ID belongs to ${transferProvider.toUpperCase()}, not ${ctx.provider.toUpperCase()}`,
        autoApproved: false,
      };
    }

    const amountCheck = checkAmountMatch(ctx.amount, transfer.amountEtb, settings.amountToleranceEtb);
    if (!amountCheck.ok) {
      console.info("[deposit-verify] amount_mismatch", {
        depositId: ctx.depositId,
        txnId,
        declared: ctx.amount,
        smsAmount: transfer.amountEtb,
        reason: amountCheck.reason,
      });
      return {
        status: "failed",
        providerVerified: true,
        extractedTxId: txnId,
        extractedAmount: transfer.amountEtb,
        verificationNote: amountCheck.reason ?? "❌ Amount mismatch.",
        autoApproved: false,
      };
    }

    const claim = this.deps.claimReceivedTransfer(txnId, ctx.playerId, ctx.depositId, ctx.provider);
    if (!claim.ok) {
      console.info("[deposit-verify] claim_failed", {
        depositId: ctx.depositId,
        txnId,
        reason: claim.reason,
      });
      return {
        status: "failed",
        providerVerified: false,
        extractedTxId: txnId,
        extractedAmount: transfer.amountEtb,
        verificationNote: claim.reason,
        autoApproved: false,
      };
    }

    return this.buildVerifiedOutcome(ctx, claim.transfer, settings, txnId, false);
  }

  private buildVerifiedOutcome(
    ctx: VerificationContext,
    transfer: ReceivedTransfer,
    _settings: PaymentVerificationSettings,
    txnId: string,
    alreadyClaimed: boolean
  ): VerificationOutcome {
    console.info("[deposit-verify] matched", {
      depositId: ctx.depositId,
      txnId,
      declaredAmount: ctx.amount,
      smsAmount: transfer.amountEtb,
      provider: transfer.provider ?? "telebirr",
    });

    return {
      status: "verified",
      providerVerified: true,
      extractedTxId: txnId,
      extractedAmount: transfer.amountEtb,
      verificationNote: `Auto-verified via merchant SMS (${txnId})${alreadyClaimed ? " — already linked" : ""}`,
      autoApproved: true,
    };
  }
}

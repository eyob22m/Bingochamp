import type { DepositVerificationStatus } from "../wallet/types.js";
import type { AdminStore } from "../admin/AdminStore.js";
import type { WalletStore } from "../wallet/WalletStore.js";
import type { WalletSnapshot } from "../wallet/types.js";
import type { ReceivedTransfersStore } from "./received-transfers/ReceivedTransfersStore.js";
import { VerificationEngine, mapMethodToProvider } from "./verification-engine/index.js";
import type { VerificationOutcome } from "./verification-engine/types.js";
import { resolveTransactionId, extractTransactionReference } from "./verification-engine/transactionReference.js";
import type { DepositRequest } from "../wallet/types.js";

export type DepositVerifiedHandler = (playerId: string, snapshot: WalletSnapshot) => void;

const SMS_RETRY_MS = 10_000;
const SMS_RETRY_ATTEMPTS = 18;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function logVerify(event: string, detail: Record<string, unknown>): void {
  console.info(`[deposit-verify] ${event}`, detail);
}

function resolveDepositTxnCandidates(
  request: DepositRequest,
  provider: ReturnType<typeof mapMethodToProvider>
): string[] {
  const keys = new Set<string>();
  if (request.extractedTxId) {
    keys.add(request.extractedTxId.trim().toUpperCase().replace(/[^A-Z0-9]+$/g, ""));
  }
  if (provider && request.transactionReference) {
    const extracted = extractTransactionReference(request.transactionReference, provider);
    if (extracted?.txnId) keys.add(extracted.txnId);
    const resolved = resolveTransactionId(request.transactionReference, provider);
    if (resolved) keys.add(resolved);
    const bare = request.transactionReference.trim().toUpperCase().replace(/[^A-Z0-9]+$/g, "");
    if (bare) keys.add(bare);
  }
  return [...keys].filter((k) => k.length >= 4);
}

export class DepositVerificationService {
  private engine: VerificationEngine;
  private inFlight = new Set<string>();
  private static instance: DepositVerificationService | undefined;

  constructor(
    private walletStore: WalletStore,
    private adminStore: AdminStore,
    private receivedTransfers: ReceivedTransfersStore,
    private onVerified?: DepositVerifiedHandler
  ) {
    DepositVerificationService.instance = this;
    this.engine = new VerificationEngine({
      getSettings: () => this.adminStore.getSettings().paymentVerification,
      getAutoApproveLimit: () => this.adminStore.getSettings().payoutRules.autoApproveDepositLimit,
      isTransactionUsed: (txId) => this.walletStore.isTransactionIdUsed(txId),
      findReceivedTransfer: (txnId, provider) => this.receivedTransfers.findByTxnId(txnId, provider),
      claimReceivedTransfer: (txnId, playerId, depositId, provider) =>
        this.receivedTransfers.claim(txnId, playerId, depositId, provider),
    });
  }

  static getInstance(): DepositVerificationService | undefined {
    return DepositVerificationService.instance;
  }

  /** Re-run SMS matching for a pending deposit (used before admin approval). */
  verifyDepositNow(depositId: string, preferTxnId?: string): VerificationOutcome | null {
    const request = this.walletStore.getDepositRequest(depositId);
    if (!request || request.status !== "pending") return null;

    const provider = mapMethodToProvider(request.method);
    if (!provider) {
      logVerify("unsupported_method", { depositId, method: request.method });
      return {
        status: "manual",
        providerVerified: false,
        verificationNote: `Unsupported payment method for auto-verify: ${request.method}`,
        autoApproved: false,
      };
    }

    return this.engine.verify({
      depositId,
      playerId: request.playerId,
      amount: request.amount,
      method: request.method,
      transactionReference: preferTxnId ?? request.transactionReference,
      provider,
    });
  }

  private findReceivedTransferForDeposit(
    request: DepositRequest,
    provider: ReturnType<typeof mapMethodToProvider>
  ) {
    for (const txnId of resolveDepositTxnCandidates(request, provider)) {
      const row = this.receivedTransfers.findByTxnId(txnId, provider ?? undefined);
      if (row) return row;
    }
    return null;
  }

  private retryVerifyAgainstStoredTransfer(
    depositId: string,
    request: DepositRequest,
    provider: NonNullable<ReturnType<typeof mapMethodToProvider>>
  ): VerificationOutcome | null {
    const transfer = this.findReceivedTransferForDeposit(request, provider);
    if (!transfer) return null;

    const byStoredId = this.verifyDepositNow(depositId, transfer.txnId);
    if (byStoredId?.status === "verified") return byStoredId;

    for (const txnId of resolveDepositTxnCandidates(request, provider)) {
      const retry = this.verifyDepositNow(depositId, txnId);
      if (retry?.status === "verified") return retry;
    }
    return byStoredId;
  }

  /**
   * Admin approval path — re-check merchant SMS/transfers, then credit wallet when matched.
   */
  approveDepositAsAdmin(depositId: string): DepositRequest {
    const request = this.walletStore.getDepositRequest(depositId);
    if (!request) throw new Error("Deposit request not found.");
    if (request.status !== "pending") throw new Error("Deposit already reviewed.");

    const provider = mapMethodToProvider(request.method);
    let outcome = this.verifyDepositNow(depositId);
    if (!outcome) throw new Error("Deposit request not found.");

    if (outcome.status === "processing" && provider) {
      const retried = this.retryVerifyAgainstStoredTransfer(depositId, request, provider);
      if (retried) outcome = retried;
    }

    const txnCandidates = resolveDepositTxnCandidates(request, provider);
    const txnId =
      outcome.extractedTxId ??
      request.extractedTxId ??
      txnCandidates[0];
    const receivedTransfer = this.findReceivedTransferForDeposit(request, provider);

    logVerify("admin_approve_attempt", {
      depositId,
      playerId: request.playerId,
      amount: request.amount,
      extractedTxId: outcome.extractedTxId,
      extractedAmount: outcome.extractedAmount,
      status: outcome.status,
      receivedTransferFound: Boolean(receivedTransfer),
      receivedTransferAmount: receivedTransfer?.amountEtb,
      note: outcome.verificationNote,
    });

    if (outcome.status === "verified") {
      return this.completeAdminApproval(depositId, outcome);
    }

    if (outcome.status === "processing" && receivedTransfer) {
      const retry = this.verifyDepositNow(depositId, receivedTransfer.txnId);
      if (retry?.status === "verified") {
        return this.completeAdminApproval(depositId, retry);
      }
      if (retry?.status === "manual" && retry.providerVerified && receivedTransfer.status === "unclaimed") {
        return this.completeAdminApproval(depositId, retry, retry.verificationNote);
      }
    }

    if (
      outcome.status === "manual" &&
      outcome.providerVerified &&
      receivedTransfer?.status === "unclaimed" &&
      txnId &&
      provider
    ) {
      const claim = this.receivedTransfers.claim(txnId, request.playerId, depositId, provider);
      if (claim.ok) {
        return this.completeAdminApproval(
          depositId,
          {
            ...outcome,
            status: "verified",
            extractedTxId: claim.transfer.txnId,
            extractedAmount: claim.transfer.amountEtb,
            verificationNote: `Admin approved — matched merchant SMS (${claim.transfer.txnId}), SMS amount ${claim.transfer.amountEtb} ETB`,
            autoApproved: true,
          },
          `Admin approved — matched merchant SMS (${claim.transfer.txnId})`
        );
      }
    }

    if (outcome.status === "manual" && !outcome.providerVerified) {
      logVerify("admin_approve_not_found", {
        depositId,
        txnId,
        txnCandidates,
        reason: outcome.verificationNote ?? "ID mismatch or SMS not delivered",
      });
      throw new Error(
        outcome.verificationNote?.includes("amount")
          ? outcome.verificationNote
          : "Transaction ID not found. Please verify the ID or ask player to resubmit."
      );
    }

    if (outcome.status === "processing") {
      logVerify("admin_approve_sms_pending", {
        depositId,
        txnId,
        txnCandidates,
        reason: "SMS not delivered",
      });
      throw new Error(
        "Transaction ID not found. Please verify the ID or ask player to resubmit."
      );
    }

    logVerify("admin_approve_rejected", {
      depositId,
      txnId,
      txnCandidates,
      declaredAmount: request.amount,
      extractedAmount: outcome.extractedAmount,
      reason: outcome.verificationNote ?? "verification failed",
    });
    throw new Error(
      outcome.verificationNote ||
        "Transaction ID not found. Please verify the ID or ask player to resubmit."
    );
  }

  private completeAdminApproval(
    depositId: string,
    outcome: VerificationOutcome,
    note?: string
  ): DepositRequest {
    this.walletStore.updateDepositVerification(depositId, {
      verificationStatus: "verified",
      providerVerified: true,
      extractedTxId: outcome.extractedTxId,
      extractedAmount: outcome.extractedAmount,
      verificationNote: note ?? outcome.verificationNote,
      verifiedAt: Date.now(),
    });
    const reviewed = this.walletStore.reviewDeposit(depositId, true, note ?? outcome.verificationNote);
    this.onVerified?.(reviewed.playerId, this.walletStore.getSnapshot(reviewed.playerId));
    return reviewed;
  }

  schedule(depositId: string): void {
    if (this.inFlight.has(depositId)) return;
    this.inFlight.add(depositId);
    void this.run(depositId).finally(() => {
      this.inFlight.delete(depositId);
    });
  }

  /** When an SMS arrives, retry pending deposits that reference the same Txn ID. */
  scheduleMatching(txnId: string): void {
    const incomingKeys = new Set<string>();
    const bare = txnId.trim().toUpperCase().replace(/[^A-Z0-9]+$/g, "");
    if (bare) incomingKeys.add(bare);
    const resolvedAny = resolveTransactionId(txnId);
    if (resolvedAny) incomingKeys.add(resolvedAny);
    for (const p of ["telebirr", "cbe"] as const) {
      const resolved = resolveTransactionId(txnId, p);
      if (resolved) incomingKeys.add(resolved);
    }

    for (const request of this.walletStore.listDeposits("pending")) {
      const provider = mapMethodToProvider(request.method);
      if (!provider) continue;

      const playerTx =
        request.extractedTxId ??
        (resolveTransactionId(request.transactionReference ?? "", provider) ||
          request.transactionReference?.trim().toUpperCase().replace(/[^A-Z0-9]+$/g, "") ||
          "");

      if (!playerTx) continue;

      if (incomingKeys.has(playerTx)) {
        this.schedule(request.id);
        continue;
      }

      const playerTransfer = this.receivedTransfers.findByTxnId(playerTx, provider);
      if (playerTransfer && incomingKeys.has(playerTransfer.txnId)) {
        this.schedule(request.id);
      }
    }
  }

  private async run(depositId: string): Promise<void> {
    const request = this.walletStore.getDepositRequest(depositId);
    if (!request || request.status !== "pending") return;

    const provider = mapMethodToProvider(request.method);
    if (!provider) {
      this.walletStore.updateDepositVerification(depositId, {
        verificationStatus: "manual",
        verificationNote: `Unsupported payment method for auto-verify: ${request.method}`,
      });
      return;
    }

    this.walletStore.updateDepositVerification(depositId, {
      verificationStatus: "processing",
      verificationNote: "Matching transaction against SMS gateway…",
    });

    let outcome = this.engine.verify({
      depositId,
      playerId: request.playerId,
      amount: request.amount,
      method: request.method,
      transactionReference: request.transactionReference,
      provider,
    });

    for (let attempt = 0; attempt < SMS_RETRY_ATTEMPTS && outcome.status === "processing"; attempt++) {
      await sleep(SMS_RETRY_MS);
      const latest = this.walletStore.getDepositRequest(depositId);
      if (!latest || latest.status !== "pending") return;
      outcome = this.engine.verify({
        depositId,
        playerId: latest.playerId,
        amount: latest.amount,
        method: latest.method,
        transactionReference: latest.transactionReference,
        provider,
      });
    }

    if (outcome.status === "processing") {
      const latest = this.walletStore.getDepositRequest(depositId);
      if (latest) {
        const retried = this.retryVerifyAgainstStoredTransfer(depositId, latest, provider);
        if (retried) outcome = retried;
      }
    }

    if (outcome.status === "processing") {
      outcome = {
        ...outcome,
        status: "manual" as DepositVerificationStatus,
        verificationNote:
          "Payment SMS not received yet — your balance will update automatically once the merchant phone receives it",
      };
    }

    this.walletStore.updateDepositVerification(depositId, {
      verificationStatus: outcome.status,
      providerVerified: outcome.providerVerified,
      extractedTxId: outcome.extractedTxId,
      extractedAmount: outcome.extractedAmount,
      verificationNote: outcome.verificationNote,
      verifiedAt: outcome.providerVerified ? Date.now() : undefined,
    });

    logVerify("deposit_run_complete", {
      depositId,
      status: outcome.status,
      extractedTxId: outcome.extractedTxId,
      extractedAmount: outcome.extractedAmount,
      autoApproved: outcome.autoApproved,
      note: outcome.verificationNote,
    });

    if (outcome.status === "failed") {
      const req = this.walletStore.getDepositRequest(depositId);
      if (req) {
        this.walletStore.recordSecurityEvent({
          type: "fraud_alert",
          playerId: req.playerId,
          detail: `Deposit ${depositId}: ${outcome.verificationNote ?? "Deposit verification failed"}`,
        });
      }
    }

    if (outcome.status === "verified") {
      try {
        const reviewed = this.walletStore.reviewDeposit(depositId, true, outcome.verificationNote);
        this.onVerified?.(reviewed.playerId, this.walletStore.getSnapshot(reviewed.playerId));
        logVerify("deposit_auto_credited", { depositId, playerId: reviewed.playerId, amount: reviewed.amount });
      } catch (err) {
        logVerify("deposit_auto_credit_failed", {
          depositId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }
}

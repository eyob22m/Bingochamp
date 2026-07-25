import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { resolveTransactionId } from "../verification-engine/transactionReference.js";
import type { VerifyProvider } from "../verification-engine/types.js";
import type {
  ReceivedTransfer,
  ReceivedTransferProvider,
  ReceivedTransferStats,
  ReceivedTransferStatus,
} from "./types.js";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../data");
const STORE_FILE = join(DATA_DIR, "received-transfers.json");

interface PersistedReceivedTransfers {
  byTxnId: Record<string, ReceivedTransfer>;
}

function loadStore(): PersistedReceivedTransfers {
  mkdirSync(DATA_DIR, { recursive: true });
  if (!existsSync(STORE_FILE)) return { byTxnId: {} };
  try {
    const raw = JSON.parse(readFileSync(STORE_FILE, "utf8")) as PersistedReceivedTransfers;
    const byTxnId: Record<string, ReceivedTransfer> = {};
    for (const [key, row] of Object.entries(raw.byTxnId ?? {})) {
      byTxnId[key] = {
        ...row,
        provider: row.provider ?? "telebirr",
      };
    }
    return { byTxnId };
  } catch {
    return { byTxnId: {} };
  }
}

function normalizeStoredTxnId(txnId: string, provider?: ReceivedTransferProvider): string {
  const verifyProvider = provider as VerifyProvider | undefined;
  const resolved = verifyProvider
    ? resolveTransactionId(txnId, verifyProvider)
    : resolveTransactionId(txnId);
  if (resolved) return resolved;
  return txnId.trim().toUpperCase().replace(/[^A-Z0-9]+$/g, "");
}

function lookupTransfer(
  store: PersistedReceivedTransfers,
  txnId: string,
  provider?: ReceivedTransferProvider
): ReceivedTransfer | undefined {
  const keys = new Set<string>();
  const primary = normalizeStoredTxnId(txnId, provider);
  if (primary) keys.add(primary);
  for (const p of ["telebirr", "cbe"] as const) {
    const alt = resolveTransactionId(txnId, p);
    if (alt) keys.add(alt);
  }
  const bare = txnId.trim().toUpperCase().replace(/[^A-Z0-9]+$/g, "");
  if (bare) keys.add(bare);

  for (const key of keys) {
    const row = store.byTxnId[key];
    if (row) return row;
  }
  return undefined;
}

function newId(): string {
  return `rt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export interface ListReceivedTransfersOpts {
  limit?: number;
  status?: ReceivedTransferStatus;
  provider?: ReceivedTransferProvider;
}

export class ReceivedTransfersStore {
  private store: PersistedReceivedTransfers;

  constructor() {
    this.store = loadStore();
  }

  private persist(): void {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(STORE_FILE, JSON.stringify(this.store, null, 2), "utf8");
  }

  findByTxnId(txnId: string, provider?: ReceivedTransferProvider): ReceivedTransfer | null {
    const row = lookupTransfer(this.store, txnId, provider);
    return row ? { ...row, provider: row.provider ?? "telebirr" } : null;
  }

  getStats(): ReceivedTransferStats {
    const rows = Object.values(this.store.byTxnId);
    return {
      total: rows.length,
      unclaimed: rows.filter((r) => r.status === "unclaimed").length,
      claimed: rows.filter((r) => r.status === "claimed").length,
      expired: rows.filter((r) => r.status === "expired").length,
      rejected: rows.filter((r) => r.status === "rejected").length,
      telebirr: rows.filter((r) => (r.provider ?? "telebirr") === "telebirr").length,
      cbe: rows.filter((r) => r.provider === "cbe").length,
    };
  }

  listRecent(opts: ListReceivedTransfersOpts = {}): ReceivedTransfer[] {
    const limit = opts.limit ?? 50;
    return Object.values(this.store.byTxnId)
      .filter((row) => (opts.status ? row.status === opts.status : true))
      .filter((row) =>
        opts.provider ? (row.provider ?? "telebirr") === opts.provider : true
      )
      .sort((a, b) => b.parsedAt - a.parsedAt)
      .slice(0, limit)
      .map((row) => ({ ...row, provider: row.provider ?? "telebirr" }));
  }

  insertFromSms(params: {
    provider: ReceivedTransferProvider;
    txnId: string;
    amountEtb: number;
    rawSmsBody: string;
    smsSender?: string;
    receivedAt: number;
    sourceDevice?: string;
  }): { inserted: boolean; transfer: ReceivedTransfer } {
    return this.insertFromGateway({ ...params, parsedBy: "server" });
  }

  /** Store SMS credit from gateway APK or server parser into received-transfers.json. */
  insertFromGateway(params: {
    provider: ReceivedTransferProvider;
    txnId: string;
    amountEtb: number;
    rawSmsBody: string;
    smsSender?: string;
    receivedAt: number;
    sourceDevice?: string;
    parsedBy?: "gateway_apk" | "server";
  }): { inserted: boolean; transfer: ReceivedTransfer } {
    const txnId = normalizeStoredTxnId(params.txnId, params.provider);
    if (!txnId || txnId.length < 4) {
      throw new Error("Invalid transaction ID in SMS parse result.");
    }
    const existing = this.store.byTxnId[txnId];
    if (existing) {
      console.info("[deposit-verify] received_transfer_exists", {
        txnId,
        amountEtb: existing.amountEtb,
        status: existing.status,
        parsedBy: params.parsedBy ?? "server",
      });
      return { inserted: false, transfer: { ...existing, provider: existing.provider ?? "telebirr" } };
    }

    const transfer: ReceivedTransfer = {
      id: newId(),
      provider: params.provider,
      txnId,
      amountEtb: params.amountEtb,
      rawSmsBody: params.rawSmsBody,
      smsSender: params.smsSender,
      receivedAt: params.receivedAt,
      parsedAt: Date.now(),
      status: "unclaimed",
      sourceDevice: params.sourceDevice,
    };

    this.store.byTxnId[txnId] = transfer;
    this.persist();
    console.info("[deposit-verify] received_transfer_stored", {
      txnId,
      amountEtb: transfer.amountEtb,
      provider: transfer.provider,
      parsedBy: params.parsedBy ?? "server",
      device: params.sourceDevice,
    });
    return { inserted: true, transfer: { ...transfer } };
  }

  claim(
    txnId: string,
    playerId: string,
    depositId: string,
    provider?: ReceivedTransferProvider
  ): { ok: true; transfer: ReceivedTransfer } | { ok: false; reason: string } {
    const row = lookupTransfer(this.store, txnId, provider);
    if (!row) {
      console.info("[deposit-verify] claim_transfer_missing", { txnId, depositId, provider });
      return {
        ok: false,
        reason: "Transaction ID not found. Please verify the ID or ask player to resubmit.",
      };
    }
    const key = row.txnId;
    if (row.status === "claimed") {
      if (row.depositId === depositId) {
        return { ok: true, transfer: { ...row, provider: row.provider ?? "telebirr" } };
      }
      return { ok: false, reason: "Transaction already claimed for another deposit." };
    }
    if (row.status !== "unclaimed") {
      return { ok: false, reason: `Transfer is ${row.status} and cannot be claimed.` };
    }

    row.status = "claimed";
    row.claimedBy = playerId;
    row.claimedAt = Date.now();
    row.depositId = depositId;
    this.store.byTxnId[key] = row;
    this.persist();
    return { ok: true, transfer: { ...row, provider: row.provider ?? "telebirr" } };
  }

  releaseIfOwned(txnId: string, depositId: string, provider?: ReceivedTransferProvider): boolean {
    const row = lookupTransfer(this.store, txnId, provider);
    if (!row || row.depositId !== depositId || row.status !== "claimed") return false;
    const key = row.txnId;
    row.status = "unclaimed";
    row.claimedBy = undefined;
    row.claimedAt = undefined;
    row.depositId = undefined;
    this.store.byTxnId[key] = row;
    this.persist();
    return true;
  }

  markStatus(txnId: string, status: ReceivedTransferStatus, provider?: ReceivedTransferProvider): ReceivedTransfer | null {
    const row = lookupTransfer(this.store, txnId, provider);
    if (!row) return null;
    const key = row.txnId;
    row.status = status;
    this.store.byTxnId[key] = row;
    this.persist();
    return { ...row, provider: row.provider ?? "telebirr" };
  }
}

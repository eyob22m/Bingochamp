import { mkdirSync, readFileSync, writeFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { extractTransactionReference } from "../payments/verification-engine/transactionReference.js";
import { checkAmountMatch } from "../payments/verification-engine/rules.js";
import { mapMethodToProvider } from "../payments/paymentMethods.js";
import type { DepositAttemptRecord, DepositRequest, DepositStatus, DepositVerificationStatus, PaymentMethod, WalletSecurityEvent, WalletSnapshot, WalletTransaction, WithdrawalRequest, WithdrawalStatus } from "./types.js";
import type { FinancialDashboardData, FinancialPeriod } from "../admin/types.js";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../data");
const STORE_FILE = join(DATA_DIR, "wallet-store.json");
const PROOFS_DIR = join(DATA_DIR, "proofs");
const PAYOUT_CLAIM_TIMEOUT_MS = 10 * 60 * 1000;
const DEPOSIT_RATE_LIMIT_COUNT = 3;
const DEPOSIT_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const WITHDRAWAL_DAILY_MAX_ETB = 5000;
const WITHDRAWAL_2FA_THRESHOLD_ETB = 1000;

interface IdempotencyRecord {
  playerId: string;
  kind: "debit" | "credit";
  amount: number;
  balanceAfter: number;
  at: number;
  note?: string;
}

interface PersistedStore {
  balances: Record<string, number>;
  withdrawableBalances?: Record<string, number>;
  bonusBalances?: Record<string, number>;
  /** Lifetime bingo + jackpot prize ETB credited per player (source of truth for profile Total Won). */
  lifetimeWon?: Record<string, number>;
  transactions: Record<string, WalletTransaction[]>;
  depositRequests: DepositRequest[];
  withdrawalRequests: WithdrawalRequest[];
  usedTransactionIds: Record<string, { depositId: string; playerId: string; usedAt: number }>;
  depositAttempts?: DepositAttemptRecord[];
  securityEvents?: WalletSecurityEvent[];
  /** Persisted lobby/stake mutation keys — survives restart to prevent double charge/refund. */
  idempotencyKeys?: Record<string, IdempotencyRecord>;
}

function ensureDirs(): void {
  mkdirSync(DATA_DIR, { recursive: true });
  mkdirSync(PROOFS_DIR, { recursive: true });
}

function loadStore(): PersistedStore {
  ensureDirs();
  if (!existsSync(STORE_FILE)) {
    return { balances: {}, transactions: {}, depositRequests: [], withdrawalRequests: [], usedTransactionIds: {} };
  }
  try {
    const raw = JSON.parse(readFileSync(STORE_FILE, "utf8")) as PersistedStore;
    return {
      ...raw,
      withdrawalRequests: raw.withdrawalRequests ?? [],
      usedTransactionIds: raw.usedTransactionIds ?? {},
      withdrawableBalances: raw.withdrawableBalances ?? {},
      bonusBalances: raw.bonusBalances ?? {},
      lifetimeWon: raw.lifetimeWon ?? {},
      depositAttempts: raw.depositAttempts ?? [],
      securityEvents: raw.securityEvents ?? [],
      idempotencyKeys: raw.idempotencyKeys ?? {},
    };
  } catch {
    return {
      balances: {},
      transactions: {},
      depositRequests: [],
      withdrawalRequests: [],
      usedTransactionIds: {},
      withdrawableBalances: {},
      bonusBalances: {},
      lifetimeWon: {},
      depositAttempts: [],
      securityEvents: [],
    };
  }
}

function saveStore(store: PersistedStore): void {
  ensureDirs();
  writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), "utf8");
}

function newId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/** One fraud alert per unique incident (retries must not flood the feed). */
function walletFraudFingerprint(detail: string, playerId: string): string {
  const normalized = detail
    .toLowerCase()
    .replace(/\b\d{10,15}\b/g, "#id")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);
  return `${playerId}|${normalized}`;
}

function roundEtb(n: number): number {
  return Math.round(n * 100) / 100;
}

function normalizeEthiopianPhone(raw?: string): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 9) return null;
  if (digits.startsWith("251") && digits.length >= 12) return digits.slice(-9);
  if (digits.startsWith("0") && digits.length >= 10) return digits.slice(-9);
  return digits.slice(-9);
}

/**
 * Normalize to a 9-char local pattern (leading 9…), preserving Telebirr * masks.
 * `2519****6110` → `9****6110`, `0912345678` → `912345678`.
 */
function toLocalPhonePattern(raw?: string): string | null {
  if (!raw) return null;
  let token = raw.replace(/[^\d*]/g, "");
  if (!token) return null;
  if (token.startsWith("251") && token.length >= 12) token = token.slice(3);
  if (token.startsWith("0") && token.length >= 10) token = token.slice(1);
  if (token.length > 9) token = token.slice(-9);
  if (token.length < 9) return null;
  return token;
}

/** Exact match for full numbers; prefix/suffix match when SMS phone is masked (****). */
function ethiopianPhonesMatch(expected?: string, fromSms?: string): boolean {
  if (!expected || !fromSms) return false;
  const full = normalizeEthiopianPhone(expected);
  if (!full) return false;

  if (!fromSms.includes("*")) {
    const smsFull = normalizeEthiopianPhone(fromSms);
    return Boolean(smsFull && smsFull === full);
  }

  const pattern = toLocalPhonePattern(fromSms);
  if (!pattern || pattern.length !== full.length) return false;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "*") continue;
    if (ch !== full[i]) return false;
  }
  // Require enough visible digits so **** alone cannot match everything.
  const visible = pattern.replace(/\*/g, "").length;
  return visible >= 4;
}

export class WalletStore {
  private store: PersistedStore;
  private getDefaultBalance: () => number;
  /** Per-player critical-section locks (single-process; serializes nested wallet+lobby billing). */
  private playerLocks = new Map<string, number>();
  private static readonly IDEMPOTENCY_CAP = 50_000;

  constructor(getDefaultBalance: () => number = () => 0) {
    this.store = loadStore();
    this.getDefaultBalance = getDefaultBalance;
    if (!this.store.withdrawableBalances) {
      this.store.withdrawableBalances = {};
    }
    if (!this.store.bonusBalances) {
      this.store.bonusBalances = {};
    }
    if (!this.store.idempotencyKeys) {
      this.store.idempotencyKeys = {};
    }
    this.ensureBalanceBucketsMigrated();
    this.ensureLifetimeWonMigrated();
  }

  /**
   * Exclusive lock per player for atomic lobby reserve+bill / refund sequences.
   * Re-entrant for the same player (depth counter) so helpers may nest safely.
   */
  withPlayerLock<T>(playerId: string, fn: () => T): T {
    const depth = this.playerLocks.get(playerId) ?? 0;
    this.playerLocks.set(playerId, depth + 1);
    try {
      return fn();
    } finally {
      const next = (this.playerLocks.get(playerId) ?? 1) - 1;
      if (next <= 0) this.playerLocks.delete(playerId);
      else this.playerLocks.set(playerId, next);
    }
  }

  hasIdempotencyKey(key: string): boolean {
    return Boolean(this.store.idempotencyKeys?.[key]);
  }

  getIdempotencyRecord(key: string): IdempotencyRecord | null {
    return this.store.idempotencyKeys?.[key] ?? null;
  }

  clearIdempotencyKey(key: string): void {
    if (!this.store.idempotencyKeys?.[key]) return;
    delete this.store.idempotencyKeys[key];
    this.persist();
    console.info("[wallet] idempotency-cleared", { key });
  }

  private rememberIdempotency(
    key: string,
    record: IdempotencyRecord,
  ): void {
    if (!this.store.idempotencyKeys) this.store.idempotencyKeys = {};
    this.store.idempotencyKeys[key] = record;
    const keys = Object.keys(this.store.idempotencyKeys);
    if (keys.length <= WalletStore.IDEMPOTENCY_CAP) return;
    // Drop oldest ~25% by timestamp.
    const sorted = keys
      .map((k) => ({ k, at: this.store.idempotencyKeys![k]!.at }))
      .sort((a, b) => a.at - b.at);
    const drop = Math.floor(sorted.length / 4);
    for (let i = 0; i < drop; i++) {
      delete this.store.idempotencyKeys[sorted[i]!.k];
    }
  }

  private ensureLifetimeWonMigrated(): void {
    if (!this.store.lifetimeWon) this.store.lifetimeWon = {};
    let changed = false;
    for (const playerId of Object.keys(this.store.transactions)) {
      if (playerId in this.store.lifetimeWon) continue;
      let sum = 0;
      for (const tx of this.store.transactions[playerId] ?? []) {
        if (tx.type === "game_win" || tx.type === "jackpot_prize") sum += tx.amount;
      }
      this.store.lifetimeWon[playerId] = roundEtb(sum);
      changed = true;
    }
    if (changed) this.persist();
  }

  private addLifetimeWon(playerId: string, amount: number): void {
    if (amount <= 0) return;
    if (!this.store.lifetimeWon) this.store.lifetimeWon = {};
    const current = this.store.lifetimeWon[playerId] ?? 0;
    this.store.lifetimeWon[playerId] = roundEtb(current + amount);
  }

  getTotalWon(playerId: string): number {
    return roundEtb(this.store.lifetimeWon?.[playerId] ?? 0);
  }

  private ensureBalanceBucketsMigrated(): void {
    const ids = new Set([
      ...Object.keys(this.store.balances),
      ...Object.keys(this.store.withdrawableBalances ?? {}),
      ...Object.keys(this.store.bonusBalances ?? {}),
      ...Object.keys(this.store.transactions),
    ]);
    let changed = false;
    for (const playerId of ids) {
      if (!(playerId in this.store.withdrawableBalances!)) {
        this.store.withdrawableBalances![playerId] = this.replayWithdrawable(playerId);
        changed = true;
      }
      if (!(playerId in this.store.bonusBalances!)) {
        this.store.bonusBalances![playerId] = Math.max(
          0,
          roundEtb(this.getBalance(playerId) - this.getWithdrawableBalance(playerId))
        );
        changed = true;
      }
      changed = this.normalizeBalanceBuckets(playerId) || changed;
    }
    if (changed) this.persist();
  }

  private ensureBalanceRecord(playerId: string): void {
    if (!(playerId in this.store.balances)) {
      this.store.balances[playerId] = this.getBalance(playerId);
    }
    if (!this.store.withdrawableBalances) this.store.withdrawableBalances = {};
    if (!this.store.bonusBalances) this.store.bonusBalances = {};
    if (!(playerId in this.store.withdrawableBalances)) {
      this.store.withdrawableBalances[playerId] = 0;
    }
    if (!(playerId in this.store.bonusBalances)) {
      this.store.bonusBalances[playerId] = Math.max(
        0,
        roundEtb(this.store.balances[playerId] - this.getWithdrawableBalance(playerId))
      );
    }
    this.normalizeBalanceBuckets(playerId);
  }

  /**
   * Persist the platform default balance the first time a player is seen.
   * Admin UI already shows getBalance() (default), but without a ledger row
   * some clients briefly treat the wallet as 0 before /api/wallet returns.
   */
  ensurePlayerBalance(playerId: string): number {
    if (!playerId) return this.getDefaultBalance();
    const created = !(playerId in this.store.balances);
    this.ensureBalanceRecord(playerId);
    if (created) this.persist();
    return this.getBalance(playerId);
  }

  getWithdrawableBalance(playerId: string): number {
    return roundEtb(this.store.withdrawableBalances?.[playerId] ?? 0);
  }

  private setWithdrawableBalance(playerId: string, amount: number): void {
    if (!this.store.withdrawableBalances) this.store.withdrawableBalances = {};
    this.store.withdrawableBalances[playerId] = Math.max(0, roundEtb(amount));
  }

  getBonusBalance(playerId: string): number {
    return roundEtb(
      this.store.bonusBalances?.[playerId] ??
        Math.max(0, this.getBalance(playerId) - this.getWithdrawableBalance(playerId))
    );
  }

  private setBonusBalance(playerId: string, amount: number): void {
    if (!this.store.bonusBalances) this.store.bonusBalances = {};
    this.store.bonusBalances[playerId] = Math.max(0, roundEtb(amount));
  }

  private addWithdrawable(playerId: string, amount: number): void {
    if (amount <= 0) return;
    this.setWithdrawableBalance(playerId, this.getWithdrawableBalance(playerId) + amount);
  }

  private addBonus(playerId: string, amount: number): void {
    if (amount <= 0) return;
    this.setBonusBalance(playerId, this.getBonusBalance(playerId) + amount);
  }

  private normalizeBalanceBuckets(playerId: string): boolean {
    this.ensureBalanceMaps();
    const balance = roundEtb(this.getBalance(playerId));
    const currentWithdrawable = Math.min(balance, Math.max(0, this.store.withdrawableBalances![playerId] ?? 0));
    const currentBonus = Math.max(0, this.store.bonusBalances![playerId] ?? 0);
    const normalizedBonus = roundEtb(Math.max(0, balance - currentWithdrawable));
    const changed =
      this.store.withdrawableBalances![playerId] !== currentWithdrawable ||
      currentBonus !== normalizedBonus;
    this.store.withdrawableBalances![playerId] = currentWithdrawable;
    this.store.bonusBalances![playerId] = normalizedBonus;
    return changed;
  }

  private ensureBalanceMaps(): void {
    if (!this.store.withdrawableBalances) this.store.withdrawableBalances = {};
    if (!this.store.bonusBalances) this.store.bonusBalances = {};
  }

  /** Spend non-withdrawable playable funds before prize winnings. */
  private applyBucketDebit(playerId: string, amount: number): void {
    const debit = roundEtb(amount);
    if (debit <= 0) return;
    this.ensureBalanceRecord(playerId);
    const balance = this.store.balances[playerId] ?? 0;
    const withdrawable = this.getWithdrawableBalance(playerId);
    const bonus = this.getBonusBalance(playerId);
    const fromBonus = Math.min(bonus, debit);
    const fromWithdrawable = debit - fromBonus;
    this.store.balances[playerId] = roundEtb(balance - debit);
    this.setWithdrawableBalance(playerId, withdrawable - fromWithdrawable);
    this.setBonusBalance(playerId, bonus - fromBonus);
    this.normalizeBalanceBuckets(playerId);
  }

  private replayWithdrawable(playerId: string): number {
    const txs = [...(this.store.transactions[playerId] ?? [])].sort((a, b) => a.createdAt - b.createdAt);
    let withdrawable = 0;
    let nonWithdrawable = 0;

    for (const tx of txs) {
      switch (tx.type) {
        case "deposit":
          if (tx.status === "approved") nonWithdrawable += tx.amount;
          break;
        case "deposit_bonus":
        case "referral_bonus":
          nonWithdrawable += tx.amount;
          break;
        case "game_win":
        case "jackpot_prize":
          withdrawable += tx.amount;
          break;
        case "game_loss":
          this.applyReplayDebit(tx.amount, nonWithdrawable, withdrawable, (nw, w) => {
            nonWithdrawable = nw;
            withdrawable = w;
          });
          break;
        case "jackpot_entry":
          if (tx.note?.toLowerCase().includes("refund")) {
            nonWithdrawable += tx.amount;
          } else {
            this.applyReplayDebit(tx.amount, nonWithdrawable, withdrawable, (nw, w) => {
              nonWithdrawable = nw;
              withdrawable = w;
            });
          }
          break;
        case "withdraw":
          if (tx.status === "approved" || tx.status === "pending") {
            withdrawable -= tx.amount;
          }
          break;
        default:
          break;
      }
    }

    const storedBalance = this.store.balances[playerId];
    if (storedBalance !== undefined) {
      const accounted = roundEtb(nonWithdrawable + withdrawable);
      const gap = roundEtb(storedBalance - accounted);
      if (gap > 0) nonWithdrawable += gap;
    } else if (txs.length === 0) {
      const implicit = this.getDefaultBalance();
      if (implicit > 0) nonWithdrawable += implicit;
    }

    return Math.max(0, roundEtb(withdrawable));
  }

  private applyReplayDebit(
    amount: number,
    nonWithdrawable: number,
    withdrawable: number,
    set: (nw: number, w: number) => void
  ): void {
    const fromNonWithdrawable = Math.min(nonWithdrawable, amount);
    const fromWithdrawable = amount - fromNonWithdrawable;
    set(nonWithdrawable - fromNonWithdrawable, withdrawable - fromWithdrawable);
  }

  private persist(): void {
    saveStore(this.store);
  }

  getBalance(playerId: string): number {
    return this.store.balances[playerId] ?? this.getDefaultBalance();
  }

  private addTransaction(playerId: string, tx: Omit<WalletTransaction, "id" | "createdAt">): WalletTransaction {
    const entry: WalletTransaction = {
      ...tx,
      id: newId("tx"),
      createdAt: Date.now(),
    };
    const list = this.store.transactions[playerId] ?? [];
    this.store.transactions[playerId] = [entry, ...list].slice(0, 100);
    return entry;
  }

  getSnapshot(playerId: string): WalletSnapshot {
    this.ensurePlayerBalance(playerId);
    return {
      balance: this.getBalance(playerId),
      withdrawableBalance: this.getWithdrawableBalance(playerId),
      bonusBalance: this.getBonusBalance(playerId),
      transactions: this.store.transactions[playerId] ?? [],
      pendingDeposits: this.store.depositRequests.filter(
        (d) => d.playerId === playerId && d.status === "pending"
      ),
      totalWon: this.getTotalWon(playerId),
      // Any approved deposit unlocks; UI uses minDepositToUnlock from config for claim amount.
      withdrawalsUnlocked: this.hasUnlockedWithdrawals(playerId, 1),
    };
  }

  /** Bulk read for analytics — avoids per-player snapshot overhead. */
  getTransactionsByPlayer(): Map<string, WalletTransaction[]> {
    return new Map(Object.entries(this.store.transactions));
  }

  /** True if this player has ever had wallet activity (grandfather pre-registration users). */
  hasPlayerRecord(playerId: string): boolean {
    if (playerId in this.store.balances) return true;
    if ((this.store.transactions[playerId]?.length ?? 0) > 0) return true;
    if (this.store.depositRequests.some((d) => d.playerId === playerId)) return true;
    if (this.store.withdrawalRequests.some((w) => w.playerId === playerId)) return true;
    return false;
  }

  getPlayerFinancialSummary(playerId: string): {
    totalDeposited: number;
    totalWithdrawn: number;
    pendingDeposits: number;
    gameWins: number;
    gameLosses: number;
  } {
    const txs = this.store.transactions[playerId] ?? [];
    let totalDeposited = 0;
    let totalWithdrawn = 0;
    let gameWins = 0;
    let gameLosses = 0;

    for (const tx of txs) {
      if (tx.type === "deposit" && tx.status === "approved") totalDeposited += tx.amount;
      if (tx.type === "withdraw" && tx.status === "approved") totalWithdrawn += tx.amount;
      if (tx.type === "game_win" || tx.type === "jackpot_prize") gameWins += 1;
      if (tx.type === "game_loss") gameLosses += 1;
    }

    const pendingDeposits = this.store.depositRequests.filter(
      (d) => d.playerId === playerId && d.status === "pending"
    ).length;

    return { totalDeposited, totalWithdrawn, pendingDeposits, gameWins, gameLosses };
  }

  adjustBalance(playerId: string, delta: number, tx: Omit<WalletTransaction, "id" | "createdAt" | "amount"> & { amount?: number; idempotencyKey?: string }): number {
    return this.withPlayerLock(playerId, () => {
      const key = tx.idempotencyKey;
      if (key && this.hasIdempotencyKey(key)) {
        const prior = this.store.idempotencyKeys![key]!;
        console.info("[wallet] idempotent-skip", {
          key,
          playerId,
          kind: prior.kind,
          amount: prior.amount,
          balance: this.getBalance(playerId),
        });
        return this.getBalance(playerId);
      }

      const roundedDelta = roundEtb(delta);
      const before = this.getBalance(playerId);
      this.ensureBalanceRecord(playerId);
      const current = this.getBalance(playerId);

      if (roundedDelta > 0) {
        this.store.balances[playerId] = roundEtb(current + roundedDelta);
        if (tx.type === "game_win" || tx.type === "jackpot_prize") {
          this.addWithdrawable(playerId, roundedDelta);
          this.addLifetimeWon(playerId, roundedDelta);
        } else {
          this.addBonus(playerId, roundedDelta);
        }
      } else if (roundedDelta < 0) {
        const debit = Math.abs(roundedDelta);
        const actualDebit = Math.min(current, debit);
        this.applyBucketDebit(playerId, actualDebit);
        if (actualDebit + 1e-9 < debit) {
          console.error("[wallet] adjustBalance-clamp", {
            playerId,
            requested: debit,
            applied: actualDebit,
            before,
          });
        }
      }

      this.addTransaction(playerId, {
        type: tx.type,
        amount: Math.abs(roundedDelta),
        method: tx.method,
        status: tx.status,
        depositRequestId: tx.depositRequestId,
        note: tx.note,
        rake: tx.rake,
        roomId: tx.roomId,
        idempotencyKey: key,
      });

      const after = this.getBalance(playerId);
      if (key) {
        this.rememberIdempotency(key, {
          playerId,
          kind: roundedDelta >= 0 ? "credit" : "debit",
          amount: Math.abs(roundedDelta),
          balanceAfter: after,
          at: Date.now(),
          note: tx.note,
        });
      }
      this.persist();
      console.info("[wallet] adjustBalance", {
        playerId,
        delta: roundedDelta,
        before,
        after,
        key: key ?? null,
        note: tx.note ?? null,
        roomId: tx.roomId ?? null,
      });
      return after;
    });
  }

  /** Ledger-only rake row for prepaid stakes (no balance change). */
  recordRoundRake(playerId: string, rake: number, note: string, roomId?: string): void {
    const rounded = Math.round(rake * 100) / 100;
    if (rounded <= 0) return;
    this.addTransaction(playerId, {
      type: "game_loss",
      amount: 0,
      status: "approved",
      note,
      rake: rounded,
      roomId,
    });
    this.persist();
  }

  /**
   * Debit only when balance is sufficient — never clamps to zero.
   * Optional idempotencyKey makes retries safe (same key → no second debit).
   */
  tryDebit(
    playerId: string,
    amount: number,
    tx: Omit<WalletTransaction, "id" | "createdAt" | "amount" | "type"> & {
      type: "game_loss" | "withdraw";
      note?: string;
      rake?: number;
      roomId?: string;
      method?: string;
      status?: WalletTransaction["status"];
      idempotencyKey?: string;
    }
  ): boolean {
    return this.withPlayerLock(playerId, () => {
      const debit = roundEtb(amount);
      if (debit <= 0) return true;

      const key = tx.idempotencyKey;
      if (key && this.hasIdempotencyKey(key)) {
        console.info("[wallet] idempotent-debit-skip", {
          key,
          playerId,
          amount: debit,
          balance: this.getBalance(playerId),
        });
        return true;
      }

      const before = this.getBalance(playerId);
      if (before < debit) {
        console.warn("[wallet] tryDebit-insufficient", {
          playerId,
          need: debit,
          before,
          key: key ?? null,
          note: tx.note ?? null,
          roomId: tx.roomId ?? null,
        });
        return false;
      }

      this.applyBucketDebit(playerId, debit);
      this.addTransaction(playerId, {
        type: tx.type,
        amount: debit,
        method: tx.method,
        status: tx.status ?? "approved",
        depositRequestId: tx.depositRequestId,
        note: tx.note,
        rake: tx.rake,
        roomId: tx.roomId,
        idempotencyKey: key,
      });
      const after = this.getBalance(playerId);
      if (key) {
        this.rememberIdempotency(key, {
          playerId,
          kind: "debit",
          amount: debit,
          balanceAfter: after,
          at: Date.now(),
          note: tx.note,
        });
      }
      this.persist();
      console.info("[wallet] tryDebit", {
        playerId,
        amount: debit,
        before,
        after,
        key: key ?? null,
        note: tx.note ?? null,
        roomId: tx.roomId ?? null,
      });
      if (Math.abs(before - after - debit) > 0.001) {
        console.error("[wallet] BALANCE_INCONSISTENCY tryDebit", {
          playerId,
          before,
          after,
          debit,
          key: key ?? null,
        });
      }
      return true;
    });
  }

  /** Credit with optional idempotency (lobby card refunds / rollbacks). */
  tryCredit(
    playerId: string,
    amount: number,
    tx: Omit<WalletTransaction, "id" | "createdAt" | "amount" | "type"> & {
      type: WalletTransaction["type"];
      note?: string;
      roomId?: string;
      idempotencyKey?: string;
    }
  ): number {
    return this.adjustBalance(playerId, roundEtb(amount), {
      type: tx.type,
      note: tx.note,
      roomId: tx.roomId,
      status: "approved",
      idempotencyKey: tx.idempotencyKey,
    });
  }

  canAfford(playerId: string, amount: number): boolean {
    const cost = Math.round(amount * 100) / 100;
    if (cost <= 0) return true;
    return this.getBalance(playerId) >= cost;
  }

  createDepositRequest(
    params: {
      playerId: string;
      playerName: string;
      amount: number;
      method: PaymentMethod;
      proofBase64?: string;
      proofMime?: string;
      transactionReference: string;
      ip?: string;
      deviceId?: string;
    },
    rules?: { minDeposit: number; maxDeposit: number; depositsEnabled?: boolean }
  ): DepositRequest {
    if (rules?.depositsEnabled === false) {
      throw new Error("⚠️ Deposits are currently unavailable. Please try again later.");
    }
    const amount = Math.round(params.amount);
    const minDeposit = rules?.minDeposit ?? 10;
    const maxDeposit = rules?.maxDeposit ?? 50000;
    if (this.countRecentDepositAttempts(params.playerId) >= DEPOSIT_RATE_LIMIT_COUNT) {
      this.recordSecurityEvent({
        type: "rate_limit",
        playerId: params.playerId,
        detail: `Deposit rate limit: ${DEPOSIT_RATE_LIMIT_COUNT} attempts in 5 minutes`,
        ip: params.ip,
        deviceId: params.deviceId,
      });
      throw new Error("Too many deposit attempts. Try again in a few minutes.");
    }
    if (amount < minDeposit) {
      throw new Error(`Minimum deposit is ${minDeposit} ETB.`);
    }
    if (amount > maxDeposit) {
      throw new Error(`Maximum deposit is ${maxDeposit} ETB.`);
    }

    const pending = this.store.depositRequests.filter(
      (d) => d.playerId === params.playerId && d.status === "pending"
    );
    if (pending.length >= 3) {
      throw new Error("You already have pending deposit requests. Wait for admin review.");
    }

    const id = newId("dep");
    const txRef = params.transactionReference.trim();
    if (!txRef) {
      throw new Error("Transaction reference is required.");
    }

    const provider = mapMethodToProvider(params.method);
    let extractedTxId: string | undefined;
    let extractedAmount: number | undefined;
    if (provider) {
      const extracted = extractTransactionReference(txRef, provider);
      if (!extracted) {
        const looksLikeSms =
          txRef.length > 40 ||
          txRef.includes("\n") ||
          /received|etb|credited|telebirr|transaction\s+number|ብር|ተቀብለዋል/i.test(txRef);
        throw new Error(
          looksLikeSms
            ? "❌ SMS not recognized. Please paste the full Telebirr or CBE SMS."
            : "❌ Transaction ID not found. Please check and try again."
        );
      }
      extractedTxId = extracted.txnId;
      extractedAmount = extracted.amountEtb;

      if (extracted.amountEtb !== undefined && extracted.source !== "bare_id") {
        const amountCheck = checkAmountMatch(amount, extracted.amountEtb, 0);
        if (!amountCheck.ok) {
          throw new Error(
            amountCheck.reason ??
              "❌ Amount mismatch: the amount in your SMS does not match what you entered."
          );
        }
      }

      if (this.isTransactionIdUsed(extractedTxId)) {
        throw new Error("❌ This transaction ID has already been used.");
      }

      const conflict = this.store.depositRequests.find((d) => {
        if (d.status !== "pending") return false;
        const otherProvider = mapMethodToProvider(d.method);
        if (!otherProvider) return false;
        const otherTx =
          d.extractedTxId ??
          extractTransactionReference(d.transactionReference ?? "", otherProvider)?.txnId;
        return otherTx === extractedTxId;
      });
      if (conflict) {
        throw new Error("❌ This transaction ID has already been used.");
      }
    }

    let proofFile = "";
    let proofMime = "text/plain";

    if (params.proofBase64 && params.proofMime) {
      const ext = params.proofMime.includes("png") ? "png" : "jpg";
      proofFile = `${id}.${ext}`;
      proofMime = params.proofMime;
      const proofPath = join(PROOFS_DIR, proofFile);
      const base64 = params.proofBase64.replace(/^data:[^;]+;base64,/, "");
      writeFileSync(proofPath, Buffer.from(base64, "base64"));
    }

    const request: DepositRequest = {
      id,
      playerId: params.playerId,
      playerName: params.playerName,
      amount,
      method: params.method,
      status: "pending",
      proofFile,
      proofMime,
      createdAt: Date.now(),
      transactionReference: txRef,
      verificationStatus: "pending",
      verificationNote: extractedTxId
        ? `Extracted transaction ${extractedTxId} — verifying against merchant SMS…`
        : "Queued for SMS gateway verification",
      extractedTxId,
      extractedAmount,
    };

    this.store.depositRequests.unshift(request);
    this.addTransaction(params.playerId, {
      type: "deposit",
      amount,
      method: params.method,
      status: "pending",
      depositRequestId: id,
      note: "Verifying transaction reference…",
    });
    this.recordDepositAttempt({
      playerId: params.playerId,
      amount,
      method: params.method,
      transactionReference: txRef,
      ip: params.ip,
      deviceId: params.deviceId,
      success: true,
      depositId: id,
    });
    this.persist();
    return request;
  }

  getDepositRequest(id: string): DepositRequest | undefined {
    return this.store.depositRequests.find((d) => d.id === id);
  }

  listDeposits(status?: DepositStatus): DepositRequest[] {
    if (!status) return [...this.store.depositRequests];
    return this.store.depositRequests.filter((d) => d.status === status);
  }

  /**
   * First-deposit unlock: true if player has any approved deposit record,
   * or if minDepositToUnlock is 0 (rule disabled). Threshold is only used for the claim CTA amount.
   */
  hasUnlockedWithdrawals(playerId: string, minDepositToUnlock: number): boolean {
    const min = Math.max(0, Math.round(minDepositToUnlock));
    if (min <= 0) return true;
    if (this.store.depositRequests.some((d) => d.playerId === playerId && d.status === "approved")) {
      return true;
    }
    return (this.store.transactions[playerId] ?? []).some(
      (t) => t.type === "deposit" && t.status === "approved"
    );
  }

  getProofPath(requestId: string): string | null {
    const req = this.getDepositRequest(requestId);
    if (!req?.proofFile) return null;
    const path = join(PROOFS_DIR, req.proofFile);
    return existsSync(path) ? path : null;
  }

  isTransactionIdUsed(txId: string): boolean {
    const key = txId.trim().toUpperCase();
    return Boolean(key && this.store.usedTransactionIds[key]);
  }

  markTransactionIdUsed(txId: string, depositId: string, playerId: string): void {
    const key = txId.trim().toUpperCase();
    if (!key) return;
    this.store.usedTransactionIds[key] = { depositId, playerId, usedAt: Date.now() };
    this.persist();
  }

  countRecentDepositAttempts(playerId: string, sinceMs = DEPOSIT_RATE_LIMIT_WINDOW_MS): number {
    const since = Date.now() - sinceMs;
    return (this.store.depositAttempts ?? []).filter(
      (a) => a.playerId === playerId && a.createdAt >= since
    ).length;
  }

  recordDepositAttempt(input: {
    playerId: string;
    amount: number;
    method: string;
    transactionReference?: string;
    ip?: string;
    deviceId?: string;
    success: boolean;
    reason?: string;
    depositId?: string;
  }): void {
    if (!this.store.depositAttempts) this.store.depositAttempts = [];
    this.store.depositAttempts.unshift({
      id: newId("deptry"),
      playerId: input.playerId,
      amount: input.amount,
      method: input.method,
      transactionReference: input.transactionReference,
      ip: input.ip,
      deviceId: input.deviceId,
      success: input.success,
      reason: input.reason,
      depositId: input.depositId,
      createdAt: Date.now(),
    });
    if (this.store.depositAttempts.length > 5000) {
      this.store.depositAttempts.length = 5000;
    }
    this.persist();
  }

  recordSecurityEvent(input: {
    type: WalletSecurityEvent["type"];
    playerId: string;
    detail: string;
    ip?: string;
    deviceId?: string;
  }): WalletSecurityEvent {
    if (!this.store.securityEvents) this.store.securityEvents = [];
    if (input.type === "fraud_alert") {
      const fingerprint = walletFraudFingerprint(input.detail, input.playerId);
      const existing = this.store.securityEvents.find(
        (e) =>
          e.type === "fraud_alert" &&
          walletFraudFingerprint(e.detail, e.playerId) === fingerprint
      );
      if (existing) return existing;
    }
    const event: WalletSecurityEvent = {
      id: newId("sec"),
      type: input.type,
      playerId: input.playerId,
      detail: input.detail,
      ip: input.ip,
      deviceId: input.deviceId,
      createdAt: Date.now(),
    };
    this.store.securityEvents.unshift(event);
    if (this.store.securityEvents.length > 2000) {
      this.store.securityEvents.length = 2000;
    }
    this.persist();
    return event;
  }

  listSecurityEvents(limit = 100): WalletSecurityEvent[] {
    return (this.store.securityEvents ?? []).slice(0, limit);
  }

  listDepositAttempts(playerId?: string, limit = 100): DepositAttemptRecord[] {
    const rows = this.store.depositAttempts ?? [];
    const filtered = playerId ? rows.filter((r) => r.playerId === playerId) : rows;
    return filtered.slice(0, limit);
  }

  withdrawalTotalToday(playerId: string): number {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const since = startOfDay.getTime();
    return this.store.withdrawalRequests
      .filter(
        (w) =>
          w.playerId === playerId &&
          w.createdAt >= since &&
          w.status !== "rejected"
      )
      .reduce((sum, w) => sum + w.amount, 0);
  }

  updateDepositVerification(
    id: string,
    patch: {
      verificationStatus?: DepositVerificationStatus;
      providerVerified?: boolean;
      extractedTxId?: string;
      extractedAmount?: number;
      verificationNote?: string;
      verifiedAt?: number;
      verificationRequestId?: string;
    }
  ): DepositRequest | undefined {
    const request = this.getDepositRequest(id);
    if (!request) return undefined;
    Object.assign(request, patch);
    this.persist();
    return request;
  }

  reviewDeposit(id: string, approve: boolean, reviewNote?: string): DepositRequest {
    const request = this.getDepositRequest(id);
    if (!request) throw new Error("Deposit request not found.");
    if (request.status !== "pending") throw new Error("Deposit already reviewed.");

    const provider = mapMethodToProvider(request.method);
    const txnId =
      request.extractedTxId ??
      (provider && request.transactionReference
        ? extractTransactionReference(request.transactionReference, provider)?.txnId
        : undefined);

    if (!approve && txnId) {
      this.releaseTransferHook?.(txnId, id, provider ?? undefined);
    }

    if (approve && txnId && this.isTransactionIdUsed(txnId)) {
      const existing = this.store.usedTransactionIds[txnId.trim().toUpperCase()];
      if (existing?.depositId !== id) {
        throw new Error("Transaction reference already used for another deposit.");
      }
    }

    if (approve && txnId && this.claimTransferHook) {
      const claim = this.claimTransferHook(txnId, request.playerId, id, provider ?? undefined);
      if (!claim.ok && request.verificationStatus !== "verified") {
        console.info("[deposit-verify] review_deposit_claim_failed", {
          depositId: id,
          txnId,
          declaredAmount: request.amount,
          extractedAmount: request.extractedAmount,
          reason: claim.reason ?? "SMS not delivered",
        });
        throw new Error(claim.reason ?? "Could not claim SMS transfer for this deposit.");
      }
    }

    request.status = approve ? "approved" : "rejected";
    request.reviewedAt = Date.now();
    request.reviewNote = reviewNote;
    if (txnId && !request.extractedTxId) {
      request.extractedTxId = txnId;
    }

    const txs = this.store.transactions[request.playerId] ?? [];
    for (const tx of txs) {
      if (tx.depositRequestId === id) {
        tx.status = request.status;
        tx.note = approve
          ? request.verificationStatus === "verified"
            ? request.verificationNote ?? "Auto-verified via SMS"
            : "Approved by admin"
          : reviewNote ?? "Rejected by admin";
      }
    }

    if (approve) {
      this.ensureBalanceRecord(request.playerId);
      const current = this.getBalance(request.playerId);
      this.store.balances[request.playerId] = roundEtb(current + request.amount);
      this.addBonus(request.playerId, request.amount);
      if (txnId) {
        this.markTransactionIdUsed(txnId, id, request.playerId);
      }
      this.applyDepositBonus(request);
      this.referralDepositHook?.(request);
    }

    this.persist();
    return request;
  }

  private referralDepositHook?: (deposit: DepositRequest) => void;
  private getDepositBonusSettings?: () => { enabled: boolean; percent: number; minAmount: number };
  private claimTransferHook?: (
    txnId: string,
    playerId: string,
    depositId: string,
    provider?: "telebirr" | "cbe"
  ) => { ok: boolean; reason?: string };
  private releaseTransferHook?: (txnId: string, depositId: string, provider?: "telebirr" | "cbe") => void;

  setReferralDepositHook(hook: ((deposit: DepositRequest) => void) | undefined): void {
    this.referralDepositHook = hook;
  }

  setDepositBonusSettingsProvider(
    provider: (() => { enabled: boolean; percent: number; minAmount: number }) | undefined
  ): void {
    this.getDepositBonusSettings = provider;
  }

  private applyDepositBonus(request: DepositRequest): void {
    const settings = this.getDepositBonusSettings?.();
    if (!settings?.enabled || settings.percent <= 0) return;
    const minAmount = settings.minAmount ?? 0;
    if (minAmount > 0 && request.amount < minAmount) return;

    const bonus = Math.round(request.amount * settings.percent) / 100;
    if (bonus <= 0) return;

    const current = this.getBalance(request.playerId);
    this.ensureBalanceRecord(request.playerId);
    this.store.balances[request.playerId] = roundEtb(current + bonus);
    this.addBonus(request.playerId, bonus);
    this.addTransaction(request.playerId, {
      type: "deposit_bonus",
      amount: bonus,
      method: request.method,
      status: "approved",
      depositRequestId: request.id,
      note: `${settings.percent}% deposit bonus`,
    });
  }

  setTransferClaimHook(
    hook:
      | ((
          txnId: string,
          playerId: string,
          depositId: string,
          provider?: "telebirr" | "cbe"
        ) => { ok: boolean; reason?: string })
      | undefined
  ): void {
    this.claimTransferHook = hook;
  }

  setTransferReleaseHook(
    hook: ((txnId: string, depositId: string, provider?: "telebirr" | "cbe") => void) | undefined
  ): void {
    this.releaseTransferHook = hook;
  }

  creditReferralBonus(
    referrerId: string,
    amount: number,
    meta: { refereeId: string; depositId: string; depositAmount: number }
  ): number {
    this.ensureBalanceRecord(referrerId);
    const current = this.getBalance(referrerId);
    this.store.balances[referrerId] = roundEtb(current + amount);
    this.addBonus(referrerId, amount);
    this.addTransaction(referrerId, {
      type: "referral_bonus",
      amount,
      status: "approved",
      depositRequestId: meta.depositId,
      note: `Referral bonus — friend deposited ${meta.depositAmount} ETB`,
    });
    this.persist();
    return this.getBalance(referrerId);
  }

  withdraw(
    playerId: string,
    amount: number,
    method: string,
    receiverNumber: string,
    rules?: {
      minWithdrawal: number;
      maxWithdrawal: number;
      withdrawalFeePercent: number;
      withdrawalsEnabled?: boolean;
      minDepositToUnlock?: number;
    }
  ): boolean {
    if (rules?.withdrawalsEnabled === false) {
      throw new Error("⚠️ Withdrawals are currently unavailable. Please try again later.");
    }
    const unlockMin =
      typeof rules?.minDepositToUnlock === "number" && Number.isFinite(rules.minDepositToUnlock)
        ? Math.max(0, Math.round(rules.minDepositToUnlock))
        : 100;
    if (!this.hasUnlockedWithdrawals(playerId, unlockMin)) {
      throw new Error(
        "🔒 Winnings Locked! Make your first deposit now to unlock your cash instantly!"
      );
    }
    const rounded = Math.round(amount);
    const minWithdrawal = rules?.minWithdrawal ?? 50;
    const maxWithdrawal = rules?.maxWithdrawal ?? 25000;
    const feePercent = rules?.withdrawalFeePercent ?? 0;
    if (rounded < minWithdrawal) {
      throw new Error(`Minimum withdrawal is ${minWithdrawal} ETB.`);
    }
    if (rounded > maxWithdrawal) {
      throw new Error(`Maximum withdrawal is ${maxWithdrawal} ETB.`);
    }
    const withdrawnToday = this.withdrawalTotalToday(playerId);
    if (withdrawnToday + rounded > WITHDRAWAL_DAILY_MAX_ETB) {
      throw new Error(`Daily withdrawal limit is ${WITHDRAWAL_DAILY_MAX_ETB} ETB.`);
    }
    const fee = roundEtb(rounded * feePercent);
    const totalDebit = rounded + fee;
    const withdrawable = this.getWithdrawableBalance(playerId);
    const balance = this.getBalance(playerId);
    if (withdrawable < totalDebit) {
      throw new Error("Only bingo prize winnings can be withdrawn. Deposits and bonuses are for play only.");
    }
    if (balance < totalDebit) return false;

    const id = newId("wd");
    this.ensureBalanceRecord(playerId);
    this.store.balances[playerId] = roundEtb(balance - totalDebit);
    this.setWithdrawableBalance(playerId, withdrawable - totalDebit);
    this.normalizeBalanceBuckets(playerId);
    this.store.withdrawalRequests.unshift({
      id,
      playerId,
      amount: rounded,
      method,
      receiverNumber,
      status: "pending",
      verificationStatus: "pending",
      createdAt: Date.now(),
    });
    this.addTransaction(playerId, {
      type: "withdraw",
      amount: rounded,
      method,
      status: "pending",
      note: fee > 0
        ? `Withdrawal to ${receiverNumber} (fee ${fee} ETB)`
        : `Withdrawal to ${receiverNumber} — awaiting admin payout`,
    });
    this.persist();
    return true;
  }

  listWithdrawals(status?: WithdrawalStatus): WithdrawalRequest[] {
    if (!status) return [...this.store.withdrawalRequests];
    return this.store.withdrawalRequests.filter((w) => w.status === status);
  }

  /** Pending + paying — still in the merchant payout queue */
  listOpenWithdrawals(): WithdrawalRequest[] {
    this.releaseExpiredPayoutClaims();
    return this.store.withdrawalRequests.filter((w) => w.status === "pending" || w.status === "paying");
  }

  claimWithdrawalForPayout(id: string, deviceId: string): WithdrawalRequest {
    this.releaseExpiredPayoutClaims();
    const trimmedDevice = deviceId.trim();
    if (!trimmedDevice) throw new Error("deviceId required.");
    const request = this.store.withdrawalRequests.find((w) => w.id === id);
    if (!request) throw new Error("Withdrawal not found.");
    if (request.status === "approved" || request.status === "rejected") {
      throw new Error("Withdrawal already reviewed.");
    }
    if (request.status === "paying") {
      if (request.claimedByDeviceId === trimmedDevice) return request;
      throw new Error("Withdrawal is being paid on another device.");
    }
    request.status = "paying";
    request.claimedAt = Date.now();
    request.claimedByDeviceId = trimmedDevice;
    this.persist();
    return request;
  }

  releaseWithdrawalClaim(id: string, deviceId: string): WithdrawalRequest {
    const trimmedDevice = deviceId.trim();
    if (!trimmedDevice) throw new Error("deviceId required.");
    const request = this.store.withdrawalRequests.find((w) => w.id === id);
    if (!request) throw new Error("Withdrawal not found.");
    if (request.status !== "paying") throw new Error("Withdrawal is not in paying state.");
    if (request.claimedByDeviceId !== trimmedDevice) {
      throw new Error("Only the claiming device can release this payout.");
    }
    request.status = "pending";
    request.claimedAt = undefined;
    request.claimedByDeviceId = undefined;
    this.persist();
    return request;
  }

  private releaseExpiredPayoutClaims(now = Date.now()): void {
    let changed = false;
    for (const request of this.store.withdrawalRequests) {
      if (request.status !== "paying") continue;
      if (!request.claimedAt) continue;
      if (now - request.claimedAt < PAYOUT_CLAIM_TIMEOUT_MS) continue;
      request.status = "pending";
      request.claimedAt = undefined;
      request.claimedByDeviceId = undefined;
      changed = true;
    }
    if (changed) this.persist();
  }

  /**
   * Match Telebirr outbound SMS to an open withdrawal by phone + amount only.
   * Transaction IDs are not used for matching — call isPayoutTxnIdUsed() separately to block duplicates.
   */
  matchOutboundPayoutSms(params: {
    deviceId?: string;
    amountEtb: number;
    receiverPhone?: string;
    toleranceEtb?: number;
  }): WithdrawalRequest | null {
    this.releaseExpiredPayoutClaims();
    const tolerance = params.toleranceEtb ?? 0.02;
    const deviceKey = params.deviceId?.trim() || "";
    const smsPhoneRaw = params.receiverPhone?.trim() || "";
    const hasSmsPhone = Boolean(smsPhoneRaw);

    const candidates = this.store.withdrawalRequests.filter((request) => {
      if (request.status !== "paying" && request.status !== "pending") return false;
      if (Math.abs(request.amount - params.amountEtb) > tolerance) return false;
      if (hasSmsPhone && request.receiverNumber) {
        if (!ethiopianPhonesMatch(request.receiverNumber, smsPhoneRaw)) return false;
      }
      // Pending (unclaimed) matches require a phone from SMS so we don't auto-pay the wrong request.
      if (request.status === "pending" && !hasSmsPhone) return false;
      if (request.status === "pending" && hasSmsPhone && !request.receiverNumber) return false;
      if (deviceKey && request.status === "paying" && request.claimedByDeviceId && request.claimedByDeviceId !== deviceKey) {
        return false;
      }
      return true;
    });

    // Prefer device-claimed paying withdrawals, then oldest pending.
    const paying = candidates
      .filter((r) => r.status === "paying")
      .sort((a, b) => (a.claimedAt ?? 0) - (b.claimedAt ?? 0));
    if (paying.length > 0) return paying[0];

    const pending = candidates
      .filter((r) => r.status === "pending")
      .sort((a, b) => a.createdAt - b.createdAt);
    return pending[0] ?? null;
  }

  /** Find a withdrawal that already recorded this payout SMS transaction ID. */
  findWithdrawalByPayoutTxnId(txnId: string): WithdrawalRequest | null {
    const key = txnId.trim().toUpperCase();
    if (!key) return null;
    return (
      this.store.withdrawalRequests.find(
        (w) => w.payoutTxnId && w.payoutTxnId.trim().toUpperCase() === key
      ) ?? null
    );
  }

  /** True when this txn ID was already used to mark a withdrawal paid (duplicate block only). */
  isPayoutTxnIdUsed(txnId: string): boolean {
    const existing = this.findWithdrawalByPayoutTxnId(txnId);
    return Boolean(existing && existing.status === "approved");
  }

  reviewWithdrawal(id: string, approve: boolean, reviewNote?: string, payoutTxnId?: string): WithdrawalRequest {
    const request = this.store.withdrawalRequests.find((w) => w.id === id);
    if (!request) throw new Error("Withdrawal not found.");
    if (request.status !== "pending" && request.status !== "paying") {
      throw new Error("Withdrawal already reviewed.");
    }

    if (approve && payoutTxnId) {
      const key = payoutTxnId.trim().toUpperCase();
      const duplicate = this.findWithdrawalByPayoutTxnId(key);
      if (duplicate && duplicate.id !== id) {
        throw new Error("Duplicate payout transaction ID — already used on another withdrawal.");
      }
    }

    request.status = approve ? "approved" : "rejected";
    request.reviewedAt = Date.now();
    request.reviewNote = reviewNote;
    request.claimedAt = undefined;
    request.claimedByDeviceId = undefined;
    if (payoutTxnId) {
      request.payoutTxnId = payoutTxnId.trim().toUpperCase();
      request.verificationStatus = "verified";
      request.verifiedAt = Date.now();
    } else if (approve) {
      request.verificationStatus = "manual";
    }

    const txs = this.store.transactions[request.playerId] ?? [];
    for (const tx of txs) {
      if (tx.type === "withdraw" && tx.status === "pending" && tx.amount === request.amount) {
        tx.status = request.status;
        tx.note = approve
          ? payoutTxnId
            ? `Paid · verified Txn ${payoutTxnId}`
            : "Paid by admin"
          : reviewNote ?? "Rejected — funds restored";
        break;
      }
    }

    if (!approve) {
      this.ensureBalanceRecord(request.playerId);
      const current = this.getBalance(request.playerId);
      this.store.balances[request.playerId] = roundEtb(current + request.amount);
      this.addWithdrawable(request.playerId, request.amount);
      this.normalizeBalanceBuckets(request.playerId);
    }

    this.persist();
    return request;
  }

  getGatewayDashboardStats(): {
    pendingWithdrawalCount: number;
    pendingDepositCount: number;
    transfersToday: number;
    withdrawalsVerifiedToday: number;
    pendingDeposits: Array<{
      id: string;
      playerId: string;
      playerName: string;
      amount: number;
      method: string;
      createdAt: number;
      verificationStatus?: string;
      transactionReference?: string;
    }>;
    pendingWithdrawals: Array<{
      id: string;
      playerId: string;
      playerName: string;
      amount: number;
      method: string;
      receiverNumber?: string;
      status: WithdrawalStatus;
      claimedByDeviceId?: string;
      createdAt: number;
    }>;
  } {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const dayStart = startOfDay.getTime();

    let transfersToday = 0;
    let withdrawalsVerifiedToday = 0;
    for (const txs of Object.values(this.store.transactions)) {
      for (const tx of txs) {
        if (tx.createdAt < dayStart) continue;
        if (tx.type === "deposit" && tx.status === "approved") transfersToday++;
        if (tx.type === "withdraw" && tx.status === "approved") withdrawalsVerifiedToday++;
      }
    }

    const pendingDeposits = this.store.depositRequests
      .filter((d) => d.status === "pending")
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((d) => ({
        id: d.id,
        playerId: d.playerId,
        playerName: d.playerName,
        amount: d.amount,
        method: d.method,
        createdAt: d.createdAt,
        verificationStatus: d.verificationStatus,
        transactionReference: d.transactionReference,
      }));

    const pendingWithdrawals = this.listOpenWithdrawals()
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((w) => ({
        id: w.id,
        playerId: w.playerId,
        playerName: w.playerId,
        amount: w.amount,
        method: w.method,
        receiverNumber: w.receiverNumber,
        status: w.status,
        claimedByDeviceId: w.claimedByDeviceId,
        createdAt: w.createdAt,
      }));

    return {
      pendingWithdrawalCount: pendingWithdrawals.length,
      pendingDepositCount: pendingDeposits.length,
      transfersToday,
      withdrawalsVerifiedToday,
      pendingDeposits,
      pendingWithdrawals,
    };
  }

  listPlayers(): { playerId: string; balance: number; withdrawableBalance: number; bonusBalance: number; transactionCount: number; lastActivity: number }[] {
    const ids = new Set([
      ...Object.keys(this.store.balances),
      ...Object.keys(this.store.transactions),
    ]);
    return [...ids].map((playerId) => {
      const txs = this.store.transactions[playerId] ?? [];
      return {
        playerId,
        balance: this.getBalance(playerId),
        withdrawableBalance: this.getWithdrawableBalance(playerId),
        bonusBalance: this.getBonusBalance(playerId),
        transactionCount: txs.length,
        lastActivity: txs[0]?.createdAt ?? 0,
      };
    }).sort((a, b) => b.lastActivity - a.lastActivity);
  }

  listLedger(
    limit = 100,
    defaultRakePercent = 0.1
  ): (WalletTransaction & { playerId: string })[] {
    const all: (WalletTransaction & { playerId: string })[] = [];
    for (const [playerId, txs] of Object.entries(this.store.transactions)) {
      for (const tx of txs) {
        const rake = tx.type === "game_loss" ? this.resolveRake(tx) || undefined : undefined;
        all.push({ ...tx, playerId, rake });
      }
    }
    return all.sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
  }

  listPlatformPrizePayouts(
    limit = 500
  ): (WalletTransaction & { playerId: string })[] {
    const all: (WalletTransaction & { playerId: string })[] = [];
    for (const [playerId, txs] of Object.entries(this.store.transactions)) {
      for (const tx of txs) {
        if (tx.type === "game_win" || tx.type === "jackpot_prize") {
          all.push({ ...tx, playerId });
        }
      }
    }
    return all.sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
  }

  adminAdjust(playerId: string, delta: number, note: string): number {
    return this.adjustBalance(playerId, delta, {
      type: delta >= 0 ? "deposit" : "withdraw",
      note: `Admin adjustment: ${note}`,
      status: "approved",
    });
  }

  /** Platform rake collected in a period (sum of game_loss.rake). */
  getRakeForPeriod(period: "today" | "week"): number {
    const now = Date.now();
    let since: number;
    if (period === "today") {
      const d = new Date();
      since = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    } else {
      // Rolling 7-day window (aligned with performance leaderboard)
      since = Date.now() - 7 * 24 * 60 * 60 * 1000;
    }

    let total = 0;
    for (const txs of Object.values(this.store.transactions)) {
      for (const tx of txs) {
        if (tx.createdAt < since) continue;
        if (tx.type === "game_loss" && tx.rake) total += tx.rake;
      }
    }
    return Math.round(total * 100) / 100;
  }

  getFinanceSummary(_defaultRakePercent = 0.1) {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const dayStart = startOfDay.getTime();

    let depositsToday = 0;
    let withdrawalsToday = 0;
    let rakeToday = 0;
    let bonusesToday = 0;
    let refundsToday = 0;

    for (const txs of Object.values(this.store.transactions)) {
      for (const tx of txs) {
        if (tx.createdAt < dayStart) continue;
        if (tx.type === "deposit" && tx.status === "approved") depositsToday += tx.amount;
        if (tx.type === "withdraw" && tx.status === "approved") withdrawalsToday += tx.amount;
        if (tx.type === "game_loss" && tx.rake) rakeToday += tx.rake;
        if (this.isBonusTransaction(tx)) bonusesToday += tx.amount;
        if (this.isRefundTransaction(tx)) refundsToday += tx.amount;
      }
    }

    return {
      depositsToday,
      withdrawalsToday,
      rakeToday,
      netRakeToday: Math.round((rakeToday - bonusesToday - refundsToday) * 100) / 100,
    };
  }

  private isBonusTransaction(tx: WalletTransaction): boolean {
    const note = (tx.note ?? "").toLowerCase();
    return note.includes("bonus") || note.includes("promotion");
  }

  private isLobbyCardPurchase(tx: WalletTransaction): boolean {
    return tx.type === "game_loss" && /card\(s\)/i.test(tx.note ?? "");
  }

  private isLobbyCardRefund(tx: WalletTransaction): boolean {
    return tx.type === "game_loss" && /card refund/i.test(tx.note ?? "");
  }

  private isLobbyStakeTransaction(tx: WalletTransaction): boolean {
    return this.isLobbyCardPurchase(tx) || this.isLobbyCardRefund(tx);
  }

  private isRefundTransaction(tx: WalletTransaction): boolean {
    if (this.isLobbyCardRefund(tx)) return false;
    const note = (tx.note ?? "").toLowerCase();
    return note.includes("refund");
  }

  /** Only explicit rake on settlement rows — never estimate from lobby card picks. */
  private resolveRake(tx: WalletTransaction): number {
    if (tx.type !== "game_loss" || this.isLobbyStakeTransaction(tx)) return 0;
    return tx.rake ?? 0;
  }

  private timeBucketKey(ts: number, period: FinancialPeriod): string {
    const d = new Date(ts);
    if (period === "month") return d.toISOString().slice(0, 7);
    if (period === "week") {
      const day = new Date(d);
      day.setHours(0, 0, 0, 0);
      const dow = day.getDay();
      const diff = dow === 0 ? -6 : 1 - dow;
      day.setDate(day.getDate() + diff);
      return day.toISOString().slice(0, 10);
    }
    return d.toISOString().slice(0, 10);
  }

  private buildTimeSeriesKeys(from: number, to: number, period: FinancialPeriod): string[] {
    const keys: string[] = [];
    const cursor = new Date(from);
    cursor.setHours(0, 0, 0, 0);

    if (period === "day") {
      while (cursor.getTime() <= to) {
        keys.push(cursor.toISOString().slice(0, 10));
        cursor.setDate(cursor.getDate() + 1);
      }
      return keys;
    }

    if (period === "week") {
      const dow = cursor.getDay();
      const diff = dow === 0 ? -6 : 1 - dow;
      cursor.setDate(cursor.getDate() + diff);
      while (cursor.getTime() <= to) {
        keys.push(cursor.toISOString().slice(0, 10));
        cursor.setDate(cursor.getDate() + 7);
      }
      return keys;
    }

    cursor.setDate(1);
    while (cursor.getTime() <= to) {
      keys.push(cursor.toISOString().slice(0, 7));
      cursor.setMonth(cursor.getMonth() + 1);
    }
    return keys;
  }

  private formatTimeLabel(key: string, period: FinancialPeriod): string {
    if (period === "month") return key;
    if (period === "week") return `Wk ${key.slice(5)}`;
    return key.slice(5);
  }

  getFinancialDashboard(
    options: {
      days?: number;
      from?: number;
      to?: number;
      period?: FinancialPeriod;
      defaultRakePercent?: number;
    } = {}
  ): FinancialDashboardData {
    const now = Date.now();
    const period = options.period ?? "day";
    const defaultRakePercent = options.defaultRakePercent ?? 0.1;
    const to = options.to ?? now;
    const from =
      options.from ?? (options.days ? to - options.days * 86400000 : to - 30 * 86400000);
    const days = Math.max(1, Math.ceil((to - from) / 86400000));

    let totalRakeCollected = 0;
    let totalPrizePayouts = 0;
    let totalDeposits = 0;
    let totalWithdrawals = 0;
    let bonusesAndPromotions = 0;
    let refunds = 0;
    let largestPrizePaid = 0;
    let largestPrizePaidAt: number | null = null;
    const activePlayerSet = new Set<string>();
    const revenueByRoom = new Map<string, { roomId: string; roomName: string; rake: number; stakes: number; rounds: Set<string> }>();

    const timeKeys = this.buildTimeSeriesKeys(from, to, period);
    const timeBuckets = new Map<
      string,
      {
        rake: number;
        grossRake: number;
        bonuses: number;
        refunds: number;
        deposits: number;
        withdrawals: number;
        prizePayouts: number;
        activePlayers: Set<string>;
      }
    >();
    for (const key of timeKeys) {
      timeBuckets.set(key, {
        rake: 0,
        grossRake: 0,
        bonuses: 0,
        refunds: 0,
        deposits: 0,
        withdrawals: 0,
        prizePayouts: 0,
        activePlayers: new Set(),
      });
    }

    const inRange = (ts: number) => ts >= from && ts <= to;

    for (const [playerId, txs] of Object.entries(this.store.transactions)) {
      for (const tx of txs) {
        if (!inRange(tx.createdAt)) continue;
        activePlayerSet.add(playerId);
        const bucketKey = this.timeBucketKey(tx.createdAt, period);
        const bucket = timeBuckets.get(bucketKey);
        if (bucket) bucket.activePlayers.add(playerId);

        if (tx.type === "deposit" && tx.status === "approved") {
          totalDeposits += tx.amount;
          if (bucket) bucket.deposits += tx.amount;
        }
        if (tx.type === "withdraw" && tx.status === "approved") {
          totalWithdrawals += tx.amount;
          if (bucket) bucket.withdrawals += tx.amount;
        }
        if (tx.type === "game_win" || tx.type === "jackpot_prize") {
          totalPrizePayouts += tx.amount;
          if (bucket) bucket.prizePayouts += tx.amount;
          if (tx.amount > largestPrizePaid) {
            largestPrizePaid = tx.amount;
            largestPrizePaidAt = tx.createdAt;
          }
        }
        if (tx.type === "game_loss") {
          const rake = this.resolveRake(tx);
          totalRakeCollected += rake;
          if (bucket) {
            bucket.rake += rake;
            bucket.grossRake += rake;
          }
          const isStakePurchase = this.isLobbyCardPurchase(tx);
          const isStakeRefund = this.isLobbyCardRefund(tx);
          if (rake > 0 || isStakePurchase || isStakeRefund) {
            const roomId = tx.roomId ?? "unknown";
            const roomName = tx.roomId ?? "Unknown room";
            const room = revenueByRoom.get(roomId) ?? {
              roomId,
              roomName,
              rake: 0,
              stakes: 0,
              rounds: new Set<string>(),
            };
            room.rake += rake;
            if (isStakePurchase) room.stakes += tx.amount;
            if (isStakeRefund) room.stakes -= tx.amount;
            if (tx.note) room.rounds.add(tx.note);
            revenueByRoom.set(roomId, room);
          }
        }
        if (this.isBonusTransaction(tx)) {
          bonusesAndPromotions += tx.amount;
          if (bucket) bucket.bonuses += tx.amount;
        }
        if (this.isRefundTransaction(tx)) {
          refunds += tx.amount;
          if (bucket) bucket.refunds += tx.amount;
        }
      }
    }

    const operatingCosts = 0;
    const grossRakeRevenue = totalRakeCollected;
    const netRevenue = Math.round((totalRakeCollected - bonusesAndPromotions - refunds - operatingCosts) * 100) / 100;
    const profitMargin =
      grossRakeRevenue > 0 ? Math.round((netRevenue / grossRakeRevenue) * 10000) / 100 : 0;

    const playerWalletLiability = Object.values(this.store.balances).reduce(
      (sum, bal) => sum + (bal ?? 0),
      0
    );
    const pendingDeposits = this.store.depositRequests
      .filter((d) => d.status === "pending")
      .reduce((s, d) => s + d.amount, 0);
    const pendingWithdrawals = this.store.withdrawalRequests
      .filter((w) => w.status === "pending")
      .reduce((s, w) => s + w.amount, 0);

    const revenueOverTime = timeKeys.map((key) => {
      const b = timeBuckets.get(key)!;
      const bucketNet = Math.round((b.rake - b.bonuses - b.refunds) * 100) / 100;
      return {
        key,
        label: this.formatTimeLabel(key, period),
        rake: Math.round(b.rake * 100) / 100,
        grossRake: Math.round(b.grossRake * 100) / 100,
        netRevenue: bucketNet,
        deposits: Math.round(b.deposits * 100) / 100,
        withdrawals: Math.round(b.withdrawals * 100) / 100,
        prizePayouts: Math.round(b.prizePayouts * 100) / 100,
        activePlayers: b.activePlayers.size,
      };
    });

    return {
      period: { from, to, days, granularity: period },
      rakeRevenue: Math.round(totalRakeCollected * 100) / 100,
      grossRakeRevenue: Math.round(grossRakeRevenue * 100) / 100,
      netRevenue,
      totalPrizePool: Math.round(totalPrizePayouts * 100) / 100,
      totalRakeCollected: Math.round(totalRakeCollected * 100) / 100,
      totalPrizePayouts: Math.round(totalPrizePayouts * 100) / 100,
      totalDeposits: Math.round(totalDeposits * 100) / 100,
      totalWithdrawals: Math.round(totalWithdrawals * 100) / 100,
      playerWalletLiability: Math.round(playerWalletLiability * 100) / 100,
      pendingDeposits: Math.round(pendingDeposits * 100) / 100,
      pendingWithdrawals: Math.round(pendingWithdrawals * 100) / 100,
      bonusesAndPromotions: Math.round(bonusesAndPromotions * 100) / 100,
      refunds: Math.round(refunds * 100) / 100,
      operatingCosts,
      profitMargin,
      revenueByRoom: [...revenueByRoom.values()]
        .map((r) => ({
          roomId: r.roomId,
          roomName: r.roomName,
          rake: Math.round(r.rake * 100) / 100,
          stakes: Math.round(r.stakes * 100) / 100,
          rounds: r.rounds.size,
        }))
        .sort((a, b) => b.rake - a.rake),
      revenueOverTime,
      activePlayers: activePlayerSet.size,
      largestPrizePaid: Math.round(largestPrizePaid * 100) / 100,
      largestPrizePaidAt,
    };
  }

  getAnalytics(days: number) {
    const now = Date.now();
    const start = now - days * 24 * 60 * 60 * 1000;
    const dates: string[] = [];
    const byDay = new Map<
      string,
      { deposits: number; withdrawals: number; revenue: number; payouts: number; players: Set<string> }
    >();

    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now - i * 86400000);
      const key = d.toISOString().slice(0, 10);
      dates.push(key);
      byDay.set(key, { deposits: 0, withdrawals: 0, revenue: 0, payouts: 0, players: new Set() });
    }

    const playerFirstSeen = new Map<string, number>();
    const playerActiveDays = new Map<string, Set<string>>();

    for (const [playerId, txs] of Object.entries(this.store.transactions)) {
      if (txs.length === 0) continue;
      const first = Math.min(...txs.map((t) => t.createdAt));
      playerFirstSeen.set(playerId, first);

      for (const tx of txs) {
        if (tx.createdAt < start) continue;
        const key = new Date(tx.createdAt).toISOString().slice(0, 10);
        const bucket = byDay.get(key);
        if (!bucket) continue;
        bucket.players.add(playerId);
        if (!playerActiveDays.has(playerId)) playerActiveDays.set(playerId, new Set());
        playerActiveDays.get(playerId)!.add(key);
        if (tx.type === "deposit" && tx.status === "approved") bucket.deposits += tx.amount;
        if (tx.type === "withdraw" && tx.status === "approved") bucket.withdrawals += tx.amount;
        if (tx.type === "game_loss") bucket.revenue += tx.amount;
        if (tx.type === "game_win") bucket.payouts += tx.amount;
      }
    }

    const daily = dates.map((date) => {
      const v = byDay.get(date)!;
      const newPlayers = [...playerFirstSeen.entries()].filter(
        ([, first]) => new Date(first).toISOString().slice(0, 10) === date && first >= start
      ).length;

      const dayIdx = dates.indexOf(date);
      const priorDates = new Set(dates.slice(Math.max(0, dayIdx - 7), dayIdx));
      let returning = 0;
      for (const pid of v.players) {
        const activeDays = playerActiveDays.get(pid);
        if (activeDays && [...activeDays].some((d) => priorDates.has(d))) returning++;
      }
      const retentionRate = v.players.size > 0 ? Math.round((returning / v.players.size) * 100) : 0;

      return {
        date,
        deposits: v.deposits,
        withdrawals: v.withdrawals,
        revenue: v.revenue,
        payouts: v.payouts,
        activePlayers: v.players.size,
        newPlayers,
        retentionRate,
      };
    });

    const newPlayersInPeriod = [...playerFirstSeen.entries()].filter(([, first]) => first >= start).length;
    const retentionRates = daily.filter((d) => d.activePlayers > 0).map((d) => d.retentionRate);
    const avgRetention =
      retentionRates.length > 0
        ? Math.round(retentionRates.reduce((s, r) => s + r, 0) / retentionRates.length)
        : 0;

    return {
      daily,
      totalPlayers: this.listPlayers().length,
      totalDeposits: this.store.depositRequests.filter((d) => d.status === "approved").reduce((s, d) => s + d.amount, 0),
      totalWithdrawals: this.store.withdrawalRequests.filter((w) => w.status === "approved").reduce((s, w) => s + w.amount, 0),
      totalRevenue: daily.reduce((s, d) => s + d.revenue, 0),
      totalPayouts: daily.reduce((s, d) => s + d.payouts, 0),
      newPlayersInPeriod,
      avgRetention,
    };
  }
}

function normalizeWalletPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("251") && digits.length >= 12) return digits.slice(-9);
  if (digits.startsWith("0") && digits.length >= 10) return digits.slice(-9);
  return digits.slice(-9);
}

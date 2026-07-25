import { useCallback, useEffect, useState } from "react";
import {
  adjustWalletBalance,
  fetchWallet,
  submitDepositRequest,
  submitWithdraw,
  type DepositRequest,
  type WalletSnapshot,
  type WalletTransaction,
} from "../lib/walletApi";
import { getReferralCodeFromTelegram } from "../lib/telegram";

export type { WalletTransaction, DepositRequest };

export function useWallet(playerId: string, playerName: string, initData = "") {
  const [balance, setBalance] = useState(0);
  const [withdrawableBalance, setWithdrawableBalance] = useState(0);
  const [withdrawalsUnlocked, setWithdrawalsUnlocked] = useState(true);
  const [minDepositToUnlock, setMinDepositToUnlock] = useState(100);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [pendingDeposits, setPendingDeposits] = useState<DepositRequest[]>([]);
  const [totalWon, setTotalWon] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const applySnapshot = useCallback((snap: WalletSnapshot) => {
    setBalance(snap.balance);
    setWithdrawableBalance(snap.withdrawableBalance ?? 0);
    setWithdrawalsUnlocked(snap.withdrawalsUnlocked !== false);
    if (typeof snap.minDepositToUnlock === "number") {
      setMinDepositToUnlock(Math.max(0, Math.round(snap.minDepositToUnlock)));
    }
    setTransactions(snap.transactions);
    setPendingDeposits(snap.pendingDeposits);
    setTotalWon(typeof snap.totalWon === "number" && Number.isFinite(snap.totalWon) ? snap.totalWon : 0);
  }, []);

  const refresh = useCallback(async () => {
    if (!playerId) return;
    try {
      const snap = await fetchWallet(playerId);
      applySnapshot(snap);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load wallet");
    } finally {
      setLoading(false);
    }
  }, [playerId, applySnapshot]);

  useEffect(() => {
    setLoading(true);
    void refresh();
  }, [refresh]);

  const deduct = useCallback(
    async (amount: number, note?: string) => {
      if (!playerId) return;
      try {
        const snap = await adjustWalletBalance({
          playerId,
          delta: -amount,
          type: "game_loss",
          note,
        });
        applySnapshot(snap);
      } catch {
        setBalance((b) => Math.max(0, Math.round((b - amount) * 100) / 100));
      }
    },
    [playerId, applySnapshot]
  );

  const credit = useCallback(
    async (amount: number, note?: string) => {
      if (!playerId) return;
      try {
        const snap = await adjustWalletBalance({
          playerId,
          delta: amount,
          type: "game_win",
          note,
        });
        applySnapshot(snap);
      } catch {
        setBalance((b) => Math.round((b + amount) * 100) / 100);
      }
    },
    [playerId, applySnapshot]
  );

  const submitDeposit = useCallback(
    async (params: {
      amount: number;
      method: string;
      transactionReference: string;
    }) => {
      if (!playerId) throw new Error("Not connected");
      const referralCode = getReferralCodeFromTelegram() ?? undefined;
      const result = await submitDepositRequest({
        playerId,
        playerName: playerName || playerId,
        amount: params.amount,
        method: params.method,
        transactionReference: params.transactionReference,
        referralCode,
        initData: initData || undefined,
      });
      applySnapshot(result.snapshot);
      return result.request;
    },
    [playerId, playerName, initData, applySnapshot]
  );

  const withdraw = useCallback(
    async (params: { amount: number; method: string; receiverNumber: string }) => {
      if (!playerId) throw new Error("Not connected");
      const snap = await submitWithdraw({
        playerId,
        amount: params.amount,
        method: params.method,
        receiverNumber: params.receiverNumber,
      });
      applySnapshot(snap);
    },
    [playerId, applySnapshot]
  );

  /** Instant local balance + optional pending stake row; server wallet:updated reconciles. */
  const adjustLocalBalance = useCallback(
    (delta: number, meta?: { note?: string }) => {
      if (!Number.isFinite(delta) || delta === 0) return;
      const rounded = Math.round(delta * 100) / 100;
      setBalance((b) => Math.max(0, Math.round((b + rounded) * 100) / 100));

      if (rounded < 0) {
        const amount = Math.abs(rounded);
        const pending: WalletTransaction = {
          id: `opt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          type: "game_loss",
          amount,
          note: meta?.note ?? "Card stake",
          status: "pending",
          createdAt: Date.now(),
        };
        setTransactions((prev) => [pending, ...prev].slice(0, 100));
        return;
      }

      // Deselect / refund: drop a matching optimistic pending debit so history stays accurate.
      const amount = Math.round(rounded * 100) / 100;
      setTransactions((prev) => {
        const idx = prev.findIndex(
          (tx) =>
            tx.id.startsWith("opt_") &&
            tx.type === "game_loss" &&
            tx.status === "pending" &&
            Math.abs(tx.amount - amount) < 0.001
        );
        if (idx < 0) return prev;
        const next = prev.slice();
        next.splice(idx, 1);
        return next;
      });
    },
    []
  );

  return {
    balance,
    withdrawableBalance,
    withdrawalsUnlocked,
    minDepositToUnlock,
    transactions,
    pendingDeposits,
    totalWon,
    loading,
    error,
    refresh,
    syncSnapshot: applySnapshot,
    adjustLocalBalance,
    deduct,
    credit,
    submitDeposit,
    withdraw,
  };
}

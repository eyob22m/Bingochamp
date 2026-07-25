/**
 * Pure helpers for admin finance / online consistency checks.
 * Kept free of WalletStore I/O so unit tests can run without fixtures.
 */

export function sumPlayerBalances(balances: Record<string, number>): number {
  return Math.round(
    Object.values(balances).reduce((sum, bal) => sum + (bal ?? 0), 0) * 100
  ) / 100;
}

export type LedgerTxLike = {
  type: string;
  status?: string;
  amount: number;
};

/** Approved deposits only (excludes deposit_bonus / pending / rejected). */
export function sumApprovedDeposits(transactions: LedgerTxLike[]): number {
  return Math.round(
    transactions
      .filter((tx) => tx.type === "deposit" && tx.status === "approved")
      .reduce((sum, tx) => sum + tx.amount, 0) * 100
  ) / 100;
}

/** Approved withdrawals only (completed payouts). */
export function sumApprovedWithdrawals(transactions: LedgerTxLike[]): number {
  return Math.round(
    transactions
      .filter((tx) => tx.type === "withdraw" && tx.status === "approved")
      .reduce((sum, tx) => sum + tx.amount, 0) * 100
  ) / 100;
}

/** Game + jackpot prize payouts. */
export function sumPrizePayouts(transactions: LedgerTxLike[]): number {
  return Math.round(
    transactions
      .filter((tx) => tx.type === "game_win" || tx.type === "jackpot_prize")
      .reduce((sum, tx) => sum + tx.amount, 0) * 100
  ) / 100;
}

/**
 * Online count must be unique playerIds — not raw socket connections.
 * Duplicate sockets for the same player count as 1.
 */
export function countUniqueOnlinePlayers(playerIds: Array<string | undefined | null>): number {
  const ids = new Set<string>();
  for (const id of playerIds) {
    if (id) ids.add(id);
  }
  return ids.size;
}

export function assertFinanceTotalsMatch(input: {
  balances: Record<string, number>;
  transactions: LedgerTxLike[];
  reportedLiability: number;
  reportedDeposits: number;
  reportedWithdrawals: number;
  reportedPrizePayouts: number;
  jackpotPoolEtb: number;
  reportedPrizePool: number;
}): { ok: true } | { ok: false; mismatches: string[] } {
  const mismatches: string[] = [];
  const liability = sumPlayerBalances(input.balances);
  const deposits = sumApprovedDeposits(input.transactions);
  const withdrawals = sumApprovedWithdrawals(input.transactions);
  const prizes = sumPrizePayouts(input.transactions);

  if (liability !== input.reportedLiability) {
    mismatches.push(`liability expected ${liability} got ${input.reportedLiability}`);
  }
  if (deposits !== input.reportedDeposits) {
    mismatches.push(`deposits expected ${deposits} got ${input.reportedDeposits}`);
  }
  if (withdrawals !== input.reportedWithdrawals) {
    mismatches.push(`withdrawals expected ${withdrawals} got ${input.reportedWithdrawals}`);
  }
  if (prizes !== input.reportedPrizePayouts) {
    mismatches.push(`prizePayouts expected ${prizes} got ${input.reportedPrizePayouts}`);
  }
  if (input.jackpotPoolEtb !== input.reportedPrizePool) {
    mismatches.push(
      `prizePool (jackpot) expected ${input.jackpotPoolEtb} got ${input.reportedPrizePool}`
    );
  }

  return mismatches.length === 0 ? { ok: true } : { ok: false, mismatches };
}

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertFinanceTotalsMatch,
  countUniqueOnlinePlayers,
  sumApprovedDeposits,
  sumApprovedWithdrawals,
  sumPlayerBalances,
  sumPrizePayouts,
} from "./financeConsistency.js";
import { filterAdminPlayerRows, type AdminPlayerRow } from "./playerInsights.js";

function row(partial: Partial<AdminPlayerRow> & Pick<AdminPlayerRow, "playerId">): AdminPlayerRow {
  return {
    displayName: partial.playerId,
    username: null,
    phone: null,
    registered: false,
    registeredAt: null,
    balance: 0,
    withdrawableBalance: 0,
    bonusBalance: 0,
    transactionCount: 0,
    lastActivity: 0,
    suspended: false,
    isOnline: false,
    totalDeposited: 0,
    totalWithdrawn: 0,
    pendingDeposits: 0,
    gameWins: 0,
    referralInvites: 0,
    telegramUserId: null,
    ...partial,
  };
}

describe("online player consistency", () => {
  it("counts unique playerIds, not duplicate sockets", () => {
    assert.equal(
      countUniqueOnlinePlayers(["tg_1", "tg_1", "tg_2", undefined, "tg_3", "tg_2"]),
      3
    );
  });

  it("online filter matches isOnline rows only", () => {
    const rows = [
      row({ playerId: "a", isOnline: true, registered: true }),
      row({ playerId: "b", isOnline: false, registered: true }),
      row({ playerId: "c", isOnline: true, registered: false }),
    ];
    const online = filterAdminPlayerRows(rows, { status: "online" });
    assert.equal(online.length, 2);
    assert.deepEqual(
      online.map((r) => r.playerId).sort(),
      ["a", "c"]
    );
  });
});

describe("finance aggregation consistency", () => {
  const txs = [
    { type: "deposit", status: "approved", amount: 100 },
    { type: "deposit", status: "pending", amount: 50 },
    { type: "deposit", status: "rejected", amount: 20 },
    { type: "deposit_bonus", status: "approved", amount: 10 },
    { type: "withdraw", status: "approved", amount: 40 },
    { type: "withdraw", status: "pending", amount: 15 },
    { type: "game_win", status: "approved", amount: 70 },
    { type: "jackpot_prize", status: "approved", amount: 30 },
  ];

  it("sums only approved deposits (excludes bonus/pending)", () => {
    assert.equal(sumApprovedDeposits(txs), 100);
  });

  it("sums only approved withdrawals", () => {
    assert.equal(sumApprovedWithdrawals(txs), 40);
  });

  it("sums game + jackpot prize payouts", () => {
    assert.equal(sumPrizePayouts(txs), 100);
  });

  it("total balance equals sum of player balances", () => {
    assert.equal(sumPlayerBalances({ a: 10.1, b: 20.2, c: 0 }), 30.3);
  });

  it("assertFinanceTotalsMatch passes when reports align", () => {
    const result = assertFinanceTotalsMatch({
      balances: { a: 60, b: 40 },
      transactions: txs,
      reportedLiability: 100,
      reportedDeposits: 100,
      reportedWithdrawals: 40,
      reportedPrizePayouts: 100,
      jackpotPoolEtb: 250,
      reportedPrizePool: 250,
    });
    assert.equal(result.ok, true);
  });

  it("assertFinanceTotalsMatch fails on mismatched liability", () => {
    const result = assertFinanceTotalsMatch({
      balances: { a: 60, b: 40 },
      transactions: txs,
      reportedLiability: 99,
      reportedDeposits: 100,
      reportedWithdrawals: 40,
      reportedPrizePayouts: 100,
      jackpotPoolEtb: 250,
      reportedPrizePool: 250,
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.match(result.mismatches.join(" "), /liability/);
    }
  });
});

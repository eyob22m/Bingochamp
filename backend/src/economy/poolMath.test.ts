import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  allocatePrizeShares,
  allocatePrizeSharesByCards,
  allocateRakeShares,
  computePool,
  roundEtb,
} from "./poolMath.js";

describe("computePool", () => {
  it("5 cards × 10 ETB at 30% rake → stakes 50, rake 15, pool 35", () => {
    const pool = computePool(5 * 10, 0.3);
    assert.equal(pool.totalStakes, 50);
    assert.equal(pool.totalRake, 15);
    assert.equal(pool.prizePool, 35);
  });

  it("matches 10% default rake on 100 stakes", () => {
    const pool = computePool(100, 0.1);
    assert.equal(pool.totalRake, 10);
    assert.equal(pool.prizePool, 90);
  });
});

describe("allocateRakeShares", () => {
  it("sums exactly to total rake across uneven stakes", () => {
    const stakes = [10, 10, 15];
    const { totalRake } = computePool(
      stakes.reduce((a, b) => a + b, 0),
      0.3
    );
    const shares = allocateRakeShares(stakes, totalRake);
    assert.equal(roundEtb(shares.reduce((a, b) => a + b, 0)), totalRake);
  });
});

describe("allocatePrizeShares", () => {
  it("splits 35 ETB across 2 winners without losing cents", () => {
    const shares = allocatePrizeShares(35, 2);
    assert.equal(shares.length, 2);
    assert.equal(roundEtb(shares[0] + shares[1]), 35);
  });
});

describe("allocatePrizeSharesByCards", () => {
  it("splits 300 ETB as 2 cards vs 1 card → 200 and 100", () => {
    const shares = allocatePrizeSharesByCards(300, [2, 1]);
    assert.deepEqual(shares, [200, 100]);
    assert.equal(roundEtb(shares[0] + shares[1]), 300);
  });

  it("equal cards still splits evenly", () => {
    const shares = allocatePrizeSharesByCards(90, [1, 1, 1]);
    assert.equal(shares.length, 3);
    assert.equal(roundEtb(shares.reduce((a, b) => a + b, 0)), 90);
  });
});

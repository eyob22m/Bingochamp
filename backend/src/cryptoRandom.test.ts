import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BINGO_COLUMNS,
  bingoColumnIndex,
  createBingoCallOrder,
  isValidBingoCallOrder,
  secureRandomInt,
  secureShuffleInPlace,
} from "./cryptoRandom.js";

describe("cryptoRandom bingo call order", () => {
  it("secureRandomInt is in range and rejects bad bounds", () => {
    for (let i = 0; i < 200; i++) {
      const v = secureRandomInt(7);
      assert.ok(v >= 0 && v < 7);
    }
    assert.throws(() => secureRandomInt(0));
    assert.throws(() => secureRandomInt(1.5));
  });

  it("createBingoCallOrder is always a permutation of 1..75", () => {
    for (let r = 0; r < 500; r++) {
      const order = createBingoCallOrder(75);
      assert.equal(isValidBingoCallOrder(order, 75), true);
      assert.equal(new Set(order).size, 75);
    }
  });

  it("Fisher–Yates mutates in place and preserves multiset", () => {
    const items = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const copy = [...items];
    secureShuffleInPlace(items);
    assert.deepEqual([...items].sort((a, b) => a - b), copy);
  });

  it("bingo columns map 1–75 into five equal bands", () => {
    const counts = [0, 0, 0, 0, 0];
    for (let n = 1; n <= 75; n++) {
      counts[bingoColumnIndex(n)]! += 1;
    }
    assert.deepEqual(counts, [15, 15, 15, 15, 15]);
    assert.equal(BINGO_COLUMNS[bingoColumnIndex(1)], "B");
    assert.equal(BINGO_COLUMNS[bingoColumnIndex(16)], "I");
    assert.equal(BINGO_COLUMNS[bingoColumnIndex(31)], "N");
    assert.equal(BINGO_COLUMNS[bingoColumnIndex(46)], "G");
    assert.equal(BINGO_COLUMNS[bingoColumnIndex(61)], "O");
  });
});

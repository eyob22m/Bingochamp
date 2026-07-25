import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  COLUMN_RANGES,
  getPermanentCard,
  getPermanentPack,
  isValidBingo75Card,
  PERMANENT_CARD_COUNT,
} from "./permanentCards.js";

describe("permanentCards", () => {
  it("builds a unique valid Bingo-75 card for every permanent ID", () => {
    const pack = getPermanentPack();
    assert.equal(pack.length, PERMANENT_CARD_COUNT);
    const fingerprints = new Set<string>();
    for (let i = 0; i < pack.length; i++) {
      assert.equal(isValidBingo75Card(pack[i]), true, `card ${i + 1} invalid`);
      const fp = JSON.stringify(pack[i]);
      assert.equal(fingerprints.has(fp), false, `duplicate card ${i + 1}`);
      fingerprints.add(fp);
    }
  });

  it("returns the same layout every time for a given card ID", () => {
    const a = getPermanentCard(1);
    const b = getPermanentCard(1);
    assert.deepEqual(a, b);
    assert.notEqual(a, b); // deep copy
    assert.notDeepEqual(getPermanentCard(1), getPermanentCard(2));
  });

  it("keeps exact even distribution on the base 600 pack", () => {
    const pack = getPermanentPack().slice(0, 600);
    for (let col = 0; col < 5; col++) {
      const [min, max] = COLUMN_RANGES[col];
      const counts = new Map<number, number>();
      for (let n = min; n <= max; n++) counts.set(n, 0);
      for (const card of pack) {
        for (let row = 0; row < 5; row++) {
          if (row === 2 && col === 2) continue;
          const cell = card[row][col];
          assert.equal(typeof cell, "number");
          counts.set(cell as number, (counts.get(cell as number) ?? 0) + 1);
        }
      }
      const numsPerCard = col === 2 ? 4 : 5;
      const expected = (600 * numsPerCard) / 15;
      for (let n = min; n <= max; n++) {
        assert.equal(counts.get(n), expected, `col ${col} number ${n}`);
      }
    }
  });

  it("rejects out-of-range card IDs", () => {
    assert.throws(() => getPermanentCard(0));
    assert.throws(() => getPermanentCard(PERMANENT_CARD_COUNT + 1));
    assert.throws(() => getPermanentCard(1.5));
  });

  it("supports room-scale seat IDs up to 1000", () => {
    assert.equal(isValidBingo75Card(getPermanentCard(100)), true);
    assert.equal(isValidBingo75Card(getPermanentCard(600)), true);
    assert.equal(isValidBingo75Card(getPermanentCard(1000)), true);
    assert.notDeepEqual(getPermanentCard(600), getPermanentCard(601));
  });
});

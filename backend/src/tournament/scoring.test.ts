import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeGameScore, resolveCardsPlayed, SCORE_WEIGHTS } from "./scoring.js";

describe("computeGameScore — per-game points", () => {
  it("uses cardsPlayed × 1 + pattern bonus", () => {
    assert.equal(SCORE_WEIGHTS.cardsPlayed, 1);
    assert.equal(SCORE_WEIGHTS.singleLineWins, 10);
    assert.equal(SCORE_WEIGHTS.fourCornerWins, 15);
    assert.equal(SCORE_WEIGHTS.doubleLineWins, 20);
  });

  it("3 cards + line win = 13", () => {
    const s = computeGameScore({
      cardsPlayed: 3,
      won: true,
      patternId: "row-0",
    });
    assert.equal(s.basePoints, 3);
    assert.equal(s.bonusType, "line");
    assert.equal(s.bonusPoints, 10);
    assert.equal(s.totalPoints, 13);
  });

  it("resolveCardsPlayed prefers dealt cards capped by prepaid", () => {
    assert.equal(
      resolveCardsPlayed({ paidCardCount: 4, cards: [1, 2, 3], luckyNumbers: [1, 2, 3, 4] }),
      3
    );
    assert.equal(
      resolveCardsPlayed({ paidCardCount: 2, cards: [1, 2], luckyNumbers: [1, 2] }),
      2
    );
  });

  it("3 cards + four corners = 18", () => {
    const s = computeGameScore({
      cardsPlayed: 3,
      won: true,
      patternId: "four-corners",
    });
    assert.equal(s.totalPoints, 18);
    assert.equal(s.bonusType, "fourCorners");
  });

  it("3 cards + full card = 23", () => {
    const s = computeGameScore({
      cardsPlayed: 3,
      won: true,
      patternId: "full-card",
    });
    assert.equal(s.totalPoints, 23);
    assert.equal(s.bonusType, "doubleOrFull");
    assert.equal(s.bonusPoints, 20);
  });

  it("3 cards + double line = 23", () => {
    const s = computeGameScore({
      cardsPlayed: 3,
      won: true,
      patternId: "double-line",
    });
    assert.equal(s.totalPoints, 23);
    assert.equal(s.bonusType, "doubleOrFull");
  });

  it("participation only — no pattern bonus", () => {
    const s = computeGameScore({ cardsPlayed: 4, won: false });
    assert.equal(s.bonusType, "none");
    assert.equal(s.totalPoints, 4);
  });
});

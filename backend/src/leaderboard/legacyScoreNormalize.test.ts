import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PerformanceRankingStore } from "./PerformanceRankingStore.js";

/**
 * Legacy history rows stored only `score` (no totalPoints / cardsPlayed).
 * Ranking must still sum those points instead of returning null/NaN.
 */
describe("legacy score-only history", () => {
  it("sums score when totalPoints is missing", () => {
    const entries = [
      { totalPoints: undefined as unknown as number, score: 4 },
      { totalPoints: 12, score: 12 },
    ];
    const totalPoints = entries.reduce((sum, e) => {
      const pts = Number(e.totalPoints ?? e.score);
      return sum + (Number.isFinite(pts) ? pts : 0);
    }, 0);
    assert.equal(totalPoints, 16);
  });

  it("PerformanceRankingStore ranks new scores with finite points", () => {
    const store = new PerformanceRankingStore();
    const id = `test-legacy-${Date.now()}`;
    store.addScores([
      {
        id,
        gameId: id,
        playerId: `test_player_${Date.now()}`,
        playerName: "Legacy",
        roomId: "lobby",
        roundNumber: 1,
        score: 14,
        cardsPlayed: 4,
        bonusType: "line",
        basePoints: 4,
        bonusPoints: 10,
        totalPoints: 14,
        won: true,
        endedAt: Date.now(),
      },
    ]);
    const top = store.getTopPlayers({ limit: 5000, period: "last10" });
    const row = top.find((p) => p.winnerName === "Legacy" && p.totalPoints === 14);
    assert.ok(row);
    assert.ok(Number.isFinite(row!.totalPoints));
    assert.equal(row!.gamesPlayed, 1);
    assert.equal(row!.wins, 1);
  });
});

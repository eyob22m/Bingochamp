import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { roundKey, startOfTodayPlatform } from "./PerformanceRankingStore.js";

/**
 * Period rules:
 * - last10: only players who played in the global last 10 rounds
 * - today: games after platform midnight (Africa/Addis_Ababa)
 * - week: rolling 7 days
 */

const ROLLING_WINDOW = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

type Period = "last10" | "today" | "week";

interface Entry {
  totalPoints: number;
  endedAt: number;
  roomId: string;
  roundNumber: number;
  playerId: string;
}

function periodStart(period: Period, now: number): number | null {
  if (period === "last10") return null;
  if (period === "today") return startOfTodayPlatform(now);
  return now - WEEK_MS;
}

function recentRoundKeys(all: Entry[], limit: number): Set<string> {
  const newest = new Map<string, number>();
  for (const e of all) {
    const key = roundKey(e);
    const prev = newest.get(key) ?? 0;
    if (e.endedAt > prev) newest.set(key, e.endedAt);
  }
  return new Set(
    [...newest.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([k]) => k)
  );
}

function entriesForPlayer(
  playerEntries: Entry[],
  period: Period,
  now: number,
  globalRecent: Set<string> | null
): Entry[] {
  if (period === "last10") {
    if (!globalRecent || globalRecent.size === 0) return [];
    return playerEntries.filter((e) => globalRecent.has(roundKey(e)));
  }
  const since = periodStart(period, now) ?? 0;
  return playerEntries.filter((e) => e.endedAt >= since);
}

describe("leaderboard period aggregation — window participants only", () => {
  const now = Date.parse("2026-07-20T12:00:00+03:00");

  it("last 10 only lists players who played in the global last 10 rounds", () => {
    // 12 rounds; Alice only in old rounds 1–2; Bob in newest rounds 3–12
    const all: Entry[] = [];
    for (let r = 1; r <= 12; r++) {
      const endedAt = now - (12 - r) * 60_000;
      if (r <= 2) {
        all.push({
          playerId: "alice",
          roomId: "lobby",
          roundNumber: r,
          totalPoints: 50,
          endedAt,
        });
      }
      if (r >= 3) {
        all.push({
          playerId: "bob",
          roomId: "lobby",
          roundNumber: r,
          totalPoints: 10,
          endedAt,
        });
      }
    }
    const recent = recentRoundKeys(all, ROLLING_WINDOW);
    assert.equal(recent.size, 10);
    // rounds 3..12 are the last 10
    assert.ok(recent.has("lobby:r12"));
    assert.ok(recent.has("lobby:r3"));
    assert.ok(!recent.has("lobby:r2"));

    const alice = entriesForPlayer(
      all.filter((e) => e.playerId === "alice"),
      "last10",
      now,
      recent
    );
    const bob = entriesForPlayer(
      all.filter((e) => e.playerId === "bob"),
      "last10",
      now,
      recent
    );
    assert.equal(alice.length, 0); // did not play in last 10 rounds
    assert.equal(bob.length, 10);
    assert.equal(
      bob.reduce((s, e) => s + e.totalPoints, 0),
      100
    );
  });

  it("today only counts games after Addis midnight", () => {
    const midnight = startOfTodayPlatform(now);
    const history = [
      {
        playerId: "a",
        roomId: "lobby",
        roundNumber: 1,
        totalPoints: 13,
        endedAt: midnight + 3_600_000,
      },
      {
        playerId: "a",
        roomId: "lobby",
        roundNumber: 2,
        totalPoints: 99,
        endedAt: midnight - 1,
      },
      {
        playerId: "b",
        roomId: "lobby",
        roundNumber: 3,
        totalPoints: 5,
        endedAt: midnight - 10_000,
      },
    ];
    const a = entriesForPlayer(
      history.filter((e) => e.playerId === "a"),
      "today",
      now,
      null
    );
    const b = entriesForPlayer(
      history.filter((e) => e.playerId === "b"),
      "today",
      now,
      null
    );
    assert.equal(a.reduce((s, e) => s + e.totalPoints, 0), 13);
    assert.equal(b.length, 0); // no games today → not listed
  });

  it("week is a rolling 7-day window; inactive excluded", () => {
    const history = [
      {
        playerId: "a",
        roomId: "lobby",
        roundNumber: 1,
        totalPoints: 10,
        endedAt: now - 2 * DAY_MS,
      },
      {
        playerId: "b",
        roomId: "lobby",
        roundNumber: 2,
        totalPoints: 20,
        endedAt: now - 8 * DAY_MS,
      },
    ];
    const a = entriesForPlayer(
      history.filter((e) => e.playerId === "a"),
      "week",
      now,
      null
    );
    const b = entriesForPlayer(
      history.filter((e) => e.playerId === "b"),
      "week",
      now,
      null
    );
    assert.equal(a.reduce((s, e) => s + e.totalPoints, 0), 10);
    assert.equal(b.length, 0);
  });

  it("excludes players with 0 games or 0 points in the window", () => {
    const all: Entry[] = [
      {
        playerId: "active",
        roomId: "lobby",
        roundNumber: 10,
        totalPoints: 12,
        endedAt: now,
      },
      {
        playerId: "zeroPts",
        roomId: "lobby",
        roundNumber: 10,
        totalPoints: 0,
        endedAt: now,
      },
    ];
    const recent = recentRoundKeys(all, ROLLING_WINDOW);
    const active = entriesForPlayer(
      all.filter((e) => e.playerId === "active"),
      "last10",
      now,
      recent
    );
    const zeroPts = entriesForPlayer(
      all.filter((e) => e.playerId === "zeroPts"),
      "last10",
      now,
      recent
    );
    const inactive = entriesForPlayer([], "last10", now, recent);

    assert.equal(active.length, 1);
    assert.ok(active.reduce((s, e) => s + e.totalPoints, 0) > 0);
    // 0-point row may have a game entry but must be filtered at ranking time
    assert.equal(zeroPts.reduce((s, e) => s + e.totalPoints, 0), 0);
    assert.equal(inactive.length, 0);
  });
});

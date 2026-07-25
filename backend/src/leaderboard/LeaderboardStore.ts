import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import type { WinnerRecord } from "../types.js";
import { computeGameScore } from "../tournament/scoring.js";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../data");
const STORE_FILE = join(DATA_DIR, "leaderboard-store.json");
const MAX_WINNERS = 500;

export type LeaderboardPeriod = "all" | "today" | "week";

export interface StoredWinnerRecord extends WinnerRecord {
  roomId: string;
}

export interface TopPlayer {
  winnerId: string;
  winnerName: string;
  wins: number;
  totalEarned: number;
  totalPoints: number;
  lastWinAt: number;
  /** Games counted in the performance window */
  gamesPlayed?: number;
  /** Sum of cards played in the performance window (tie-break) */
  cardsPlayed?: number;
  /** Best (minimum) winCallCount among wins in the period */
  lowestWinCallCount?: number;
  /** Earliest win timestamp in the period */
  earliestWinAt?: number;
}

interface PersistedLeaderboard {
  winners: StoredWinnerRecord[];
}

function periodStart(period: LeaderboardPeriod): number | null {
  if (period === "all") return null;
  const now = new Date();
  if (period === "today") {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  }
  // Rolling 7-day window (not calendar week)
  return Date.now() - 7 * 24 * 60 * 60 * 1000;
}

function loadStore(): PersistedLeaderboard {
  mkdirSync(DATA_DIR, { recursive: true });
  if (!existsSync(STORE_FILE)) return { winners: [] };
  try {
    const raw = JSON.parse(readFileSync(STORE_FILE, "utf8")) as PersistedLeaderboard;
    return { winners: raw.winners ?? [] };
  } catch {
    return { winners: [] };
  }
}

function pointsForWinner(w: WinnerRecord): number {
  if (typeof w.tournamentPoints === "number") return w.tournamentPoints;
  return computeGameScore({
    cardsPlayed: w.cardsPlayed ?? w.winningCardNumbers?.length ?? 1,
    won: true,
    patternIds: w.patternIds,
    patternId: w.patternIds?.[0] ?? w.pattern,
    patternLabel: String(w.pattern),
  }).totalPoints;
}

export class LeaderboardStore {
  private store: PersistedLeaderboard;

  constructor() {
    this.store = loadStore();
  }

  private persist(): void {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(STORE_FILE, JSON.stringify(this.store, null, 2), "utf8");
  }

  addRecords(roomId: string, records: WinnerRecord[]): void {
    if (records.length === 0) return;
    const existingIds = new Set(this.store.winners.map((w) => w.id));
    for (const record of records) {
      if (existingIds.has(record.id)) continue;
      this.store.winners.unshift({ ...record, roomId });
      existingIds.add(record.id);
    }
    this.store.winners = this.store.winners
      .sort((a, b) => b.endedAt - a.endedAt)
      .slice(0, MAX_WINNERS);
    this.persist();
  }

  listWinners(opts: {
    limit?: number;
    roomId?: string;
    period?: LeaderboardPeriod;
  } = {}): StoredWinnerRecord[] {
    const { limit = 50, roomId, period = "all" } = opts;
    const since = periodStart(period);
    let list = this.store.winners;
    if (roomId) list = list.filter((w) => w.roomId === roomId);
    if (since !== null) list = list.filter((w) => w.endedAt >= since);
    return list.slice(0, limit);
  }

  getTopPlayers(opts: {
    limit?: number;
    period?: LeaderboardPeriod;
    roomId?: string;
  } = {}): TopPlayer[] {
    const { limit = 10, period = "all", roomId } = opts;
    const winners = this.listWinners({ limit: MAX_WINNERS, roomId, period });
    const byPlayer = new Map<string, TopPlayer>();

    for (const w of winners) {
      const cur = byPlayer.get(w.winnerId) ?? {
        winnerId: w.winnerId,
        winnerName: w.winnerName,
        wins: 0,
        totalEarned: 0,
        totalPoints: 0,
        lastWinAt: 0,
        earliestWinAt: undefined as number | undefined,
        lowestWinCallCount: undefined as number | undefined,
      };
      cur.wins += 1;
      cur.totalEarned += w.prizePool;
      cur.totalPoints += pointsForWinner(w);
      cur.lastWinAt = Math.max(cur.lastWinAt, w.endedAt);
      cur.earliestWinAt =
        cur.earliestWinAt === undefined ? w.endedAt : Math.min(cur.earliestWinAt, w.endedAt);
      if (typeof w.winCallCount === "number") {
        cur.lowestWinCallCount =
          cur.lowestWinCallCount === undefined
            ? w.winCallCount
            : Math.min(cur.lowestWinCallCount, w.winCallCount);
      }
      if (w.winnerName) cur.winnerName = w.winnerName;
      byPlayer.set(w.winnerId, cur);
    }

    return [...byPlayer.values()]
      .sort(
        (a, b) =>
          b.totalPoints - a.totalPoints ||
          b.wins - a.wins ||
          (a.lowestWinCallCount ?? Infinity) - (b.lowestWinCallCount ?? Infinity) ||
          (a.earliestWinAt ?? Infinity) - (b.earliestWinAt ?? Infinity)
      )
      .slice(0, limit);
  }

  getSummary(period: LeaderboardPeriod = "all"): {
    totalWins: number;
    totalPrizes: number;
    totalPoints: number;
    uniqueWinners: number;
  } {
    const winners = this.listWinners({ limit: MAX_WINNERS, period });
    return {
      totalWins: winners.length,
      totalPrizes: winners.reduce((sum, w) => sum + w.prizePool, 0),
      totalPoints: winners.reduce((sum, w) => sum + pointsForWinner(w), 0),
      uniqueWinners: new Set(winners.map((w) => w.winnerId)).size,
    };
  }

  /** Seed in-memory engine cache after server restart. */
  winnersByRoom(): Map<string, StoredWinnerRecord[]> {
    const map = new Map<string, StoredWinnerRecord[]>();
    for (const w of this.store.winners) {
      const list = map.get(w.roomId) ?? [];
      list.push(w);
      map.set(w.roomId, list);
    }
    for (const [roomId, list] of map) {
      map.set(
        roomId,
        list.sort((a, b) => b.endedAt - a.endedAt).slice(0, 50)
      );
    }
    return map;
  }
}

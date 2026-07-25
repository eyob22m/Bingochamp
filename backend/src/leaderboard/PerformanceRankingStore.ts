import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import type { PlayerRoundScore } from "../types.js";
import {
  bonusPointsForType,
  type BonusType,
} from "../tournament/scoring.js";
import type { TopPlayer } from "./LeaderboardStore.js";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../data");
const STORE_FILE = join(DATA_DIR, "performance-ranking.json");
const ROLLING_WINDOW = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
const RETENTION_MS = 30 * DAY_MS;
/** Platform day boundary (Ethiopia). */
const PLATFORM_TZ = "Africa/Addis_Ababa";

export type PerformancePeriod = "last10" | "today" | "week";

/** One stored gameScore per player per game. */
interface ScoreEntry {
  /** gameId */
  id: string;
  gameId: string;
  playerId: string;
  cardsPlayed: number;
  bonusType: BonusType;
  /** totalPoints for this game */
  score: number;
  totalPoints: number;
  basePoints?: number;
  bonusPoints?: number;
  endedAt: number;
  won: boolean;
  roomId: string;
  roundNumber: number;
  winCallCount?: number;
}

interface PlayerPerformanceState {
  playerId: string;
  playerName: string;
  /** Newest first; personal cache (not used for global last-10 ranking) */
  last10: number[];
  /** Newest first; pruned to scores within RETENTION_MS */
  history: ScoreEntry[];
}

interface PersistedPerformanceStore {
  players: Record<string, PlayerPerformanceState>;
}

/** Distinct round identity: one lobby game / room round. */
export function roundKey(entry: { roomId: string; roundNumber: number }): string {
  return `${entry.roomId}:r${entry.roundNumber}`;
}

/** Start of calendar day in Africa/Addis_Ababa (UTC+3). */
export function startOfTodayPlatform(now = Date.now()): number {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: PLATFORM_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = fmt.formatToParts(new Date(now));
  const y = Number(parts.find((p) => p.type === "year")?.value);
  const m = Number(parts.find((p) => p.type === "month")?.value);
  const d = Number(parts.find((p) => p.type === "day")?.value);
  // Midnight EAT = 21:00 UTC previous calendar day in UTC terms:
  // Date.UTC(y,m-1,d) is midnight UTC on that date; EAT midnight is 3h earlier.
  return Date.UTC(y, m - 1, d) - 3 * 60 * 60 * 1000;
}

function periodStart(period: PerformancePeriod, now = Date.now()): number | null {
  if (period === "last10") return null;
  if (period === "today") return startOfTodayPlatform(now);
  return now - WEEK_MS;
}

function retentionCutoff(now = Date.now()): number {
  return now - RETENTION_MS;
}

function loadStore(): PersistedPerformanceStore {
  mkdirSync(DATA_DIR, { recursive: true });
  if (!existsSync(STORE_FILE)) return { players: {} };
  try {
    const raw = JSON.parse(readFileSync(STORE_FILE, "utf8")) as PersistedPerformanceStore;
    return { players: raw.players ?? {} };
  } catch {
    return { players: {} };
  }
}

function normalizeEntry(raw: Partial<ScoreEntry> & { id: string; score?: number }): ScoreEntry {
  const cardsPlayed = Math.max(0, Number(raw.cardsPlayed) || 0);
  const bonusType = (raw.bonusType ?? "none") as BonusType;
  const bonusPoints =
    typeof raw.bonusPoints === "number" && Number.isFinite(raw.bonusPoints)
      ? raw.bonusPoints
      : bonusPointsForType(bonusType);

  // Legacy rows often only have `score` (no cardsPlayed / totalPoints).
  const legacyScore = Number(raw.totalPoints ?? raw.score);
  const computed = cardsPlayed > 0 ? cardsPlayed + bonusPoints : legacyScore;
  const totalPoints = Number.isFinite(computed) ? computed : Number.isFinite(legacyScore) ? legacyScore : 0;

  return {
    id: raw.id,
    gameId: raw.gameId ?? raw.id,
    playerId: raw.playerId ?? "",
    cardsPlayed,
    bonusType,
    score: totalPoints,
    totalPoints,
    basePoints: cardsPlayed > 0 ? cardsPlayed : raw.basePoints,
    bonusPoints: cardsPlayed > 0 ? bonusPoints : Math.max(0, totalPoints - cardsPlayed),
    endedAt: raw.endedAt ?? 0,
    won: Boolean(raw.won),
    roomId: raw.roomId ?? "",
    roundNumber: raw.roundNumber ?? 0,
    winCallCount: raw.winCallCount,
  };
}

function prunePlayerHistory(
  state: PlayerPerformanceState,
  cutoff: number
): PlayerPerformanceState {
  // Keep up to 30d for today/week filters; last10 ranking uses only newest 10.
  const history = state.history
    .map((h) => normalizeEntry(h))
    .filter((h) => h.endedAt >= cutoff)
    .sort((a, b) => b.endedAt - a.endedAt || b.roundNumber - a.roundNumber);
  // Rolling last-10 scores only (11th game drops the oldest from this window).
  const last10 = history.slice(0, ROLLING_WINDOW).map((h) => h.totalPoints);
  return { ...state, history, last10 };
}

function historyNeedsNormalize(history: ScoreEntry[]): boolean {
  return history.some(
    (h) => typeof h.totalPoints !== "number" || !Number.isFinite(h.totalPoints) || typeof h.score !== "number"
  );
}

export class PerformanceRankingStore {
  private store: PersistedPerformanceStore;

  constructor() {
    this.store = loadStore();
    if (this.pruneExpiredScores()) this.persist();
  }

  private persist(): void {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(STORE_FILE, JSON.stringify(this.store, null, 2), "utf8");
  }

  pruneExpiredScores(now = Date.now()): boolean {
    const cutoff = retentionCutoff(now);
    let changed = false;
    for (const [playerId, state] of Object.entries(this.store.players)) {
      const before = state.history.length;
      const next = prunePlayerHistory(state, cutoff);
      if (next.history.length === 0) {
        delete this.store.players[playerId];
        changed = true;
        continue;
      }
      const last10Changed =
        next.last10.length !== state.last10.length ||
        next.last10.some((s, i) => s !== state.last10[i]);
      // Legacy rows only had `score` — rewrite so ranking can read totalPoints.
      if (
        next.history.length !== before ||
        last10Changed ||
        historyNeedsNormalize(state.history)
      ) {
        this.store.players[playerId] = next;
        changed = true;
      }
    }
    return changed;
  }

  addScores(scores: PlayerRoundScore[]): void {
    if (scores.length === 0) return;

    const cutoff = retentionCutoff();

    for (const score of scores) {
      const existing = this.store.players[score.playerId];
      const state: PlayerPerformanceState = existing ?? {
        playerId: score.playerId,
        playerName: score.playerName,
        last10: [],
        history: [],
      };

      state.playerName = score.playerName || state.playerName;
      const gameId = score.gameId || score.id;
      // Persist canonical points: cardsPlayed×1 + pattern bonus (never omit card base).
      const entry = normalizeEntry({
        id: gameId,
        gameId,
        playerId: score.playerId,
        cardsPlayed: score.cardsPlayed,
        bonusType: score.bonusType,
        score: score.totalPoints,
        totalPoints: score.totalPoints,
        basePoints: score.basePoints,
        bonusPoints: score.bonusPoints,
        endedAt: score.endedAt,
        won: score.won,
        roomId: score.roomId,
        roundNumber: score.roundNumber,
        winCallCount: score.winCallCount,
      });

      state.history = [entry, ...state.history.filter((h) => h.id !== gameId && h.gameId !== gameId)];

      this.store.players[score.playerId] = prunePlayerHistory(state, cutoff);
    }

    this.persist();
  }

  /**
   * Most recent N distinct rounds (global or per-room), newest first by endedAt.
   */
  private recentRoundKeys(limit: number, roomId?: string): Set<string> {
    const newestByRound = new Map<string, number>();
    for (const state of Object.values(this.store.players)) {
      for (const raw of state.history) {
        const e = normalizeEntry(raw);
        if (roomId && e.roomId !== roomId) continue;
        if (e.roundNumber <= 0) continue;
        const key = roundKey(e);
        const prev = newestByRound.get(key) ?? 0;
        if (e.endedAt > prev) newestByRound.set(key, e.endedAt);
      }
    }
    return new Set(
      [...newestByRound.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([key]) => key)
    );
  }

  private entriesForPeriod(
    state: PlayerPerformanceState,
    period: PerformancePeriod,
    roomId: string | undefined,
    recentRounds: Set<string> | null
  ): ScoreEntry[] {
    let entries = state.history.map((e) => normalizeEntry(e));
    if (roomId) entries = entries.filter((e) => e.roomId === roomId);

    if (period === "last10") {
      // Only scores from the global last N rounds — not each player's personal last N.
      if (!recentRounds || recentRounds.size === 0) return [];
      return entries.filter((e) => recentRounds.has(roundKey(e)));
    }

    // today = after platform midnight; week = rolling 7 days
    const since = periodStart(period) ?? 0;
    return entries.filter((e) => e.endedAt >= since);
  }

  getTopPlayers(opts: {
    limit?: number;
    period?: PerformancePeriod;
    roomId?: string;
  } = {}): TopPlayer[] {
    const { limit = 50, period = "last10", roomId } = opts;
    const ranked: TopPlayer[] = [];
    const recentRounds =
      period === "last10" ? this.recentRoundKeys(ROLLING_WINDOW, roomId) : null;

    for (const state of Object.values(this.store.players)) {
      const entries = this.entriesForPeriod(state, period, roomId, recentRounds);
      // Inactive in this window (0 games) → never ranked
      if (entries.length === 0) continue;

      const totalPoints = entries.reduce((sum, e) => {
        const pts = Number(e.totalPoints);
        return sum + (Number.isFinite(pts) ? pts : 0);
      }, 0);
      // 0 points in period → exclude (same as 0 games for ranking)
      if (totalPoints <= 0) continue;

      const cardsPlayed = entries.reduce((sum, e) => sum + (e.cardsPlayed || 0), 0);

      const winEntries = entries.filter((e) => e.won);
      const wins = winEntries.length;
      const lastWinAt = winEntries.reduce((max, e) => Math.max(max, e.endedAt), 0);
      const earliestWinAt =
        wins > 0 ? winEntries.reduce((min, e) => Math.min(min, e.endedAt), winEntries[0].endedAt) : undefined;
      const winCallCounts = winEntries
        .map((e) => e.winCallCount)
        .filter((n): n is number => typeof n === "number");
      const lowestWinCallCount =
        winCallCounts.length > 0 ? Math.min(...winCallCounts) : undefined;

      ranked.push({
        winnerId: state.playerId,
        winnerName: state.playerName,
        wins,
        totalEarned: 0,
        totalPoints,
        lastWinAt,
        gamesPlayed: entries.length,
        cardsPlayed,
        lowestWinCallCount,
        earliestWinAt,
      });
    }

    return ranked
      .sort(
        (a, b) =>
          b.totalPoints - a.totalPoints ||
          (b.cardsPlayed ?? 0) - (a.cardsPlayed ?? 0) ||
          b.wins - a.wins ||
          (a.lowestWinCallCount ?? Infinity) - (b.lowestWinCallCount ?? Infinity) ||
          (a.earliestWinAt ?? Infinity) - (b.earliestWinAt ?? Infinity)
      )
      .slice(0, limit);
  }

  getPlayerStanding(
    playerId: string,
    period: PerformancePeriod = "last10"
  ): { rank: number; totalPoints: number; gamesPlayed: number; wins: number } {
    const top = this.getTopPlayers({ limit: 10_000, period });
    const idx = top.findIndex((p) => p.winnerId === playerId);
    if (idx < 0) {
      // Did not play in period → 0 points
      return { rank: 0, totalPoints: 0, gamesPlayed: 0, wins: 0 };
    }
    const p = top[idx];
    return {
      rank: idx + 1,
      totalPoints: p.totalPoints,
      gamesPlayed: p.gamesPlayed ?? 0,
      wins: p.wins,
    };
  }

  getSummary(period: PerformancePeriod = "last10"): {
    totalWins: number;
    totalPrizes: number;
    totalPoints: number;
    uniqueWinners: number;
    totalGames: number;
  } {
    const top = this.getTopPlayers({ limit: 10_000, period });
    const totalGames = top.reduce((sum, p) => sum + (p.gamesPlayed ?? 0), 0);
    const totalWins = top.reduce((sum, p) => sum + p.wins, 0);
    const totalPoints = top.reduce((sum, p) => sum + p.totalPoints, 0);
    return {
      totalWins,
      totalPrizes: 0,
      totalPoints,
      uniqueWinners: top.length,
      totalGames,
    };
  }
}

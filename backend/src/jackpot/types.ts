/** Legacy dedicated room — kept paused; rolling jackpot uses all lobby rooms. */
export const JACKPOT_ROOM_ID = "jackpot";

export interface JackpotConfig {
  enabled: boolean;
  /** Games per payout cycle (default 10). */
  gamesPerCycle: number;
  /** Fraction of each game's total entry fees added to the pool (0.1 = 10%). */
  contributionPercent: number;
}

export interface JackpotPayoutWinner {
  rank: 1 | 2 | 3;
  playerId: string;
  playerName: string;
  points: number;
  prizeEtb: number;
}

export interface JackpotPayoutRecord {
  id: string;
  paidAt: number;
  poolEtb: number;
  cycleNumber: number;
  winners: JackpotPayoutWinner[];
}

export interface JackpotLeaderPreview {
  rank: number;
  playerId: string;
  playerName: string;
  totalPoints: number;
  gamesPlayed: number;
  wins: number;
  projectedPrizeEtb: number;
}

export interface JackpotPublicStatus {
  enabled: boolean;
  poolEtb: number;
  /** Games completed in the current cycle (0–gamesPerCycle). */
  cycleGame: number;
  gamesPerCycle: number;
  contributionPercent: number;
  topPlayers: JackpotLeaderPreview[];
  myRank: number | null;
  myPoints: number | null;
  myGamesPlayed: number | null;
  lastPayout: JackpotPayoutRecord | null;
  recentPayouts: JackpotPayoutRecord[];
}

export function computeJackpotPrizes(poolEtb: number): [number, number, number] {
  const first = Math.round(poolEtb * 0.5 * 100) / 100;
  const remaining = Math.round((poolEtb - first) * 100) / 100;
  const second = Math.round(remaining * 0.65 * 100) / 100;
  const third = Math.round((remaining - second) * 100) / 100;
  return [first, second, third];
}

export function normalizeJackpotConfig(raw: unknown): JackpotConfig {
  const defaults = defaultJackpotConfig();
  if (!raw || typeof raw !== "object") return defaults;
  const obj = raw as Partial<JackpotConfig>;
  return {
    enabled: typeof obj.enabled === "boolean" ? obj.enabled : defaults.enabled,
    gamesPerCycle:
      typeof obj.gamesPerCycle === "number" && obj.gamesPerCycle >= 1
        ? obj.gamesPerCycle
        : defaults.gamesPerCycle,
    contributionPercent:
      typeof obj.contributionPercent === "number" && obj.contributionPercent >= 0
        ? obj.contributionPercent
        : defaults.contributionPercent,
  };
}

export function defaultJackpotConfig(): JackpotConfig {
  return {
    enabled: true,
    gamesPerCycle: 10,
    contributionPercent: 0.1,
  };
}

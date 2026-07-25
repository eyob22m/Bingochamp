import { getBackendUrl } from "./backendUrl";

export const JACKPOT_ROOM_ID = "jackpot";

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

export interface JackpotStatus {
  enabled: boolean;
  poolEtb: number;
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

let cachedJackpot: JackpotStatus | null = null;
let jackpotCacheAt = 0;
const JACKPOT_CACHE_MS = 45_000;

export function getCachedJackpotStatus(_playerId?: string | null): JackpotStatus | null {
  if (!cachedJackpot || Date.now() - jackpotCacheAt >= JACKPOT_CACHE_MS) return null;
  return cachedJackpot;
}

export async function fetchJackpotStatus(playerId?: string): Promise<JackpotStatus> {
  const q = playerId ? `?playerId=${encodeURIComponent(playerId)}` : "";
  const res = await fetch(`${getBackendUrl()}/api/jackpot/status${q}`);
  const data = (await res.json()) as JackpotStatus & { error?: string };
  if (!res.ok) throw new Error(data.error ?? "Failed to load jackpot");
  cachedJackpot = data;
  jackpotCacheAt = Date.now();
  return data;
}

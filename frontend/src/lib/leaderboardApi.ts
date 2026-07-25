import { getBackendUrl } from "./backendUrl";
import type { WinnerRecord } from "../types";

export type LeaderboardPeriod = "last10" | "today" | "week";

export interface TopPlayer {
  winnerId: string;
  winnerName: string;
  wins: number;
  totalEarned: number;
  totalPoints: number;
  lastWinAt: number;
  gamesPlayed?: number;
}

export interface LeaderboardSummary {
  totalWins: number;
  totalPrizes: number;
  totalPoints: number;
  uniqueWinners: number;
  totalGames?: number;
}

export interface LeaderboardRewardWinner {
  rank: number;
  winnerId: string;
  winnerName: string;
  wins: number;
  totalEarned: number;
  rewardEtb: number;
}

export interface LeaderboardRewardPreview {
  enabled: boolean;
  mode: "fixed" | "percent_revenue";
  winnerCount: number;
  poolRevenue: number;
  winners: LeaderboardRewardWinner[];
}

export interface LeaderboardResponse {
  winners: WinnerRecord[];
  topPlayers: TopPlayer[];
  summary: LeaderboardSummary;
  period: LeaderboardPeriod;
  rewardPreviews?: {
    daily: LeaderboardRewardPreview;
    weekly: LeaderboardRewardPreview;
  };
  activeRewards?: LeaderboardRewardPreview | null;
  rewardConfig?: {
    daily: { enabled: boolean; winnerCount: number; mode: string };
    weekly: { enabled: boolean; winnerCount: number; mode: string };
  };
}

export function rewardForPlayer(
  preview: LeaderboardRewardPreview | null | undefined,
  playerId: string
): number | null {
  if (!preview?.enabled) return null;
  const row = preview.winners.find((w) => w.winnerId === playerId);
  return row?.rewardEtb ?? null;
}

type LeaderboardCacheKey = string;

function leaderboardCacheKey(opts: {
  limit?: number;
  period?: LeaderboardPeriod;
  roomId?: string;
}): LeaderboardCacheKey {
  return `${opts.period ?? "last10"}|${opts.limit ?? 50}|${opts.roomId ?? ""}`;
}

let cachedLeaderboard: LeaderboardResponse | null = null;
let leaderboardCacheAt = 0;
let leaderboardCacheKeyValue: LeaderboardCacheKey | null = null;
const LEADERBOARD_CACHE_MS = 45_000;

export function getCachedLeaderboard(opts: {
  limit?: number;
  period?: LeaderboardPeriod;
  roomId?: string;
} = {}): LeaderboardResponse | null {
  const key = leaderboardCacheKey(opts);
  if (!cachedLeaderboard || leaderboardCacheKeyValue !== key) return null;
  if (Date.now() - leaderboardCacheAt >= LEADERBOARD_CACHE_MS) return null;
  return cachedLeaderboard;
}

export function clearLeaderboardCache(): void {
  cachedLeaderboard = null;
  leaderboardCacheAt = 0;
  leaderboardCacheKeyValue = null;
}

export async function fetchLeaderboard(opts: {
  limit?: number;
  period?: LeaderboardPeriod;
  roomId?: string;
} = {}): Promise<LeaderboardResponse> {
  const params = new URLSearchParams();
  if (opts.limit) params.set("limit", String(opts.limit));
  if (opts.period) params.set("period", opts.period);
  if (opts.roomId) params.set("roomId", opts.roomId);

  const qs = params.toString();
  const res = await fetch(`${getBackendUrl()}/api/leaderboard${qs ? `?${qs}` : ""}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Failed to load leaderboard (${res.status})`);
  }
  const data = (await res.json()) as LeaderboardResponse;
  cachedLeaderboard = data;
  leaderboardCacheAt = Date.now();
  leaderboardCacheKeyValue = leaderboardCacheKey(opts);
  return data;
}

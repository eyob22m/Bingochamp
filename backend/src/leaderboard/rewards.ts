import type { PerformanceRankingStore } from "./PerformanceRankingStore.js";
import type { TopPlayer } from "./LeaderboardStore.js";
import type { WalletStore } from "../wallet/WalletStore.js";

export type LeaderboardRewardMode = "fixed" | "percent_revenue";

export interface LeaderboardRewardTier {
  rank: number;
  fixedEtb: number;
  percentOfRevenue: number;
}

export interface LeaderboardPeriodRewardsConfig {
  enabled: boolean;
  winnerCount: number;
  mode: LeaderboardRewardMode;
  tiers: LeaderboardRewardTier[];
}

export interface LeaderboardRewardsConfig {
  daily: LeaderboardPeriodRewardsConfig;
  weekly: LeaderboardPeriodRewardsConfig;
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
  mode: LeaderboardRewardMode;
  winnerCount: number;
  poolRevenue: number;
  winners: LeaderboardRewardWinner[];
}

function defaultTiers(count: number, mode: LeaderboardRewardMode): LeaderboardRewardTier[] {
  const fixedPresets = [500, 300, 200, 150, 100, 75, 50, 40, 30, 20];
  const percentPresets = [20, 15, 12, 10, 8, 7, 6, 5, 4, 3];
  return Array.from({ length: count }, (_, i) => ({
    rank: i + 1,
    fixedEtb: mode === "fixed" ? fixedPresets[i] ?? 10 : 0,
    percentOfRevenue: mode === "percent_revenue" ? percentPresets[i] ?? 1 : 0,
  }));
}

export function defaultLeaderboardRewards(): LeaderboardRewardsConfig {
  return {
    daily: {
      enabled: true,
      winnerCount: 5,
      mode: "fixed",
      tiers: defaultTiers(5, "fixed"),
    },
    weekly: {
      enabled: true,
      winnerCount: 10,
      mode: "percent_revenue",
      tiers: defaultTiers(10, "percent_revenue"),
    },
  };
}

function normalizeTier(raw: Partial<LeaderboardRewardTier>, rank: number): LeaderboardRewardTier {
  return {
    rank,
    fixedEtb: Math.max(0, Number(raw.fixedEtb) || 0),
    percentOfRevenue: Math.max(0, Math.min(100, Number(raw.percentOfRevenue) || 0)),
  };
}

function normalizePeriod(
  raw: Partial<LeaderboardPeriodRewardsConfig> | undefined,
  fallback: LeaderboardPeriodRewardsConfig
): LeaderboardPeriodRewardsConfig {
  const winnerCount = Math.min(20, Math.max(1, Math.round(Number(raw?.winnerCount) || fallback.winnerCount)));
  const mode: LeaderboardRewardMode =
    raw?.mode === "percent_revenue" ? "percent_revenue" : "fixed";
  const tiersRaw = Array.isArray(raw?.tiers) ? raw.tiers : fallback.tiers;
  const tiers = Array.from({ length: winnerCount }, (_, i) => {
    const rank = i + 1;
    const existing = tiersRaw.find((t) => t.rank === rank) ?? tiersRaw[i];
    return normalizeTier(existing ?? {}, rank);
  });
  return {
    enabled: raw?.enabled !== false,
    winnerCount,
    mode,
    tiers,
  };
}

export function normalizeLeaderboardRewards(
  raw: Partial<LeaderboardRewardsConfig> | undefined
): LeaderboardRewardsConfig {
  const base = defaultLeaderboardRewards();
  return {
    daily: normalizePeriod(raw?.daily, base.daily),
    weekly: normalizePeriod(raw?.weekly, base.weekly),
  };
}

function tierRewardEtb(
  tier: LeaderboardRewardTier,
  mode: LeaderboardRewardMode,
  poolRevenue: number
): number {
  if (mode === "fixed") return Math.round(tier.fixedEtb);
  return Math.round((poolRevenue * tier.percentOfRevenue) / 100);
}

export function computeLeaderboardRewardPreview(
  block: LeaderboardPeriodRewardsConfig,
  topPlayers: TopPlayer[],
  poolRevenue: number
): LeaderboardRewardPreview {
  if (!block.enabled) {
    return {
      enabled: false,
      mode: block.mode,
      winnerCount: block.winnerCount,
      poolRevenue,
      winners: [],
    };
  }

  const winners = topPlayers.slice(0, block.winnerCount).map((player, index) => {
    const rank = index + 1;
    const tier = block.tiers.find((t) => t.rank === rank) ?? {
      rank,
      fixedEtb: 0,
      percentOfRevenue: 0,
    };
    return {
      rank,
      winnerId: player.winnerId,
      winnerName: player.winnerName,
      wins: player.wins,
      totalEarned: player.totalEarned,
      rewardEtb: tierRewardEtb(tier, block.mode, poolRevenue),
    };
  });

  return {
    enabled: true,
    mode: block.mode,
    winnerCount: block.winnerCount,
    poolRevenue,
    winners,
  };
}

export function buildLeaderboardRewardPreviews(
  config: LeaderboardRewardsConfig,
  performance: PerformanceRankingStore,
  wallet: WalletStore
): { daily: LeaderboardRewardPreview; weekly: LeaderboardRewardPreview } {
  const dailyPlayers = performance.getTopPlayers({ limit: config.daily.winnerCount, period: "today" });
  const weeklyPlayers = performance.getTopPlayers({ limit: config.weekly.winnerCount, period: "week" });
  const dailyRevenue = wallet.getRakeForPeriod("today");
  const weeklyRevenue = wallet.getRakeForPeriod("week");

  return {
    daily: computeLeaderboardRewardPreview(config.daily, dailyPlayers, dailyRevenue),
    weekly: computeLeaderboardRewardPreview(config.weekly, weeklyPlayers, weeklyRevenue),
  };
}

export function rewardForRank(
  preview: LeaderboardRewardPreview | undefined,
  rank: number
): number | null {
  if (!preview?.enabled) return null;
  const row = preview.winners.find((w) => w.rank === rank);
  return row?.rewardEtb ?? null;
}

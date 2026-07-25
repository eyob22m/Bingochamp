import { useCallback, useEffect, useMemo, useState } from "react";
import type { Socket } from "socket.io-client";
import {
  clearLeaderboardCache,
  fetchLeaderboard,
  getCachedLeaderboard,
  type LeaderboardPeriod,
  type LeaderboardRewardPreview,
  type LeaderboardSummary,
  type TopPlayer,
} from "../lib/leaderboardApi";
import type { WinnerRecord } from "../types";
import { getAdaptivePollMs } from "../lib/network";
import { usePageVisible } from "./usePageVisible";

function mergeWinners(live: WinnerRecord[], fromApi: WinnerRecord[]): WinnerRecord[] {
  const byId = new Map<string, WinnerRecord>();
  for (const w of [...fromApi, ...live]) byId.set(w.id, w);
  return [...byId.values()].sort((a, b) => b.endedAt - a.endedAt);
}

const DEFAULT_PERIOD: LeaderboardPeriod = "last10";

export function useLeaderboard(
  liveWinners: WinnerRecord[],
  enabled = true,
  socket: Socket | null = null
) {
  const pageVisible = usePageVisible();
  const initial = getCachedLeaderboard({ limit: 50, period: DEFAULT_PERIOD });
  const [apiWinners, setApiWinners] = useState<WinnerRecord[]>(initial?.winners ?? []);
  const [topPlayers, setTopPlayers] = useState<TopPlayer[]>(initial?.topPlayers ?? []);
  const [summary, setSummary] = useState<LeaderboardSummary>(
    initial?.summary ?? {
      totalWins: 0,
      totalPrizes: 0,
      totalPoints: 0,
      uniqueWinners: 0,
      totalGames: 0,
    }
  );
  const [period, setPeriod] = useState<LeaderboardPeriod>(DEFAULT_PERIOD);
  const [loading, setLoading] = useState(!initial);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(initial ? Date.now() : null);
  const [activeRewards, setActiveRewards] = useState<LeaderboardRewardPreview | null>(
    initial?.activeRewards ?? null
  );
  const [rewardPreviews, setRewardPreviews] = useState<{
    daily: LeaderboardRewardPreview;
    weekly: LeaderboardRewardPreview;
  } | null>(initial?.rewardPreviews ?? null);

  const refresh = useCallback(async (silent = false) => {
    if (!enabled) return;
    if (!silent) setRefreshing(true);
    try {
      clearLeaderboardCache();
      const data = await fetchLeaderboard({ limit: 50, period });
      // Defense in depth: never show inactive / 0-point rows from a stale payload.
      const active = data.topPlayers.filter(
        (p) => (p.gamesPlayed ?? 0) > 0 && (p.totalPoints ?? 0) > 0
      );
      setApiWinners(data.winners);
      setTopPlayers(active);
      setSummary({
        ...data.summary,
        uniqueWinners: active.length,
        totalPoints: active.reduce((s, p) => s + (p.totalPoints ?? 0), 0),
        totalGames: active.reduce((s, p) => s + (p.gamesPlayed ?? 0), 0),
      });
      setActiveRewards(data.activeRewards ?? null);
      setRewardPreviews(data.rewardPreviews ?? null);
      setError(null);
      setLastUpdated(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load leaderboard");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [enabled, period]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!enabled || !pageVisible) return;
    const id = window.setInterval(() => void refresh(true), getAdaptivePollMs(45_000));
    return () => window.clearInterval(id);
  }, [enabled, pageVisible, refresh]);

  useEffect(() => {
    if (!enabled || !socket) return;
    const onUpdate = (payload?: { topPlayers?: TopPlayer[]; summary?: LeaderboardSummary }) => {
      // Apply server push immediately when present, then re-fetch for the active period.
      if (period === "last10" && payload?.topPlayers) {
        const active = payload.topPlayers.filter(
          (p) => (p.gamesPlayed ?? 0) > 0 && (p.totalPoints ?? 0) > 0
        );
        setTopPlayers(active);
        if (payload.summary) {
          setSummary({
            ...payload.summary,
            uniqueWinners: active.length,
            totalPoints: active.reduce((s, p) => s + (p.totalPoints ?? 0), 0),
            totalGames: active.reduce((s, p) => s + (p.gamesPlayed ?? 0), 0),
          });
        }
        setLastUpdated(Date.now());
      }
      void refresh(true);
    };
    socket.on("leaderboard:updated", onUpdate);
    return () => {
      socket.off("leaderboard:updated", onUpdate);
    };
  }, [enabled, socket, refresh, period]);

  const winners = useMemo(
    () => mergeWinners(liveWinners, apiWinners),
    [liveWinners, apiWinners]
  );

  return {
    winners,
    topPlayers,
    summary,
    period,
    setPeriod,
    loading,
    refreshing,
    error,
    lastUpdated,
    activeRewards,
    rewardPreviews,
    refresh: () => void refresh(false),
  };
}

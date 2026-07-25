import { useCallback, useEffect, useState } from "react";

export interface ProfileStats {
  gamesPlayed: number;
  wins: number;
  totalEarned: number;
}

function storageKey(playerId: string): string {
  return `bingo-champ-stats-${playerId}`;
}

function loadStats(playerId: string): ProfileStats {
  try {
    const raw = localStorage.getItem(storageKey(playerId));
    if (raw) return JSON.parse(raw) as ProfileStats;
  } catch {
    /* ignore */
  }
  return { gamesPlayed: 0, wins: 0, totalEarned: 0 };
}

export function useProfileStats(playerId: string) {
  const [stats, setStats] = useState<ProfileStats>(() => loadStats(playerId));

  useEffect(() => {
    setStats(loadStats(playerId));
  }, [playerId]);

  const persist = useCallback(
    (next: ProfileStats) => {
      setStats(next);
      localStorage.setItem(storageKey(playerId), JSON.stringify(next));
    },
    [playerId]
  );

  const recordRound = useCallback(
    (won: boolean, prize = 0) => {
      const current = loadStats(playerId);
      persist({
        gamesPlayed: current.gamesPlayed + 1,
        wins: current.wins + (won ? 1 : 0),
        totalEarned: current.totalEarned + (won ? prize : 0),
      });
    },
    [playerId, persist]
  );

  const level = Math.max(1, Math.floor(stats.gamesPlayed / 5) + 1);
  const winRate =
    stats.gamesPlayed === 0 ? 0 : Math.round((stats.wins / stats.gamesPlayed) * 100);

  return { stats, recordRound, level, winRate };
}

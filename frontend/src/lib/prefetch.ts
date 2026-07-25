import { fetchJackpotStatus } from "./jackpotApi";
import { fetchLeaderboard } from "./leaderboardApi";
import { fetchPlatformStatus } from "./platformApi";
import { fetchPublicRooms } from "./roomsApi";

/** Warm API caches as early as possible so tabs open with data ready. */
export function prefetchAppData(playerId?: string | null): void {
  void fetchPlatformStatus(true);
  void fetchPublicRooms();
  void fetchJackpotStatus(playerId ?? undefined);
  void fetchLeaderboard({ limit: 50, period: "last10" });
}

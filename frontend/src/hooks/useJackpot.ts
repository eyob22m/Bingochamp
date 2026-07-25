import { useCallback, useEffect, useState } from "react";
import { fetchJackpotStatus, getCachedJackpotStatus, type JackpotStatus } from "../lib/jackpotApi";
import { usePageVisible } from "./usePageVisible";

export function useJackpot(playerId: string | null, enabled = true) {
  const pageVisible = usePageVisible();
  const initial = getCachedJackpotStatus(playerId);
  const [status, setStatus] = useState<JackpotStatus | null>(initial);
  const [loading, setLoading] = useState(!initial);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    try {
      const data = await fetchJackpotStatus(playerId ?? undefined);
      setStatus(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load jackpot");
    } finally {
      setLoading(false);
    }
  }, [playerId, enabled]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
  }, [enabled, refresh]);

  useEffect(() => {
    if (!enabled || !pageVisible) return;
    const id = window.setInterval(() => void refresh(), 45_000);
    return () => window.clearInterval(id);
  }, [enabled, pageVisible, refresh]);

  return { status, loading, error, refresh };
}

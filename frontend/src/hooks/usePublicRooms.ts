import { useCallback, useEffect, useState } from "react";
import { fetchPublicRooms, getCachedPublicRooms, type PublicRoom } from "../lib/roomsApi";
import { usePageVisible } from "./usePageVisible";

export function usePublicRooms(pollMs = 20_000, enabled = true) {
  const pageVisible = usePageVisible();
  const initial = getCachedPublicRooms();
  const [rooms, setRooms] = useState<PublicRoom[]>(initial ?? []);
  const [loading, setLoading] = useState(!initial);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const list = await fetchPublicRooms();
      setRooms(list);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load rooms");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
  }, [enabled, refresh]);

  useEffect(() => {
    if (!enabled || !pageVisible) return;
    const id = window.setInterval(() => void refresh(), pollMs);
    return () => window.clearInterval(id);
  }, [enabled, pageVisible, refresh, pollMs]);

  return { rooms, loading, error, refresh };
}

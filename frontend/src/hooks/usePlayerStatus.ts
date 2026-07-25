import { useCallback, useEffect, useState } from "react";
import { getBackendUrl } from "../lib/backendUrl";

export interface PlayerStatus {
  registered: boolean;
  playerId: string;
  phone: string | null;
  balance: number;
}

export async function fetchPlayerStatus(initData: string): Promise<PlayerStatus> {
  const res = await fetch(
    `${getBackendUrl()}/api/player/status?initData=${encodeURIComponent(initData)}`
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Failed to load player status (${res.status})`);
  }
  return res.json() as Promise<PlayerStatus>;
}

export function usePlayerStatus(initData: string, enabled: boolean) {
  const [status, setStatus] = useState<PlayerStatus | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!enabled || !initData.trim()) {
      setStatus(null);
      return;
    }
    setLoading(true);
    try {
      const data = await fetchPlayerStatus(initData);
      setStatus(data);
    } catch {
      setStatus(null);
    } finally {
      setLoading(false);
    }
  }, [enabled, initData]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    registered: status?.registered ?? null,
    status,
    loading,
    refresh,
  };
}

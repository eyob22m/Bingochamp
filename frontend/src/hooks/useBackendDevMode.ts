import { useEffect, useState } from "react";
import { getBackendUrl } from "../lib/backendUrl";

/** Whether the connected backend allows browser play without Telegram. */
export function useBackendDevMode(): boolean | null {
  const [devMode, setDevMode] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch(`${getBackendUrl()}/health`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { devMode?: boolean } | null) => {
        if (!cancelled) setDevMode(Boolean(data?.devMode));
      })
      .catch(() => {
        if (!cancelled) setDevMode(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return devMode;
}

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { io } from "socket.io-client";
import {
  DEFAULT_HEADER_ADS,
  DEFAULT_MINI_APP_CONTENT,
  DEFAULT_FEATURE_FLAGS,
  fetchPlatformStatus,
  getCachedPlatformStatus,
  type PlatformStatus,
} from "./platformApi";
import { DEFAULT_PUBLIC_WIN_PATTERNS } from "./winPatterns";
import { DEFAULT_VOICE_CALLOUTS } from "./voiceCallouts";
import { getAdaptivePollMs, isOffline } from "./network";
import { getSocketUrl } from "./socket";
import { usePageVisible } from "../hooks/usePageVisible";

interface PlatformStatusContextValue {
  status: PlatformStatus;
  loading: boolean;
  error: string | null;
  refresh: (force?: boolean) => Promise<void>;
}

const FALLBACK_STATUS: PlatformStatus = {
  maintenanceMode: false,
  maintenanceMessage: "",
  platformName: "Bingo Champ",
  currency: "ETB",
  welcomeBonusEtb: 0,
  depositBonusEnabled: false,
  depositBonusPercent: 0,
  depositBonusMinAmount: 0,
  featureFlags: { ...DEFAULT_FEATURE_FLAGS },
  headerAds: DEFAULT_HEADER_ADS,
  winPatterns: DEFAULT_PUBLIC_WIN_PATTERNS,
  voiceCallouts: DEFAULT_VOICE_CALLOUTS,
  miniAppContent: DEFAULT_MINI_APP_CONTENT,
  rulesContexts: {},
  botUsername: null,
  miniAppShortName: null,
};

const PlatformStatusContext = createContext<PlatformStatusContextValue | null>(null);

const STATUS_POLL_MS = 20_000;

export function PlatformStatusProvider({ children }: { children: ReactNode }) {
  const pageVisible = usePageVisible();
  const warm = getCachedPlatformStatus();
  const [status, setStatus] = useState<PlatformStatus>(warm ?? FALLBACK_STATUS);
  const [loading, setLoading] = useState(!warm);
  const [error, setError] = useState<string | null>(null);
  const [rulesNotice, setRulesNotice] = useState<string | null>(null);
  const rulesNoticeTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null);
  const pollMs = getAdaptivePollMs(STATUS_POLL_MS);

  const refresh = useCallback(async (force = false) => {
    const cached = getCachedPlatformStatus();
    if (!force && isOffline() && cached) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const next = await fetchPlatformStatus(force);
      setStatus(next);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to load";
      setError(message);
      if (cached) setStatus(cached);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!pageVisible) return;
    const id = window.setInterval(() => void refresh(), pollMs);
    return () => window.clearInterval(id);
  }, [pageVisible, refresh, pollMs]);

  useEffect(() => {
    const socket = io(getSocketUrl(), {
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1_000,
      reconnectionDelayMax: 16_000,
    });
    const handleRulesUpdated = (payload?: { message?: string }) => {
      setRulesNotice(payload?.message || "📢 Rules have been updated.");
      void refresh(true);
      if (rulesNoticeTimerRef.current) window.clearTimeout(rulesNoticeTimerRef.current);
      rulesNoticeTimerRef.current = window.setTimeout(() => setRulesNotice(null), 6_000);
    };
    const handleDraining = () => {
      /* game socket handles UX; keep platform status polling warm */
      void refresh(true);
    };
    socket.on("platform:rules-updated", handleRulesUpdated);
    socket.on("server:draining", handleDraining);
    return () => {
      socket.off("platform:rules-updated", handleRulesUpdated);
      socket.off("server:draining", handleDraining);
      socket.disconnect();
      if (rulesNoticeTimerRef.current) window.clearTimeout(rulesNoticeTimerRef.current);
    };
  }, [refresh]);

  const value = useMemo(
    () => ({ status, loading, error, refresh }),
    [status, loading, error, refresh]
  );

  return (
    <PlatformStatusContext.Provider value={value}>
      {loading && !warm ? (
        <div className="pointer-events-none fixed inset-x-0 top-0 z-[90] flex justify-center p-2">
          <div className="h-1 w-32 animate-pulse rounded-full bg-brand/40" aria-hidden />
        </div>
      ) : null}
      {error ? (
        <div className="fixed inset-x-0 top-0 z-[100] flex items-center justify-center gap-2 bg-rose-600/95 px-3 py-2 text-xs font-semibold text-white shadow">
          <span className="truncate">{error}</span>
          <button
            type="button"
            className="shrink-0 rounded bg-white/20 px-2 py-0.5 hover:bg-white/30"
            onClick={() => void refresh(true)}
          >
            Retry
          </button>
        </div>
      ) : null}
      {rulesNotice ? (
        <div className="fixed inset-x-3 top-3 z-[110] mx-auto max-w-sm rounded-2xl border border-primary/30 bg-surface-elevated/95 px-4 py-3 text-center text-sm font-bold text-heading shadow-glow-sm backdrop-blur">
          {rulesNotice}
        </div>
      ) : null}
      {children}
    </PlatformStatusContext.Provider>
  );
}

export function usePlatformStatus(): PlatformStatusContextValue {
  const ctx = useContext(PlatformStatusContext);
  if (!ctx) {
    throw new Error("usePlatformStatus must be used within PlatformStatusProvider");
  }
  return ctx;
}

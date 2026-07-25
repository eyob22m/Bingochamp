import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import type {
  BroadcastSummary,
  CtrTrendPoint,
  MessagingDashboardMetrics,
  SuccessRatePoint,
  VolumePoint,
} from "../components/messaging/hub/types";

const VOLUME_DAYS = 14;
const LOG_FETCH_LIMIT = 800;

function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function dayLabel(key: string): string {
  const d = new Date(key + "T12:00:00");
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function buildVolumeSeries(
  entries: { sentAt: number; status: "sent" | "failed" }[],
  days: number
): VolumePoint[] {
  const now = Date.now();
  const start = now - days * 24 * 60 * 60 * 1000;
  const buckets = new Map<string, { sent: number; failed: number }>();

  for (let i = days - 1; i >= 0; i -= 1) {
    const key = dayKey(now - i * 24 * 60 * 60 * 1000);
    buckets.set(key, { sent: 0, failed: 0 });
  }

  for (const entry of entries) {
    if (entry.sentAt < start) continue;
    const key = dayKey(entry.sentAt);
    if (!buckets.has(key)) continue;
    const bucket = buckets.get(key)!;
    if (entry.status === "sent") bucket.sent += 1;
    else bucket.failed += 1;
  }

  return [...buckets.entries()].map(([key, v]) => ({
    key,
    label: dayLabel(key),
    sent: v.sent,
    failed: v.failed,
    total: v.sent + v.failed,
  }));
}

function buildSuccessRateSeries(volume: VolumePoint[]): SuccessRatePoint[] {
  return volume.map((row) => ({
    label: row.label,
    rate: row.total > 0 ? Math.round((row.sent / row.total) * 1000) / 10 : 100,
  }));
}

export function useMessagingDashboard() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<MessagingDashboardMetrics | null>(null);
  const [volume, setVolume] = useState<VolumePoint[]>([]);
  const [successRate, setSuccessRate] = useState<SuccessRatePoint[]>([]);
  const [ctrTrend, setCtrTrend] = useState<CtrTrendPoint[]>([]);
  const [topCampaigns, setTopCampaigns] = useState<BroadcastSummary[]>([]);
  const [upcoming, setUpcoming] = useState<BroadcastSummary[]>([]);
  const [audienceSize, setAudienceSize] = useState(0);
  const hasDataRef = useRef(false);

  const load = useCallback(async () => {
    setError(null);
    if (!hasDataRef.current) setLoading(true);
    try {
      const [analyticsRes, logRes, broadcastRes] = await Promise.all([
        api.messagingAnalytics(),
        api.messagingDeliveryLog({ limit: LOG_FETCH_LIMIT }),
        api.broadcasts(),
      ]);

      const entries = logRes.items as { sentAt: number; status: "sent" | "failed" }[];

      setMetrics({
        messagesSent: analyticsRes.messagesSent,
        delivered: analyticsRes.delivered,
        failed: analyticsRes.failed,
        deliveryRate: analyticsRes.deliveryRate,
        last24h: analyticsRes.last24h,
        openRate: analyticsRes.openRate,
        clickRate: analyticsRes.clickRate,
        gamesJoined: analyticsRes.gamesJoined,
        depositsAfterMessage: analyticsRes.depositsAfterMessage,
        revenueGenerated: analyticsRes.revenueGenerated,
      });

      setCtrTrend(analyticsRes.ctrTrend);

      const volumeSeries = buildVolumeSeries(entries, VOLUME_DAYS);
      setVolume(volumeSeries);
      setSuccessRate(buildSuccessRateSeries(volumeSeries));

      const campaigns = (broadcastRes.items ?? []) as BroadcastSummary[];
      setAudienceSize(broadcastRes.audienceSize ?? 0);

      const ranked = [...campaigns]
        .filter((c) => c.sentCount > 0)
        .sort((a, b) => b.sentCount - a.sentCount)
        .slice(0, 5);
      setTopCampaigns(ranked);

      const scheduled = [...campaigns]
        .filter((c) => c.status === "scheduled" && c.scheduledAt)
        .sort((a, b) => (a.scheduledAt ?? 0) - (b.scheduledAt ?? 0))
        .slice(0, 5);
      setUpcoming(scheduled);
      hasDataRef.current = true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load messaging dashboard");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return {
    loading,
    error,
    metrics,
    volume,
    successRate,
    ctrTrend,
    topCampaigns,
    upcoming,
    audienceSize,
    reload: load,
  };
}

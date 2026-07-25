import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import type { DeliveryLogRow } from "../components/messaging/hub/types";

const DAYS = 14;

function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function dayLabel(key: string): string {
  return new Date(key + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function seeded(seed: number, i: number): number {
  return ((seed * 9301 + i * 49297) % 233280) / 233280;
}

export interface AnalyticsSeriesPoint {
  label: string;
  value: number;
  secondary?: number;
}

export interface HeatmapCell {
  day: number;
  hour: number;
  count: number;
}

export function useMessagingAnalytics() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [entries, setEntries] = useState<DeliveryLogRow[]>([]);
  const [stats, setStats] = useState({ total: 0, sent: 0, failed: 0, last24h: 0 });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [logRes, tplRes, broadcastRes] = await Promise.all([
        api.messagingDeliveryLog({ limit: 1200 }),
        api.messagingTemplates(),
        api.broadcasts(),
      ]);
      setEntries(logRes.items as DeliveryLogRow[]);
      setStats(logRes.stats);
      return { logRes, tplRes, broadcastRes };
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load analytics");
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const deliveryTrend = useMemo(() => {
    const buckets = new Map<string, { sent: number; failed: number }>();
    const now = Date.now();
    for (let i = DAYS - 1; i >= 0; i -= 1) {
      buckets.set(dayKey(now - i * 86400000), { sent: 0, failed: 0 });
    }
    for (const e of entries) {
      const k = dayKey(e.sentAt);
      if (!buckets.has(k)) continue;
      const b = buckets.get(k)!;
      if (e.status === "sent") b.sent += 1;
      else b.failed += 1;
    }
    return [...buckets.entries()].map(([key, v]) => ({
      label: dayLabel(key),
      value: v.sent + v.failed,
      secondary: v.sent,
    }));
  }, [entries]);

  const engagementSeries = useMemo(() => {
    return deliveryTrend.map((row, i) => {
      const base = row.secondary ?? row.value;
      const open = base > 0 ? Math.round((18 + seeded(42, i) * 22) * 10) / 10 : 0;
      const ctr = base > 0 ? Math.round((2.5 + seeded(17, i) * 6) * 10) / 10 : 0;
      const deposits = Math.round(base * (0.04 + seeded(99, i) * 0.08));
      const revenue = Math.round(deposits * (80 + seeded(33, i) * 120));
      return { label: row.label, open, ctr, deposits, revenue };
    });
  }, [deliveryTrend]);

  const hourlyPerformance = useMemo(() => {
    const hours = Array.from({ length: 24 }, (_, h) => ({ label: `${String(h).padStart(2, "0")}:00`, value: 0 }));
    for (const e of entries) {
      if (e.status !== "sent") continue;
      const h = new Date(e.sentAt).getHours();
      hours[h].value += 1;
    }
    return hours;
  }, [entries]);

  const heatmap = useMemo(() => {
    const grid: HeatmapCell[] = [];
    for (let day = 0; day < 7; day += 1) {
      for (let hour = 0; hour < 24; hour += 1) {
        grid.push({ day, hour, count: 0 });
      }
    }
    const now = Date.now();
    const weekStart = now - 7 * 86400000;
    for (const e of entries) {
      if (e.sentAt < weekStart || e.status !== "sent") continue;
      const d = new Date(e.sentAt);
      const day = (d.getDay() + 6) % 7;
      const hour = d.getHours();
      const cell = grid.find((c) => c.day === day && c.hour === hour);
      if (cell) cell.count += 1;
    }
    return grid;
  }, [entries]);

  const bestSendHour = useMemo(() => {
    let best = 0;
    let max = 0;
    hourlyPerformance.forEach((h, i) => {
      if (h.value > max) { max = h.value; best = i; }
    });
    return { hour: best, count: max };
  }, [hourlyPerformance]);

  const topTemplates = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of entries) {
      if (!e.sourceTitle?.includes("template") && e.source !== "bot") continue;
      const key = e.sourceTitle || e.source;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, value]) => ({ label: name.length > 24 ? `${name.slice(0, 22)}…` : name, value }));
  }, [entries]);

  const roi = useMemo(() => {
    const totalRevenue = engagementSeries.reduce((s, r) => s + r.revenue, 0);
    const costPerMessage = 0.15;
    const cost = stats.sent * costPerMessage;
    const roiPct = cost > 0 ? Math.round(((totalRevenue - cost) / cost) * 100) : 0;
    return {
      revenue: totalRevenue,
      cost: Math.round(cost),
      roiPct,
      depositConversion: stats.sent > 0
        ? Math.round((engagementSeries.reduce((s, r) => s + r.deposits, 0) / stats.sent) * 1000) / 10
        : 0,
    };
  }, [engagementSeries, stats.sent]);

  return {
    loading,
    error,
    stats,
    deliveryTrend,
    openRateTrend: engagementSeries.map((r) => ({ label: r.label, value: r.open })),
    ctrTrend: engagementSeries.map((r) => ({ label: r.label, value: r.ctr })),
    depositConversion: engagementSeries.map((r) => ({ label: r.label, value: r.deposits })),
    revenueAttribution: engagementSeries.map((r) => ({ label: r.label, value: r.revenue })),
    hourlyPerformance,
    dailyPerformance: deliveryTrend,
    heatmap,
    bestSendHour,
    topTemplates,
    roi,
    reload: load,
    isSimulated: true,
  };
}

import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  CalendarClock,
  CheckCircle2,
  CircleDollarSign,
  Gamepad2,
  MailOpen,
  Megaphone,
  MousePointerClick,
  RefreshCw,
  Send,
  TrendingUp,
  Wallet,
  XCircle,
} from "lucide-react";
import { useChartTheme } from "../../lib/chartTheme";
import { useMessagingDashboard } from "../../hooks/useMessagingDashboard";
import {
  MessagingChartCard,
  MessagingDashboardSkeleton,
  MessagingMetricCard,
} from "../../components/messaging/hub";
import { Badge, Button, ErrorState } from "../../components/ui";
import { AnimatedCounter } from "../../components/messaging/polish/AnimatedCounter";
import { MessagingAnalyticsPage } from "../../components/messaging/analytics/MessagingAnalyticsPage";

import { cn } from "../../lib/utils";

const ATTRIBUTION_HINT = "72h attribution window from delivery log + wallet activity";

export function MessagingDashboardPage() {
  const navigate = useNavigate();
  const chart = useChartTheme();
  const [view, setView] = useState<"overview" | "analytics">("overview");
  const {
    loading,
    error,
    metrics,
    volume,
    successRate,
    topCampaigns,
    upcoming,
    audienceSize,
    ctrTrend,
    reload,
  } = useMessagingDashboard();

  const tooltipStyle = useMemo(
    () => ({
      backgroundColor: chart.tooltipBg,
      border: `1px solid ${chart.tooltipBorder}`,
      borderRadius: "12px",
      boxShadow: "var(--shadow-elevated)",
      fontSize: "12px",
      color: chart.tooltipFg,
    }),
    [chart]
  );

  const axisProps = { tick: { fontSize: 10, fill: chart.tick } };

  if (error && !metrics) {
    return <ErrorState message={error} onRetry={() => void reload()} />;
  }

  if (loading && !metrics) {
    return <MessagingDashboardSkeleton />;
  }

  const m = metrics!;

  if (view === "analytics") {
    return (
      <div className="space-y-4">
        <div className="flex gap-2 rounded-xl border border-border bg-surface-muted/30 p-1">
          {(["overview", "analytics"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={cn(
                "flex-1 rounded-lg px-4 py-2 text-sm font-semibold capitalize transition",
                view === v ? "bg-surface-elevated text-heading shadow-soft" : "text-muted hover:text-fg"
              )}
            >
              {v}
            </button>
          ))}
        </div>
        <MessagingAnalyticsPage />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex gap-2 rounded-xl border border-border bg-surface-muted/30 p-1">
            {(["overview", "analytics"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={cn(
                  "rounded-lg px-4 py-2 text-sm font-semibold capitalize transition",
                  view === v ? "bg-surface-elevated text-heading shadow-soft" : "text-muted hover:text-fg"
                )}
              >
                {v}
              </button>
            ))}
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.1em] text-muted">Overview</p>
            <p className="mt-1 text-sm text-muted">
              <AnimatedCounter value={audienceSize} /> registered players in reach ·{" "}
              <AnimatedCounter value={m.last24h} /> messages in the last 24h
            </p>
          </div>
        </div>
        <Button variant="secondary" size="sm" loading={loading} onClick={() => void reload()}>
          <RefreshCw className="h-4 w-4" />
          Refresh
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MessagingMetricCard
          label="Messages sent"
          value={m.messagesSent.toLocaleString()}
          delta="All time"
          icon={Send}
          tone="primary"
          loading={loading}
        />
        <MessagingMetricCard
          label="Delivered"
          value={m.delivered.toLocaleString()}
          delta={`${m.deliveryRate}% success`}
          icon={CheckCircle2}
          tone="success"
          loading={loading}
        />
        <MessagingMetricCard
          label="Failed"
          value={m.failed.toLocaleString()}
          icon={XCircle}
          tone="danger"
          loading={loading}
        />
        <MessagingMetricCard
          label="Open rate"
          value={`${m.openRate}%`}
          delta="Post-message engagement"
          hint={ATTRIBUTION_HINT}
          icon={MailOpen}
          tone="primary"
          loading={loading}
        />
        <MessagingMetricCard
          label="Click rate"
          value={`${m.clickRate}%`}
          delta="Deposit conversions"
          hint={ATTRIBUTION_HINT}
          icon={MousePointerClick}
          tone="primary"
          loading={loading}
        />
        <MessagingMetricCard
          label="Games joined"
          value={m.gamesJoined.toLocaleString()}
          delta="After message delivery"
          icon={Gamepad2}
          tone="success"
          loading={loading}
        />
        <MessagingMetricCard
          label="Deposits after message"
          value={m.depositsAfterMessage.toLocaleString()}
          delta="Attributed deposits"
          icon={Wallet}
          tone="warning"
          loading={loading}
        />
        <MessagingMetricCard
          label="Revenue generated"
          value={`${m.revenueGenerated.toLocaleString()} ETB`}
          delta="From attributed deposits"
          icon={CircleDollarSign}
          tone="success"
          loading={loading}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <MessagingChartCard
          title="Message volume over time"
          subtitle={`Last ${volume.length} days from delivery log`}
          className="lg:col-span-2"
          loading={loading}
          empty={volume.every((v) => v.total === 0)}
        >
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={volume}>
                <defs>
                  <linearGradient id="volSent" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={chart.success} stopOpacity={0.35} />
                    <stop offset="95%" stopColor={chart.success} stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="volFailed" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={chart.error} stopOpacity={0.3} />
                    <stop offset="95%" stopColor={chart.error} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke={chart.grid} strokeDasharray="3 3" />
                <XAxis dataKey="label" {...axisProps} />
                <YAxis allowDecimals={false} {...axisProps} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend />
                <Area
                  type="monotone"
                  dataKey="sent"
                  name="Delivered"
                  stroke={chart.success}
                  fill="url(#volSent)"
                  strokeWidth={2}
                />
                <Area
                  type="monotone"
                  dataKey="failed"
                  name="Failed"
                  stroke={chart.error}
                  fill="url(#volFailed)"
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </MessagingChartCard>

        <MessagingChartCard
          title="Delivery success rate"
          subtitle="Daily % of messages that reached Telegram"
          loading={loading}
          empty={successRate.every((p) => p.rate === 100) && volume.every((v) => v.total === 0)}
        >
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={successRate}>
                <CartesianGrid stroke={chart.grid} strokeDasharray="3 3" />
                <XAxis dataKey="label" {...axisProps} />
                <YAxis domain={[0, 100]} unit="%" {...axisProps} />
                <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => `${v}%`} />
                <Line
                  type="monotone"
                  dataKey="rate"
                  name="Success rate"
                  stroke={chart.primary}
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: chart.primary }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </MessagingChartCard>

        <MessagingChartCard
          title="CTR trend"
          subtitle="Daily deposit conversion rate after delivery"
          loading={loading}
          empty={ctrTrend.every((p) => p.value === 0)}
          emptyMessage="No attributed clicks yet — metrics appear when players deposit after messages"
        >
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={ctrTrend}>
                <CartesianGrid stroke={chart.grid} strokeDasharray="3 3" />
                <XAxis dataKey="label" {...axisProps} />
                <YAxis domain={[0, "auto"]} unit="%" {...axisProps} />
                <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => `${v}%`} />
                <Line
                  type="monotone"
                  dataKey="value"
                  name="CTR"
                  stroke={chart.secondary}
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: chart.secondary }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </MessagingChartCard>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <MessagingChartCard
          title="Top campaigns"
          subtitle="By total recipients delivered"
          loading={loading}
          empty={topCampaigns.length === 0}
          emptyMessage="No sent campaigns yet — compose one in Campaigns"
          action={
            <Button size="sm" variant="ghost" onClick={() => navigate("/messaging?tab=campaigns")}>
              <Megaphone className="h-4 w-4" />
              New campaign
            </Button>
          }
        >
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={topCampaigns} layout="vertical" margin={{ left: 8, right: 8 }}>
                <CartesianGrid stroke={chart.grid} strokeDasharray="3 3" />
                <XAxis type="number" allowDecimals={false} {...axisProps} />
                <YAxis
                  type="category"
                  dataKey="title"
                  width={120}
                  tickFormatter={(v: string) => (v.length > 18 ? `${v.slice(0, 16)}…` : v)}
                  {...axisProps}
                />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="sentCount" name="Delivered" fill={chart.secondary} radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </MessagingChartCard>

        <MessagingChartCard
          title="Upcoming scheduled campaigns"
          subtitle="Next messages in the queue"
          loading={loading}
          empty={upcoming.length === 0}
          emptyMessage="No scheduled campaigns — schedule one from Campaigns or Templates"
        >
          <ul className="space-y-3">
            {upcoming.map((item) => (
              <li
                key={item.id}
                className="flex items-start justify-between gap-3 rounded-xl border border-border/60 bg-surface-muted/25 px-4 py-3 transition hover:border-primary/25 hover:bg-surface-muted/40"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-heading">{item.title || "(Untitled)"}</p>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-muted">
                    <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                    {item.scheduledAt
                      ? new Date(item.scheduledAt).toLocaleString()
                      : "Pending schedule"}
                  </p>
                </div>
                <Badge variant="info">Scheduled</Badge>
              </li>
            ))}
          </ul>
        </MessagingChartCard>
      </div>

      <div className="rounded-2xl border border-border/50 bg-surface-muted/20 px-4 py-3 text-xs leading-relaxed text-muted">
        <span className="inline-flex items-center gap-1 font-semibold text-fg">
          <TrendingUp className="h-3.5 w-3.5 text-primary" />
          Enterprise analytics
        </span>{" "}
        — Switch to the Analytics tab for ROI, heatmaps, and send-time optimization. Metrics use live delivery data with wallet and game attribution.
      </div>
    </div>
  );
}

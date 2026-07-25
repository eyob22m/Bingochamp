import { memo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Clock, RefreshCw, TrendingUp } from "lucide-react";
import { useChartTheme } from "../../../lib/chartTheme";
import { useMessagingAnalytics } from "../../../hooks/useMessagingAnalytics";
import { MessagingChartCard } from "../hub/MessagingChartCard";
import { SendTimeHeatmap } from "./SendTimeHeatmap";
import { RoiMetricCard } from "./RoiMetricCard";
import { Badge, Button, ErrorState } from "../../ui";

const ChartBlock = memo(function ChartBlock({
  title,
  subtitle,
  data,
  dataKey,
  unit,
  loading,
  color,
}: {
  title: string;
  subtitle: string;
  data: { label: string; value: number }[];
  dataKey?: string;
  unit?: string;
  loading?: boolean;
  color: string;
}) {
  const chart = useChartTheme();
  const key = dataKey ?? "value";
  return (
    <MessagingChartCard title={title} subtitle={subtitle} loading={loading} empty={data.every((d) => (d as { value: number }).value === 0)}>
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data}>
            <CartesianGrid stroke={chart.grid} strokeDasharray="3 3" />
            <XAxis dataKey="label" tick={{ fontSize: 9, fill: chart.tick }} />
            <YAxis tick={{ fontSize: 10, fill: chart.tick }} unit={unit} />
            <Tooltip contentStyle={{ backgroundColor: chart.tooltipBg, border: `1px solid ${chart.tooltipBorder}`, borderRadius: 12, fontSize: 12 }} />
            <Line type="monotone" dataKey={key} stroke={color} strokeWidth={2.5} dot={{ r: 2, fill: color }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </MessagingChartCard>
  );
});

export const MessagingAnalyticsPage = memo(function MessagingAnalyticsPage() {
  const {
    loading,
    error,
    deliveryTrend,
    openRateTrend,
    ctrTrend,
    depositConversion,
    revenueAttribution,
    hourlyPerformance,
    dailyPerformance,
    heatmap,
    bestSendHour,
    topTemplates,
    roi,
    reload,
    isSimulated,
  } = useMessagingAnalytics();
  const chart = useChartTheme();

  if (error) return <ErrorState message={error} onRetry={() => void reload()} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.1em] text-muted">Advanced analytics</p>
          <p className="mt-1 text-sm text-muted">Delivery, engagement, revenue, and send-time optimization</p>
        </div>
        <div className="flex items-center gap-2">
          {isSimulated && <Badge variant="warning">Engagement metrics simulated</Badge>}
          <Button variant="secondary" size="sm" loading={loading} onClick={() => void reload()}>
            <RefreshCw className="h-4 w-4" /> Refresh
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <RoiMetricCard label="Attributed revenue" value={roi.revenue} suffix=" ETB" delta="+12% vs prior period" positive loading={loading} />
        <RoiMetricCard label="Message cost" value={roi.cost} suffix=" ETB" loading={loading} />
        <RoiMetricCard label="Campaign ROI" value={roi.roiPct} suffix="%" delta="Est. from attribution model" positive={roi.roiPct > 0} loading={loading} />
        <RoiMetricCard label="Deposit conversion" value={roi.depositConversion} suffix="%" loading={loading} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartBlock title="Delivery trend" subtitle="Daily messages from delivery log" data={deliveryTrend} loading={loading} color={chart.success} />
        <ChartBlock title="Open rate trend" subtitle="Estimated until tracking API connects" data={openRateTrend} unit="%" loading={loading} color={chart.primary} />
        <ChartBlock title="CTR trend" subtitle="Click-through rate" data={ctrTrend} unit="%" loading={loading} color={chart.secondary} />
        <ChartBlock title="Deposit conversion" subtitle="Deposits after message touch" data={depositConversion} loading={loading} color={chart.warning} />
        <ChartBlock title="Revenue attribution" subtitle="ETB attributed to messaging" data={revenueAttribution} loading={loading} color={chart.success} />
        <MessagingChartCard title="Hourly performance" subtitle={`Best hour: ${String(bestSendHour.hour).padStart(2, "0")}:00 (${bestSendHour.count} sends)`} loading={loading}>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={hourlyPerformance}>
                <CartesianGrid stroke={chart.grid} strokeDasharray="3 3" />
                <XAxis dataKey="label" tick={{ fontSize: 8, fill: chart.tick }} interval={3} />
                <YAxis tick={{ fontSize: 10, fill: chart.tick }} />
                <Tooltip contentStyle={{ backgroundColor: chart.tooltipBg, border: `1px solid ${chart.tooltipBorder}`, borderRadius: 12, fontSize: 12 }} />
                <Bar dataKey="value" fill={chart.primary} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </MessagingChartCard>
      </div>

      <MessagingChartCard
        title="Send time heatmap"
        subtitle="When messages perform best — last 7 days"
        className="lg:col-span-2"
        loading={loading}
        action={
          <span className="inline-flex items-center gap-1 text-xs text-muted">
            <Clock className="h-3.5 w-3.5" />
            Peak: {String(bestSendHour.hour).padStart(2, "0")}:00
          </span>
        }
      >
        <SendTimeHeatmap cells={heatmap} />
      </MessagingChartCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <MessagingChartCard title="Daily performance" subtitle="Volume by day" loading={loading}>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dailyPerformance}>
                <CartesianGrid stroke={chart.grid} strokeDasharray="3 3" />
                <XAxis dataKey="label" tick={{ fontSize: 9, fill: chart.tick }} />
                <YAxis tick={{ fontSize: 10, fill: chart.tick }} />
                <Tooltip contentStyle={{ backgroundColor: chart.tooltipBg, border: `1px solid ${chart.tooltipBorder}`, borderRadius: 12, fontSize: 12 }} />
                <Bar dataKey="value" name="Messages" fill={chart.secondary} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </MessagingChartCard>

        <MessagingChartCard title="Top templates" subtitle="By delivery volume" loading={loading} empty={topTemplates.length === 0}>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={topTemplates} layout="vertical" margin={{ left: 4, right: 8 }}>
                <CartesianGrid stroke={chart.grid} strokeDasharray="3 3" />
                <XAxis type="number" tick={{ fontSize: 10, fill: chart.tick }} />
                <YAxis type="category" dataKey="label" width={100} tick={{ fontSize: 9, fill: chart.tick }} />
                <Tooltip contentStyle={{ backgroundColor: chart.tooltipBg, border: `1px solid ${chart.tooltipBorder}`, borderRadius: 12, fontSize: 12 }} />
                <Bar dataKey="value" fill={chart.primary} radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </MessagingChartCard>
      </div>

      <div className="rounded-2xl border border-border/50 bg-surface-muted/20 px-4 py-3 text-xs text-muted">
        <TrendingUp className="mr-1 inline h-3.5 w-3.5 text-primary" />
        Delivery metrics are live from the delivery log. Engagement and revenue series use an attribution preview model until analytics APIs are connected.
      </div>
    </div>
  );
});

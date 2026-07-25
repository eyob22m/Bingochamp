import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  BarChart3,
  BookOpen,
  ChevronDown,
  ClipboardList,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  Radio,
  TrendingUp,
} from "lucide-react";
import { api } from "../lib/api";
import { formatEtb, formatRelative } from "../lib/utils";
import { useToast } from "../lib/toast";
import { useChartTheme } from "../lib/chartTheme";
import { RequirePermission, usePermissions } from "../lib/permissions";
import { FinanceWalletPanel, type WalletOpsTab } from "./FinanceWalletPanel";
import {
  Badge,
  Button,
  Card,
  ErrorState,
  LoadingPage,
  PageHeader,
  Select,
  SectionTitle,
  StatCard,
  TableWrap,
} from "../components/ui";

type PeriodGranularity = "day" | "week" | "month";

interface TimeSeriesPoint {
  key: string;
  label: string;
  rake: number;
  grossRake: number;
  netRevenue: number;
  deposits: number;
  withdrawals: number;
  prizePayouts: number;
  activePlayers: number;
}

interface RoomRevenue {
  roomId: string;
  roomName: string;
  rake: number;
  stakes: number;
  rounds: number;
}

interface FinancialDashboard {
  period: { from: number; to: number; days: number; granularity: PeriodGranularity };
  rakeRevenue: number;
  grossRakeRevenue: number;
  netRevenue: number;
  totalPrizePool: number;
  jackpotPoolEtb?: number;
  totalRakeCollected: number;
  totalPrizePayouts: number;
  totalDeposits: number;
  totalWithdrawals: number;
  playerWalletLiability: number;
  pendingDeposits: number;
  pendingWithdrawals: number;
  bonusesAndPromotions: number;
  refunds: number;
  operatingCosts: number;
  profitMargin: number;
  revenueByRoom: RoomRevenue[];
  revenueOverTime: TimeSeriesPoint[];
  activePlayers: number;
  onlinePlayers: number;
  gamesRunning: number;
  gamesCompleted: number;
  largestPrizePaid: number;
  largestPrizePaidAt: number | null;
}

type DrillDown =
  | { type: "room"; room: RoomRevenue }
  | { type: "period"; point: TimeSeriesPoint }
  | null;

const DATE_OPTIONS = [
  { value: 7, label: "Last 7 days" },
  { value: 30, label: "Last 30 days" },
  { value: 90, label: "Last 90 days" },
];

type FinanceTab = "dashboard" | WalletOpsTab;

const WALLET_TABS: { id: WalletOpsTab; label: string; icon: typeof ArrowDownToLine }[] = [
  { id: "deposits", label: "Deposits", icon: ArrowDownToLine },
  { id: "payouts", label: "Payouts", icon: ArrowUpFromLine },
  { id: "ledger", label: "Ledger", icon: BookOpen },
  { id: "audit", label: "Audit log", icon: ClipboardList },
];

const POLL_MS = 12000;

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

type KpiTone = "default" | "success" | "warning" | "danger";

interface KpiItem {
  label: string;
  value: string;
  delta?: string;
  tone?: KpiTone;
  onClick?: () => void;
}

function FinanceTabBar({
  activeTab,
  setTab,
  canAnalytics,
  canWallet,
  pendingDeposits = 0,
  pendingWithdrawals = 0,
}: {
  activeTab: FinanceTab;
  setTab: (tab: FinanceTab) => void;
  canAnalytics: boolean;
  canWallet: boolean;
  pendingDeposits?: number;
  pendingWithdrawals?: number;
}) {
  const tabClass = (active: boolean) =>
    `inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition sm:flex-none sm:px-4 ${
      active
        ? "bg-surface-elevated text-heading shadow-sm ring-1 ring-border"
        : "text-muted hover:bg-surface-muted/80 hover:text-fg"
    }`;

  return (
    <nav
      className="flex flex-wrap gap-1 rounded-xl bg-surface-muted/50 p-1 sm:flex-nowrap"
      aria-label="Finance sections"
    >
      {canAnalytics && (
        <button type="button" onClick={() => setTab("dashboard")} className={tabClass(activeTab === "dashboard")}>
          <BarChart3 className="h-4 w-4 shrink-0" />
          Dashboard
        </button>
      )}
      {canWallet &&
        WALLET_TABS.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" onClick={() => setTab(id)} className={tabClass(activeTab === id)}>
            <Icon className="h-4 w-4 shrink-0" />
            <span>{label}</span>
            {id === "deposits" && pendingDeposits > 0 && (
              <span className="ml-0.5 rounded-full bg-warning/20 px-1.5 py-0.5 text-[10px] font-bold text-warning">
                {pendingDeposits > 0 ? "!" : ""}
              </span>
            )}
            {id === "payouts" && pendingWithdrawals > 0 && (
              <span className="ml-0.5 rounded-full bg-error/20 px-1.5 py-0.5 text-[10px] font-bold text-error">
                !
              </span>
            )}
          </button>
        ))}
    </nav>
  );
}

function FinanceExportMenu({
  exporting,
  onCsv,
  onExcel,
  onJson,
  onPrint,
}: {
  exporting: boolean;
  onCsv: () => void;
  onExcel: () => void;
  onJson: () => void;
  onPrint: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div className="relative print:hidden" ref={ref}>
      <Button
        size="sm"
        variant="secondary"
        disabled={exporting}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <Download className="h-3.5 w-3.5" />
        Export
        <ChevronDown className={`h-3.5 w-3.5 transition ${open ? "rotate-180" : ""}`} />
      </Button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-20 mt-1.5 min-w-[10.5rem] overflow-hidden rounded-xl border border-border bg-surface-elevated py-1 shadow-elevated"
        >
          <button type="button" role="menuitem" className="flex w-full items-center gap-2 px-3 py-2 text-sm hover:bg-surface-muted" onClick={() => { setOpen(false); onCsv(); }}>
            <Download className="h-3.5 w-3.5 text-muted" />
            CSV
          </button>
          <button type="button" role="menuitem" className="flex w-full items-center gap-2 px-3 py-2 text-sm hover:bg-surface-muted" onClick={() => { setOpen(false); onExcel(); }}>
            <FileSpreadsheet className="h-3.5 w-3.5 text-muted" />
            Excel (CSV)
          </button>
          <button type="button" role="menuitem" className="flex w-full items-center gap-2 px-3 py-2 text-sm hover:bg-surface-muted" onClick={() => { setOpen(false); onJson(); }}>
            <FileText className="h-3.5 w-3.5 text-muted" />
            JSON
          </button>
          <button type="button" role="menuitem" className="flex w-full items-center gap-2 px-3 py-2 text-sm hover:bg-surface-muted" onClick={() => { setOpen(false); onPrint(); }}>
            <Printer className="h-3.5 w-3.5 text-muted" />
            Print / PDF
          </button>
        </div>
      )}
    </div>
  );
}

function FinanceToolbar({
  activeTab,
  setTab,
  canAnalytics,
  canWallet,
  pendingDeposits,
  pendingWithdrawals,
  showFilters,
  days,
  setDays,
  period,
  setPeriod,
  lastUpdated,
  exporting,
  onExportCsv,
  onExportExcel,
  onExportJson,
}: {
  activeTab: FinanceTab;
  setTab: (tab: FinanceTab) => void;
  canAnalytics: boolean;
  canWallet: boolean;
  pendingDeposits?: number;
  pendingWithdrawals?: number;
  showFilters?: boolean;
  days?: number;
  setDays?: (days: number) => void;
  period?: PeriodGranularity;
  setPeriod?: (period: PeriodGranularity) => void;
  lastUpdated?: number | null;
  exporting?: boolean;
  onExportCsv?: () => void;
  onExportExcel?: () => void;
  onExportJson?: () => void;
}) {
  return (
    <div className="admin-card mb-6 space-y-3 p-3 sm:p-4">
      <FinanceTabBar
        activeTab={activeTab}
        setTab={setTab}
        canAnalytics={canAnalytics}
        canWallet={canWallet}
        pendingDeposits={pendingDeposits}
        pendingWithdrawals={pendingWithdrawals}
      />
      {showFilters && days !== undefined && setDays && period && setPeriod && (
        <div className="flex flex-col gap-3 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="admin-pill admin-pill-active gap-1.5 text-xs">
              <Radio className="h-3 w-3 animate-pulse" />
              Live
            </span>
            <Select value={days} onChange={(e) => setDays(Number(e.target.value))} className="!w-auto min-w-[8.5rem]">
              {DATE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
            <Select
              value={period}
              onChange={(e) => setPeriod(e.target.value as PeriodGranularity)}
              className="!w-auto min-w-[7.5rem]"
            >
              <option value="day">By day</option>
              <option value="week">By week</option>
              <option value="month">By month</option>
            </Select>
            {lastUpdated && (
              <span className="text-xs text-muted">Updated {formatRelative(lastUpdated)}</span>
            )}
          </div>
          {onExportCsv && onExportExcel && onExportJson && (
            <FinanceExportMenu
              exporting={Boolean(exporting)}
              onCsv={onExportCsv}
              onExcel={onExportExcel}
              onJson={onExportJson}
              onPrint={() => window.print()}
            />
          )}
        </div>
      )}
    </div>
  );
}

function FinancePendingBanner({
  pendingDeposits,
  pendingWithdrawals,
  onDeposits,
  onPayouts,
}: {
  pendingDeposits: number;
  pendingWithdrawals: number;
  onDeposits: () => void;
  onPayouts: () => void;
}) {
  if (pendingDeposits <= 0 && pendingWithdrawals <= 0) return null;

  return (
    <div className="mb-6 flex flex-col gap-3 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm font-medium text-fg">
        {pendingDeposits > 0 && pendingWithdrawals > 0
          ? "Deposits and payouts need review"
          : pendingDeposits > 0
            ? "Pending deposits need review"
            : "Pending payouts need review"}
      </p>
      <div className="flex flex-wrap gap-2">
        {pendingDeposits > 0 && (
          <Button size="sm" variant="secondary" onClick={onDeposits}>
            Deposits · {formatEtb(pendingDeposits)}
          </Button>
        )}
        {pendingWithdrawals > 0 && (
          <Button size="sm" variant="secondary" onClick={onPayouts}>
            Payouts · {formatEtb(pendingWithdrawals)}
          </Button>
        )}
      </div>
    </div>
  );
}

function KpiSection({ title, items }: { title: string; items: KpiItem[] }) {
  return (
    <section className="mb-6">
      <SectionTitle>{title}</SectionTitle>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((kpi) => (
          <StatCard
            key={kpi.label}
            label={kpi.label}
            value={kpi.value}
            delta={kpi.delta}
            tone={kpi.tone}
            onClick={kpi.onClick}
          />
        ))}
      </div>
    </section>
  );
}

export function AnalyticsPage() {
  const { push } = useToast();
  const navigate = useNavigate();
  const { can } = usePermissions();
  const canAnalytics = can("analytics.read");
  const canWallet = can("wallet.read");
  const [searchParams, setSearchParams] = useSearchParams();

  const defaultTab: FinanceTab = canAnalytics ? "dashboard" : "deposits";
  const tabParam = searchParams.get("tab");
  const walletTabIds = WALLET_TABS.map((t) => t.id);
  const activeTab: FinanceTab =
    (tabParam === "dashboard" || tabParam === "finance") && canAnalytics
      ? "dashboard"
      : tabParam && walletTabIds.includes(tabParam as WalletOpsTab) && canWallet
        ? (tabParam as WalletOpsTab)
        : defaultTab;

  const setTab = (next: FinanceTab) => {
    if (next === "dashboard") setSearchParams({});
    else setSearchParams({ tab: next });
  };

  const [days, setDays] = useState(30);
  const [period, setPeriod] = useState<PeriodGranularity>("day");
  const [data, setData] = useState<FinancialDashboard | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [drillDown, setDrillDown] = useState<DrillDown>(null);
  const [exporting, setExporting] = useState(false);
  const chart = useChartTheme();

  const load = useCallback(() => {
    if (!canAnalytics) return;
    void api
      .financeDashboard({ days, period })
      .then((d) => {
        setData(d as unknown as FinancialDashboard);
        setLoadError(null);
        setLastUpdated(Date.now());
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : "Failed to load"));
  }, [days, period, canAnalytics]);

  useEffect(() => {
    if (!canAnalytics) return;
    load();
    const id = setInterval(load, POLL_MS);
    return () => clearInterval(id);
  }, [load, canAnalytics]);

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

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const blob = (await api.financeExport({ days, period, format: "csv" })) as Blob;
      downloadBlob(blob, `financial-dashboard-${days}d.csv`);
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Export failed");
    } finally {
      setExporting(false);
    }
  };

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const blob = (await api.financeExport({ days, period, format: "csv" })) as Blob;
      downloadBlob(blob, `financial-dashboard-${days}d.csv`);
      push("success", "Downloaded Excel-compatible CSV");
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Export failed");
    } finally {
      setExporting(false);
    }
  };

  const handleExportJson = async () => {
    setExporting(true);
    try {
      const json = await api.financeExport({ days, period, format: "json" });
      const blob = new Blob([JSON.stringify(json, null, 2)], { type: "application/json" });
      downloadBlob(blob, `financial-dashboard-${days}d.json`);
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Export failed");
    } finally {
      setExporting(false);
    }
  };

  if (!canAnalytics && !canWallet) {
    return (
      <div className="admin-card py-16 text-center">
        <p className="text-lg font-semibold text-fg">Access denied</p>
        <p className="mt-1 text-sm text-muted">You do not have permission to view finance.</p>
      </div>
    );
  }

  if (activeTab !== "dashboard") {
    return (
      <RequirePermission permission="wallet.read">
        <PageHeader
          title="Finance"
          description="Revenue analytics, wallet operations, and audit trail"
        />
        <FinanceToolbar
          activeTab={activeTab}
          setTab={setTab}
          canAnalytics={canAnalytics}
          canWallet={canWallet}
        />
        <FinanceWalletPanel tab={activeTab} />
      </RequirePermission>
    );
  }

  if (loadError && !data) return <ErrorState message={loadError} onRetry={load} />;
  if (!data) return <LoadingPage />;

  const revenueKpis: KpiItem[] = [
    { label: "Gross rake", value: formatEtb(data.grossRakeRevenue) },
    { label: "Net revenue", value: formatEtb(data.netRevenue), tone: "success" },
    { label: "Profit margin", value: `${data.profitMargin}%`, tone: "success" },
    { label: "Prize payouts", value: formatEtb(data.totalPrizePayouts) },
    { label: "Jackpot pool", value: formatEtb(data.jackpotPoolEtb ?? 0), tone: "warning" },
    { label: "Bonuses & promos", value: formatEtb(data.bonusesAndPromotions) },
  ];

  const walletKpis: KpiItem[] = [
    {
      label: "Total deposits",
      value: formatEtb(data.totalDeposits),
      tone: "success",
      onClick: canWallet ? () => setTab("deposits") : undefined,
    },
    {
      label: "Total withdrawals",
      value: formatEtb(data.totalWithdrawals),
      tone: "warning",
      onClick: canWallet ? () => setTab("payouts") : undefined,
    },
    {
      label: "Wallet liability",
      value: formatEtb(data.playerWalletLiability),
      tone: "danger",
      onClick: canWallet ? () => setTab("ledger") : undefined,
    },
    { label: "Refunds", value: formatEtb(data.refunds), tone: "danger" },
    ...(data.pendingDeposits > 0
      ? [{
          label: "Pending deposits",
          value: formatEtb(data.pendingDeposits),
          tone: "warning" as const,
          onClick: canWallet ? () => setTab("deposits") : undefined,
        }]
      : []),
    ...(data.pendingWithdrawals > 0
      ? [{
          label: "Pending payouts",
          value: formatEtb(data.pendingWithdrawals),
          tone: "warning" as const,
          onClick: canWallet ? () => setTab("payouts") : undefined,
        }]
      : []),
  ];

  const activityKpis: KpiItem[] = [
    {
      label: "Active players",
      value: String(data.activePlayers),
      onClick: () => navigate("/users"),
    },
    {
      label: "Online now",
      value: String(data.onlinePlayers),
      tone: data.onlinePlayers > 0 ? "success" : "default",
    },
    {
      label: "Live games",
      value: String(data.gamesRunning),
      delta: "In live phase",
      tone: data.gamesRunning > 0 ? "success" : "default",
      onClick: () => navigate("/monitoring"),
    },
    {
      label: "Games completed",
      value: String(data.gamesCompleted),
      onClick: () => navigate("/history"),
    },
    {
      label: "Largest prize",
      value: formatEtb(data.largestPrizePaid),
      tone: "warning",
      delta: data.largestPrizePaidAt ? formatRelative(data.largestPrizePaidAt) : undefined,
    },
  ];

  return (
    <RequirePermission permission="analytics.read">
      <div className="print:p-4">
        <PageHeader
          title="Finance"
          description="Revenue analytics, wallet flows, deposits, payouts, and ledger in one place"
        />

        <FinanceToolbar
          activeTab={activeTab}
          setTab={setTab}
          canAnalytics={canAnalytics}
          canWallet={canWallet}
          pendingDeposits={data.pendingDeposits}
          pendingWithdrawals={data.pendingWithdrawals}
          showFilters
          days={days}
          setDays={setDays}
          period={period}
          setPeriod={setPeriod}
          lastUpdated={lastUpdated}
          exporting={exporting}
          onExportCsv={() => void handleExportCsv()}
          onExportExcel={() => void handleExportExcel()}
          onExportJson={() => void handleExportJson()}
        />

        {canWallet && (
          <FinancePendingBanner
            pendingDeposits={data.pendingDeposits}
            pendingWithdrawals={data.pendingWithdrawals}
            onDeposits={() => setTab("deposits")}
            onPayouts={() => setTab("payouts")}
          />
        )}

        {loadError && (
          <div className="mb-4 rounded-xl border border-warning/25 bg-warning/10 px-4 py-3 text-sm text-fg">
            Refresh error: {loadError}
          </div>
        )}

        <div className="admin-card mb-6 overflow-hidden bg-gradient-to-br from-warning/[0.12] via-surface-elevated to-primary/[0.08] p-5 sm:p-7">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              <p className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted">
                <TrendingUp className="h-4 w-4 text-warning" />
                Rake revenue · {data.period.days} days
              </p>
              <p className="text-3xl font-bold tracking-tight text-heading sm:text-4xl lg:text-5xl">
                {formatEtb(data.rakeRevenue)}
              </p>
              <p className="mt-2 text-sm text-muted">
                Net {formatEtb(data.netRevenue)} · Margin {data.profitMargin}% ·{" "}
                {DATE_OPTIONS.find((o) => o.value === days)?.label ?? `${days} days`}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge variant="warning">Rake model</Badge>
              <Badge variant="success">{data.activePlayers} active</Badge>
              <Badge variant="default">{data.gamesCompleted} completed</Badge>
            </div>
          </div>
        </div>

        <KpiSection title="Revenue & prizes" items={revenueKpis} />
        <KpiSection title="Wallet & liability" items={walletKpis} />
        <KpiSection title="Platform activity" items={activityKpis} />

        <div className="mb-6 grid gap-6 lg:grid-cols-2">
          <Card
            title="Rake revenue over time"
            subtitle={`Grouped by ${period} — click a point for details`}
            className="lg:col-span-2"
          >
            <div className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={data.revenueOverTime}
                  onClick={(state) => {
                    const payload = state?.activePayload?.[0]?.payload as TimeSeriesPoint | undefined;
                    if (payload) setDrillDown({ type: "period", point: payload });
                  }}
                >
                  <CartesianGrid stroke={chart.grid} strokeDasharray="3 3" />
                  <XAxis dataKey="label" {...axisProps} />
                  <YAxis {...axisProps} />
                  <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => formatEtb(v)} />
                  <Legend />
                  <Bar
                    dataKey="rake"
                    fill={chart.accent}
                    radius={[4, 4, 0, 0]}
                    name="Rake collected"
                    cursor="pointer"
                  />
                  <Line
                    type="monotone"
                    dataKey="netRevenue"
                    stroke={chart.primary}
                    strokeWidth={2}
                    dot={{ r: 3, cursor: "pointer" }}
                    name="Net revenue"
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card title="Revenue by room" subtitle="Rake collected per room — click a bar to drill down">
            {data.revenueByRoom.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted">No rake transactions in this period</p>
            ) : (
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.revenueByRoom}
                    layout="vertical"
                    onClick={(state) => {
                      const payload = state?.activePayload?.[0]?.payload as RoomRevenue | undefined;
                      if (payload) setDrillDown({ type: "room", room: payload });
                    }}
                  >
                    <CartesianGrid stroke={chart.grid} strokeDasharray="3 3" />
                    <XAxis type="number" {...axisProps} />
                    <YAxis type="category" dataKey="roomName" width={90} {...axisProps} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => formatEtb(v)} />
                    <Bar dataKey="rake" fill={chart.secondary} radius={[0, 4, 4, 0]} name="Rake" cursor="pointer" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          <Card title="Wallet flows" subtitle="Deposits vs withdrawals (not revenue/expense)">
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={data.revenueOverTime}>
                  <CartesianGrid stroke={chart.grid} strokeDasharray="3 3" />
                  <XAxis dataKey="label" {...axisProps} />
                  <YAxis {...axisProps} />
                  <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => formatEtb(v)} />
                  <Legend />
                  <Bar dataKey="deposits" fill={chart.success} radius={[4, 4, 0, 0]} name="Deposits" />
                  <Bar dataKey="withdrawals" fill={chart.error} radius={[4, 4, 0, 0]} name="Withdrawals" />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </div>

        {drillDown && (
          <Card
            title="Detail view"
            subtitle="Selected chart segment"
            action={
              <Button size="sm" variant="secondary" onClick={() => setDrillDown(null)}>
                Close
              </Button>
            }
            className="mb-6"
          >
            {drillDown.type === "room" ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard label="Room" value={drillDown.room.roomName} />
                <StatCard label="Rake collected" value={formatEtb(drillDown.room.rake)} tone="warning" />
                <StatCard label="Total stakes" value={formatEtb(drillDown.room.stakes)} />
                <StatCard label="Rounds" value={String(drillDown.room.rounds)} />
              </div>
            ) : (
              <TableWrap>
                <thead>
                  <tr>
                    <th>Period</th>
                    <th>Rake</th>
                    <th>Net revenue</th>
                    <th>Deposits</th>
                    <th>Withdrawals</th>
                    <th>Prize payouts</th>
                    <th>Active players</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{drillDown.point.key}</td>
                    <td>{formatEtb(drillDown.point.rake)}</td>
                    <td>{formatEtb(drillDown.point.netRevenue)}</td>
                    <td>{formatEtb(drillDown.point.deposits)}</td>
                    <td>{formatEtb(drillDown.point.withdrawals)}</td>
                    <td>{formatEtb(drillDown.point.prizePayouts)}</td>
                    <td>{drillDown.point.activePlayers}</td>
                  </tr>
                </tbody>
              </TableWrap>
            )}
          </Card>
        )}

        <Card title="Period breakdown" subtitle={`${period} granularity · ${days}-day window`}>
          <TableWrap>
            <thead>
              <tr>
                <th>Period</th>
                <th>Rake</th>
                <th>Net revenue</th>
                <th>Deposits</th>
                <th>Withdrawals</th>
                <th>Prize payouts</th>
                <th>Active</th>
              </tr>
            </thead>
            <tbody>
              {[...data.revenueOverTime].reverse().map((row) => (
                <tr
                  key={row.key}
                  className="cursor-pointer hover:bg-surface-muted/50"
                  onClick={() => setDrillDown({ type: "period", point: row })}
                >
                  <td>{row.key}</td>
                  <td className="font-semibold text-accent">{formatEtb(row.rake)}</td>
                  <td>{formatEtb(row.netRevenue)}</td>
                  <td>{formatEtb(row.deposits)}</td>
                  <td>{formatEtb(row.withdrawals)}</td>
                  <td>{formatEtb(row.prizePayouts)}</td>
                  <td>{row.activePlayers}</td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        </Card>
      </div>
    </RequirePermission>
  );
}

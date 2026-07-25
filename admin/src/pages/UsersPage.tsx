import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Copy,
  Download,
  Gamepad2,
  Phone,
  Search,
  ShieldOff,
  Trophy,
  User,
  UserCheck,
  Users,
  Wallet,
  Wifi,
} from "lucide-react";
import { api } from "../lib/api";
import { cachedFetch, invalidateCachedQuery } from "../lib/queryCache";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { copyText, formatDate, formatEtb, formatPhone, formatRelative } from "../lib/utils";
import { useToast } from "../lib/toast";
import { useConfirm } from "../lib/confirm";
import { RequirePermission, usePermissions } from "../lib/permissions";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Label,
  Modal,
  PageHeader,
  SectionTitle,
  StatCard,
  TableSkeleton,
  TableWrap,
} from "../components/ui";
import { DataTable, type Column } from "../components/DataTable";

const USERS_PAGE_SIZE = 50;

interface UserRow {
  playerId: string;
  displayName: string;
  username: string | null;
  phone: string | null;
  registered: boolean;
  registeredAt: number | null;
  balance: number;
  withdrawableBalance: number;
  bonusBalance: number;
  transactionCount: number;
  lastActivity: number;
  suspended: boolean;
  isOnline: boolean;
  totalDeposited: number;
  totalWithdrawn: number;
  pendingDeposits: number;
  gameWins: number;
  referralInvites: number;
  telegramUserId: number | null;
}

interface UserSummary {
  total: number;
  online: number;
  registered: number;
  suspended: number;
  totalBalance: number;
}

interface SuspensionInfo {
  reason: string;
  suspendedBy: string;
  suspendedAt: number;
}

interface PlayerProfile {
  playerId: string;
  phone: string;
  firstName: string;
  lastName?: string;
  username?: string;
  registeredAt: number;
  telegramUserId: number;
}

interface ReferredPlayer extends UserRow {
  joinedAt: number;
  gamesPlayed: number;
}

interface UserDetail {
  playerId: string;
  balance: number;
  withdrawableBalance: number;
  bonusBalance: number;
  suspended: boolean;
  registered: boolean;
  isOnline: boolean;
  telegramUserId: number | null;
  suspension: SuspensionInfo | null;
  profile: PlayerProfile | null;
  financials: {
    totalDeposited: number;
    totalWithdrawn: number;
    pendingDeposits: number;
    gameWins: number;
    gameLosses: number;
  };
  referral: {
    inviteCount: number;
    bonusesPaid: number;
    totalEarned: number;
    pendingInvites: number;
    referredPlayers?: ReferredPlayer[];
  };
  snapshot: {
    transactions: {
      id: string;
      type: string;
      amount: number;
      createdAt: number;
      status?: string;
      note?: string;
      method?: string;
    }[];
    pendingDeposits: unknown[];
  };
  gameWins: {
    id?: string;
    roundNumber: number;
    prizePool: number;
    pattern: string;
    endedAt: number;
    playerCount?: number;
    roomId?: string;
    tournamentPoints?: number;
  }[];
  lastActivity?: number;
  stats?: {
    totalPrizesWon: number;
    tournamentPoints: number;
    netDeposits: number;
  };
}

type ProfileTab = "overview" | "wallet" | "games" | "referrals";
type TxFilter = "all" | "deposit" | "withdraw" | "game";

type FilterTab = "all" | "active" | "suspended" | "registered" | "unregistered" | "online";

const FILTER_TABS: { id: FilterTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "online", label: "Online" },
  { id: "registered", label: "Registered" },
  { id: "unregistered", label: "Unregistered" },
  { id: "suspended", label: "Suspended" },
];

function txVariant(type: string, status?: string) {
  if (status === "pending") return "warning";
  if (status === "rejected") return "danger";
  if (type === "deposit" || type === "game_win" || type === "deposit_bonus" || type === "jackpot_prize")
    return "success";
  if (type === "withdraw" || type === "game_loss") return "info";
  return "default";
}

function filterCount(tab: FilterTab, stats: UserSummary): number | null {
  switch (tab) {
    case "all":
      return stats.total;
    case "active":
      return stats.total - stats.suspended;
    case "online":
      return stats.online;
    case "registered":
      return stats.registered;
    case "unregistered":
      return stats.total - stats.registered;
    case "suspended":
      return stats.suspended;
    default:
      return null;
  }
}

function exportPlayersCsv(rows: UserRow[]) {
  const header = [
    "playerId",
    "displayName",
    "phone",
    "username",
    "registered",
    "balance",
    "withdrawableBalance",
    "bonusBalance",
    "totalDeposited",
    "totalWithdrawn",
    "transactions",
    "gameWins",
    "referralInvites",
    "isOnline",
    "suspended",
    "lastActivity",
  ];
  const lines = rows.map((r) =>
    [
      r.playerId,
      r.displayName,
      r.phone ?? "",
      r.username ?? "",
      r.registered ? "yes" : "no",
      r.balance,
      r.withdrawableBalance,
      r.bonusBalance,
      r.totalDeposited,
      r.totalWithdrawn,
      r.transactionCount,
      r.gameWins,
      r.referralInvites,
      r.isOnline ? "yes" : "no",
      r.suspended ? "yes" : "no",
      r.lastActivity ? new Date(r.lastActivity).toISOString() : "",
    ]
      .map((v) => `"${String(v).replace(/"/g, '""')}"`)
      .join(",")
  );
  const blob = new Blob([[header.join(","), ...lines].join("\n")], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `bingo-champ-players-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function UsersPage() {
  const { push } = useToast();
  const { confirm } = useConfirm();
  const { can } = usePermissions();
  const canManageUsers = can("users.*");
  const canAdjustBalance = can("wallet.*");

  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query, 350);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [summary, setSummary] = useState<UserSummary | null>(null);
  const [matchedTotal, setMatchedTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterTab>("all");
  const [selected, setSelected] = useState<UserRow | null>(null);
  const [detail, setDetail] = useState<UserDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustDelta, setAdjustDelta] = useState("");
  const [adjustNote, setAdjustNote] = useState("");
  const [suspendReason, setSuspendReason] = useState("");
  const [suspendOpen, setSuspendOpen] = useState(false);
  const [profileTab, setProfileTab] = useState<ProfileTab>("overview");
  const [txFilter, setTxFilter] = useState<TxFilter>("all");
  const requestRef = useRef(0);

  const fetchUsersPage = useCallback(
    async (opts: { q?: string; status?: FilterTab; offset: number; append: boolean; force?: boolean }) => {
      const requestId = ++requestRef.current;
      const status = opts.status && opts.status !== "all" ? opts.status : undefined;
      const cacheKey = `users:${status ?? "all"}:${(opts.q ?? "").trim().toLowerCase()}:${opts.offset}`;
      if (opts.append) setLoadingMore(true);
      else if (users.length === 0) setLoading(true);
      setLoadError(null);

      try {
        const { data } = await cachedFetch(
          cacheKey,
          () =>
            api.users({
              q: opts.q || undefined,
              status,
              limit: USERS_PAGE_SIZE,
              offset: opts.offset,
            }),
          { ttlMs: 15_000, force: opts.force }
        );
        if (requestId !== requestRef.current) return;
        const rows = data.users as UserRow[];
        setUsers((prev) => (opts.append ? [...prev, ...rows] : rows));
        setSummary(data.summary ?? null);
        setMatchedTotal(data.total ?? rows.length);
        setHasMore(Boolean(data.hasMore));
        setLoadError(null);
      } catch (err) {
        if (requestId !== requestRef.current) return;
        setLoadError(err instanceof Error ? err.message : "Failed to load");
      } finally {
        if (requestId === requestRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [users.length]
  );

  useEffect(() => {
    void fetchUsersPage({
      q: debouncedQuery,
      status: filter,
      offset: 0,
      append: false,
    });
  }, [debouncedQuery, filter]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadMore = () => {
    if (!hasMore || loadingMore) return;
    void fetchUsersPage({
      q: debouncedQuery,
      status: filter,
      offset: users.length,
      append: true,
      force: true,
    });
  };

  const reload = (force = true) => {
    invalidateCachedQuery("users:");
    void fetchUsersPage({
      q: debouncedQuery,
      status: filter,
      offset: 0,
      append: false,
      force,
    });
  };

  const stats = useMemo(
    () =>
      summary ?? {
        total: matchedTotal || users.length,
        online: users.filter((u) => u.isOnline).length,
        registered: users.filter((u) => u.registered).length,
        suspended: users.filter((u) => u.suspended).length,
        totalBalance: users.reduce((sum, u) => sum + u.balance, 0),
      },
    [summary, users, matchedTotal]
  );

  const openUser = async (user: UserRow) => {
    setSelected(user);
    setDetail(null);
    setDetailLoading(true);
    setProfileTab("overview");
    setTxFilter("all");
    try {
      const d = await api.user(user.playerId);
      setDetail(d as UserDetail);
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed to load profile");
      setSelected(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const refreshProfile = async () => {
    if (!selected) return;
    invalidateCachedQuery("users:");
    const [d] = await Promise.all([
      api.user(selected.playerId),
      fetchUsersPage({
        q: debouncedQuery,
        status: filter,
        offset: 0,
        append: false,
        force: true,
      }),
    ]);
    setDetail(d as UserDetail);
  };

  const copyField = async (label: string, value: string) => {
    const ok = await copyText(value);
    push(ok ? "success" : "error", ok ? `${label} copied` : "Copy failed");
  };

  const suspend = async () => {
    if (!selected) return;
    try {
      await api.suspendUser(selected.playerId, suspendReason || "Policy violation");
      push("success", "Player suspended");
      setSuspendOpen(false);
      setSuspendReason("");
      await refreshProfile();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed");
    }
  };

  const reactivate = async (user: UserRow) => {
    const ok = await confirm({
      title: "Reactivate player",
      message: `Restore platform access for ${user.displayName || user.playerId}?`,
      confirmLabel: "Reactivate",
    });
    if (!ok) return;
    try {
      await api.reactivateUser(user.playerId);
      push("success", "Player reactivated");
      if (selected?.playerId === user.playerId) await refreshProfile();
      else reload();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed");
    }
  };

  const adjust = async () => {
    if (!selected) return;
    const delta = Number(adjustDelta);
    if (!adjustDelta.trim() || !Number.isFinite(delta) || delta === 0) {
      push("error", "Enter a non-zero amount");
      return;
    }
    const ok = await confirm({
      title: "Adjust balance",
      message: `Apply ${delta} ETB to ${selected.playerId}?`,
      variant: "danger",
    });
    if (!ok) return;
    try {
      await api.adjustBalance(selected.playerId, delta, adjustNote);
      push("success", "Balance adjusted");
      setAdjustOpen(false);
      setAdjustDelta("");
      setAdjustNote("");
      await refreshProfile();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed");
    }
  };

  const filteredTransactions = useMemo(() => {
    if (!detail) return [];
    const txs = detail.snapshot.transactions;
    if (txFilter === "all") return txs;
    if (txFilter === "deposit") return txs.filter((t) => t.type.includes("deposit"));
    if (txFilter === "withdraw") return txs.filter((t) => t.type.includes("withdraw"));
    return txs.filter((t) => t.type.startsWith("game"));
  }, [detail, txFilter]);

  const columns: Column<UserRow>[] = [
    {
      key: "player",
      header: "Player",
      sortable: true,
      sortValue: (r) => r.displayName,
      render: (r) => (
        <div className="min-w-[140px]">
          <div className="flex items-center gap-2">
            {r.isOnline && (
              <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]" title="Online now" />
            )}
            <p className="font-medium text-fg">{r.displayName}</p>
          </div>
          <p className="font-mono text-[10px] text-muted">{r.playerId}</p>
          {r.username && <p className="text-[10px] text-secondary">@{r.username}</p>}
        </div>
      ),
    },
    {
      key: "phone",
      header: "Phone",
      sortable: true,
      sortValue: (r) => r.phone ?? "",
      render: (r) =>
        r.phone ? (
          <button
            type="button"
            className="flex items-center gap-1 text-xs text-fg hover:text-secondary"
            onClick={() => void copyField("Phone", r.phone!)}
          >
            <Phone className="h-3 w-3 text-muted" />
            {formatPhone(r.phone)}
          </button>
        ) : (
          <span className="text-xs text-muted">—</span>
        ),
    },
    {
      key: "registration",
      header: "Registration",
      sortable: true,
      sortValue: (r) => (r.registered ? 1 : 0),
      render: (r) => (
        <Badge variant={r.registered ? "success" : "warning"}>
          {r.registered ? "Verified" : "Not registered"}
        </Badge>
      ),
    },
    {
      key: "balance",
      header: "Balance",
      sortable: true,
      sortValue: (r) => r.balance,
      render: (r) => (
        <div className="text-xs">
          <p className="font-semibold text-accent">{formatEtb(r.balance)}</p>
          <p className="text-emerald-400">Prize: {formatEtb(r.withdrawableBalance)}</p>
          <p className="text-muted">Bonus/play: {formatEtb(r.bonusBalance)}</p>
        </div>
      ),
    },
    {
      key: "deposits",
      header: "Deposits / Withdrawals",
      sortable: true,
      sortValue: (r) => r.totalDeposited - r.totalWithdrawn,
      render: (r) => (
        <div className="text-xs">
          <p className="text-emerald-400">+{formatEtb(r.totalDeposited)}</p>
          <p className="text-sky-400">−{formatEtb(r.totalWithdrawn)}</p>
          {r.pendingDeposits > 0 && (
            <p className="text-amber-400">{r.pendingDeposits} pending</p>
          )}
        </div>
      ),
    },
    {
      key: "activity",
      header: "Activity",
      sortable: true,
      sortValue: (r) => r.lastActivity,
      render: (r) => (
        <div className="text-xs">
          <p>{r.transactionCount} txns</p>
          <p className="text-muted">{r.gameWins} wins</p>
          {r.lastActivity > 0 && (
            <p className="text-[10px] text-muted">{formatRelative(r.lastActivity)}</p>
          )}
        </div>
      ),
    },
    {
      key: "status",
      header: "Access",
      render: (r) => (
        <div className="flex flex-col gap-1">
          <Badge variant={r.suspended ? "danger" : "success"}>
            {r.suspended ? "Suspended" : "Active"}
          </Badge>
          {r.isOnline && (
            <Badge variant="info">
              <Wifi className="mr-1 inline h-3 w-3" />
              Live
            </Badge>
          )}
        </div>
      ),
    },
    {
      key: "actions",
      header: "",
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="secondary" onClick={() => void openUser(r)}>
            Profile
          </Button>
          {canManageUsers && r.suspended && (
            <Button size="sm" onClick={() => void reactivate(r)}>Restore</Button>
          )}
          {canManageUsers && !r.suspended && (
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                setSelected(r);
                setSuspendOpen(true);
              }}
            >
              Suspend
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <RequirePermission permission="users.read">
      <PageHeader
        title="User Management"
        description="Search players by ID, phone, or name — view registration, finances, and live status"
        action={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => exportPlayersCsv(users)}
            disabled={users.length === 0}
          >
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        }
      />

      {loadError && users.length > 0 && (
        <p className="mb-4 rounded-xl border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-fg">
          Refresh error: {loadError}
        </p>
      )}

      <div className="mb-6 admin-stat-grid">
        <StatCard
          label="Total players"
          value={String(stats.total)}
          icon={<User className="h-4 w-4" />}
          onClick={() => setFilter("all")}
        />
        <StatCard
          label="Registered"
          value={String(stats.registered)}
          delta={`${stats.total - stats.registered} unregistered`}
          tone="success"
          icon={<UserCheck className="h-4 w-4" />}
          onClick={() => setFilter("registered")}
        />
        <StatCard
          label="Online now"
          value={String(stats.online)}
          tone={stats.online > 0 ? "success" : "default"}
          icon={<Wifi className="h-4 w-4" />}
          onClick={() => setFilter("online")}
        />
        <StatCard
          label="Suspended"
          value={String(stats.suspended)}
          tone={stats.suspended > 0 ? "danger" : "default"}
          icon={<ShieldOff className="h-4 w-4" />}
          onClick={() => setFilter("suspended")}
        />
      </div>

      <div className="mb-6">
        <StatCard
          label="Total balances"
          value={formatEtb(stats.totalBalance)}
          delta={`${stats.total} player wallets`}
          icon={<Wallet className="h-4 w-4" />}
          to="/analytics?tab=finance"
        />
      </div>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-1 gap-2">
          <Input
            placeholder="Search ID, phone, name, @username…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && reload()}
            className="max-w-md"
          />
          <Button variant="secondary" onClick={() => reload()} disabled={loading}>
            <Search className="h-4 w-4" />
            Search
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          {FILTER_TABS.map((tab) => {
            const count = filterCount(tab.id, stats);
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`admin-pill px-3 py-2 text-sm ${filter === tab.id ? "admin-pill-active" : "hover:bg-surface-muted hover:text-fg"}`}
              >
                {tab.label}
                {count != null && <span className="ml-1.5 tabular-nums opacity-70">({count})</span>}
              </button>
            );
          })}
        </div>
      </div>

      {loadError && users.length === 0 && !loading ? (
        <ErrorState message={loadError} onRetry={() => reload()} />
      ) : loading && users.length === 0 ? (
        <TableSkeleton rows={10} cols={6} />
      ) : (
        <Card
          title="Players"
          subtitle={
            filter !== "all" || debouncedQuery
              ? `Showing ${users.length} of ${matchedTotal} match${matchedTotal === 1 ? "" : "es"} · ${stats.total} total on platform`
              : `Loaded ${users.length} of ${matchedTotal || stats.total} · registration, phone, finances, live status`
          }
        >
          <DataTable
            data={users}
            columns={columns}
            loading={loading && users.length > 0}
            pageSize={25}
            searchFn={(r, q) =>
              r.playerId.toLowerCase().includes(q) ||
              r.displayName.toLowerCase().includes(q) ||
              (r.phone ?? "").includes(q) ||
              (r.username ?? "").toLowerCase().includes(q)
            }
            searchPlaceholder="Filter loaded players…"
            emptyTitle="No players found"
            emptyDescription={debouncedQuery ? "Try a different search term" : "Players appear after wallet activity or bot registration"}
          />
          {hasMore && (
            <div className="mt-4 flex justify-center">
              <Button variant="secondary" loading={loadingMore} onClick={loadMore}>
                Load more players
              </Button>
            </div>
          )}
        </Card>
      )}

      <Modal
        open={Boolean(selected) && !suspendOpen && !adjustOpen}
        onClose={() => {
          setSelected(null);
          setDetail(null);
        }}
        title={selected ? `Profile · ${selected.displayName}` : "Player"}
        size="lg"
        footer={
          selected &&
          (canAdjustBalance || canManageUsers) && (
            <div className="flex flex-wrap justify-end gap-2">
              {canAdjustBalance && (
                <Button variant="secondary" onClick={() => setAdjustOpen(true)}>
                  <Wallet className="h-4 w-4" />
                  Adjust balance
                </Button>
              )}
              {canManageUsers && !selected.suspended && (
                <Button variant="danger" onClick={() => setSuspendOpen(true)}>
                  <ShieldOff className="h-4 w-4" />
                  Suspend
                </Button>
              )}
              {canManageUsers && selected.suspended && (
                <Button onClick={() => void reactivate(selected)}>Reactivate</Button>
              )}
            </div>
          )
        }
      >
        {detailLoading ? (
          <div className="flex justify-center py-12">
            <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-primary/30 border-t-primary" />
          </div>
        ) : detail ? (
          <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: "overview" as const, label: "Overview", icon: User },
                  { id: "wallet" as const, label: "Wallet", icon: Wallet },
                  { id: "games" as const, label: "Games", icon: Gamepad2 },
                  { id: "referrals" as const, label: "Referrals", icon: Users },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setProfileTab(id)}
                  className={`admin-pill flex items-center gap-1.5 px-3 py-1.5 text-sm ${profileTab === id ? "admin-pill-active" : "hover:bg-surface-muted hover:text-fg"}`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {profileTab === "overview" && (
              <>
                <div className="admin-inset-panel p-4">
                  <SectionTitle>Identity</SectionTitle>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div>
                      <p className="text-xs text-muted">Player ID</p>
                      <div className="mt-1 flex items-center gap-2">
                        <p className="font-mono text-sm text-fg">{detail.playerId}</p>
                        <button
                          type="button"
                          className="text-muted hover:text-fg"
                          onClick={() => void copyField("Player ID", detail.playerId)}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <div>
                      <p className="text-xs text-muted">Phone</p>
                      <div className="mt-1 flex items-center gap-2">
                        <p className="text-sm text-fg">
                          {detail.profile?.phone ? formatPhone(detail.profile.phone) : "Not shared"}
                        </p>
                        {detail.profile?.phone && (
                          <button
                            type="button"
                            className="text-muted hover:text-fg"
                            onClick={() => void copyField("Phone", detail.profile!.phone)}
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div>
                      <p className="text-xs text-muted">Telegram</p>
                      <div className="mt-1 flex items-center gap-2">
                        <p className="text-sm text-fg">
                          {detail.profile?.username
                            ? `@${detail.profile.username}`
                            : detail.telegramUserId
                              ? `ID ${detail.telegramUserId}`
                              : "—"}
                        </p>
                        {detail.profile?.username && (
                          <button
                            type="button"
                            className="text-muted hover:text-fg"
                            onClick={() => void copyField("Telegram", `@${detail.profile!.username}`)}
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div>
                      <p className="text-xs text-muted">Registration</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <Badge variant={detail.registered ? "success" : "warning"}>
                          {detail.registered ? "Contact verified" : "Not registered"}
                        </Badge>
                        {detail.isOnline && <Badge variant="info">Online now</Badge>}
                      </div>
                      {detail.profile?.registeredAt && (
                        <p className="mt-1 text-[10px] text-muted">
                          Registered {formatDate(detail.profile.registeredAt)}
                        </p>
                      )}
                      {(detail.lastActivity ?? 0) > 0 && (
                        <p className="mt-1 text-[10px] text-muted">
                          Last activity {formatRelative(detail.lastActivity!)}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="admin-inset-panel p-3">
                    <p className="text-xs text-muted">Wallet balance</p>
                    <p className="mt-1 text-2xl font-bold text-accent">{formatEtb(detail.balance)}</p>
                    <p className="text-[10px] text-emerald-400">
                      Prize withdrawable: {formatEtb(detail.withdrawableBalance ?? 0)}
                    </p>
                    <p className="text-[10px] text-muted">
                      Bonus/play: {formatEtb(detail.bonusBalance ?? 0)}
                    </p>
                  </div>
                  <div className="admin-inset-panel p-3">
                    <p className="text-xs text-muted">Net deposits</p>
                    <p className="mt-1 text-xl font-semibold text-fg">
                      {formatEtb(detail.stats?.netDeposits ?? detail.financials.totalDeposited - detail.financials.totalWithdrawn)}
                    </p>
                    <p className="text-[10px] text-muted">
                      +{formatEtb(detail.financials.totalDeposited)} / −{formatEtb(detail.financials.totalWithdrawn)}
                    </p>
                  </div>
                  <div className="admin-inset-panel p-3">
                    <p className="text-xs text-muted">Prizes won</p>
                    <p className="mt-1 text-xl font-semibold text-emerald-400">
                      {formatEtb(detail.stats?.totalPrizesWon ?? detail.gameWins.reduce((s, w) => s + w.prizePool, 0))}
                    </p>
                    <p className="text-[10px] text-muted">{detail.financials.gameWins} wins</p>
                  </div>
                  <div className="admin-inset-panel p-3">
                    <p className="text-xs text-muted">Tournament points</p>
                    <p className="mt-1 text-xl font-semibold text-fg">
                      {detail.stats?.tournamentPoints ?? detail.gameWins.reduce((s, w) => s + (w.tournamentPoints ?? 0), 0)}
                    </p>
                    <p className="text-[10px] text-muted">{detail.financials.gameLosses} rounds played</p>
                  </div>
                </div>

                {detail.financials.pendingDeposits > 0 && (
                  <div className="flex items-start gap-2 rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-xs text-fg">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      {detail.financials.pendingDeposits} pending deposit
                      {detail.financials.pendingDeposits !== 1 ? "s" : ""} awaiting review
                    </span>
                  </div>
                )}

                <div className="admin-inset-panel p-3">
                  <SectionTitle>Account access</SectionTitle>
                  <div className="mt-2">
                    <Badge variant={detail.suspended ? "danger" : "success"}>
                      {detail.suspended ? "Suspended" : "Active — full access"}
                    </Badge>
                    {detail.suspended && detail.suspension && (
                      <p className="mt-2 text-xs text-muted">
                        {detail.suspension.reason} · by {detail.suspension.suspendedBy} · {formatDate(detail.suspension.suspendedAt)}
                      </p>
                    )}
                  </div>
                </div>
              </>
            )}

            {profileTab === "wallet" && (
              <>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <div className="admin-inset-panel p-3">
                    <p className="text-xs text-muted">Total balance</p>
                    <p className="mt-1 text-2xl font-bold text-accent">{formatEtb(detail.balance)}</p>
                  </div>
                  <div className="admin-inset-panel p-3">
                    <p className="text-xs text-muted">Withdrawable</p>
                    <p className="mt-1 text-xl font-semibold text-emerald-400">
                      {formatEtb(detail.withdrawableBalance ?? 0)}
                    </p>
                    <p className="text-[10px] text-muted">Prize winnings only</p>
                  </div>
                  <div className="admin-inset-panel p-3">
                    <p className="text-xs text-muted">Bonus/play</p>
                    <p className="mt-1 text-xl font-semibold text-fg">{formatEtb(detail.bonusBalance ?? 0)}</p>
                    <p className="text-[10px] text-muted">Non-withdrawable</p>
                  </div>
                  <div className="admin-inset-panel p-3">
                    <p className="text-xs text-muted">Deposited</p>
                    <p className="mt-1 text-xl font-semibold text-emerald-400">{formatEtb(detail.financials.totalDeposited)}</p>
                  </div>
                  <div className="admin-inset-panel p-3">
                    <p className="text-xs text-muted">Withdrawn</p>
                    <p className="mt-1 text-xl font-semibold text-sky-400">{formatEtb(detail.financials.totalWithdrawn)}</p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {(["all", "deposit", "withdraw", "game"] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setTxFilter(f)}
                      className={`admin-pill px-3 py-1.5 capitalize ${txFilter === f ? "admin-pill-active" : "hover:bg-surface-muted hover:text-fg"}`}
                    >
                      {f === "all" ? "All" : f === "game" ? "Game" : `${f}s`}
                    </button>
                  ))}
                </div>

                <div>
                  <SectionTitle>Transaction history</SectionTitle>
                  {filteredTransactions.length === 0 ? (
                    <p className="text-sm text-muted">No transactions in this filter</p>
                  ) : (
                    <TableWrap>
                      <thead>
                        <tr>
                          <th>Type</th>
                          <th>Amount</th>
                          <th>Status</th>
                          <th>When</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredTransactions.map((tx) => (
                          <tr key={tx.id}>
                            <td>
                              <Badge variant={txVariant(tx.type, tx.status)}>
                                {tx.type.replace(/_/g, " ")}
                              </Badge>
                              {tx.note && <p className="mt-0.5 text-[10px] text-muted">{tx.note}</p>}
                              {tx.method && <p className="mt-0.5 text-[10px] text-muted">{tx.method}</p>}
                            </td>
                            <td className="font-semibold">{formatEtb(tx.amount)}</td>
                            <td>{tx.status ?? "—"}</td>
                            <td className="text-xs">{formatDate(tx.createdAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </TableWrap>
                  )}
                </div>
              </>
            )}

            {profileTab === "games" && (
              <>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="admin-inset-panel p-3">
                    <p className="text-xs text-muted">Wins</p>
                    <p className="mt-1 text-2xl font-bold text-fg">{detail.financials.gameWins}</p>
                  </div>
                  <div className="admin-inset-panel p-3">
                    <p className="text-xs text-muted">Total prizes</p>
                    <p className="mt-1 text-xl font-semibold text-accent">
                      {formatEtb(detail.stats?.totalPrizesWon ?? 0)}
                    </p>
                  </div>
                  <div className="admin-inset-panel p-3">
                    <p className="text-xs text-muted flex items-center gap-1">
                      <Trophy className="h-3 w-3" /> Points
                    </p>
                    <p className="mt-1 text-xl font-semibold text-fg">{detail.stats?.tournamentPoints ?? 0}</p>
                  </div>
                </div>

                <div>
                  <SectionTitle>Win history</SectionTitle>
                  {detail.gameWins.length === 0 ? (
                    <p className="text-sm text-muted">No recorded wins</p>
                  ) : (
                    <TableWrap>
                      <thead>
                        <tr>
                          <th>Room</th>
                          <th>Round</th>
                          <th>Pattern</th>
                          <th>Prize</th>
                          <th>Points</th>
                          <th>When</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.gameWins.map((w, i) => (
                          <tr key={w.id ?? i}>
                            <td className="font-medium">{w.roomId ?? "—"}</td>
                            <td>#{w.roundNumber}</td>
                            <td><Badge variant="info">{w.pattern}</Badge></td>
                            <td className="font-semibold text-accent">{formatEtb(w.prizePool)}</td>
                            <td>{w.tournamentPoints ?? 0}</td>
                            <td className="text-xs">{formatDate(w.endedAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </TableWrap>
                  )}
                </div>
              </>
            )}

            {profileTab === "referrals" && (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="admin-inset-panel p-4">
                    <SectionTitle>Total Referrals</SectionTitle>
                    <p className="mt-2 text-3xl font-bold text-fg">
                      {detail.referral.referredPlayers?.length ?? detail.referral.inviteCount}
                    </p>
                    <p className="text-xs text-muted">Players referred</p>
                  </div>
                  <div className="admin-inset-panel p-4">
                    <SectionTitle>Earnings</SectionTitle>
                    <p className="mt-2 text-3xl font-bold text-accent">{formatEtb(detail.referral.totalEarned)}</p>
                    <p className="text-xs text-muted">{detail.referral.bonusesPaid} bonuses paid</p>
                  </div>
                  <div className="admin-inset-panel p-4">
                    <SectionTitle>Pending</SectionTitle>
                    <p className="mt-2 text-3xl font-bold text-warning">{detail.referral.pendingInvites}</p>
                    <p className="text-xs text-muted">
                      Invite{detail.referral.pendingInvites !== 1 ? "s" : ""} awaiting first deposit
                    </p>
                  </div>
                </div>
                <div className="admin-inset-panel p-4">
                  <SectionTitle>Referred players</SectionTitle>
                  {(detail.referral.referredPlayers ?? []).length === 0 ? (
                    <p className="mt-2 text-sm text-muted">No referred players found for this profile.</p>
                  ) : (
                    <div className="mt-3">
                      <TableWrap>
                        <thead>
                          <tr>
                            <th>Name</th>
                            <th>Join Date</th>
                            <th>Games Played</th>
                            <th>Total Deposits</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(detail.referral.referredPlayers ?? []).map((player) => (
                            <tr key={player.playerId}>
                              <td>
                                <button
                                  type="button"
                                  className="text-left font-medium text-fg hover:text-secondary"
                                  onClick={() => void openUser(player)}
                                >
                                  {player.displayName}
                                </button>
                                <p className="font-mono text-[10px] text-muted">{player.playerId}</p>
                              </td>
                              <td className="text-xs">{formatDate(player.joinedAt)}</td>
                              <td>{player.gamesPlayed}</td>
                              <td className="font-semibold text-accent">{formatEtb(player.totalDeposited)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </TableWrap>
                    </div>
                  )}
                  <p className="mt-2 text-xs text-muted">
                    Referral bonuses are credited when invited players complete their first deposit.
                  </p>
                </div>
              </div>
            )}
          </div>
        ) : (
          <EmptyState title="Profile unavailable" />
        )}
      </Modal>

      <Modal
        open={suspendOpen}
        onClose={() => setSuspendOpen(false)}
        title="Suspend player"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSuspendOpen(false)}>Cancel</Button>
            <Button variant="danger" onClick={() => void suspend()}>Suspend account</Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-muted">
          Suspending <strong className="text-fg">{selected?.displayName ?? selected?.playerId}</strong>.
          They cannot join games or use wallet features until reactivated.
        </p>
        <Label>Reason</Label>
        <Input
          placeholder="Policy violation, fraud suspicion, etc."
          value={suspendReason}
          onChange={(e) => setSuspendReason(e.target.value)}
        />
      </Modal>

      <Modal
        open={adjustOpen}
        onClose={() => setAdjustOpen(false)}
        title="Adjust balance"
        footer={
          <>
            <Button variant="ghost" onClick={() => setAdjustOpen(false)}>Cancel</Button>
            <Button onClick={() => void adjust()}>Confirm adjustment</Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-muted">
            Current balance:{" "}
            <strong className="text-accent">{selected ? formatEtb(selected.balance) : "—"}</strong>
          </p>
          <div className="flex flex-wrap gap-2">
            {[50, 100, -50].map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => setAdjustDelta(String(amt))}
                className="admin-pill px-3 py-1.5 text-sm hover:bg-surface-muted hover:text-fg"
              >
                {amt > 0 ? `+${amt}` : amt} ETB
              </button>
            ))}
          </div>
          <div>
            <Label>Amount (+ credit / − debit ETB)</Label>
            <Input
              type="number"
              placeholder="e.g. 100 or -50"
              value={adjustDelta}
              onChange={(e) => setAdjustDelta(e.target.value)}
            />
          </div>
          <div>
            <Label>Audit note</Label>
            <Input
              placeholder="Reason for manual adjustment"
              value={adjustNote}
              onChange={(e) => setAdjustNote(e.target.value)}
            />
          </div>
        </div>
      </Modal>
    </RequirePermission>
  );
}

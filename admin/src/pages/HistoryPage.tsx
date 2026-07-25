import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { api } from "../lib/api";
import { formatDate, formatEtb } from "../lib/utils";
import { Badge, Button, Card, ErrorState, Input, PageHeader } from "../components/ui";
import { DataTable, type Column } from "../components/DataTable";
import { RequirePermission } from "../lib/permissions";

interface WinnerRow {
  id: string;
  roundNumber: number;
  winnerId: string;
  winnerName: string;
  prizePool: number;
  totalStake?: number;
  rakeAmount?: number;
  pattern: string;
  playerCount: number;
  endedAt: number;
  roomId?: string;
}

interface PrizeRow {
  id: string;
  type: "game_win" | "jackpot_prize";
  playerId: string;
  amount: number;
  note?: string;
  roomId?: string;
  createdAt: number;
}

function stakeAndRake(row: WinnerRow): { totalStake: number; rakeAmount: number } {
  if (row.totalStake != null && row.rakeAmount != null) {
    return { totalStake: row.totalStake, rakeAmount: row.rakeAmount };
  }
  // Prefer totalPrizePool when present; never assume a fixed 10% rake.
  const netPool = (row as WinnerRow & { totalPrizePool?: number }).totalPrizePool ?? row.prizePool;
  if (row.totalStake != null) {
    return {
      totalStake: row.totalStake,
      rakeAmount: Math.round((row.totalStake - netPool) * 100) / 100,
    };
  }
  if (row.rakeAmount != null) {
    return {
      totalStake: Math.round((netPool + row.rakeAmount) * 100) / 100,
      rakeAmount: row.rakeAmount,
    };
  }
  return { totalStake: netPool, rakeAmount: 0 };
}

function prizeTypeLabel(type: PrizeRow["type"]): string {
  return type === "jackpot_prize" ? "Jackpot" : "Game win";
}

const PAGE_SIZE = 50;

export function HistoryPage() {
  const [tab, setTab] = useState<"games" | "prizes">("games");
  const [gameRows, setGameRows] = useState<WinnerRow[]>([]);
  const [prizeRows, setPrizeRows] = useState<PrizeRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const load = useCallback(() => {
    const requestId = ++requestRef.current;
    setLoading(true);
    setError(null);
    const fetcher = tab === "games" ? api.gameHistory : api.prizeHistory;
    void fetcher({ q: query || undefined, limit: PAGE_SIZE, offset: page * PAGE_SIZE })
      .then((data) => {
        if (requestId !== requestRef.current) return;
        setTotal(data.total);
        if (tab === "games") {
          setGameRows(data.items as WinnerRow[]);
        } else {
          setPrizeRows(data.items as PrizeRow[]);
        }
      })
      .catch((err) => {
        if (requestId !== requestRef.current) return;
        setError(err instanceof Error ? err.message : "Failed to load");
      })
      .finally(() => {
        if (requestId !== requestRef.current) return;
        setLoading(false);
      });
  }, [tab, page, query]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setPage(0);
    setSearch("");
    setQuery("");
  }, [tab]);

  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(search.trim());
      setPage(0);
    }, 350);
    return () => clearTimeout(t);
  }, [search]);

  const rows = tab === "games" ? gameRows : prizeRows;
  const hasRows = rows.length > 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const rangeStart = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const rangeEnd = Math.min(total, (page + 1) * PAGE_SIZE);

  const gameColumns: Column<WinnerRow>[] = [
    { key: "round", header: "Round", sortable: true, sortValue: (r) => r.roundNumber, render: (r) => `#${r.roundNumber}` },
    {
      key: "winner",
      header: "Winner",
      sortable: true,
      sortValue: (r) => r.winnerName ?? "",
      render: (r) => (
        <div>
          <p className="font-medium">{r.winnerName ?? "—"}</p>
          <p className="font-mono text-[10px] text-muted">{r.winnerId ?? "—"}</p>
        </div>
      ),
    },
    { key: "prize", header: "Prize", sortable: true, sortValue: (r) => r.prizePool, render: (r) => <span className="font-bold text-accent">{formatEtb(r.prizePool)}</span> },
    {
      key: "totalStake",
      header: "Pre-rake total",
      sortable: true,
      sortValue: (r) => stakeAndRake(r).totalStake,
      render: (r) => formatEtb(stakeAndRake(r).totalStake),
    },
    {
      key: "rake",
      header: "Rake",
      sortable: true,
      sortValue: (r) => stakeAndRake(r).rakeAmount,
      render: (r) => <span className="font-medium text-secondary">{formatEtb(stakeAndRake(r).rakeAmount)}</span>,
    },
    { key: "pattern", header: "Pattern", render: (r) => <Badge variant="info">{r.pattern}</Badge> },
    { key: "room", header: "Room", render: (r) => r.roomId ?? "—" },
    { key: "players", header: "Players", sortable: true, sortValue: (r) => r.playerCount, render: (r) => r.playerCount },
    { key: "when", header: "Ended", sortable: true, sortValue: (r) => r.endedAt, render: (r) => formatDate(r.endedAt) },
  ];

  const prizeColumns: Column<PrizeRow>[] = [
    {
      key: "type",
      header: "Type",
      sortable: true,
      sortValue: (r) => r.type,
      render: (r) => (
        <Badge variant={r.type === "jackpot_prize" ? "warning" : "success"}>{prizeTypeLabel(r.type)}</Badge>
      ),
    },
    {
      key: "player",
      header: "Player",
      sortable: true,
      sortValue: (r) => r.playerId,
      render: (r) => <p className="font-mono text-xs">{r.playerId}</p>,
    },
    {
      key: "amount",
      header: "Amount",
      sortable: true,
      sortValue: (r) => r.amount,
      render: (r) => <span className="font-bold text-accent">{formatEtb(r.amount)}</span>,
    },
    {
      key: "note",
      header: "Details",
      render: (r) => <span className="text-sm text-muted">{r.note ?? "—"}</span>,
    },
    {
      key: "room",
      header: "Room",
      render: (r) => r.roomId ?? "—",
    },
    {
      key: "when",
      header: "Paid",
      sortable: true,
      sortValue: (r) => r.createdAt,
      render: (r) => formatDate(r.createdAt),
    },
  ];

  return (
    <RequirePermission permission="games.read">
      <PageHeader
        title="Game & Prize History"
        description="Completed rounds, winners, and wallet prize payouts"
        action={
          <Button variant="secondary" size="sm" onClick={load} disabled={loading}>
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(["games", "prizes"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`admin-pill px-4 py-2 capitalize ${tab === t ? "admin-pill-active" : "hover:bg-surface-muted hover:text-fg"}`}
          >
            {t === "games" ? "Game rounds" : "Prize payouts"}
          </button>
        ))}
      </div>

      {error && hasRows && (
        <p className="mb-4 rounded-xl border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-fg">
          Refresh error: {error}
        </p>
      )}

      {error && !hasRows && !loading ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <Card title={tab === "games" ? "Game rounds" : "Prize payouts"}>
          <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-border bg-surface-muted/40 p-3 sm:flex-row sm:items-center">
            <Input
              placeholder={tab === "games" ? "Search winner name or ID…" : "Search player, note, or room…"}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="sm:max-w-xs"
            />
            <p className="ml-auto text-xs font-medium text-muted">
              {total} record(s){query ? ` for “${query}”` : ""}
            </p>
          </div>

          {tab === "games" ? (
            <DataTable<WinnerRow>
              columns={gameColumns}
              data={gameRows}
              loading={loading}
              pageSize={PAGE_SIZE}
              hideToolbar
              emptyTitle={query ? "No matching game rounds" : "No game rounds recorded"}
              emptyDescription={query ? "Try a different search term." : undefined}
            />
          ) : (
            <DataTable<PrizeRow>
              columns={prizeColumns}
              data={prizeRows}
              loading={loading}
              pageSize={PAGE_SIZE}
              hideToolbar
              emptyTitle={query ? "No matching prize payouts" : "No prize payouts recorded"}
              emptyDescription={query ? "Try a different search term." : undefined}
            />
          )}
          {total > 0 && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <p className="text-sm text-muted">
                Showing {rangeStart}–{rangeEnd} of {total}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page === 0 || loading}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                >
                  Previous
                </Button>
                <span className="text-sm tabular-nums text-muted">
                  Page {page + 1} / {pageCount}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page >= pageCount - 1 || loading}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}
    </RequirePermission>
  );
}

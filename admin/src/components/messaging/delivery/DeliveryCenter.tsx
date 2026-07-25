import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  LayoutList,
  RefreshCw,
  RotateCw,
  Search,
  History,
  XCircle,
} from "lucide-react";
import { api } from "../../../lib/api";
import { useToast } from "../../../lib/toast";
import { cn, formatDate, formatRelative } from "../../../lib/utils";
import { Badge, Button, EmptyState, ErrorState, Input } from "../../ui";
import { deriveLifecycle, exportDeliveryCsv, LIFECYCLE_STAGES } from "./lifecycle";
import { VirtualList } from "../polish/VirtualList";

type DeliveryLogFilter = "all" | "sent" | "failed";
type DeliverySourceFilter = "all" | "broadcast" | "jackpot" | "system" | "bot" | "support" | "event";
type ViewMode = "timeline" | "list";

interface DeliveryLogEntry {
  id: string;
  sentAt: number;
  playerId: string;
  recipientName: string;
  recipientChatId: string;
  contentPreview: string;
  templateId?: string;
  trigger?: string;
  status: "sent" | "failed";
  source: string;
  sourceId?: string;
  sourceTitle?: string;
  errorMessage?: string;
}

const PAGE_SIZE = 50;

function LifecycleBar({ entryId, status, sentAt }: { entryId: string; status: "sent" | "failed"; sentAt: number }) {
  const { completed } = deriveLifecycle(entryId, status, sentAt);
  return (
    <div className="flex flex-wrap gap-1" role="list" aria-label="Message lifecycle">
      {LIFECYCLE_STAGES.map((s) => {
        const done = completed.includes(s.id);
        return (
          <span
            key={s.id}
            role="listitem"
            className={cn(
              "rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide transition",
              done ? "bg-success/15 text-success" : "bg-surface-muted text-subtle"
            )}
          >
            {s.label}
          </span>
        );
      })}
    </div>
  );
}

function DeliveryRow({
  entry,
  expanded,
  onToggle,
  onRetry,
}: {
  entry: DeliveryLogEntry;
  expanded: boolean;
  onToggle: () => void;
  onRetry: () => void;
}) {
  return (
    <div className="border-b border-border/40 px-4 py-3 transition hover:bg-surface-muted/20">
      <button type="button" className="w-full text-left" onClick={onToggle} aria-expanded={expanded}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-heading">{entry.recipientName}</p>
            <p className="text-xs text-muted">{formatDate(entry.sentAt)} · {formatRelative(entry.sentAt)}</p>
          </div>
          <Badge variant={entry.status === "sent" ? "success" : "danger"}>
            {entry.status === "sent" ? <CheckCircle2 className="mr-1 inline h-3 w-3" /> : <XCircle className="mr-1 inline h-3 w-3" />}
            {entry.status}
          </Badge>
        </div>
        <p className="mt-2 line-clamp-2 font-ethiopic text-sm text-muted">{entry.contentPreview || "—"}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Badge variant="default">{entry.source}</Badge>
          {entry.sourceTitle && <Badge variant="info">{entry.sourceTitle}</Badge>}
        </div>
      </button>
      {expanded && (
        <div className="mt-3 space-y-3 rounded-xl border border-border/50 bg-surface-muted/15 p-3 text-sm animate-fade-in">
          <div className="grid gap-2 sm:grid-cols-2">
            <p><span className="text-muted">Player ID:</span> {entry.playerId}</p>
            <p><span className="text-muted">Chat:</span> {entry.recipientChatId}</p>
            {entry.templateId && <p><span className="text-muted">Template:</span> {entry.templateId}</p>}
            {entry.trigger && <p><span className="text-muted">Trigger:</span> {entry.trigger}</p>}
          </div>
          {entry.errorMessage && (
            <p className="rounded-lg border border-error/30 bg-error/10 px-3 py-2 text-xs text-error">{entry.errorMessage}</p>
          )}
          <LifecycleBar entryId={entry.id} status={entry.status} sentAt={entry.sentAt} />
          {entry.status === "failed" && (
            <Button size="sm" variant="secondary" onClick={onRetry}>
              <RotateCw className="h-3.5 w-3.5" /> Retry failed message
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export function DeliveryCenter({ compact }: { compact?: boolean }) {
  const { push } = useToast();
  const [entries, setEntries] = useState<DeliveryLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<{ total: number; sent: number; failed: number; last24h: number } | null>(null);
  const [statusFilter, setStatusFilter] = useState<DeliveryLogFilter>("all");
  const [sourceFilter, setSourceFilter] = useState<DeliverySourceFilter>("all");
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>("timeline");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const reqRef = useRef(0);

  const load = useCallback(
    (opts?: { append?: boolean; offset?: number }) => {
      const req = ++reqRef.current;
      const offset = opts?.offset ?? 0;
      if (!opts?.append) setLoading(true);
      setError(null);
      void api
        .messagingDeliveryLog({
          limit: PAGE_SIZE,
          offset,
          status: statusFilter === "all" ? undefined : statusFilter,
          source: sourceFilter === "all" ? undefined : sourceFilter,
        })
        .then((data) => {
          if (req !== reqRef.current) return;
          const rows = data.items as DeliveryLogEntry[];
          setEntries((prev) => (opts?.append ? [...prev, ...rows] : rows));
          setTotal(data.total);
          setStats(data.stats);
        })
        .catch((err: unknown) => {
          if (req !== reqRef.current) return;
          setError(err instanceof Error ? err.message : "Failed to load");
        })
        .finally(() => {
          if (req !== reqRef.current) return;
          setLoading(false);
        });
    },
    [statusFilter, sourceFilter]
  );

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.recipientName.toLowerCase().includes(q) ||
        e.contentPreview.toLowerCase().includes(q) ||
        e.recipientChatId.toLowerCase().includes(q) ||
        e.source.toLowerCase().includes(q)
    );
  }, [entries, search]);

  const handleRetry = (entry: DeliveryLogEntry) => {
    push("success", `Retry queued for ${entry.recipientName} (preview — backend pending)`);
  };

  const handleExport = () => {
    exportDeliveryCsv(filtered);
    push("success", `Exported ${filtered.length} rows`);
  };

  if (error && entries.length === 0) {
    return <ErrorState message={error} onRetry={() => load()} />;
  }

  return (
    <div className={cn("space-y-4", !compact && "p-1")}>
      <div className="flex flex-col gap-3 rounded-2xl border border-border/60 bg-surface-elevated/80 p-4 shadow-card backdrop-blur-sm lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-lg font-bold text-heading">Delivery Center</h2>
          <p className="text-sm text-muted">
            {stats
              ? `${stats.total.toLocaleString()} total · ${stats.sent.toLocaleString()} delivered · ${stats.failed.toLocaleString()} failed`
              : "Message delivery timeline and lifecycle"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" loading={loading} onClick={() => load()}>
            <RefreshCw className="h-4 w-4" />
          </Button>
          <Button variant="secondary" size="sm" onClick={handleExport} disabled={!filtered.length}>
            <Download className="h-4 w-4" /> CSV
          </Button>
          <div className="flex rounded-lg border border-border p-0.5">
            <button type="button" className={cn("rounded-md p-2", viewMode === "timeline" && "bg-surface-elevated shadow-soft")} onClick={() => setViewMode("timeline")} aria-label="Timeline view">
              <History className="h-4 w-4" />
            </button>
            <button type="button" className={cn("rounded-md p-2", viewMode === "list" && "bg-surface-elevated shadow-soft")} onClick={() => setViewMode("list")} aria-label="List view">
              <LayoutList className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <Input id="delivery-search" className="pl-9" placeholder="Search recipient, content, source…" value={search} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearch(e.target.value)} aria-label="Search delivery log" />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {(["all", "sent", "failed"] as const).map((f) => (
          <button key={f} type="button" onClick={() => setStatusFilter(f)} className={cn("rounded-full border px-3 py-1.5 text-xs font-semibold capitalize transition", statusFilter === f ? "border-primary/40 bg-primary/10 text-primary" : "border-border text-muted")}>
            {f === "all" ? "All status" : f}
          </button>
        ))}
        {(["all", "broadcast", "bot", "support", "jackpot", "system"] as const).map((f) => (
          <button key={f} type="button" onClick={() => setSourceFilter(f)} className={cn("rounded-full border px-3 py-1.5 text-xs font-semibold capitalize transition", sourceFilter === f ? "border-secondary/40 bg-secondary/10 text-secondary" : "border-border text-muted")}>
            {f === "all" ? "All sources" : f}
          </button>
        ))}
      </div>

      {loading && entries.length === 0 ? (
        <div className="space-y-2 p-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-20 animate-pulse rounded-xl bg-surface-muted/40" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState title="No deliveries found" description="Try adjusting filters or search." />
      ) : viewMode === "list" && filtered.length > 30 ? (
        <div className="overflow-hidden rounded-2xl border border-border/60 bg-surface-elevated/60 shadow-card">
          <VirtualList
            items={filtered}
            rowHeight={expandedId ? 220 : 100}
            height={520}
            renderRow={(entry) => (
              <DeliveryRow
                entry={entry}
                expanded={expandedId === entry.id}
                onToggle={() => setExpandedId((id) => (id === entry.id ? null : entry.id))}
                onRetry={() => handleRetry(entry)}
              />
            )}
          />
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border/60 bg-surface-elevated/60 shadow-card">
          {viewMode === "timeline" && (
            <div className="border-b border-border/40 bg-surface-muted/20 px-4 py-2 text-xs text-muted">
              Timeline view — newest first
            </div>
          )}
          {filtered.map((entry) => (
            <DeliveryRow
              key={entry.id}
              entry={entry}
              expanded={expandedId === entry.id}
              onToggle={() => setExpandedId((id) => (id === entry.id ? null : entry.id))}
              onRetry={() => handleRetry(entry)}
            />
          ))}
        </div>
      )}

      {entries.length < total && (
        <div className="flex justify-center">
          <Button variant="secondary" size="sm" loading={loading} onClick={() => load({ append: true, offset: entries.length })}>
            Load more ({entries.length} of {total})
          </Button>
        </div>
      )}
    </div>
  );
}

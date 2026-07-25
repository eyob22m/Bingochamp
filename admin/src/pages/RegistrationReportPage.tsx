import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, FileText, Printer, RefreshCw, UserCheck, UserPlus } from "lucide-react";
import { api } from "../lib/api";
import { formatDate, formatPhone } from "../lib/utils";
import { useToast } from "../lib/toast";
import { usePermissions } from "../lib/permissions";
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
  Select,
  StatCard,
  TableSkeleton,
  Textarea,
} from "../components/ui";
import { DataTable, type Column } from "../components/DataTable";

type StatusFilter = "all" | "success" | "failed";

const PAGE_SIZE = 100;

interface RegistrationRow {
  id: string;
  timestamp: number;
  playerId: string | null;
  telegramUserId: number | null;
  playerName: string;
  phone: string | null;
  status: "success" | "failed";
  failureReason: string | null;
  failureReasonLabel?: string;
  failureDetail: string | null;
  source: string;
}

interface Summary {
  total: number;
  successful: number;
  failed: number;
  successRate: number;
}

function dayStartMs(isoDate: string): number {
  const d = new Date(`${isoDate}T00:00:00`);
  return d.getTime();
}

function dayEndMs(isoDate: string): number {
  const d = new Date(`${isoDate}T23:59:59.999`);
  return d.getTime();
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysAgoIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function defaultFirstName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts[0] ?? "Player";
}

export function RegistrationReportPage() {
  const { push } = useToast();
  const { can } = usePermissions();
  const canApprove = can("users.*");
  const [fromDate, setFromDate] = useState(() => daysAgoIso(30));
  const [toDate, setToDate] = useState(() => todayIso());
  const [status, setStatus] = useState<StatusFilter>("all");
  const [rows, setRows] = useState<RegistrationRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [reviewRow, setReviewRow] = useState<RegistrationRow | null>(null);
  const [approvePhone, setApprovePhone] = useState("");
  const [approveFirstName, setApproveFirstName] = useState("");
  const [approveNote, setApproveNote] = useState("");
  const [approving, setApproving] = useState(false);
  const requestRef = useRef(0);

  const load = useCallback(
    (opts?: { append?: boolean }) => {
      const append = Boolean(opts?.append);
      const requestId = ++requestRef.current;
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      const offset = append ? rows.length : 0;
      void api
        .registrations({
          from: dayStartMs(fromDate),
          to: dayEndMs(toDate),
          status,
          limit: PAGE_SIZE,
          offset,
        })
        .then((data) => {
          if (requestId !== requestRef.current) return;
          const next = data.attempts as RegistrationRow[];
          setRows((prev) => (append ? [...prev, ...next] : next));
          setSummary(data.summary);
          setHasMore(Boolean(data.hasMore));
        })
        .catch((err) => {
          if (requestId !== requestRef.current) return;
          setError(err instanceof Error ? err.message : "Failed to load registration report");
        })
        .finally(() => {
          if (requestId !== requestRef.current) return;
          setLoading(false);
          setLoadingMore(false);
        });
    },
    [fromDate, toDate, status, rows.length]
  );

  useEffect(() => {
    setRows([]);
    load({ append: false });
    // Reset when filters change — intentionally omit `load` to avoid loop on rows.length
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromDate, toDate, status]);

  const openReview = useCallback((row: RegistrationRow) => {
    setReviewRow(row);
    setApprovePhone(row.phone ?? "");
    setApproveFirstName(defaultFirstName(row.playerName));
    setApproveNote("");
  }, []);

  const closeReview = useCallback(() => {
    if (approving) return;
    setReviewRow(null);
  }, [approving]);

  const handleApprove = useCallback(async () => {
    if (!reviewRow) return;
    setApproving(true);
    try {
      const result = await api.approveRegistration(reviewRow.id, {
        phone: approvePhone.trim() || undefined,
        firstName: approveFirstName.trim() || undefined,
        note: approveNote.trim() || undefined,
      });
      if (result.alreadyRegistered) {
        push("info", `Player ${result.playerId} was already registered.`);
      } else {
        push("success", `Registered ${result.playerId} · ${result.phone ?? "—"}`);
      }
      setReviewRow(null);
      load({ append: false });
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Approval failed");
    } finally {
      setApproving(false);
    }
  }, [reviewRow, approvePhone, approveFirstName, approveNote, push, load]);

  const columns = useMemo<Column<RegistrationRow>[]>(
    () => [
      {
        key: "playerName",
        header: "Name",
        render: (r) => <span className="font-semibold text-fg">{r.playerName}</span>,
      },
      {
        key: "phone",
        header: "Phone",
        render: (r) => (
          <span className="font-mono text-sm">{r.phone ? formatPhone(r.phone) : "—"}</span>
        ),
      },
      {
        key: "status",
        header: "Status",
        render: (r) => (
          <Badge variant={r.status === "success" ? "success" : "danger"}>
            {r.status === "success" ? "Success" : "Failed"}
          </Badge>
        ),
      },
      {
        key: "timestamp",
        header: "Registration Date",
        render: (r) => <span className="text-sm text-muted">{formatDate(r.timestamp)}</span>,
      },
      {
        key: "failureReason",
        header: "Failure Reason",
        render: (r) =>
          r.status === "failed" ? (
            <button
              type="button"
              className="text-left text-sm text-warning underline-offset-2 hover:underline"
              title={r.failureDetail ?? undefined}
              onClick={() => openReview(r)}
            >
              {r.failureReasonLabel || r.failureReason || "Unknown"}
            </button>
          ) : (
            <span className="text-muted">—</span>
          ),
      },
      {
        key: "actions",
        header: "",
        render: (r) =>
          r.status === "failed" && canApprove ? (
            <Button size="sm" variant="secondary" onClick={() => openReview(r)}>
              <UserCheck className="h-3.5 w-3.5" />
              Review
            </Button>
          ) : null,
      },
    ],
    [canApprove, openReview]
  );

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const blob = (await api.registrationsExport({
        from: dayStartMs(fromDate),
        to: dayEndMs(toDate),
        status,
        format: "csv",
      })) as Blob;
      downloadBlob(blob, `bingo-champ-registrations-${fromDate}_to_${toDate}.csv`);
      push("success", "CSV downloaded");
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Export failed");
    } finally {
      setExporting(false);
    }
  };

  const dateRangeLabel = `${fromDate} → ${toDate}`;

  if (loading && !summary) return <TableSkeleton rows={10} cols={5} />;

  return (
    <div className="space-y-6 print:space-y-4">
      <div className="print:hidden">
        <PageHeader
          title="Registration Report"
          description="Track successful and failed player registration attempts"
          action={
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => load({ append: false })}>
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </Button>
              <Button size="sm" variant="secondary" disabled={exporting} onClick={() => void handleExportCsv()}>
                <Download className="h-3.5 w-3.5" />
                CSV
              </Button>
              <Button size="sm" variant="secondary" onClick={() => window.print()}>
                <Printer className="h-3.5 w-3.5" />
                PDF
              </Button>
            </div>
          }
        />
      </div>

      {/* Print / PDF header */}
      <div className="hidden print:block">
        <h1 className="text-2xl font-black text-black">BingoChamp Registration Report</h1>
        <p className="mt-1 text-sm text-black/70">Date range: {dateRangeLabel}</p>
        <p className="text-sm text-black/70">Total attempts: {summary?.total ?? 0}</p>
      </div>

      <div className="print:hidden flex flex-wrap items-end gap-3 rounded-xl border border-border bg-surface-elevated p-4">
        <div>
          <Label htmlFor="reg-from">From</Label>
          <Input
            id="reg-from"
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="mt-1"
          />
        </div>
        <div>
          <Label htmlFor="reg-to">To</Label>
          <Input
            id="reg-to"
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="mt-1"
          />
        </div>
        <div>
          <Label htmlFor="reg-status">Status</Label>
          <Select
            id="reg-status"
            value={status}
            onChange={(e) => setStatus(e.target.value as StatusFilter)}
            className="mt-1"
          >
            <option value="all">All</option>
            <option value="success">Success</option>
            <option value="failed">Failed</option>
          </Select>
        </div>
        <Button onClick={() => load({ append: false })}>Apply filters</Button>
      </div>

      {error && <ErrorState message={error} onRetry={() => load({ append: false })} />}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total attempts"
          value={String(summary?.total ?? 0)}
          icon={<UserPlus className="h-4 w-4" />}
        />
        <StatCard
          label="Successful"
          value={String(summary?.successful ?? 0)}
          tone="success"
          icon={<FileText className="h-4 w-4" />}
        />
        <StatCard
          label="Failed"
          value={String(summary?.failed ?? 0)}
          tone={summary && summary.failed > 0 ? "danger" : "default"}
        />
        <StatCard
          label="Success rate"
          value={`${summary?.successRate ?? 0}%`}
          tone={(summary?.successRate ?? 0) >= 80 ? "success" : "warning"}
        />
      </div>

      <Card
        title="Registration attempts"
        subtitle={`${rows.length} of ${summary?.total ?? rows.length} · ${dateRangeLabel}`}
      >
        {rows.length === 0 ? (
          <EmptyState title="No registration attempts" description="Try widening the date range or status filter." />
        ) : (
          <>
            <DataTable
              data={rows}
              columns={columns}
              pageSize={25}
              loading={loading}
              searchPlaceholder="Search name or phone…"
              searchFn={(r, q) =>
                r.playerName.toLowerCase().includes(q) ||
                (r.phone ?? "").includes(q) ||
                (r.failureReasonLabel ?? "").toLowerCase().includes(q)
              }
              emptyTitle="No registration attempts"
              emptyDescription="Try widening the date range or status filter."
            />
            {hasMore && (
              <div className="mt-4 flex justify-center">
                <Button variant="secondary" loading={loadingMore} onClick={() => load({ append: true })}>
                  Load more
                </Button>
              </div>
            )}
          </>
        )}
      </Card>

      <Modal
        open={reviewRow !== null}
        onClose={closeReview}
        title="Review failed registration"
        size="lg"
        footer={
          reviewRow && canApprove ? (
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" disabled={approving} onClick={closeReview}>
                Cancel
              </Button>
              <Button
                loading={approving}
                disabled={!reviewRow.telegramUserId}
                onClick={() => void handleApprove()}
              >
                Approve registration
              </Button>
            </div>
          ) : undefined
        }
      >
        {reviewRow && (
          <div className="space-y-4 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">Player</p>
                <p className="mt-1 font-semibold text-fg">{reviewRow.playerName}</p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">Attempt date</p>
                <p className="mt-1 text-fg">{formatDate(reviewRow.timestamp)}</p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">Telegram ID</p>
                <p className="mt-1 font-mono text-fg">
                  {reviewRow.telegramUserId ?? "—"}
                  {reviewRow.playerId && (
                    <span className="ml-2 text-muted">({reviewRow.playerId})</span>
                  )}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">Source</p>
                <p className="mt-1 text-fg">{reviewRow.source}</p>
              </div>
            </div>

            <div className="rounded-lg border border-warning/30 bg-warning/10 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-warning">Failure cause</p>
              <p className="mt-1 font-semibold text-fg">
                {reviewRow.failureReasonLabel || reviewRow.failureReason || "Unknown"}
              </p>
              {reviewRow.failureDetail && (
                <p className="mt-2 whitespace-pre-wrap text-muted">{reviewRow.failureDetail}</p>
              )}
            </div>

            {!reviewRow.telegramUserId && (
              <p className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-danger">
                This attempt has no Telegram user ID — it cannot be approved manually.
              </p>
            )}

            {reviewRow.failureReason === "duplicate_phone" && (
              <p className="rounded-lg border border-border bg-surface-muted/40 p-3 text-muted">
                Phone is already linked to another account. Change the phone below only if you verified
                this player owns a different number.
              </p>
            )}

            {canApprove && reviewRow.telegramUserId && (
              <>
                <div>
                  <Label htmlFor="approve-phone">Phone (09XXXXXXXX)</Label>
                  <Input
                    id="approve-phone"
                    className="mt-1 font-mono"
                    value={approvePhone}
                    onChange={(e) => setApprovePhone(e.target.value)}
                    placeholder="0912345678"
                  />
                </div>
                <div>
                  <Label htmlFor="approve-first-name">Display first name</Label>
                  <Input
                    id="approve-first-name"
                    className="mt-1"
                    value={approveFirstName}
                    onChange={(e) => setApproveFirstName(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="approve-note">Admin note (optional)</Label>
                  <Textarea
                    id="approve-note"
                    className="mt-1"
                    rows={2}
                    value={approveNote}
                    onChange={(e) => setApproveNote(e.target.value)}
                    placeholder="Why this registration was approved manually…"
                  />
                </div>
              </>
            )}
          </div>
        )}
      </Modal>

      {/* Print summary footer */}
      <div className="hidden print:block border-t border-black/20 pt-4 text-sm text-black">
        <p>
          <strong>Summary:</strong> Successful {summary?.successful ?? 0} · Failed {summary?.failed ?? 0} ·
          Success rate {summary?.successRate ?? 0}%
        </p>
        <p className="mt-1 text-black/60">Generated {new Date().toLocaleString()}</p>
      </div>
    </div>
  );
}

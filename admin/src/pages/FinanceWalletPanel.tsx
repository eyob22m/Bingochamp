import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { formatDate, formatEtb } from "../lib/utils";
import { useToast } from "../lib/toast";
import { useConfirm } from "../lib/confirm";
import { usePermissions } from "../lib/permissions";
import {
  Badge,
  Button,
  Card,
  Input,
  Label,
  Modal,
  SectionTitle,
} from "../components/ui";
import { DataTable, type Column } from "../components/DataTable";
import { PlayerProfileModal } from "../components/PlayerProfileModal";

export type WalletOpsTab = "deposits" | "payouts" | "ledger" | "audit";

interface Deposit {
  id: string;
  playerId: string;
  playerName: string;
  amount: number;
  method: string;
  status: string;
  createdAt: number;
  verificationStatus?: string;
  verificationNote?: string;
  extractedTxId?: string;
  providerVerified?: boolean;
  transactionReference?: string;
}

interface Withdrawal {
  id: string;
  playerId: string;
  amount: number;
  method: string;
  receiverNumber?: string;
  status: string;
  createdAt: number;
  payoutTxnId?: string;
  verificationStatus?: string;
  verifiedAt?: number;
}

interface LedgerRow {
  id: string;
  playerId: string;
  type: string;
  amount: number;
  rake?: number;
  status?: string;
  note?: string;
  createdAt: number;
}

interface AuditRow {
  id: string;
  adminEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  createdAt: number;
}

const FINANCE_ACTIONS = new Set([
  "approve_deposit",
  "reject_deposit",
  "approve_withdrawal",
  "reject_withdrawal",
  "adjust_balance",
]);

export function FinanceWalletPanel({ tab }: { tab: WalletOpsTab }) {
  const { push } = useToast();
  const { confirm } = useConfirm();
  const { can } = usePermissions();
  const canWrite = can("wallet.*");

  const [depositStatus, setDepositStatus] = useState("pending");
  const [withdrawStatus, setWithdrawStatus] = useState("open");
  const [deposits, setDeposits] = useState<Deposit[]>([]);
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [acting, setActing] = useState<string | null>(null);
  const [proofId, setProofId] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [rejectTarget, setRejectTarget] = useState<{ type: "dep" | "wd"; id: string } | null>(null);
  const [profilePlayer, setProfilePlayer] = useState<{
    playerId: string;
    titleHint?: string;
    kind: "deposit" | "payout";
    requestId: string;
  } | null>(null);

  const load = useCallback(async (opts?: { soft?: boolean }) => {
    const soft = opts?.soft !== false;
    const empty =
      (tab === "deposits" && deposits.length === 0) ||
      (tab === "payouts" && withdrawals.length === 0) ||
      (tab === "ledger" && ledger.length === 0) ||
      (tab === "audit" && auditLogs.length === 0);
    if (!soft || empty) setLoading(true);
    setLoadError(null);
    try {
      const tasks: Promise<unknown>[] = [];
      if (tab === "deposits") tasks.push(api.deposits(depositStatus));
      else if (tab === "payouts") tasks.push(api.withdrawals(withdrawStatus));
      else if (tab === "ledger") tasks.push(api.ledger(150));
      else tasks.push(api.activityLogs({ limit: 100 }));

      const results = await Promise.all(tasks);
      if (tab === "deposits") setDeposits(results[0] as Deposit[]);
      else if (tab === "payouts") setWithdrawals(results[0] as Withdrawal[]);
      else if (tab === "ledger") setLedger(results[0] as LedgerRow[]);
      else {
        const logs = results[0] as { items: AuditRow[] };
        setAuditLogs(logs.items.filter((l) => FINANCE_ACTIONS.has(l.action)));
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load wallet data");
    } finally {
      setLoading(false);
    }
  }, [tab, depositStatus, withdrawStatus, deposits.length, withdrawals.length, ledger.length, auditLogs.length]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (cancelled) return;
      await load({ soft: false });
    })();
    const id = setInterval(() => {
      if (!cancelled) void load({ soft: true });
    }, 30000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
    // Re-fetch when tab/filters change; load identity changes with those deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, depositStatus, withdrawStatus]);

  const statusBadge = (s: string) => {
    const v =
      s === "approved" ? "success" :
      s === "pending" || s === "paying" ? "warning" :
      "danger";
    return <Badge variant={v}>{s}</Badge>;
  };

  const verificationBadgeVariant = (s: string): "success" | "warning" | "danger" | "info" | "default" => {
    if (s === "verified") return "success";
    if (s === "processing" || s === "pending") return "warning";
    if (s === "failed") return "danger";
    return "info";
  };

  const txBadge = (type: string) => {
    const v =
      type === "deposit" || type === "game_win" || type === "jackpot_prize"
        ? "success"
        : type === "withdraw" || type === "game_loss"
          ? "info"
          : "default";
    return <Badge variant={v}>{type.replace(/_/g, " ")}</Badge>;
  };

  const approveDeposit = async (id: string) => {
    const ok = await confirm({
      title: "Approve deposit",
      message: "Credit this amount to the player's wallet?",
      confirmLabel: "Approve",
    });
    if (!ok) return;
    setActing(id);
    try {
      await api.approveDeposit(id);
      push("success", "Deposit approved");
      await load();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed");
    } finally {
      setActing(null);
    }
  };

  const submitReject = async () => {
    if (!rejectTarget) return;
    setActing(rejectTarget.id);
    try {
      if (rejectTarget.type === "dep") await api.rejectDeposit(rejectTarget.id, rejectNote || undefined);
      else await api.rejectWithdrawal(rejectTarget.id, rejectNote || undefined);
      push("success", "Request rejected");
      setRejectTarget(null);
      setRejectNote("");
      await load();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed");
    } finally {
      setActing(null);
    }
  };

  const approveWithdrawal = async (id: string) => {
    const ok = await confirm({
      title: "Confirm payout",
      message: "Confirm you have sent funds to the player externally?",
      confirmLabel: "Mark as paid",
    });
    if (!ok) return;
    setActing(id);
    try {
      await api.approveWithdrawal(id);
      push("success", "Payout marked as paid");
      await load();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed");
    } finally {
      setActing(null);
    }
  };

  const depositColumns: Column<Deposit>[] = [
    {
      key: "player",
      header: "Player",
      sortable: true,
      sortValue: (r) => r.playerName,
      render: (r) => (
        <button
          type="button"
          className="text-left"
          onClick={() =>
            setProfilePlayer({
              playerId: r.playerId,
              titleHint: r.playerName,
              kind: "deposit",
              requestId: r.id,
            })
          }
        >
          <p className="font-medium text-fg hover:text-secondary">{r.playerName}</p>
          <p className="font-mono text-[10px] text-muted">{r.playerId}</p>
        </button>
      ),
    },
    { key: "amount", header: "Amount", sortable: true, sortValue: (r) => r.amount, render: (r) => <span className="font-semibold text-accent">{formatEtb(r.amount)}</span> },
    { key: "method", header: "Method", render: (r) => r.method },
    {
      key: "verification",
      header: "Verification",
      render: (r) => (
        <div className="max-w-[12rem]">
          {r.verificationStatus ? (
            <Badge variant={verificationBadgeVariant(r.verificationStatus)}>{r.verificationStatus}</Badge>
          ) : (
            <span className="text-muted">—</span>
          )}
          {r.extractedTxId && (
            <p className="mt-0.5 truncate font-mono text-[10px] text-muted" title={r.extractedTxId}>
              {r.extractedTxId}
            </p>
          )}
          {r.verificationNote && r.status === "pending" && (
            <p className="mt-0.5 line-clamp-2 text-[10px] text-subtle">{r.verificationNote}</p>
          )}
        </div>
      ),
    },
    { key: "status", header: "Status", render: (r) => statusBadge(r.status) },
    { key: "date", header: "Submitted", sortable: true, sortValue: (r) => r.createdAt, render: (r) => formatDate(r.createdAt) },
    {
      key: "actions",
      header: "",
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              setProfilePlayer({
                playerId: r.playerId,
                titleHint: r.playerName,
                kind: "deposit",
                requestId: r.id,
              })
            }
          >
            Detail
          </Button>
          {r.status === "pending" && canWrite ? (
            <>
              <Button size="sm" variant="ghost" onClick={() => setProofId(r.id)}>Proof</Button>
              <Button size="sm" loading={acting === r.id} onClick={() => void approveDeposit(r.id)}>Approve</Button>
              <Button size="sm" variant="danger" onClick={() => setRejectTarget({ type: "dep", id: r.id })}>Reject</Button>
            </>
          ) : null}
        </div>
      ),
    },
  ];

  const withdrawalColumns: Column<Withdrawal>[] = [
    {
      key: "player",
      header: "Player",
      sortable: true,
      sortValue: (r) => r.playerId,
      render: (r) => (
        <button
          type="button"
          className="text-left"
          onClick={() =>
            setProfilePlayer({
              playerId: r.playerId,
              kind: "payout",
              requestId: r.id,
            })
          }
        >
          <p className="font-mono text-xs text-fg hover:text-secondary">{r.playerId}</p>
        </button>
      ),
    },
    { key: "amount", header: "Payout", sortable: true, sortValue: (r) => r.amount, render: (r) => <span className="font-semibold text-accent">{formatEtb(r.amount)}</span> },
    { key: "receiver", header: "Receiver #", sortable: true, sortValue: (r) => r.receiverNumber ?? "", render: (r) => <span className="font-mono text-xs">{r.receiverNumber ?? "—"}</span> },
    { key: "method", header: "Method", render: (r) => r.method },
    { key: "status", header: "Status", render: (r) => (
      <div className="flex flex-col gap-0.5">
        {statusBadge(r.status)}
        {r.verificationStatus === "verified" && r.payoutTxnId ? (
          <span className="font-mono text-[10px] text-muted">SMS · {r.payoutTxnId}</span>
        ) : r.verificationStatus === "manual" ? (
          <span className="text-[10px] text-muted">manual</span>
        ) : null}
      </div>
    ) },
    { key: "date", header: "Requested", sortable: true, sortValue: (r) => r.createdAt, render: (r) => formatDate(r.createdAt) },
    {
      key: "actions",
      header: "",
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              setProfilePlayer({
                playerId: r.playerId,
                kind: "payout",
                requestId: r.id,
              })
            }
          >
            Detail
          </Button>
          {(r.status === "pending" || r.status === "paying") && canWrite ? (
            <>
              <Button size="sm" loading={acting === r.id} onClick={() => void approveWithdrawal(r.id)}>Mark paid</Button>
              <Button size="sm" variant="danger" onClick={() => setRejectTarget({ type: "wd", id: r.id })}>Reject</Button>
            </>
          ) : null}
        </div>
      ),
    },
  ];

  const ledgerColumns: Column<LedgerRow>[] = [
    { key: "player", header: "Player", sortable: true, sortValue: (r) => r.playerId, render: (r) => <span className="font-mono text-xs">{r.playerId}</span> },
    { key: "type", header: "Type", sortable: true, sortValue: (r) => r.type, render: (r) => txBadge(r.type) },
    {
      key: "amount",
      header: "Wallet amount",
      sortable: true,
      sortValue: (r) => r.amount,
      render: (r) => (
        <span
          className={
            r.type === "game_win" || r.type === "jackpot_prize"
              ? "font-semibold text-accent"
              : r.type === "game_loss"
                ? "font-semibold text-fg"
                : ""
          }
        >
          {r.type === "game_loss" ? "−" : r.type === "game_win" || r.type === "jackpot_prize" ? "+" : ""}
          {formatEtb(r.amount)}
        </span>
      ),
    },
    {
      key: "rake",
      header: "Rake (per stake)",
      sortable: true,
      sortValue: (r) => r.rake ?? 0,
      render: (r) =>
        r.rake != null && r.rake > 0 ? (
          <span className="font-semibold text-primary">{formatEtb(r.rake)}</span>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    { key: "status", header: "Status", render: (r) => (r.status ? statusBadge(r.status) : "—") },
    { key: "note", header: "Note", render: (r) => <span className="max-w-[140px] truncate text-xs text-muted">{r.note ?? "—"}</span> },
    { key: "date", header: "Date", sortable: true, sortValue: (r) => r.createdAt, render: (r) => formatDate(r.createdAt) },
  ];

  const auditColumns: Column<AuditRow>[] = [
    { key: "admin", header: "Administrator", sortable: true, sortValue: (r) => r.adminEmail, render: (r) => r.adminEmail },
    { key: "action", header: "Action", sortable: true, sortValue: (r) => r.action, render: (r) => <Badge variant="info">{r.action.replace(/_/g, " ")}</Badge> },
    { key: "target", header: "Target", render: (r) => <span className="font-mono text-xs">{r.targetType}/{r.targetId}</span> },
    { key: "when", header: "When", sortable: true, sortValue: (r) => r.createdAt, render: (r) => formatDate(r.createdAt) },
  ];


  return (
    <>
      {loadError && (
        <div className="mb-4 rounded-xl border border-warning/25 bg-warning/10 px-4 py-3 text-sm text-fg">
          Refresh error: {loadError}
          <Button size="sm" variant="ghost" className="ml-2" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      )}

      {tab === "deposits" && (
        <Card title="Deposit requests" subtitle="TeleBirr / CBE proof review and approval">
          <div className="mb-4 flex flex-wrap gap-2">
            {["pending", "approved", "rejected"].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setDepositStatus(s)}
                className={`admin-pill px-3 py-1.5 capitalize ${depositStatus === s ? "admin-pill-active" : "hover:bg-surface-muted"}`}
              >
                {s}
              </button>
            ))}
          </div>
          <DataTable
            data={deposits}
            columns={depositColumns}
            loading={loading}
            pageSize={10}
            searchFn={(r, q) => r.playerName.toLowerCase().includes(q) || r.playerId.includes(q)}
            searchPlaceholder="Search deposits…"
            emptyTitle="No deposit requests"
          />
        </Card>
      )}

      {tab === "payouts" && (
        <Card title="Withdrawal payouts" subtitle="Pay via Telebirr — gateway SMS auto-marks Paid when phone + amount match">
          <div className="mb-4 flex flex-wrap gap-2">
            {[
              { id: "open", label: "queue" },
              { id: "pending", label: "pending" },
              { id: "paying", label: "paying" },
              { id: "approved", label: "approved" },
              { id: "rejected", label: "rejected" },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setWithdrawStatus(s.id)}
                className={`admin-pill px-3 py-1.5 capitalize ${withdrawStatus === s.id ? "admin-pill-active" : "hover:bg-surface-muted"}`}
              >
                {s.label}
              </button>
            ))}
          </div>
          <DataTable
            data={withdrawals}
            columns={withdrawalColumns}
            loading={loading}
            pageSize={10}
            searchFn={(r, q) =>
              r.playerId.toLowerCase().includes(q) ||
              (r.receiverNumber?.toLowerCase().includes(q) ?? false)
            }
            searchPlaceholder="Search payouts…"
            emptyTitle="No withdrawal requests"
          />
        </Card>
      )}

      {tab === "ledger" && (
        <Card
          title="Transaction ledger"
          subtitle="Amount = wallet credit or debit. Rake applies to every stake; prize rows show net payout only."
        >
          <DataTable
            data={ledger}
            columns={ledgerColumns}
            loading={loading}
            pageSize={15}
            searchFn={(r, q) => r.playerId.includes(q) || r.type.includes(q) || (r.note?.includes(q) ?? false)}
            searchPlaceholder="Search ledger…"
            emptyTitle="No transactions"
          />
        </Card>
      )}

      {tab === "audit" && (
        <Card title="Financial audit log" subtitle="Wallet approvals, rejections, and balance adjustments">
          <SectionTitle>Recent finance actions</SectionTitle>
          <DataTable
            data={auditLogs}
            columns={auditColumns}
            loading={loading}
            pageSize={15}
            searchFn={(r, q) => r.adminEmail.includes(q) || r.action.includes(q) || r.targetId.includes(q)}
            searchPlaceholder="Search audit log…"
            emptyTitle="No finance audit entries"
          />
          <Link to="/activity" className="mt-4 inline-flex text-sm font-semibold text-secondary hover:underline">
            View all activity logs →
          </Link>
        </Card>
      )}

      <Modal open={Boolean(proofId)} onClose={() => setProofId(null)} title="Payment proof">
        {proofId && (
          <img
            src={api.proofUrl(proofId)}
            alt="Proof"
            className="max-h-96 w-full rounded-xl border border-border object-contain bg-surface-muted"
          />
        )}
      </Modal>

      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Reject request"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRejectTarget(null)}>Cancel</Button>
            <Button variant="danger" loading={acting === rejectTarget?.id} onClick={() => void submitReject()}>
              Reject
            </Button>
          </>
        }
      >
        <Label>Reason (optional)</Label>
        <Input placeholder="Reason shown in audit trail" value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} />
      </Modal>

      <PlayerProfileModal
        open={Boolean(profilePlayer)}
        playerId={profilePlayer?.playerId ?? null}
        titleHint={profilePlayer?.titleHint}
        onClose={() => setProfilePlayer(null)}
        context={
          profilePlayer
            ? (() => {
                if (profilePlayer.kind === "deposit") {
                  const dep = deposits.find((d) => d.id === profilePlayer.requestId);
                  if (!dep) return null;
                  return (
                    <div className="admin-inset-panel space-y-2 p-3">
                      <p className="text-xs font-bold uppercase tracking-wide text-muted">Deposit request</p>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-lg font-bold text-accent">{formatEtb(dep.amount)}</span>
                        {statusBadge(dep.status)}
                        <Badge variant="default">{dep.method}</Badge>
                        {dep.verificationStatus && (
                          <Badge variant={verificationBadgeVariant(dep.verificationStatus)}>
                            {dep.verificationStatus}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted">Submitted {formatDate(dep.createdAt)}</p>
                      {dep.extractedTxId && (
                        <p className="font-mono text-[11px] text-muted">Tx: {dep.extractedTxId}</p>
                      )}
                      {dep.verificationNote && (
                        <p className="text-xs text-subtle">{dep.verificationNote}</p>
                      )}
                      {dep.status === "pending" && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          <Button size="sm" variant="ghost" onClick={() => setProofId(dep.id)}>
                            View proof
                          </Button>
                          {canWrite && (
                            <>
                              <Button
                                size="sm"
                                loading={acting === dep.id}
                                onClick={() => void approveDeposit(dep.id)}
                              >
                                Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="danger"
                                onClick={() => setRejectTarget({ type: "dep", id: dep.id })}
                              >
                                Reject
                              </Button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                }
                const wd = withdrawals.find((w) => w.id === profilePlayer.requestId);
                if (!wd) return null;
                return (
                  <div className="admin-inset-panel space-y-2 p-3">
                    <p className="text-xs font-bold uppercase tracking-wide text-muted">Payout request</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg font-bold text-accent">{formatEtb(wd.amount)}</span>
                      {statusBadge(wd.status)}
                      <Badge variant="default">{wd.method}</Badge>
                    </div>
                    <p className="text-xs text-muted">
                      Receiver <span className="font-mono">{wd.receiverNumber ?? "—"}</span> ·{" "}
                      {formatDate(wd.createdAt)}
                    </p>
                    {wd.payoutTxnId && (
                      <p className="font-mono text-[11px] text-muted">Payout Tx: {wd.payoutTxnId}</p>
                    )}
                    {(wd.status === "pending" || wd.status === "paying") && canWrite && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button
                          size="sm"
                          loading={acting === wd.id}
                          onClick={() => void approveWithdrawal(wd.id)}
                        >
                          Mark paid
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => setRejectTarget({ type: "wd", id: wd.id })}
                        >
                          Reject
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })()
            : null
        }
      />
    </>
  );
}

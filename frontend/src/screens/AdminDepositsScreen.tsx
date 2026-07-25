import { useCallback, useEffect, useState } from "react";
import {
  approveDeposit,
  fetchAdminDeposits,
  proofUrl,
  rejectDeposit,
  type DepositRequest,
} from "../lib/walletApi";

function formatWhen(ts: number) {
  return new Intl.DateTimeFormat("en-ET", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ts));
}

export function AdminDepositsScreen() {
  const [adminKey, setAdminKey] = useState(() => sessionStorage.getItem("bingo-admin-key") ?? "");
  const [authenticated, setAuthenticated] = useState(false);
  const [deposits, setDeposits] = useState<DepositRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!adminKey) return;
    setLoading(true);
    setError(null);
    try {
      const list = await fetchAdminDeposits(adminKey, "pending");
      setDeposits(list);
      setAuthenticated(true);
      sessionStorage.setItem("bingo-admin-key", adminKey);
    } catch (err) {
      setAuthenticated(false);
      setError(err instanceof Error ? err.message : "Failed to load deposits");
    } finally {
      setLoading(false);
    }
  }, [adminKey]);

  useEffect(() => {
    if (adminKey) void load();
  }, [adminKey, load]);

  const handleApprove = async (id: string) => {
    setActingId(id);
    try {
      await approveDeposit(adminKey, id);
      setDeposits((prev) => prev.filter((d) => d.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Approve failed");
    } finally {
      setActingId(null);
    }
  };

  const handleReject = async (id: string) => {
    const note = window.prompt("Rejection reason (optional):") ?? undefined;
    setActingId(id);
    try {
      await rejectDeposit(adminKey, id, note);
      setDeposits((prev) => prev.filter((d) => d.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reject failed");
    } finally {
      setActingId(null);
    }
  };

  if (!authenticated) {
    return (
      <div className="mx-auto flex min-h-app max-w-lg flex-col items-center justify-center bg-app-bg px-6">
        <div className="app-card w-full max-w-sm p-6">
          <h1 className="text-xl font-black text-heading">Deposit Admin</h1>
          <p className="mt-2 text-sm text-muted">
            Enter admin key to review pending bank / mobile money deposits.
          </p>
          <input
            type="password"
            value={adminKey}
            onChange={(e) => setAdminKey(e.target.value)}
            placeholder="Admin secret"
            className="app-input mt-4 w-full px-3 py-3 text-sm focus:border-gold/40"
          />
          {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
          <button
            type="button"
            onClick={() => void load()}
            disabled={!adminKey || loading}
            className="mt-4 w-full rounded-xl bg-gold py-3 text-sm font-black text-slate-900 disabled:opacity-50"
          >
            {loading ? "Loading…" : "Sign in"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto min-h-app max-w-lg bg-app-bg pb-8">
      <div className="sticky top-0 z-10 border-b border-border bg-surface-elevated/95 px-4 py-4 backdrop-blur-md">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-black text-heading">Pending Deposits</h1>
            <p className="text-[11px] text-subtle">{deposits.length} awaiting review</p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="rounded-lg border border-border px-3 py-1.5 text-xs font-bold text-gold"
          >
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <p className="mx-4 mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
          {error}
        </p>
      )}

      <div className="space-y-4 px-4 pt-4">
        {deposits.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border py-16 text-center">
            <p className="text-3xl">✓</p>
            <p className="mt-2 text-sm font-semibold text-muted">No pending deposits</p>
          </div>
        ) : (
          deposits.map((dep) => (
            <div
              key={dep.id}
              className="app-card overflow-hidden"
            >
              {dep.proofFile ? (
                <img
                  src={proofUrl(dep.id)}
                  alt="Payment proof"
                  className="max-h-56 w-full bg-surface-muted object-contain dark:bg-black/40"
                />
              ) : (
                <div className="border-b border-border-faint bg-surface-muted/40 px-4 py-6 text-center">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-subtle">Transaction reference</p>
                  <p className="mt-2 break-all font-mono text-sm font-bold text-heading">
                    {dep.transactionReference || "—"}
                  </p>
                </div>
              )}
              <div className="space-y-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-black text-heading">{dep.playerName}</p>
                    <p className="text-[10px] text-subtle">{dep.playerId}</p>
                  </div>
                  <p className="text-lg font-black text-gold">
                    {dep.amount} ETB
                  </p>
                </div>
                <p className="text-xs text-muted">
                  {dep.method} · {formatWhen(dep.createdAt)}
                </p>
                {dep.transactionReference && (
                  <p className="break-all rounded-lg bg-surface-muted/50 px-2 py-1.5 font-mono text-[11px] text-heading">
                    {dep.transactionReference}
                  </p>
                )}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleReject(dep.id)}
                    disabled={actingId === dep.id}
                    className="rounded-xl border border-red-500/30 bg-red-500/10 py-2.5 text-xs font-black text-red-300"
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleApprove(dep.id)}
                    disabled={actingId === dep.id}
                    className="rounded-xl bg-emerald-500 py-2.5 text-xs font-black text-slate-900"
                  >
                    Approve & credit
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

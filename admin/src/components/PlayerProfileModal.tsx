import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Copy,
  Gamepad2,
  Trophy,
  User,
  Users,
  Wallet,
} from "lucide-react";
import { api } from "../lib/api";
import { copyText, formatDate, formatEtb, formatPhone, formatRelative } from "../lib/utils";
import { useToast } from "../lib/toast";
import { usePermissions } from "../lib/permissions";
import {
  Badge,
  Button,
  EmptyState,
  Modal,
  SectionTitle,
  TableWrap,
} from "./ui";

export interface PlayerProfileDetail {
  playerId: string;
  balance: number;
  withdrawableBalance: number;
  bonusBalance: number;
  suspended: boolean;
  registered: boolean;
  isOnline: boolean;
  telegramUserId: number | null;
  suspension: {
    reason: string;
    suspendedBy: string;
    suspendedAt: number;
  } | null;
  profile: {
    playerId: string;
    phone: string;
    firstName: string;
    lastName?: string;
    username?: string;
    registeredAt: number;
    telegramUserId: number;
  } | null;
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
    referredPlayers?: {
      playerId: string;
      displayName: string;
      joinedAt: number;
      gamesPlayed: number;
      totalDeposited: number;
    }[];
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
  };
  gameWins: {
    id?: string;
    roundNumber: number;
    prizePool: number;
    pattern: string;
    endedAt: number;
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

function txVariant(type: string, status?: string) {
  if (status === "pending") return "warning" as const;
  if (status === "rejected") return "danger" as const;
  if (type === "deposit" || type === "game_win" || type === "deposit_bonus" || type === "jackpot_prize")
    return "success" as const;
  if (type === "withdraw" || type === "game_loss") return "info" as const;
  return "default" as const;
}

function displayNameFromDetail(detail: PlayerProfileDetail): string {
  const p = detail.profile;
  if (p) {
    const name = [p.firstName, p.lastName].filter(Boolean).join(" ").trim();
    if (name) return name;
    if (p.username) return `@${p.username}`;
  }
  return detail.playerId;
}

export function PlayerProfileModal({
  open,
  playerId,
  titleHint,
  context,
  onClose,
  footerExtra,
}: {
  open: boolean;
  playerId: string | null;
  titleHint?: string;
  context?: ReactNode;
  onClose: () => void;
  footerExtra?: ReactNode;
}) {
  const { push } = useToast();
  const navigate = useNavigate();
  const { can } = usePermissions();
  const canOpenUsers = can("users.read") || can("*.read");

  const [detail, setDetail] = useState<PlayerProfileDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [profileTab, setProfileTab] = useState<ProfileTab>("overview");
  const [txFilter, setTxFilter] = useState<TxFilter>("all");
  const [activePlayerId, setActivePlayerId] = useState<string | null>(null);

  const load = useCallback(
    async (id: string) => {
      setLoading(true);
      setDetail(null);
      setProfileTab("overview");
      setTxFilter("all");
      try {
        const d = (await api.user(id)) as PlayerProfileDetail;
        setDetail(d);
        setActivePlayerId(id);
      } catch (err) {
        push("error", err instanceof Error ? err.message : "Failed to load player profile");
        onClose();
      } finally {
        setLoading(false);
      }
    },
    [onClose, push]
  );

  useEffect(() => {
    if (!open || !playerId) {
      setDetail(null);
      setActivePlayerId(null);
      return;
    }
    void load(playerId);
  }, [open, playerId, load]);

  const filteredTransactions = useMemo(() => {
    if (!detail) return [];
    const txs = detail.snapshot.transactions;
    if (txFilter === "all") return txs;
    if (txFilter === "deposit") return txs.filter((t) => t.type.includes("deposit"));
    if (txFilter === "withdraw") return txs.filter((t) => t.type.includes("withdraw"));
    return txs.filter((t) => t.type.startsWith("game"));
  }, [detail, txFilter]);

  const copyField = async (label: string, value: string) => {
    const ok = await copyText(value);
    push(ok ? "success" : "error", ok ? `${label} copied` : "Copy failed");
  };

  const titleName = detail
    ? displayNameFromDetail(detail)
    : titleHint || activePlayerId || playerId || "Player";

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Profile · ${titleName}`}
      size="xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">{footerExtra}</div>
          <div className="flex flex-wrap gap-2">
            {canOpenUsers && activePlayerId && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  onClose();
                  navigate(`/users?q=${encodeURIComponent(activePlayerId)}`);
                }}
              >
                Open in Players
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      }
    >
      {loading ? (
        <div className="flex justify-center py-12">
          <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-primary/30 border-t-primary" />
        </div>
      ) : detail ? (
        <div className="space-y-4">
          {context}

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
                    {detail.profile?.registeredAt ? (
                      <p className="mt-1 text-[10px] text-muted">
                        Registered {formatDate(detail.profile.registeredAt)}
                      </p>
                    ) : null}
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
                    {formatEtb(
                      detail.stats?.netDeposits ??
                        detail.financials.totalDeposited - detail.financials.totalWithdrawn
                    )}
                  </p>
                  <p className="text-[10px] text-muted">
                    +{formatEtb(detail.financials.totalDeposited)} / −
                    {formatEtb(detail.financials.totalWithdrawn)}
                  </p>
                </div>
                <div className="admin-inset-panel p-3">
                  <p className="text-xs text-muted">Prizes won</p>
                  <p className="mt-1 text-xl font-semibold text-emerald-400">
                    {formatEtb(
                      detail.stats?.totalPrizesWon ??
                        detail.gameWins.reduce((s, w) => s + w.prizePool, 0)
                    )}
                  </p>
                  <p className="text-[10px] text-muted">{detail.financials.gameWins} wins</p>
                </div>
                <div className="admin-inset-panel p-3">
                  <p className="text-xs text-muted">Tournament points</p>
                  <p className="mt-1 text-xl font-semibold text-fg">
                    {detail.stats?.tournamentPoints ??
                      detail.gameWins.reduce((s, w) => s + (w.tournamentPoints ?? 0), 0)}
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
                      {detail.suspension.reason} · by {detail.suspension.suspendedBy} ·{" "}
                      {formatDate(detail.suspension.suspendedAt)}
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
                  <p className="mt-1 text-xl font-semibold text-fg">
                    {formatEtb(detail.bonusBalance ?? 0)}
                  </p>
                  <p className="text-[10px] text-muted">Non-withdrawable</p>
                </div>
                <div className="admin-inset-panel p-3">
                  <p className="text-xs text-muted">Deposited</p>
                  <p className="mt-1 text-xl font-semibold text-emerald-400">
                    {formatEtb(detail.financials.totalDeposited)}
                  </p>
                </div>
                <div className="admin-inset-panel p-3">
                  <p className="text-xs text-muted">Withdrawn</p>
                  <p className="mt-1 text-xl font-semibold text-sky-400">
                    {formatEtb(detail.financials.totalWithdrawn)}
                  </p>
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
                  <p className="flex items-center gap-1 text-xs text-muted">
                    <Trophy className="h-3 w-3" /> Points
                  </p>
                  <p className="mt-1 text-xl font-semibold text-fg">
                    {detail.stats?.tournamentPoints ?? 0}
                  </p>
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
                          <td>
                            <Badge variant="info">{w.pattern}</Badge>
                          </td>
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
                  <p className="mt-2 text-3xl font-bold text-accent">
                    {formatEtb(detail.referral.totalEarned)}
                  </p>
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
                                onClick={() => void load(player.playerId)}
                              >
                                {player.displayName}
                              </button>
                              <p className="font-mono text-[10px] text-muted">{player.playerId}</p>
                            </td>
                            <td className="text-xs">{formatDate(player.joinedAt)}</td>
                            <td>{player.gamesPlayed}</td>
                            <td className="font-semibold text-accent">
                              {formatEtb(player.totalDeposited)}
                            </td>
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
  );
}

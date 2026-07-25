import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Archive,
  CalendarClock,
  CircleStop,
  Eye,
  Pause,
  Play,
  Radio,
  Settings2,
} from "lucide-react";
import { api } from "../lib/api";
import { formatDate, formatEtb, formatRelative } from "../lib/utils";
import {
  computeOperationalRoomStats,
  liveGamesDelta,
  waitingDelta,
  withoutJackpotRoom,
} from "../lib/roomStats";
import { useToast } from "../lib/toast";
import { useConfirm } from "../lib/confirm";
import { RequirePermission, usePermissions } from "../lib/permissions";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Label,
  LoadingPage,
  Modal,
  PageHeader,
  SectionTitle,
  Select,
  StatCard,
  TableWrap,
} from "../components/ui";

interface RoomConfig {
  stake: number;
  minPlayers: number;
  maxPlayers: number;
  lobbySeconds: number;
  lockSeconds: number;
  endedResetSeconds: number;
  rakePercent: number;
}

interface RoomRow {
  roomId: string;
  snapshot: {
    phase: string;
    roundNumber: number;
    playerCount: number;
    prizePool: number;
    countdownSeconds: number;
    calledNumbers: number[];
    stake: number;
    winnerId: string | null;
    winnerName: string | null;
    winnerPattern: string | null;
  };
  config: RoomConfig;
  paused: boolean;
  archived: boolean;
  players: { id: string; name: string; queued: boolean; cards: number; eliminated: boolean }[];
}

interface WinnerRow {
  id: string;
  roundNumber: number;
  winnerName: string;
  prizePool: number;
  pattern: string;
  endedAt: number;
}

type FilterTab = "active" | "archived" | "all";

interface LobbyCreateForm {
  stake: number;
  minPlayers: number;
  maxPlayers: number;
  lobbySeconds: number;
  lockSeconds: number;
  endedResetSeconds: number;
  rakePercent: number;
}

interface JackpotCreateForm {
  enabled: boolean;
  gamesPerCycle: number;
  contributionPercent: number;
}

interface JackpotLiveStatus {
  enabled: boolean;
  poolEtb: number;
  cycleGame: number;
  gamesPerCycle: number;
  contributionPercent: number;
  topPlayers: { rank: number; playerName: string; totalPoints: number; projectedPrizeEtb: number }[];
  recentPayouts: { id: string; cycleNumber: number; poolEtb: number; paidAt: number }[];
}

const DEFAULT_LOBBY_CREATE: LobbyCreateForm = {
  stake: 10,
  minPlayers: 1,
  maxPlayers: 50,
  lobbySeconds: 60,
  lockSeconds: 8,
  endedResetSeconds: 15,
  rakePercent: 10,
};

const DEFAULT_JACKPOT_CREATE: JackpotCreateForm = {
  enabled: true,
  gamesPerCycle: 10,
  contributionPercent: 10,
};

function phaseVariant(p: string) {
  return p === "live" ? "success" : p === "waiting" ? "info" : p === "ended" ? "default" : "warning";
}

function phaseLabel(phase: string, countdown: number, paused: boolean) {
  if (paused) return "Paused";
  if (countdown > 0) {
    if (phase === "waiting") return `Lobby · ${countdown}s`;
    if (phase === "locked") return `Lock-in · ${countdown}s`;
    if (phase === "ended") return `Reset · ${countdown}s`;
  }
  return phase;
}

function DrawGrid({ numbers }: { numbers: number[] }) {
  const called = new Set(numbers);
  const last = numbers[numbers.length - 1];
  return (
    <div>
      {numbers.length > 0 && (
        <p className="mb-2 text-xs text-muted">
          Latest: <span className="font-bold text-accent">{last}</span>
          {" · "}
          {numbers.length}/75 called
        </p>
      )}
      <div className="grid grid-cols-10 gap-1 sm:grid-cols-15">
        {Array.from({ length: 75 }, (_, i) => i + 1).map((n) => (
          <span
            key={n}
            className={`flex h-7 items-center justify-center rounded-md text-[10px] font-semibold ${
              called.has(n)
                ? n === last
                  ? "bg-accent text-accent-fg shadow-glow-accent"
                  : "bg-primary/20 text-primary"
                : "bg-surface-muted/60 text-subtle"
            }`}
          >
            {n}
          </span>
        ))}
      </div>
    </div>
  );
}

export function GamesPage() {
  const { push } = useToast();
  const { confirm } = useConfirm();
  const { can } = usePermissions();
  const canWrite = can("games.*");
  const [searchParams, setSearchParams] = useSearchParams();

  const [rooms, setRooms] = useState<RoomRow[]>([]);
  const [winners, setWinners] = useState<WinnerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [filter, setFilter] = useState<FilterTab>("active");
  const [createOpen, setCreateOpen] = useState(false);
  const [jackpotSettingsOpen, setJackpotSettingsOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailWinners, setDetailWinners] = useState<WinnerRow[]>([]);
  const [newRoomId, setNewRoomId] = useState("");
  const [lobbyForm, setLobbyForm] = useState<LobbyCreateForm>(DEFAULT_LOBBY_CREATE);
  const [jackpotForm, setJackpotForm] = useState<JackpotCreateForm>(DEFAULT_JACKPOT_CREATE);
  const [savedJackpotForm, setSavedJackpotForm] = useState<JackpotCreateForm>(DEFAULT_JACKPOT_CREATE);
  const [jackpotLiveStatus, setJackpotLiveStatus] = useState<JackpotLiveStatus | null>(null);
  const [acting, setActing] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [forcePhaseKey, setForcePhaseKey] = useState(0);

  const loadJackpotLiveStatus = useCallback(async (): Promise<JackpotLiveStatus | null> => {
    try {
      const res = await fetch("/api/jackpot/status");
      if (!res.ok) return null;
      return (await res.json()) as JackpotLiveStatus;
    } catch {
      return null;
    }
  }, []);

  const loadJackpotSettings = useCallback(async (): Promise<JackpotCreateForm> => {
    const settings = await api.settings();
    const jp = settings.jackpot as {
      enabled?: boolean;
      gamesPerCycle?: number;
      contributionPercent?: number;
    } | undefined;
    if (!jp) return DEFAULT_JACKPOT_CREATE;
    return {
      enabled: jp.enabled ?? true,
      gamesPerCycle: jp.gamesPerCycle ?? 10,
      contributionPercent: Math.round((jp.contributionPercent ?? 0.1) * 100),
    };
  }, []);

  const load = useCallback(async () => {
    try {
      const [data, live] = await Promise.all([api.games(), loadJackpotLiveStatus()]);
      setRooms(data.rooms as RoomRow[]);
      setWinners(data.winners as WinnerRow[]);
      setJackpotLiveStatus(live);
      setLastUpdated(Date.now());
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load games");
    } finally {
      setLoading(false);
    }
  }, [loadJackpotLiveStatus]);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 5000);
    return () => clearInterval(id);
  }, [load]);

  useEffect(() => {
    if (!createOpen) return;
    void api.settings().then((settings) => {
      const dc = settings.defaultRoomConfig as RoomConfig | undefined;

      if (dc) {
        setLobbyForm({
          stake: dc.stake ?? DEFAULT_LOBBY_CREATE.stake,
          minPlayers: dc.minPlayers ?? DEFAULT_LOBBY_CREATE.minPlayers,
          maxPlayers: dc.maxPlayers ?? DEFAULT_LOBBY_CREATE.maxPlayers,
          lobbySeconds: dc.lobbySeconds ?? DEFAULT_LOBBY_CREATE.lobbySeconds,
          lockSeconds: dc.lockSeconds ?? DEFAULT_LOBBY_CREATE.lockSeconds,
          endedResetSeconds: dc.endedResetSeconds ?? DEFAULT_LOBBY_CREATE.endedResetSeconds,
          rakePercent: Math.round((dc.rakePercent ?? 0.1) * 100),
        });
      }
    }).catch(() => {
      /* keep defaults */
    });
  }, [createOpen]);

  useEffect(() => {
    if (!jackpotSettingsOpen) return;
    void Promise.all([loadJackpotSettings(), loadJackpotLiveStatus()])
      .then(([jp, live]) => {
        setJackpotForm(jp);
        setSavedJackpotForm(jp);
        setJackpotLiveStatus(live);
      })
      .catch(() => {
        setJackpotForm(DEFAULT_JACKPOT_CREATE);
        setSavedJackpotForm(DEFAULT_JACKPOT_CREATE);
      });
  }, [jackpotSettingsOpen, loadJackpotSettings, loadJackpotLiveStatus]);

  useEffect(() => {
    if (!jackpotSettingsOpen) return;
    const refresh = () => void loadJackpotLiveStatus().then(setJackpotLiveStatus);
    const id = setInterval(refresh, 10_000);
    return () => clearInterval(id);
  }, [jackpotSettingsOpen, loadJackpotLiveStatus]);

  useEffect(() => {
    if (!detailId) {
      setDetailWinners([]);
      return;
    }
    void api.gameRoom(detailId).then((d) => {
      const detail = d as { winners: WinnerRow[] };
      setDetailWinners(detail.winners ?? []);
    }).catch(() => setDetailWinners([]));
  }, [detailId, lastUpdated]);

  const operationalRooms = useMemo(() => withoutJackpotRoom(rooms), [rooms]);

  useEffect(() => {
    const room = searchParams.get("room");
    if (!room || loading) return;
    const exists = operationalRooms.some((r) => r.roomId === room);
    if (exists) {
      setDetailId(room);
      const next = new URLSearchParams(searchParams);
      next.delete("room");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, loading, operationalRooms]);

  const filtered = useMemo(() => {
    let list = operationalRooms;
    if (filter === "archived") list = operationalRooms.filter((r) => r.archived);
    else if (filter === "active") list = operationalRooms.filter((r) => !r.archived);
    return list;
  }, [operationalRooms, filter]);

  const stats = useMemo(
    () => computeOperationalRoomStats(operationalRooms),
    [operationalRooms]
  );

  const jackpotDirty = useMemo(
    () => JSON.stringify(jackpotForm) !== JSON.stringify(savedJackpotForm),
    [jackpotForm, savedJackpotForm]
  );

  const selected = operationalRooms.find((r) => r.roomId === detailId) ?? null;

  const runAction = async (roomId: string, fn: () => Promise<unknown>, success: string) => {
    setActing(roomId);
    try {
      await fn();
      push("success", success);
      await load();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed");
    } finally {
      setActing(null);
    }
  };

  const handleCreate = async () => {
    if (!newRoomId.trim()) {
      push("error", "Room ID is required");
      return;
    }
    setActing("create");
    try {
      await api.createRoom(newRoomId.trim(), {
        stake: lobbyForm.stake,
        minPlayers: lobbyForm.minPlayers,
        maxPlayers: lobbyForm.maxPlayers,
        lobbySeconds: lobbyForm.lobbySeconds,
        lockSeconds: lobbyForm.lockSeconds,
        endedResetSeconds: lobbyForm.endedResetSeconds,
        rakePercent: lobbyForm.rakePercent / 100,
      });
      push("success", `Room "${newRoomId}" created`);
      setCreateOpen(false);
      setNewRoomId("");
      setLobbyForm(DEFAULT_LOBBY_CREATE);
      await load();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed");
    } finally {
      setActing(null);
    }
  };

  const saveJackpotSettings = async () => {
    setActing("jackpot");
    try {
      await api.setupJackpot({
        enabled: jackpotForm.enabled,
        gamesPerCycle: jackpotForm.gamesPerCycle,
        contributionPercent: jackpotForm.contributionPercent / 100,
      });
      setSavedJackpotForm({ ...jackpotForm });
      const live = await loadJackpotLiveStatus();
      setJackpotLiveStatus(live);
      push("success", "Rolling jackpot settings saved");
      await load();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Save failed");
    } finally {
      setActing(null);
    }
  };

  const togglePause = async (room: RoomRow) => {
    await runAction(
      room.roomId,
      () => api.updateRoom(room.roomId, { paused: !room.paused }),
      room.paused ? "Room resumed" : "Room paused"
    );
  };

  const scheduleLobby = async (roomId: string) => {
    await runAction(roomId, () => api.scheduleRoom(roomId), "Lobby countdown scheduled");
  };

  const stopGame = async (roomId: string) => {
    const ok = await confirm({
      title: "Stop game",
      message: "Pause the room and halt ball draws? Players will remain connected.",
      confirmLabel: "Stop",
      variant: "danger",
    });
    if (!ok) return;
    await runAction(roomId, () => api.stopRoom(roomId), "Game stopped");
  };

  const startGame = async (room: RoomRow) => {
    const { roomId } = room;
    const phase = room.snapshot.phase;
    if (phase === "waiting") {
      await scheduleLobby(roomId);
      return;
    }
    if (phase === "locked") {
      const ok = await confirm({
        title: "Start live round",
        message: "Force this room into the live phase and begin calling numbers?",
        confirmLabel: "Start live",
        variant: "danger",
      });
      if (!ok) return;
      await runAction(roomId, () => api.forcePhase(roomId, "live"), "Live phase started");
      return;
    }
    push("info", "Room must be in waiting or locked phase to start.");
  };

  const toggleArchive = async (room: RoomRow) => {
    const archiving = !room.archived;
    const ok = await confirm({
      title: archiving ? "Archive room" : "Restore room",
      message: archiving
        ? `Archive "${room.roomId}"? It will be paused and hidden from active operations.`
        : `Restore "${room.roomId}" to active rooms?`,
      confirmLabel: archiving ? "Archive" : "Restore",
      variant: archiving ? "danger" : "primary",
    });
    if (!ok) return;
    await runAction(
      room.roomId,
      () => api.updateRoom(room.roomId, { archived: archiving, paused: archiving ? true : room.paused }),
      archiving ? "Room archived" : "Room restored"
    );
    if (archiving && detailId === room.roomId) setDetailId(null);
  };

  const forcePhase = async (roomId: string, phase: string) => {
    const ok = await confirm({
      title: "Force phase",
      message: `Force room "${roomId}" to ${phase}? This affects live players.`,
      confirmLabel: "Force",
      variant: "danger",
    });
    if (!ok) return;
    await runAction(roomId, () => api.forcePhase(roomId, phase), `Phase forced to ${phase}`);
    setForcePhaseKey((k) => k + 1);
  };

  if (loading) return <LoadingPage />;

  return (
    <RequirePermission permission="games.read">
      <div>
        <PageHeader
          title="Game Management"
          description="Create, schedule, start, stop, monitor, and archive live Bingo rooms"
          action={
            <div className="flex flex-wrap items-center gap-2">
              {lastUpdated && (
                <span className="hidden text-xs text-muted sm:inline">
                  Updated {formatRelative(lastUpdated)}
                </span>
              )}
              <span className="admin-pill admin-pill-active gap-1.5">
                <Radio className="h-3 w-3 animate-pulse" />
                Live
              </span>
              {canWrite && (
                <Button onClick={() => setCreateOpen(true)}>Create room</Button>
              )}
            </div>
          }
        />

        {loadError && (
          <p className="mb-4 rounded-xl border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-fg">
            Refresh error: {loadError}
          </p>
        )}

        <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Live games"
            value={String(stats.liveWithPlayers)}
            delta={liveGamesDelta(stats)}
            tone={stats.liveWithPlayers > 0 ? "success" : "default"}
          />
          <StatCard
            label="Waiting / lobby"
            value={String(stats.waiting)}
            delta={waitingDelta(stats)}
          />
          <StatCard
            label="With players"
            value={String(stats.withPlayers)}
            delta={`${stats.total} operational rooms`}
          />
          <StatCard label="Paused" value={String(stats.paused)} tone="warning" />
        </div>

        <div className="mb-4 flex flex-wrap gap-2">
          {(["active", "archived", "all"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`admin-pill px-4 py-2 capitalize ${filter === tab ? "admin-pill-active" : "hover:bg-surface-muted hover:text-fg"}`}
            >
              {tab}
            </button>
          ))}
        </div>

        <Card
          title="Rolling jackpot"
          subtitle="Platform-wide prize pool funded by lobby game entry fees"
          className="mb-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="text-sm text-muted">
              {jackpotLiveStatus ? (
                <p>
                  Pool{" "}
                  <strong className="text-accent">{formatEtb(jackpotLiveStatus.poolEtb)}</strong>
                  {" · "}
                  Game {jackpotLiveStatus.cycleGame}/{jackpotLiveStatus.gamesPerCycle}
                  {" · "}
                  {Math.round(jackpotLiveStatus.contributionPercent * 100)}% contribution
                  {jackpotLiveStatus.poolEtb <= 0 && (
                    <>
                      {" · "}
                      <span className="text-warning">Pool grows after paid lobby games finish</span>
                    </>
                  )}
                  {!jackpotLiveStatus.enabled && (
                    <>
                      {" · "}
                      <Badge variant="warning">disabled</Badge>
                    </>
                  )}
                </p>
              ) : (
                <p>Top 3 players on the last-10-game leaderboard split the pool every 10 platform games.</p>
              )}
            </div>
            {canWrite && (
              <Button size="sm" variant="secondary" onClick={() => setJackpotSettingsOpen(true)}>
                <Settings2 className="h-3.5 w-3.5" />
                Configure
              </Button>
            )}
          </div>
        </Card>

        <Card title="Rooms" subtitle="Click a room to monitor state, players, and draw history" className="mb-6">
          {filtered.length === 0 ? (
            <EmptyState title="No rooms" description="Create a room to schedule and run games" />
          ) : (
            <TableWrap>
              <thead>
                <tr>
                  <th>Room</th>
                  <th>State</th>
                  <th>Timer</th>
                  <th>Round</th>
                  <th>Players</th>
                  <th>Prize pool</th>
                  <th>Draw</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.roomId}>
                    <td className="font-medium">
                      {r.roomId}
                      {r.archived && <Badge variant="default">archived</Badge>}
                    </td>
                    <td>
                      <Badge variant={phaseVariant(r.snapshot.phase)}>{r.snapshot.phase}</Badge>
                      {r.paused && <Badge variant="warning">paused</Badge>}
                    </td>
                    <td className="tabular-nums text-sm">
                      {phaseLabel(r.snapshot.phase, r.snapshot.countdownSeconds, r.paused)}
                    </td>
                    <td>#{r.snapshot.roundNumber}</td>
                    <td>{r.snapshot.playerCount}/{r.config.maxPlayers}</td>
                    <td>{formatEtb(r.snapshot.prizePool)}</td>
                    <td>{r.snapshot.calledNumbers?.length ?? 0}/75</td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        <Button size="sm" variant="secondary" onClick={() => setDetailId(r.roomId)}>
                          <Eye className="h-3.5 w-3.5" />
                          Monitor
                        </Button>
                        {canWrite && !r.archived && (
                          <>
                            <Button size="sm" variant="secondary" loading={acting === r.roomId} onClick={() => void togglePause(r)}>
                              {r.paused ? "Resume" : "Pause"}
                            </Button>
                            <Button size="sm" variant="ghost" loading={acting === r.roomId} onClick={() => void toggleArchive(r)}>
                              <Archive className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </Card>

        <Card title="Recent winners" subtitle="Platform-wide winner log">
          {winners.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">No winners recorded yet</p>
          ) : (
            <TableWrap>
              <thead>
                <tr>
                  <th>Round</th>
                  <th>Winner</th>
                  <th>Prize</th>
                  <th>Pattern</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {winners.map((w) => (
                  <tr key={w.id}>
                    <td>#{w.roundNumber}</td>
                    <td>{w.winnerName}</td>
                    <td>{formatEtb(w.prizePool)}</td>
                    <td><Badge variant="info">{w.pattern}</Badge></td>
                    <td>{formatDate(w.endedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </Card>

        <Modal
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          title="Create lobby room"
          footer={
            <>
              <Button variant="ghost" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button loading={acting === "create"} onClick={() => void handleCreate()}>
                Create
              </Button>
            </>
          }
        >
          <div className="space-y-5">
            <div>
              <Label>Room ID</Label>
              <Input value={newRoomId} onChange={(e) => setNewRoomId(e.target.value)} placeholder="e.g. vip-room" />
            </div>

            <div>
              <SectionTitle>Economics</SectionTitle>
              <div className="mt-3 grid gap-4 sm:grid-cols-3">
                <div>
                  <Label>Stake (ETB)</Label>
                  <Input type="number" min={1} value={lobbyForm.stake} onChange={(e) => setLobbyForm({ ...lobbyForm, stake: Number(e.target.value) })} />
                </div>
                <div>
                  <Label>Min players</Label>
                  <Input type="number" min={1} value={lobbyForm.minPlayers} onChange={(e) => setLobbyForm({ ...lobbyForm, minPlayers: Number(e.target.value) })} />
                </div>
                <div>
                  <Label>Max players</Label>
                  <Input type="number" min={1} value={lobbyForm.maxPlayers} onChange={(e) => setLobbyForm({ ...lobbyForm, maxPlayers: Number(e.target.value) })} />
                </div>
                <div>
                  <Label>Rake (%)</Label>
                  <Input type="number" min={0} max={100} value={lobbyForm.rakePercent} onChange={(e) => setLobbyForm({ ...lobbyForm, rakePercent: Number(e.target.value) })} />
                </div>
              </div>
            </div>

            <div>
              <SectionTitle>Lobby & round timing</SectionTitle>
              <div className="mt-3 grid gap-4 sm:grid-cols-3">
                <div>
                  <Label>Lobby countdown (s)</Label>
                  <Input type="number" min={5} value={lobbyForm.lobbySeconds} onChange={(e) => setLobbyForm({ ...lobbyForm, lobbySeconds: Number(e.target.value) })} />
                </div>
                <div>
                  <Label>Lock-in (s)</Label>
                  <Input type="number" min={1} value={lobbyForm.lockSeconds} onChange={(e) => setLobbyForm({ ...lobbyForm, lockSeconds: Number(e.target.value) })} />
                </div>
                <div>
                  <Label>Ended reset (s)</Label>
                  <Input type="number" min={1} value={lobbyForm.endedResetSeconds} onChange={(e) => setLobbyForm({ ...lobbyForm, endedResetSeconds: Number(e.target.value) })} />
                </div>
              </div>
            </div>

            <p className="text-xs text-muted">
              After creation, use <strong>Schedule</strong> to start the lobby countdown. Players pick lucky numbers during the lobby phase.
              Configure the platform rolling jackpot separately via the card above.
            </p>
          </div>
        </Modal>

        <Modal
          open={jackpotSettingsOpen}
          onClose={() => setJackpotSettingsOpen(false)}
          title="Rolling jackpot"
          footer={
            <>
              <Button variant="ghost" onClick={() => setJackpotSettingsOpen(false)}>Close</Button>
              {canWrite && (
                <Button
                  loading={acting === "jackpot"}
                  disabled={!jackpotDirty}
                  onClick={() => void saveJackpotSettings()}
                >
                  Save changes
                </Button>
              )}
            </>
          }
        >
          <div className="max-h-[70vh] space-y-5 overflow-y-auto pr-1">
            {jackpotLiveStatus && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="admin-inset-panel p-2.5">
                  <p className="text-[10px] uppercase tracking-wide text-muted">Pool</p>
                  <p className="mt-0.5 text-sm font-bold text-accent">{formatEtb(jackpotLiveStatus.poolEtb)}</p>
                </div>
                <div className="admin-inset-panel p-2.5">
                  <p className="text-[10px] uppercase tracking-wide text-muted">Cycle</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-fg">
                    {jackpotLiveStatus.cycleGame}/{jackpotLiveStatus.gamesPerCycle}
                  </p>
                </div>
                <div className="admin-inset-panel p-2.5">
                  <p className="text-[10px] uppercase tracking-wide text-muted">Leaders</p>
                  <p className="mt-0.5 text-sm font-semibold text-fg">{jackpotLiveStatus.topPlayers.length}</p>
                </div>
                <div className="admin-inset-panel p-2.5">
                  <p className="text-[10px] uppercase tracking-wide text-muted">Status</p>
                  <p className="mt-0.5 text-sm font-semibold text-fg">{jackpotForm.enabled ? "Enabled" : "Disabled"}</p>
                </div>
              </div>
            )}

            <p className="text-xs text-muted">
              Rolling jackpot: {jackpotForm.contributionPercent}% of each lobby game&apos;s entry fees feeds the pool.
              After every <strong>{jackpotForm.gamesPerCycle}</strong> platform games, top 3 players on the
              last-10-game leaderboard split the pool (50% / 65% of remainder / rest).
            </p>

            <label className="flex cursor-pointer items-center gap-2 text-sm text-fg">
              <input
                type="checkbox"
                checked={jackpotForm.enabled}
                disabled={!canWrite}
                onChange={(e) => setJackpotForm({ ...jackpotForm, enabled: e.target.checked })}
                className="rounded border-border"
              />
              Jackpot enabled for players
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>Games per cycle</Label>
                <Input
                  type="number"
                  min={1}
                  max={50}
                  disabled={!canWrite}
                  value={jackpotForm.gamesPerCycle}
                  onChange={(e) => setJackpotForm({ ...jackpotForm, gamesPerCycle: Number(e.target.value) })}
                />
              </div>
              <div>
                <Label>Contribution (% of entry fees)</Label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  disabled={!canWrite}
                  value={jackpotForm.contributionPercent}
                  onChange={(e) => setJackpotForm({ ...jackpotForm, contributionPercent: Number(e.target.value) })}
                />
              </div>
            </div>

            {jackpotLiveStatus && jackpotLiveStatus.topPlayers.length > 0 && (
              <div>
                <SectionTitle>Leaderboard preview</SectionTitle>
                <TableWrap>
                  <thead>
                    <tr>
                      <th>Rank</th>
                      <th>Player</th>
                      <th>Points</th>
                      <th>Projected</th>
                    </tr>
                  </thead>
                  <tbody>
                    {jackpotLiveStatus.topPlayers.map((p) => (
                      <tr key={p.rank}>
                        <td>#{p.rank}</td>
                        <td>{p.playerName}</td>
                        <td>{p.totalPoints}</td>
                        <td className="text-accent">{formatEtb(p.projectedPrizeEtb)}</td>
                      </tr>
                    ))}
                  </tbody>
                </TableWrap>
              </div>
            )}
          </div>
        </Modal>

        {/* Room monitor / control */}
        <Modal
          open={Boolean(selected)}
          onClose={() => setDetailId(null)}
          title={selected ? `Monitor · ${selected.roomId}` : "Room"}
          footer={
            selected && canWrite ? (
              <div className="flex flex-wrap justify-end gap-2">
                {!selected.archived && (
                  <>
                    <Button variant="secondary" loading={acting === selected.roomId} onClick={() => void scheduleLobby(selected.roomId)}>
                      <CalendarClock className="h-4 w-4" />
                      Schedule
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={acting === selected.roomId}
                      onClick={() => void startGame(selected)}
                    >
                      <Play className="h-4 w-4" />
                      {selected.snapshot.phase === "waiting" ? "Schedule lobby" : "Start"}
                    </Button>
                    <Button variant="danger" loading={acting === selected.roomId} onClick={() => void stopGame(selected.roomId)}>
                      <CircleStop className="h-4 w-4" />
                      Stop
                    </Button>
                    <Button
                      variant="secondary"
                      loading={acting === selected.roomId}
                      onClick={() => void togglePause(selected)}
                    >
                      {selected.paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                      {selected.paused ? "Resume" : "Pause"}
                    </Button>
                    <Select
                      key={forcePhaseKey}
                      className="!w-auto !py-1.5 text-xs"
                      defaultValue=""
                      onChange={(e) => e.target.value && void forcePhase(selected.roomId, e.target.value)}
                    >
                      <option value="">Force phase…</option>
                      <option value="waiting">Waiting</option>
                      <option value="locked">Locked</option>
                      <option value="live">Live</option>
                      <option value="ended">Ended</option>
                    </Select>
                  </>
                )}
                <Button variant="ghost" loading={acting === selected.roomId} onClick={() => void toggleArchive(selected)}>
                  {selected.archived ? "Restore" : "Archive"}
                </Button>
              </div>
            ) : undefined
          }
        >
          {selected && (
            <div className="max-h-[70vh] space-y-6 overflow-y-auto pr-1">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="admin-inset-panel p-3">
                  <p className="text-xs text-muted">Phase</p>
                  <p className="mt-1 font-semibold capitalize text-fg">{selected.snapshot.phase}</p>
                </div>
                <div className="admin-inset-panel p-3">
                  <p className="text-xs text-muted">Timer</p>
                  <p className="mt-1 font-semibold tabular-nums text-fg">
                    {phaseLabel(selected.snapshot.phase, selected.snapshot.countdownSeconds, selected.paused)}
                  </p>
                </div>
                <div className="admin-inset-panel p-3">
                  <p className="text-xs text-muted">Round / stake</p>
                  <p className="mt-1 font-semibold text-fg">#{selected.snapshot.roundNumber} · {formatEtb(selected.snapshot.stake)}</p>
                </div>
                <div className="admin-inset-panel p-3">
                  <p className="text-xs text-muted">Prize pool</p>
                  <p className="mt-1 font-semibold text-accent">{formatEtb(selected.snapshot.prizePool)}</p>
                </div>
              </div>

              {selected.snapshot.winnerName && (
                <div className="rounded-xl border border-primary/25 bg-primary/10 px-4 py-3">
                  <p className="text-sm font-semibold text-fg">
                    Winner: {selected.snapshot.winnerName}
                    {selected.snapshot.winnerPattern && (
                      <Badge variant="success">{selected.snapshot.winnerPattern}</Badge>
                    )}
                  </p>
                </div>
              )}

              <div>
                <SectionTitle>Players ({selected.players?.length ?? 0})</SectionTitle>
                {!selected.players?.length ? (
                  <p className="text-sm text-muted">No players in this room</p>
                ) : (
                  <TableWrap>
                    <thead>
                      <tr>
                        <th>Player</th>
                        <th>Cards</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selected.players?.map((p) => (
                        <tr key={p.id}>
                          <td>
                            <p className="font-medium">{p.name}</p>
                            <p className="font-mono text-[10px] text-muted">{p.id}</p>
                          </td>
                          <td>{p.cards}</td>
                          <td>
                            {p.eliminated ? <Badge variant="danger">eliminated</Badge>
                              : p.queued ? <Badge variant="info">queued</Badge>
                              : <Badge variant="success">active</Badge>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </TableWrap>
                )}
              </div>

              <div>
                <SectionTitle>Draw history · round #{selected.snapshot.roundNumber}</SectionTitle>
                {selected.snapshot.phase === "live" || (selected.snapshot.calledNumbers?.length ?? 0) > 0 ? (
                  <DrawGrid numbers={selected.snapshot.calledNumbers ?? []} />
                ) : (
                  <p className="text-sm text-muted">Numbers appear once the live phase begins</p>
                )}
              </div>

              {detailWinners.length > 0 && (
                <div>
                  <SectionTitle>Room winners</SectionTitle>
                  <div className="space-y-2">
                    {detailWinners.map((w) => (
                      <div key={w.id} className="admin-list-item border border-border bg-surface-elevated">
                        <div>
                          <p className="font-medium text-fg">Round #{w.roundNumber} · {w.winnerName}</p>
                          <p className="text-xs text-muted">{w.pattern} · {formatDate(w.endedAt)}</p>
                        </div>
                        <span className="font-bold text-accent">{formatEtb(w.prizePool)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </Modal>
      </div>
    </RequirePermission>
  );
}

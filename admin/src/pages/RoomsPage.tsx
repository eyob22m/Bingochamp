import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CalendarClock,
  CircleStop,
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

const JACKPOT_ROOM_ID = "jackpot";

interface RoomConfig {
  stake: number;
  minPlayers: number;
  maxPlayers: number;
  lobbySeconds: number;
  lockSeconds: number;
  endedResetSeconds: number;
  rakePercent: number;
}

interface RoomPlayer {
  id: string;
  name: string;
  queued: boolean;
  cards: number;
  eliminated: boolean;
}

interface Room {
  roomId: string;
  snapshot: {
    stake: number;
    prizePool: number;
    playerCount: number;
    maxPlayers: number;
    minPlayers: number;
    phase: string;
    countdownSeconds: number;
    roundNumber: number;
    calledNumbers?: number[];
    winnerName?: string | null;
    winnerPattern?: string | null;
  };
  config: RoomConfig;
  paused: boolean;
  archived: boolean;
  players?: RoomPlayer[];
}

interface WinnerRow {
  id: string;
  roundNumber: number;
  winnerName: string;
  prizePool: number;
  pattern: string;
  endedAt: number;
}

interface JackpotForm {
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

type FilterTab = "active" | "archived" | "all";
type ManageTab = "settings" | "live";

const EMPTY_FORM: RoomConfig = {
  stake: 10,
  minPlayers: 2,
  maxPlayers: 50,
  lobbySeconds: 36,
  lockSeconds: 10,
  endedResetSeconds: 15,
  rakePercent: 0.1,
};

const DEFAULT_JACKPOT_FORM: JackpotForm = {
  enabled: true,
  gamesPerCycle: 10,
  contributionPercent: 10,
};

function statusBadge(room: Room) {
  if (room.archived) return { variant: "default" as const, label: "Archived" };
  if (room.paused) return { variant: "warning" as const, label: "Paused" };
  if (room.snapshot.phase === "live") return { variant: "success" as const, label: "Live" };
  if (room.snapshot.phase === "waiting") return { variant: "info" as const, label: "Waiting" };
  if (room.snapshot.phase === "locked") return { variant: "warning" as const, label: "Locked" };
  return { variant: "default" as const, label: room.snapshot.phase };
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

function configsEqual(a: RoomConfig, b: RoomConfig) {
  return (
    a.stake === b.stake &&
    a.minPlayers === b.minPlayers &&
    a.maxPlayers === b.maxPlayers &&
    a.lobbySeconds === b.lobbySeconds &&
    a.lockSeconds === b.lockSeconds &&
    a.endedResetSeconds === b.endedResetSeconds &&
    a.rakePercent === b.rakePercent
  );
}

function jackpotFormsEqual(a: JackpotForm, b: JackpotForm) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function estimatedRake(stake: number, maxPlayers: number, rake: number) {
  const totalStakes = Math.round(stake * maxPlayers * 100) / 100;
  return Math.round(totalStakes * rake * 100) / 100;
}

function estimatedPool(stake: number, maxPlayers: number, rake: number) {
  const totalStakes = Math.round(stake * maxPlayers * 100) / 100;
  const totalRake = Math.round(totalStakes * rake * 100) / 100;
  return Math.round((totalStakes - totalRake) * 100) / 100;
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

export function RoomsPage() {
  const { push } = useToast();
  const { confirm } = useConfirm();
  const { can } = usePermissions();
  const canWrite = can("games.*");

  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [filter, setFilter] = useState<FilterTab>("active");
  const [editRoom, setEditRoom] = useState<Room | null>(null);
  const [manageTab, setManageTab] = useState<ManageTab>("settings");
  const [form, setForm] = useState<RoomConfig>(EMPTY_FORM);
  const [savedForm, setSavedForm] = useState<RoomConfig>(EMPTY_FORM);
  const [jackpotForm, setJackpotForm] = useState<JackpotForm>(DEFAULT_JACKPOT_FORM);
  const [savedJackpotForm, setSavedJackpotForm] = useState<JackpotForm>(DEFAULT_JACKPOT_FORM);
  const [jackpotLiveStatus, setJackpotLiveStatus] = useState<JackpotLiveStatus | null>(null);
  const [detailWinners, setDetailWinners] = useState<WinnerRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [acting, setActing] = useState<string | null>(null);
  const [forcePhaseKey, setForcePhaseKey] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);

  const isJackpot = editRoom?.roomId === JACKPOT_ROOM_ID;
  const isDirty = useMemo(
    () => (isJackpot ? !jackpotFormsEqual(jackpotForm, savedJackpotForm) : !configsEqual(form, savedForm)),
    [form, savedForm, jackpotForm, savedJackpotForm, isJackpot]
  );
  const formInvalid =
    form.minPlayers < 1 ||
    form.maxPlayers < form.minPlayers ||
    form.stake < 1 ||
    form.rakePercent < 0 ||
    form.rakePercent > 1;

  const load = useCallback(() => {
    void api
      .rooms()
      .then((r) => {
        const nextRooms = r as Room[];
        setRooms(nextRooms);
        setLastUpdated(Date.now());
        setLoadError(null);
        setEditRoom((prev) => {
          if (!prev) return prev;
          const fresh = nextRooms.find((room) => room.roomId === prev.roomId);
          if (!fresh) return prev;
          return { ...fresh, config: prev.config };
        });
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : "Failed to load rooms");
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 10000);
    return () => clearInterval(id);
  }, [load]);

  useEffect(() => {
    void loadJackpotLiveStatus().then(setJackpotLiveStatus);
  }, [lastUpdated]);


  useEffect(() => {
    if (!editRoom) {
      setDetailWinners([]);
      return;
    }
    if (editRoom.roomId === JACKPOT_ROOM_ID) {
      setDetailWinners([]);
      return;
    }
    void api
      .gameRoom(editRoom.roomId)
      .then((d) => {
        const detail = d as {
          winners: WinnerRow[];
          players: RoomPlayer[];
          snapshot: Room["snapshot"];
        };
        setDetailWinners(detail.winners ?? []);
        setEditRoom((prev) =>
          prev
            ? {
                ...prev,
                players: detail.players ?? prev.players,
                snapshot: { ...prev.snapshot, ...detail.snapshot },
              }
            : null
        );
      })
      .catch(() => setDetailWinners([]));
  }, [editRoom?.roomId, lastUpdated]);

  const filtered = useMemo(() => {
    let list = rooms;
    if (filter === "archived") list = rooms.filter((r) => r.archived);
    else if (filter === "active") list = rooms.filter((r) => !r.archived);
    return list.filter((r) => r.roomId !== JACKPOT_ROOM_ID);
  }, [rooms, filter]);

  const operationalRooms = useMemo(() => withoutJackpotRoom(rooms), [rooms]);

  const stats = useMemo(
    () => computeOperationalRoomStats(operationalRooms),
    [operationalRooms]
  );

  const loadJackpotSettings = async (): Promise<JackpotForm> => {
    const settings = await api.settings();
    const jp = settings.jackpot as {
      enabled?: boolean;
      gamesPerCycle?: number;
      contributionPercent?: number;
    } | undefined;
    if (!jp) return DEFAULT_JACKPOT_FORM;
    return {
      enabled: jp.enabled ?? true,
      gamesPerCycle: jp.gamesPerCycle ?? 10,
      contributionPercent: Math.round((jp.contributionPercent ?? 0.1) * 100),
    };
  };

  const loadJackpotLiveStatus = async (): Promise<JackpotLiveStatus | null> => {
    try {
      const res = await fetch("/api/jackpot/status");
      if (!res.ok) return null;
      const data = (await res.json()) as JackpotLiveStatus;
      return data;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    if (!editRoom || editRoom.roomId !== JACKPOT_ROOM_ID) return;
    const refresh = () => void loadJackpotLiveStatus().then(setJackpotLiveStatus);
    refresh();
    const id = setInterval(refresh, 10_000);
    return () => clearInterval(id);
  }, [editRoom?.roomId]);

  const openRollingJackpotSettings = async () => {
    setEditRoom({
      roomId: JACKPOT_ROOM_ID,
      snapshot: {
        stake: 0,
        prizePool: jackpotLiveStatus?.poolEtb ?? 0,
        playerCount: 0,
        maxPlayers: 0,
        minPlayers: 0,
        phase: "rolling",
        countdownSeconds: 0,
        roundNumber: 0,
      },
      config: EMPTY_FORM,
      paused: false,
      archived: false,
    });
    setManageTab("settings");
    try {
      const [jp, live] = await Promise.all([loadJackpotSettings(), loadJackpotLiveStatus()]);
      setJackpotForm(jp);
      setSavedJackpotForm(jp);
      setJackpotLiveStatus(live);
    } catch {
      setJackpotForm(DEFAULT_JACKPOT_FORM);
      setSavedJackpotForm(DEFAULT_JACKPOT_FORM);
    }
  };

  const openEdit = async (room: Room) => {
    const cfg = { ...room.config };
    setEditRoom(room);
    setManageTab("settings");
    setForm(cfg);
    setSavedForm(cfg);

    if (room.roomId === JACKPOT_ROOM_ID) {
      try {
        const [jp, live] = await Promise.all([loadJackpotSettings(), loadJackpotLiveStatus()]);
        setJackpotForm(jp);
        setSavedJackpotForm(jp);
        setJackpotLiveStatus(live);
      } catch {
        setJackpotForm(DEFAULT_JACKPOT_FORM);
        setSavedJackpotForm(DEFAULT_JACKPOT_FORM);
        setJackpotLiveStatus(null);
      }
    } else {
      setJackpotLiveStatus(null);
    }
  };

  const closeModal = async () => {
    if (isDirty) {
      const ok = await confirm({
        title: "Discard unsaved changes?",
        message: "You have unsaved configuration changes. Close without saving?",
        confirmLabel: "Discard",
        variant: "danger",
      });
      if (!ok) return;
    }
    setEditRoom(null);
  };

  const runAction = async (roomId: string, fn: () => Promise<unknown>, success: string) => {
    setActing(roomId);
    try {
      await fn();
      push("success", success);
      load();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed");
    } finally {
      setActing(null);
    }
  };

  const saveConfig = async () => {
    if (!editRoom) return;
    if (isJackpot) {
      setSaving(true);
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
        load();
      } catch (err) {
        push("error", err instanceof Error ? err.message : "Save failed");
      } finally {
        setSaving(false);
      }
      return;
    }

    if (formInvalid) return;
    setSaving(true);
    try {
      await api.updateRoom(editRoom.roomId, { config: form });
      setSavedForm({ ...form });
      push("success", "Changes saved");
      load();
      setEditRoom((prev) => (prev ? { ...prev, config: { ...form } } : null));
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const scheduleLobby = async (roomId: string) => {
    await runAction(roomId, () => api.scheduleRoom(roomId), "Lobby countdown scheduled");
  };

  const stopGame = async (roomId: string) => {
    const ok = await confirm({
      title: "Stop game",
      message: "Pause the room and halt ball draws?",
      confirmLabel: "Stop",
      variant: "danger",
    });
    if (!ok) return;
    await runAction(roomId, () => api.stopRoom(roomId), "Game stopped");
  };

  const startGame = async (room: Room) => {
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

  const togglePause = async (room: Room) => {
    setActing(room.roomId);
    try {
      await api.updateRoom(room.roomId, { paused: !room.paused });
      push("success", room.paused ? "Room resumed" : "Room paused");
      load();
      if (editRoom?.roomId === room.roomId) {
        setEditRoom({ ...room, paused: !room.paused });
      }
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed");
    } finally {
      setActing(null);
    }
  };

  const toggleArchive = async (room: Room) => {
    const archiving = !room.archived;
    const ok = await confirm({
      title: archiving ? "Archive room" : "Restore room",
      message: archiving
        ? `Archive "${room.roomId}"? Players won't be able to join.`
        : `Restore "${room.roomId}" to active rooms?`,
      confirmLabel: archiving ? "Archive" : "Restore",
      variant: archiving ? "danger" : "primary",
    });
    if (!ok) return;

    setActing(room.roomId);
    try {
      await api.updateRoom(room.roomId, {
        archived: archiving,
        paused: archiving ? true : room.paused,
      });
      push("success", archiving ? "Room archived" : "Room restored");
      if (archiving && editRoom?.roomId === room.roomId) setEditRoom(null);
      load();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Failed");
    } finally {
      setActing(null);
    }
  };

  if (loading) return <LoadingPage />;

  return (
    <RequirePermission permission="rooms.read">
      <div>
        <PageHeader
          title="Room Management"
          description="Configure entry fees, prize pools, player limits, and room status"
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
            </div>
          }
        />

        {loadError && (
          <p className="mb-4 rounded-xl border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-fg">
            Refresh error: {loadError}
          </p>
        )}

        <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Total rooms" value={String(stats.total)} />
          <StatCard
            label="Live now"
            value={String(stats.liveWithPlayers)}
            delta={liveGamesDelta(stats)}
            tone={stats.liveWithPlayers > 0 ? "success" : "default"}
          />
          <StatCard
            label="With players"
            value={String(stats.withPlayers)}
            delta={`${stats.open} open · ${stats.waiting} in lobby`}
          />
          <StatCard label="Archived" value={String(stats.archived)} />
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
                </p>
              ) : (
                <p>Top 3 players on the last-10-game leaderboard split the pool every 10 platform games.</p>
              )}
            </div>
            {canWrite && (
              <Button size="sm" variant="secondary" onClick={() => void openRollingJackpotSettings()}>
                <Settings2 className="h-3.5 w-3.5" />
                Configure
              </Button>
            )}
          </div>
        </Card>

        <Card title="Rooms" subtitle="Entry fee, limits, prize pool, and operational status">
          {filtered.length === 0 ? (
            <EmptyState
              title="No rooms"
              description="Create rooms from Game Management to configure them here"
            />
          ) : (
            <TableWrap>
              <thead>
                <tr>
                  <th>Room</th>
                  <th>Entry fee</th>
                  <th>Players</th>
                  <th>Limits</th>
                  <th>Rake</th>
                  <th>Prize pool</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => {
                  const status = statusBadge(r);
                  return (
                    <tr key={r.roomId}>
                      <td>
                        <p className="font-medium text-fg">
                          {r.roomId}
                          {r.roomId === JACKPOT_ROOM_ID && <Badge variant="info">jackpot</Badge>}
                        </p>
                        <p className="text-[10px] text-muted">Round #{r.snapshot.roundNumber}</p>
                      </td>
                      <td className="font-semibold">{formatEtb(r.config.stake)}</td>
                      <td>
                        <span className="font-medium">{r.snapshot.playerCount}</span>
                        <span className="text-muted"> / {r.config.maxPlayers}</span>
                      </td>
                      <td className="text-xs text-muted">
                        min {r.config.minPlayers} · lobby {r.config.lobbySeconds}s
                      </td>
                      <td>{(r.config.rakePercent * 100).toFixed(0)}%</td>
                      <td className="font-semibold text-accent">{formatEtb(r.snapshot.prizePool)}</td>
                      <td>
                        <Badge variant={status.variant}>{status.label}</Badge>
                        <span className="ml-1 text-[10px] tabular-nums text-muted">
                          {phaseLabel(r.snapshot.phase, r.snapshot.countdownSeconds, r.paused)}
                        </span>
                      </td>
                      <td>
                        <Button size="sm" variant="secondary" onClick={() => void openEdit(r)}>
                          <Settings2 className="h-3.5 w-3.5" />
                          Manage
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          )}
        </Card>

        <Modal
          open={Boolean(editRoom)}
          onClose={() => void closeModal()}
          title={editRoom ? (isJackpot ? "Rolling jackpot" : `Manage · ${editRoom.roomId}`) : "Room"}
          footer={
            editRoom && (
              <div className="flex w-full flex-col gap-2">
                {canWrite && !editRoom.archived && !isJackpot && (
                  <div className="flex flex-wrap gap-2 border-b border-border pb-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={acting === editRoom.roomId}
                      onClick={() => void scheduleLobby(editRoom.roomId)}
                    >
                      <CalendarClock className="h-3.5 w-3.5" />
                      Schedule
                    </Button>
                    <Button
                      size="sm"
                      loading={acting === editRoom.roomId}
                      onClick={() => void startGame(editRoom)}
                    >
                      <Play className="h-3.5 w-3.5" />
                      {editRoom.snapshot.phase === "waiting" ? "Schedule lobby" : "Start"}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      loading={acting === editRoom.roomId}
                      onClick={() => void stopGame(editRoom.roomId)}
                    >
                      <CircleStop className="h-3.5 w-3.5" />
                      Stop
                    </Button>
                    <Select
                      key={forcePhaseKey}
                      className="!w-auto !py-1.5 text-xs"
                      defaultValue=""
                      onChange={(e) => e.target.value && void forcePhase(editRoom.roomId, e.target.value)}
                    >
                      <option value="">Force phase…</option>
                      <option value="waiting">Waiting</option>
                      <option value="locked">Locked</option>
                      <option value="live">Live</option>
                      <option value="ended">Ended</option>
                    </Select>
                  </div>
                )}
                <div className="flex w-full flex-wrap items-center justify-between gap-2">
                  {canWrite && !isJackpot && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={acting === editRoom.roomId}
                        onClick={() => void togglePause(editRoom)}
                      >
                        {editRoom.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                        {editRoom.paused ? "Resume" : "Pause"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={acting === editRoom.roomId}
                        onClick={() => void toggleArchive(editRoom)}
                      >
                        <Archive className="h-3.5 w-3.5" />
                        {editRoom.archived ? "Restore" : "Archive"}
                      </Button>
                    </div>
                  )}
                  <div className="ml-auto flex flex-wrap gap-2">
                    <Button size="sm" variant="ghost" onClick={() => void closeModal()}>
                      Close
                    </Button>
                    {canWrite && manageTab === "settings" && (
                      <Button
                        size="sm"
                        loading={saving}
                        disabled={!isDirty || (!isJackpot && formInvalid)}
                        onClick={() => void saveConfig()}
                      >
                        Save changes
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            )
          }
        >
          {editRoom && (
            <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {isJackpot ? (
                    <>
                      <Badge variant={jackpotForm.enabled ? "success" : "default"}>
                        {jackpotForm.enabled ? "Enabled" : "Disabled"}
                      </Badge>
                      <Badge variant="info">Rolling jackpot</Badge>
                    </>
                  ) : (
                    <Badge variant={statusBadge(editRoom).variant}>{statusBadge(editRoom).label}</Badge>
                  )}
                  {isDirty && <Badge variant="info">Unsaved changes</Badge>}
                </div>
                {!isJackpot && (
                  <span className="text-[11px] text-muted">Round #{editRoom.snapshot.roundNumber}</span>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {(["settings", "live"] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setManageTab(tab)}
                    className={`admin-pill px-4 py-1.5 capitalize ${manageTab === tab ? "admin-pill-active" : "hover:bg-surface-muted hover:text-fg"}`}
                  >
                    {isJackpot && tab === "live" ? "Leaderboard" : tab}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {isJackpot ? (
                  <>
                    <div className="admin-inset-panel p-2.5">
                      <p className="text-[10px] uppercase tracking-wide text-muted">Pool</p>
                      <p className="mt-0.5 text-sm font-bold text-accent">
                        {formatEtb(jackpotLiveStatus?.poolEtb ?? 0)}
                      </p>
                    </div>
                    <div className="admin-inset-panel p-2.5">
                      <p className="text-[10px] uppercase tracking-wide text-muted">Cycle</p>
                      <p className="mt-0.5 text-sm font-semibold tabular-nums text-fg">
                        {jackpotLiveStatus?.cycleGame ?? 0}/{jackpotLiveStatus?.gamesPerCycle ?? 10}
                      </p>
                    </div>
                    <div className="admin-inset-panel p-2.5">
                      <p className="text-[10px] uppercase tracking-wide text-muted">Contribution</p>
                      <p className="mt-0.5 text-sm font-semibold tabular-nums text-fg">
                        {Math.round((jackpotLiveStatus?.contributionPercent ?? 0.1) * 100)}%
                      </p>
                    </div>
                    <div className="admin-inset-panel p-2.5">
                      <p className="text-[10px] uppercase tracking-wide text-muted">Leaders</p>
                      <p className="mt-0.5 text-sm font-semibold text-fg">
                        {jackpotLiveStatus?.topPlayers?.length ?? 0} ranked
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="admin-inset-panel p-2.5">
                      <p className="text-[10px] uppercase tracking-wide text-muted">Prize pool</p>
                      <p className="mt-0.5 text-sm font-bold text-accent">{formatEtb(editRoom.snapshot.prizePool)}</p>
                    </div>
                    <div className="admin-inset-panel p-2.5">
                      <p className="text-[10px] uppercase tracking-wide text-muted">Players</p>
                      <p className="mt-0.5 text-sm font-semibold text-fg">
                        {editRoom.snapshot.playerCount} / {form.maxPlayers}
                      </p>
                    </div>
                    <div className="admin-inset-panel p-2.5">
                      <p className="text-[10px] uppercase tracking-wide text-muted">Phase</p>
                      <p className="mt-0.5 text-sm font-semibold capitalize text-fg">{editRoom.snapshot.phase}</p>
                    </div>
                    <div className="admin-inset-panel p-2.5">
                      <p className="text-[10px] uppercase tracking-wide text-muted">Timer</p>
                      <p className="mt-0.5 text-sm font-semibold tabular-nums text-fg">
                        {phaseLabel(editRoom.snapshot.phase, editRoom.snapshot.countdownSeconds, editRoom.paused)}
                      </p>
                    </div>
                  </>
                )}
              </div>

              {editRoom.snapshot.winnerName && !isJackpot && (
                <div className="rounded-xl border border-primary/25 bg-primary/10 px-4 py-3">
                  <p className="text-sm font-semibold text-fg">
                    Winner: {editRoom.snapshot.winnerName}
                    {editRoom.snapshot.winnerPattern && (
                      <Badge variant="success">{editRoom.snapshot.winnerPattern}</Badge>
                    )}
                  </p>
                </div>
              )}

              {manageTab === "settings" ? (
                <>
                  {editRoom.snapshot.phase === "live" && canWrite && !isJackpot && (
                    <div className="flex items-start gap-2 rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-xs text-fg">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>Room is live — timing and stake changes apply from the next round.</span>
                    </div>
                  )}

                  {isJackpot ? (
                    <>
                      <p className="text-xs text-muted">
                        Rolling jackpot: {jackpotForm.contributionPercent}% of each lobby game&apos;s entry fees feeds
                        the pool. After every <strong>{jackpotForm.gamesPerCycle}</strong> platform games, top 3
                        players on the last-10-game leaderboard split the pool (50% / 65% of remainder / rest).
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
                            onChange={(e) =>
                              setJackpotForm({ ...jackpotForm, gamesPerCycle: Number(e.target.value) })
                            }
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
                            onChange={(e) =>
                              setJackpotForm({ ...jackpotForm, contributionPercent: Number(e.target.value) })
                            }
                          />
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <SectionTitle>Entry fee &amp; prize pool</SectionTitle>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <Label>Entry fee / stake (ETB)</Label>
                            <Input
                              type="number"
                              value={form.stake}
                              disabled={!canWrite}
                              onChange={(e) => setForm({ ...form, stake: Number(e.target.value) })}
                            />
                          </div>
                          <div>
                            <Label>Rake (%)</Label>
                            <Input
                              type="number"
                              min={0}
                              max={100}
                              value={Math.round(form.rakePercent * 100)}
                              disabled={!canWrite}
                              onChange={(e) => setForm({ ...form, rakePercent: Number(e.target.value) / 100 })}
                            />
                          </div>
                        </div>
                        <div className="mt-2 grid gap-1.5 rounded-lg border border-border bg-surface-muted/30 px-3 py-2 text-[11px] text-muted">
                          <p>
                            Max prize at capacity:{" "}
                            <strong className="text-fg">
                              {formatEtb(estimatedPool(form.stake, form.maxPlayers, form.rakePercent))}
                            </strong>
                          </p>
                          <p>
                            Max platform rake / round:{" "}
                            <strong className="text-fg">
                              {formatEtb(estimatedRake(form.stake, form.maxPlayers, form.rakePercent))}
                            </strong>
                          </p>
                        </div>
                      </div>

                      <div>
                        <SectionTitle>Player limits</SectionTitle>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <Label>Minimum players</Label>
                            <Input
                              type="number"
                              value={form.minPlayers}
                              disabled={!canWrite}
                              onChange={(e) => setForm({ ...form, minPlayers: Number(e.target.value) })}
                            />
                          </div>
                          <div>
                            <Label>Maximum players</Label>
                            <Input
                              type="number"
                              value={form.maxPlayers}
                              disabled={!canWrite}
                              onChange={(e) => setForm({ ...form, maxPlayers: Number(e.target.value) })}
                            />
                          </div>
                        </div>
                        {form.maxPlayers < form.minPlayers && (
                          <p className="mt-1.5 text-[11px] text-error">Max players must be ≥ minimum.</p>
                        )}
                      </div>

                      <div>
                        <SectionTitle>Lobby &amp; round timing</SectionTitle>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <div>
                            <Label>Lobby (s)</Label>
                            <Input
                              type="number"
                              value={form.lobbySeconds}
                              disabled={!canWrite}
                              onChange={(e) => setForm({ ...form, lobbySeconds: Number(e.target.value) })}
                            />
                          </div>
                          <div>
                            <Label>Lock (s)</Label>
                            <Input
                              type="number"
                              value={form.lockSeconds}
                              disabled={!canWrite}
                              onChange={(e) => setForm({ ...form, lockSeconds: Number(e.target.value) })}
                            />
                          </div>
                          <div>
                            <Label>Reset (s)</Label>
                            <Input
                              type="number"
                              value={form.endedResetSeconds}
                              disabled={!canWrite}
                              onChange={(e) => setForm({ ...form, endedResetSeconds: Number(e.target.value) })}
                            />
                          </div>
                        </div>
                        <p className="mt-2 text-xs text-muted">
                          Use <strong>Schedule</strong> to restart the lobby countdown when the room is stuck in waiting.
                        </p>
                      </div>
                    </>
                  )}
                </>
              ) : isJackpot ? (
                <>
                  <div>
                    <SectionTitle>Leaderboard preview (last 10 games)</SectionTitle>
                    {!jackpotLiveStatus?.topPlayers?.length ? (
                      <p className="text-sm text-muted">No ranked players yet — play lobby games to earn points.</p>
                    ) : (
                      <TableWrap>
                        <thead>
                          <tr>
                            <th>Rank</th>
                            <th>Player</th>
                            <th>Points</th>
                            <th>Projected prize</th>
                          </tr>
                        </thead>
                        <tbody>
                          {jackpotLiveStatus.topPlayers.map((p) => (
                            <tr key={p.rank}>
                              <td>#{p.rank}</td>
                              <td className="font-medium">{p.playerName}</td>
                              <td className="tabular-nums">{p.totalPoints}</td>
                              <td className="font-semibold text-accent">{formatEtb(p.projectedPrizeEtb)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </TableWrap>
                    )}
                  </div>

                  <div>
                    <SectionTitle>Recent payouts</SectionTitle>
                    {!jackpotLiveStatus?.recentPayouts?.length ? (
                      <p className="text-sm text-muted">No payouts recorded yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {jackpotLiveStatus.recentPayouts.map((p) => (
                          <div key={p.id} className="admin-list-item border border-border bg-surface-elevated">
                            <div>
                              <p className="font-medium text-fg">Cycle #{p.cycleNumber}</p>
                              <p className="text-xs text-muted">{formatDate(p.paidAt)}</p>
                            </div>
                            <span className="font-bold text-accent">{formatEtb(p.poolEtb)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <SectionTitle>Players ({editRoom.players?.length ?? 0})</SectionTitle>
                    {!editRoom.players?.length ? (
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
                          {editRoom.players.map((p) => (
                            <tr key={p.id}>
                              <td>
                                <p className="font-medium">{p.name}</p>
                                <p className="font-mono text-[10px] text-muted">{p.id}</p>
                              </td>
                              <td>{p.cards}</td>
                              <td>
                                {p.eliminated ? (
                                  <Badge variant="danger">eliminated</Badge>
                                ) : p.queued ? (
                                  <Badge variant="info">queued</Badge>
                                ) : (
                                  <Badge variant="success">active</Badge>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </TableWrap>
                    )}
                  </div>

                  <div>
                    <SectionTitle>Draw · round #{editRoom.snapshot.roundNumber}</SectionTitle>
                    {editRoom.snapshot.phase === "live" ||
                    (editRoom.snapshot.calledNumbers?.length ?? 0) > 0 ? (
                      <DrawGrid numbers={editRoom.snapshot.calledNumbers ?? []} />
                    ) : (
                      <p className="text-sm text-muted">Numbers appear once the live phase begins</p>
                    )}
                  </div>

                  {detailWinners.length > 0 && (
                    <div>
                      <SectionTitle>Recent winners</SectionTitle>
                      <div className="space-y-2">
                        {detailWinners.map((w) => (
                          <div key={w.id} className="admin-list-item border border-border bg-surface-elevated">
                            <div>
                              <p className="font-medium text-fg">
                                Round #{w.roundNumber} · {w.winnerName}
                              </p>
                              <p className="text-xs text-muted">
                                {w.pattern} · {formatDate(w.endedAt)}
                              </p>
                            </div>
                            <span className="font-bold text-accent">{formatEtb(w.prizePool)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </Modal>
      </div>
    </RequirePermission>
  );
}

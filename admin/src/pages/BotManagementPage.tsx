import { useCallback, useEffect, useMemo, useState } from "react";
import { Bot, Pencil, Plus, RefreshCw, Trash2, Wallet } from "lucide-react";
import { api } from "../lib/api";
import { useToast } from "../lib/toast";
import { useConfirm } from "../lib/confirm";
import { usePermissions } from "../lib/permissions";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Label,
  LoadingPage,
  Modal,
  PageHeader,
  TableWrap,
} from "../components/ui";
import { cn } from "../lib/utils";

interface BotRow {
  id: string;
  playerId: string;
  name: string;
  enabled: boolean;
  defaultCardCount: number;
  winProbability: number;
  balanceTopUpAmount: number;
  autoTopUpEnabled: boolean;
  enabledRoomIds: string[];
  balance: number;
  selectedCards?: number;
  activeRooms?: string[];
  luckyNumbers?: number[];
}

interface RoomRow {
  roomId: string;
  archived: boolean;
  players?: Array<{
    id: string;
    name: string;
    selectedCards?: number;
    luckyNumbers?: number[];
  }>;
}

const EMPTY_FORM = {
  name: "",
  balance: 250,
  defaultCardCount: 2,
  winProbability: 20,
  enabled: true,
  autoTopUpEnabled: false,
  balanceTopUpAmount: 250,
  enabledRoomIds: [] as string[],
};

export function BotManagementPage() {
  const { push } = useToast();
  const { confirm } = useConfirm();
  const { can } = usePermissions();
  const canWrite = can("games.*");
  const [bots, setBots] = useState<BotRow[]>([]);
  const [rooms, setRooms] = useState<RoomRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [selected, setSelected] = useState<BotRow | null>(null);
  const [topUpAmount, setTopUpAmount] = useState(250);
  const [form, setForm] = useState(EMPTY_FORM);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const editing = Boolean(selected && editorOpen);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [botsRes, gamesRes] = await Promise.all([api.bots(), api.games()]);
      const roomRows = ((gamesRes.rooms ?? []) as RoomRow[]).filter((room) => room.roomId !== "jackpot");
      const enrichedBots = ((botsRes.items ?? []) as BotRow[]).map((bot) => {
        const activeRooms = roomRows.filter((room) => room.players?.some((player) => player.id === bot.playerId));
        const selectedCards = activeRooms.reduce(
          (sum, room) => sum + (room.players?.find((player) => player.id === bot.playerId)?.selectedCards ?? 0),
          0
        );
        const luckyNumbers =
          activeRooms.flatMap((room) => room.players?.find((player) => player.id === bot.playerId)?.luckyNumbers ?? []);
        return {
          ...bot,
          selectedCards,
          activeRooms: activeRooms.map((room) => room.roomId),
          luckyNumbers,
        };
      });
      setBots(enrichedBots);
      setRooms(roomRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load bots");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const roomOptions = useMemo(
    () => rooms.filter((room) => !room.archived).sort((a, b) => a.roomId.localeCompare(b.roomId)),
    [rooms]
  );

  const openCreate = () => {
    setSelected(null);
    setForm(EMPTY_FORM);
    setEditorOpen(true);
  };

  const openEdit = (bot: BotRow) => {
    setSelected(bot);
    setForm({
      name: bot.name,
      balance: bot.balance,
      defaultCardCount: bot.defaultCardCount,
      winProbability: Math.round(bot.winProbability * 100),
      enabled: bot.enabled,
      autoTopUpEnabled: bot.autoTopUpEnabled,
      balanceTopUpAmount: bot.balanceTopUpAmount,
      enabledRoomIds: bot.enabledRoomIds,
    });
    setEditorOpen(true);
  };

  const save = async () => {
    try {
      const payload = {
        name: form.name,
        balance: form.balance,
        defaultCardCount: form.defaultCardCount,
        winProbability: form.winProbability / 100,
        enabled: form.enabled,
        autoTopUpEnabled: form.autoTopUpEnabled,
        balanceTopUpAmount: form.balanceTopUpAmount,
        enabledRoomIds: form.enabledRoomIds,
      };
      if (editing && selected) {
        await api.updateBot(selected.id, payload);
        push("success", "Bot updated");
      } else {
        await api.createBot(payload);
        push("success", "Bot created");
      }
      setEditorOpen(false);
      await load();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Save failed");
    }
  };

  const remove = async (bot: BotRow) => {
    const ok = await confirm({
      title: "Delete bot",
      message: `Delete ${bot.name}? This removes the bot profile from admin management.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (!ok) return;
    try {
      await api.deleteBot(bot.id);
      push("success", "Bot deleted");
      await load();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Delete failed");
    }
  };

  const toggleEnabled = async (bot: BotRow) => {
    if (!canWrite || togglingId) return;
    const next = !bot.enabled;
    setTogglingId(bot.id);
    setBots((rows) => rows.map((row) => (row.id === bot.id ? { ...row, enabled: next } : row)));
    try {
      await api.updateBot(bot.id, { enabled: next });
      push("success", next ? `${bot.name} enabled` : `${bot.name} disabled`);
    } catch (err) {
      setBots((rows) => rows.map((row) => (row.id === bot.id ? { ...row, enabled: bot.enabled } : row)));
      push("error", err instanceof Error ? err.message : "Failed to update bot");
    } finally {
      setTogglingId(null);
    }
  };

  const submitTopUp = async () => {
    if (!selected) return;
    try {
      await api.topUpBot(selected.id, topUpAmount);
      setTopUpOpen(false);
      push("success", "Bot funded");
      await load();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Top-up failed");
    }
  };

  if (loading) return <LoadingPage />;
  if (error) return <ErrorState message={error} onRetry={() => void load()} />;

  return (
    <div>
      <PageHeader
        title="Bot Management"
        description="Create house-controlled players that join live lobbies, buy cards, grow prize pools, and play through the same game flow as humans."
        action={
          <>
            <Button variant="secondary" onClick={() => void load()}>
              <RefreshCw className="h-4 w-4" />
              Refresh
            </Button>
            {canWrite && (
              <Button onClick={openCreate}>
                <Plus className="h-4 w-4" />
                Create bot
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card title="Total bots">
          <p className="text-3xl font-bold text-heading">{bots.length}</p>
        </Card>
        <Card title="Enabled">
          <p className="text-3xl font-bold text-heading">{bots.filter((bot) => bot.enabled).length}</p>
        </Card>
        <Card title="Total bot balance">
          <p className="text-3xl font-bold text-heading">
            {bots.reduce((sum, bot) => sum + bot.balance, 0).toLocaleString()} ETB
          </p>
        </Card>
      </div>

      <div className="mt-6">
        {bots.length === 0 ? (
          <EmptyState title="No bots yet" description="Create your first bot to let house-controlled players join live rooms." />
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>Bot</th>
                <th>Balance</th>
                <th>Cards</th>
                <th>Selected now</th>
                <th>Win chance</th>
                <th>Rooms</th>
                <th>Enabled</th>
                {canWrite && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {bots.map((bot) => (
                <tr key={bot.id}>
                  <td>
                    <div className="flex items-center gap-2">
                      <span className="rounded-xl bg-primary/10 p-2 text-primary">
                        <Bot className="h-4 w-4" />
                      </span>
                      <div>
                        <strong>{bot.name}</strong>
                        <div className="text-xs text-muted">{bot.playerId}</div>
                      </div>
                    </div>
                  </td>
                  <td>{bot.balance.toLocaleString()} ETB</td>
                  <td>{bot.defaultCardCount}</td>
                  <td>
                    <div>
                      <strong>{bot.selectedCards ?? 0}</strong>
                      {!!bot.luckyNumbers?.length && (
                        <div className="text-xs text-muted">
                          Picks: {bot.luckyNumbers.join(", ")}
                        </div>
                      )}
                    </div>
                  </td>
                  <td>
                    <div>
                      <strong>{Math.round(bot.winProbability * 100)}%</strong>
                      <div className="text-xs text-muted">claim if Bingo</div>
                    </div>
                  </td>
                  <td>
                    <div>
                      <div>{bot.enabledRoomIds.length ? bot.enabledRoomIds.join(", ") : "All rooms"}</div>
                      {!!bot.activeRooms?.length && (
                        <div className="text-xs text-muted">Active: {bot.activeRooms.join(", ")}</div>
                      )}
                    </div>
                  </td>
                  <td>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={bot.enabled}
                        aria-label={`${bot.enabled ? "Disable" : "Enable"} ${bot.name}`}
                        disabled={!canWrite || togglingId === bot.id}
                        onClick={() => void toggleEnabled(bot)}
                        className={cn(
                          "relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-50",
                          bot.enabled ? "bg-primary" : "bg-surface-muted"
                        )}
                      >
                        <span
                          className={cn(
                            "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition",
                            bot.enabled ? "left-[22px]" : "left-0.5"
                          )}
                        />
                      </button>
                      <span className={cn("text-xs font-medium", bot.enabled ? "text-success" : "text-muted")}>
                        {bot.enabled ? "On" : "Off"}
                      </span>
                    </div>
                  </td>
                  {canWrite && (
                    <td>
                      <div className="flex gap-2">
                        <Button size="sm" variant="secondary" onClick={() => openEdit(bot)}>
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setSelected(bot);
                            setTopUpAmount(bot.balanceTopUpAmount || 250);
                            setTopUpOpen(true);
                          }}
                        >
                          <Wallet className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="sm" variant="danger" onClick={() => void remove(bot)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </div>

      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editing ? "Edit bot" : "Create bot"}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditorOpen(false)}>Cancel</Button>
            <Button onClick={() => void save()}>{editing ? "Save changes" : "Create bot"}</Button>
          </div>
        }
      >
        <div className="grid gap-4">
          <div>
            <Label>Name</Label>
            <Input value={form.name} onChange={(e) => setForm((v) => ({ ...v, name: e.target.value }))} />
          </div>
          {!editing && (
            <div>
              <Label>Initial balance (ETB)</Label>
              <Input
                type="number"
                min={0}
                value={form.balance}
                onChange={(e) => setForm((v) => ({ ...v, balance: Number(e.target.value) || 0 }))}
              />
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label>Default card count</Label>
              <Input
                type="number"
                min={1}
                max={5}
                value={form.defaultCardCount}
                onChange={(e) => setForm((v) => ({ ...v, defaultCardCount: Number(e.target.value) || 1 }))}
              />
            </div>
            <div>
              <Label>Win chance (%)</Label>
              <Input
                type="number"
                min={0}
                max={100}
                value={form.winProbability}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  setForm((v) => ({
                    ...v,
                    winProbability: Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0,
                  }));
                }}
              />
              <p className="mt-1.5 text-xs text-muted">
                When this bot has Bingo, chance it claims that round (rolled once). 0% = never claims, 100% = always claims immediately.
              </p>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label>Auto top-up amount (ETB)</Label>
              <Input
                type="number"
                min={0}
                value={form.balanceTopUpAmount}
                onChange={(e) => setForm((v) => ({ ...v, balanceTopUpAmount: Number(e.target.value) || 0 }))}
              />
            </div>
            <label className="flex items-center gap-2 rounded-xl border border-border px-3 py-3 text-sm">
              <input
                type="checkbox"
                checked={form.autoTopUpEnabled}
                onChange={(e) => setForm((v) => ({ ...v, autoTopUpEnabled: e.target.checked }))}
              />
              Auto top-up
            </label>
          </div>
          <label className="flex items-center gap-2 rounded-xl border border-border px-3 py-3 text-sm">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setForm((v) => ({ ...v, enabled: e.target.checked }))}
            />
            Enabled
          </label>
          <div>
            <Label>Enabled rooms</Label>
            <div className="grid gap-2 sm:grid-cols-2">
              {roomOptions.map((room) => (
                <label key={room.roomId} className="flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm">
                  <input
                    type="checkbox"
                    checked={form.enabledRoomIds.includes(room.roomId)}
                    onChange={(e) =>
                      setForm((v) => ({
                        ...v,
                        enabledRoomIds: e.target.checked
                          ? [...v.enabledRoomIds, room.roomId]
                          : v.enabledRoomIds.filter((id) => id !== room.roomId),
                      }))
                    }
                  />
                  {room.roomId}
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted">Leave all unchecked to allow the bot in every non-jackpot room.</p>
          </div>
        </div>
      </Modal>

      <Modal
        open={topUpOpen}
        onClose={() => setTopUpOpen(false)}
        title={`Top up ${selected?.name ?? "bot"}`}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setTopUpOpen(false)}>Cancel</Button>
            <Button onClick={() => void submitTopUp()}>Fund bot</Button>
          </div>
        }
      >
        <div>
          <Label>Amount (ETB)</Label>
          <Input type="number" min={1} value={topUpAmount} onChange={(e) => setTopUpAmount(Number(e.target.value) || 0)} />
        </div>
      </Modal>
    </div>
  );
}

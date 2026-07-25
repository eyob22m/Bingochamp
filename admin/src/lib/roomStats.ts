const JACKPOT_ROOM_ID = "jackpot";

export interface RoomStatsSnapshot {
  roomId: string;
  archived: boolean;
  paused: boolean;
  snapshot: {
    phase: string;
    playerCount: number;
  };
}

export interface OperationalRoomStats {
  total: number;
  liveWithPlayers: number;
  liveEmpty: number;
  waiting: number;
  waitingWithPlayers: number;
  withPlayers: number;
  paused: number;
  archived: number;
  open: number;
}

export function withoutJackpotRoom<T extends { roomId: string }>(list: T[]): T[] {
  return list.filter((r) => r.roomId !== JACKPOT_ROOM_ID);
}

export function computeOperationalRoomStats(rooms: RoomStatsSnapshot[]): OperationalRoomStats {
  const active = rooms.filter((r) => !r.archived);
  const liveWithPlayers = active.filter(
    (r) => r.snapshot.phase === "live" && r.snapshot.playerCount > 0
  ).length;
  const liveEmpty = active.filter(
    (r) => r.snapshot.phase === "live" && r.snapshot.playerCount === 0
  ).length;
  const waiting = active.filter((r) => r.snapshot.phase === "waiting").length;
  const waitingWithPlayers = active.filter(
    (r) => r.snapshot.phase === "waiting" && r.snapshot.playerCount > 0
  ).length;
  const withPlayers = active.filter((r) => r.snapshot.playerCount > 0).length;
  const paused = active.filter((r) => r.paused).length;
  const archived = rooms.filter((r) => r.archived).length;
  const open = active.filter((r) => !r.paused).length;

  return {
    total: rooms.length,
    liveWithPlayers,
    liveEmpty,
    waiting,
    waitingWithPlayers,
    withPlayers,
    paused,
    archived,
    open,
  };
}

export function liveGamesDelta(stats: OperationalRoomStats): string {
  if (stats.liveEmpty > 0) {
    return `${stats.liveEmpty} empty auto-cycle(s)`;
  }
  return "With players in live phase";
}

export function waitingDelta(stats: OperationalRoomStats): string {
  if (stats.waitingWithPlayers > 0) {
    return `${stats.waitingWithPlayers} with players · ${stats.waiting} total`;
  }
  return `${stats.waiting} room(s) in lobby`;
}

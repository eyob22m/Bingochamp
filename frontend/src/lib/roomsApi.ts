import { getBackendUrl } from "./backendUrl";

export interface PublicRoom {
  roomId: string;
  stake: number;
  phase: string;
  playerCount: number;
  maxPlayers: number;
  prizePool: number;
  countdownSeconds: number;
  roundNumber: number;
  paused: boolean;
}

let cachedRooms: PublicRoom[] | null = null;
let roomsCacheAt = 0;
const ROOMS_CACHE_MS = 20_000;

export function getCachedPublicRooms(): PublicRoom[] | null {
  if (!cachedRooms || Date.now() - roomsCacheAt >= ROOMS_CACHE_MS) return null;
  return cachedRooms;
}

export async function fetchPublicRooms(): Promise<PublicRoom[]> {
  const res = await fetch(`${getBackendUrl()}/api/rooms`);
  if (!res.ok) {
    throw new Error(`Failed to load rooms (${res.status})`);
  }
  const data = (await res.json()) as { rooms: PublicRoom[] };
  const rooms = data.rooms ?? [];
  cachedRooms = rooms;
  roomsCacheAt = Date.now();
  return rooms;
}

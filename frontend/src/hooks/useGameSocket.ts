import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";
import { getSocketUrl } from "../lib/socket";
import { isOffline, isSlowNetwork } from "../lib/network";
import type { WalletSnapshot } from "../lib/walletApi";
import type { BingoCard, EndedResult, GameSnapshot, JoinPayload, WinnerRecord, GamePhase } from "../types";
import { getPermanentCard } from "../lib/bingoCard";

interface UseGameSocketOptions {
  initData: string;
  roomId: string;
  displayName: string;
  isTelegram: boolean;
  enabled: boolean;
  /** Omit to use the room's configured stake on the server */
  stake?: number;
}

interface OfflineGameCache {
  roomId: string;
  snapshot: GameSnapshot | null;
  cards: BingoCard[];
  calledNumbers: number[];
  lastCalled: number | null;
  luckyNumbers: number[];
  savedAt: number;
}

const OFFLINE_GAME_KEY = "bingo-champ-game-offline";
const LOBBY_PICKS_KEY = "bingo-champ-lobby-picks";

/** Mid-lobby card picks — survive page reload for the same game session only. */
interface LobbyPicksCache {
  roomId: string;
  roundNumber: number;
  gameId: string;
  luckyNumbers: number[];
  savedAt: number;
}

function gameSessionId(roomId: string, roundNumber: number): string {
  return `${roomId}:r${roundNumber}`;
}

function loadOfflineGame(roomId: string): OfflineGameCache | null {
  try {
    const raw = localStorage.getItem(`${OFFLINE_GAME_KEY}:${roomId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfflineGameCache;
    if (parsed.roomId !== roomId) return null;
    if (Date.now() - parsed.savedAt > 30 * 60_000) return null;
    return {
      ...parsed,
      snapshot: scrubSnapshotForStorage(parsed.snapshot),
      luckyNumbers: [],
    };
  } catch {
    return null;
  }
}

function clearOfflineGame(roomId: string): void {
  try {
    localStorage.removeItem(`${OFFLINE_GAME_KEY}:${roomId}`);
  } catch {
    /* ignore */
  }
}

function scrubSnapshotForStorage(snapshot: GameSnapshot | null): GameSnapshot | null {
  if (!snapshot) return null;
  // takenNumbers and lobbyPicks are transient lobby state managed by LOBBY_PICKS_KEY.
  // Never persist them in the offline game blob — they cause stale marks on a fresh board.
  return { ...snapshot, takenNumbers: [], lobbyPicks: [] };
}

function saveOfflineGame(cache: OfflineGameCache): void {
  try {
    localStorage.setItem(
      `${OFFLINE_GAME_KEY}:${cache.roomId}`,
      JSON.stringify({
        ...cache,
        snapshot: scrubSnapshotForStorage(cache.snapshot),
        luckyNumbers: [],
      })
    );
  } catch {
    /* quota */
  }
}

function lobbyPicksStorageKey(roomId: string, roundNumber?: number): string {
  if (roundNumber && roundNumber > 0) {
    return `${LOBBY_PICKS_KEY}:${gameSessionId(roomId, roundNumber)}`;
  }
  return `${LOBBY_PICKS_KEY}:${roomId}`;
}

function loadLobbyPicks(roomId: string, roundNumber: number): LobbyPicksCache | null {
  if (roundNumber <= 0) return null;
  try {
    const gameId = gameSessionId(roomId, roundNumber);
    const raw = localStorage.getItem(lobbyPicksStorageKey(roomId, roundNumber));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LobbyPicksCache;
    if (parsed.roomId !== roomId) return null;
    if (parsed.roundNumber !== roundNumber) return null;
    if (parsed.gameId && parsed.gameId !== gameId) return null;
    if (Date.now() - parsed.savedAt > 60 * 60_000) return null;
    if (!Array.isArray(parsed.luckyNumbers) || parsed.luckyNumbers.length === 0) return null;
    return {
      roomId,
      roundNumber,
      gameId,
      luckyNumbers: normalizeNumbers(parsed.luckyNumbers),
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

function saveLobbyPicks(roomId: string, roundNumber: number, luckyNumbers: number[]): void {
  try {
    const nums = normalizeNumbers(luckyNumbers);
    if (nums.length === 0 || roundNumber <= 0) {
      clearLobbyPicks(roomId, roundNumber);
      return;
    }
    localStorage.removeItem(lobbyPicksStorageKey(roomId));
    const payload: LobbyPicksCache = {
      roomId,
      roundNumber,
      gameId: gameSessionId(roomId, roundNumber),
      luckyNumbers: nums,
      savedAt: Date.now(),
    };
    localStorage.setItem(lobbyPicksStorageKey(roomId, roundNumber), JSON.stringify(payload));
  } catch {
    /* quota */
  }
}

/** Drop all lobby-pick keys for this room (current + legacy + any round-scoped). */
function clearLobbyPicks(roomId: string, roundNumber?: number): void {
  try {
    localStorage.removeItem(lobbyPicksStorageKey(roomId));
    if (roundNumber && roundNumber > 0) {
      localStorage.removeItem(lobbyPicksStorageKey(roomId, roundNumber));
    }
    // Sweep any leftover round-scoped keys for this room.
    const prefix = `${LOBBY_PICKS_KEY}:${roomId}`;
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && (key === prefix || key.startsWith(`${prefix}:`))) {
        toRemove.push(key);
      }
    }
    for (const key of toRemove) localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

function applyCards(payload: { card?: BingoCard | null; cards?: BingoCard[] }): BingoCard[] {
  if (payload.cards?.length) return payload.cards;
  if (payload.card) return [payload.card];
  return [];
}

  const WINNER_SCREEN_HOLD_MS = 8_000;
/** Coalesce rapid taps into one authoritative full-state sync. */
const PICK_DEBOUNCE_MS = 0;
const PICK_DEBOUNCE_SLOW_MS = 16;
const PICK_ACK_TIMEOUT_MS = 15_000;
const PICK_MAX_RETRIES = 6;

interface LobbyPickDiff {
  playerId: string;
  playerName: string;
  added: number[];
  removed: number[];
  numbers: number[];
}

interface LobbyPickAck {
  ok: boolean;
  message?: string;
  luckyNumbers?: number[];
  takenNumbers?: number[];
  playerCount?: number;
  roundNumber?: number;
  wallet?: WalletSnapshot;
}

function pickEmitDebounceMs(): number {
  return isSlowNetwork() ? PICK_DEBOUNCE_SLOW_MS : PICK_DEBOUNCE_MS;
}

/** Keep the player's optimistic picks visible when a remote snapshot arrives mid-tap. */
function withLocalLobbyPicks(
  snap: GameSnapshot,
  selfId: string | null,
  localPicks: number[],
  displayName: string
): GameSnapshot {
  if (snap.phase !== "waiting" || !selfId || localPicks.length === 0) return snap;
  const taken = new Set(snap.takenNumbers ?? []);
  for (const n of localPicks) taken.add(n);
  const picks = new Map((snap.lobbyPicks ?? []).map((pick) => [pick.playerId, pick]));
  picks.set(selfId, {
    playerId: selfId,
    playerName: picks.get(selfId)?.playerName || displayName || "You",
    numbers: [...localPicks],
  });
  return {
    ...snap,
    takenNumbers: [...taken].sort((a, b) => a - b),
    lobbyPicks: [...picks.values()].sort((a, b) => a.playerName.localeCompare(b.playerName)),
    playerCount: Math.max(snap.playerCount ?? 0, picks.size),
  };
}

function sameNumbers(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function normalizeNumbers(numbers: number[]): number[] {
  return [...new Set(numbers)].sort((a, b) => a - b);
}

export function useGameSocket({
  initData,
  roomId,
  displayName,
  isTelegram,
  enabled,
  stake,
}: UseGameSocketOptions) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [cards, setCards] = useState<BingoCard[]>([]);
  const [calledNumbers, setCalledNumbers] = useState<number[]>([]);
  const [lastCalled, setLastCalled] = useState<number | null>(null);
  const [snapshot, setSnapshot] = useState<GameSnapshot | null>(null);
  const [endedResult, setEndedResult] = useState<EndedResult | null>(null);
  const [statusMessage, setStatusMessage] = useState("Connecting...");
  const [claimPending, setClaimPending] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [queued, setQueued] = useState(false);
  const [skippedRound, setSkippedRound] = useState(false);
  const [eliminated, setEliminated] = useState(false);
  const [claimEffect, setClaimEffect] = useState<"idle" | "win" | "false">("idle");
  const [recentWinners, setRecentWinners] = useState<WinnerRecord[]>([]);
  const [luckyNumbers, setLuckyNumbers] = useState<number[]>([]);
  const claimPendingRef = useRef(false);
  const luckyNumbersRef = useRef<number[]>([]);
  const confirmedLuckyNumbersRef = useRef<number[]>([]);
  const phaseRef = useRef<GamePhase>("waiting");
  const queuedRef = useRef(false);
  const takenNumberSetRef = useRef(new Set<number>());
  const lastRoundRef = useRef(0);
  const pickEmitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pickSyncPendingRef = useRef(false);
  const pickRequestSeqRef = useRef(0);
  const pickRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pickInFlightRef = useRef(false);
  const pickDirtyRef = useRef(false);
  const pickRetryCountRef = useRef(0);
  const lastSentPicksRef = useRef<number[]>([]);
  const flushPickEmitRef = useRef<() => void>(() => {});
  const onWalletFromPickRef = useRef<((snap: WalletSnapshot) => void) | null>(null);
  const maxCardsPerPlayerRef = useRef(4);
  const winnerHoldUntilRef = useRef(0);
  const selfWinnerRef = useRef(false);
  const [winnerHoldActive, setWinnerHoldActive] = useState(false);
  const offlineHydratedRef = useRef(false);
  const playerIdRef = useRef<string | null>(null);
  const displayNameRef = useRef(displayName);
  const prevRoomIdRef = useRef<string | null>(null);
  const roundNumberRef = useRef(0);
  const gameSessionRef = useRef("");

  useEffect(() => {
    displayNameRef.current = displayName;
  }, [displayName]);

  useEffect(() => {
    const roomChanged = prevRoomIdRef.current != null && prevRoomIdRef.current !== roomId;
    if (roomChanged && prevRoomIdRef.current) {
      clearLobbyPicks(prevRoomIdRef.current);
      clearOfflineGame(prevRoomIdRef.current);
    }
    prevRoomIdRef.current = roomId;

    offlineHydratedRef.current = false;
    pickSyncPendingRef.current = false;
    pickInFlightRef.current = false;
    pickDirtyRef.current = false;
    pickRetryCountRef.current = 0;
    lastSentPicksRef.current = [];
    pickRequestSeqRef.current += 1;
    if (pickEmitTimerRef.current) {
      window.clearTimeout(pickEmitTimerRef.current);
      pickEmitTimerRef.current = null;
    }
    if (pickRetryTimerRef.current) {
      window.clearTimeout(pickRetryTimerRef.current);
      pickRetryTimerRef.current = null;
    }
    setCards([]);
    setCalledNumbers([]);
    setLastCalled(null);
    setSnapshot(null);
    // Always start empty — never hydrate previous game picks before game:joined.
    // Mid-lobby refresh restore happens only after join confirms the same gameId.
    setLuckyNumbers([]);
    luckyNumbersRef.current = [];
    confirmedLuckyNumbersRef.current = [];
    roundNumberRef.current = 0;
    gameSessionRef.current = "";
  }, [roomId]);

  useEffect(() => {
    if (!enabled || offlineHydratedRef.current) return;
    const cached = loadOfflineGame(roomId);
    if (!cached) return;
    offlineHydratedRef.current = true;
    setSnapshot(cached.snapshot);
    setCards(cached.cards);
    setCalledNumbers(cached.calledNumbers);
    setLastCalled(cached.lastCalled);
    // Lobby picks come from LOBBY_PICKS_KEY — not the offline game blob.
    if (isOffline()) {
      setStatusMessage("Offline — showing saved game");
      setConnected(false);
    }
  }, [enabled, roomId]);

  const persistOffline = useCallback(
    (
      snap: GameSnapshot | null,
      nextCards: BingoCard[],
      nextCalled: number[],
      nextLast: number | null,
      nextLucky: number[]
    ) => {
      saveOfflineGame({
        roomId,
        snapshot: snap,
        cards: nextCards,
        calledNumbers: nextCalled,
        lastCalled: nextLast,
        luckyNumbers: nextLucky,
        savedAt: Date.now(),
      });
    },
    [roomId]
  );

  useEffect(() => {
    luckyNumbersRef.current = luckyNumbers;
  }, [luckyNumbers]);

  useEffect(() => {
    phaseRef.current = snapshot?.phase ?? "waiting";
    maxCardsPerPlayerRef.current = Math.max(
      1,
      Math.min(4, Math.round(snapshot?.maxCardsPerPlayer ?? 4) || 4),
    );
    const taken = new Set(snapshot?.takenNumbers ?? []);
    // Never drop the player's own optimistic marks from the local taken set.
    for (const n of luckyNumbersRef.current) taken.add(n);
    takenNumberSetRef.current = taken;
  }, [snapshot?.phase, snapshot?.takenNumbers, snapshot?.maxCardsPerPlayer]);

  useEffect(() => {
    queuedRef.current = queued;
  }, [queued]);

  const commitLuckyNumbers = useCallback((numbers: number[], options?: { confirmed?: boolean }) => {
    const next = normalizeNumbers(numbers);
    if (options?.confirmed) {
      confirmedLuckyNumbersRef.current = next;
    }
    if (sameNumbers(luckyNumbersRef.current, next)) {
      luckyNumbersRef.current = next;
    } else {
      luckyNumbersRef.current = next;
      setLuckyNumbers(next);
    }
    // Picks persist for the current game session only (mid-lobby reload).
    if (phaseRef.current === "waiting" && next.length > 0) {
      const round = roundNumberRef.current || lastRoundRef.current;
      if (round > 0) saveLobbyPicks(roomId, round, next);
    } else if (next.length === 0 || phaseRef.current !== "waiting") {
      clearLobbyPicks(roomId, roundNumberRef.current || lastRoundRef.current || undefined);
    }
  }, [roomId]);

  const resetLobbyBoard = useCallback(() => {
    commitLuckyNumbers([], { confirmed: true });
    confirmedLuckyNumbersRef.current = [];
    takenNumberSetRef.current = new Set();
    clearLobbyPicks(roomId, roundNumberRef.current || lastRoundRef.current || undefined);
    // Force 0/N cards in stats and unmark every cell on the board.
    setSnapshot((prev) =>
      prev ? { ...prev, takenNumbers: [], lobbyPicks: [] } : prev
    );
  }, [commitLuckyNumbers, roomId]);

  useEffect(() => {
    if (!enabled || !snapshot) return;
    const nextLast =
      snapshot.phase === "live" && calledNumbers.length > 0
        ? calledNumbers[calledNumbers.length - 1] ?? null
        : null;
    persistOffline(snapshot, cards, calledNumbers, nextLast, luckyNumbers);
  }, [enabled, snapshot, cards, calledNumbers, luckyNumbers, persistOffline]);

  const clearWinnerHold = useCallback(() => {
    winnerHoldUntilRef.current = 0;
    setWinnerHoldActive(false);
  }, []);

  const startWinnerHold = useCallback(() => {
    const until = Date.now() + WINNER_SCREEN_HOLD_MS;
    winnerHoldUntilRef.current = until;
    setWinnerHoldActive(true);
    window.setTimeout(() => {
      if (winnerHoldUntilRef.current === until) {
        winnerHoldUntilRef.current = 0;
        setWinnerHoldActive(false);
      }
    }, WINNER_SCREEN_HOLD_MS);
  }, []);

  const applySnapshot = useCallback((snap: GameSnapshot) => {
    if (snap.roundNumber > 0) {
      const nextSession = gameSessionId(snap.roomId, snap.roundNumber);
      if (gameSessionRef.current && gameSessionRef.current !== nextSession) {
        luckyNumbersRef.current = [];
        confirmedLuckyNumbersRef.current = [];
        setLuckyNumbers([]);
        takenNumberSetRef.current = new Set();
        clearLobbyPicks(roomId);
      }
      gameSessionRef.current = nextSession;
      lastRoundRef.current = snap.roundNumber;
      roundNumberRef.current = snap.roundNumber;
    }
    // Lobby board applies synchronously so taken cells are never stale.
    if (snap.phase === "waiting") {
      const merged = withLocalLobbyPicks(
        snap,
        playerIdRef.current,
        luckyNumbersRef.current,
        displayNameRef.current
      );
      setSnapshot(merged);
      // Keep called numbers frozen while the winner screen is still held —
      // waiting snapshots clear the call list and would blank winner-card marks.
      if (winnerHoldUntilRef.current <= Date.now()) {
        setCalledNumbers(merged.calledNumbers);
      }
      setLastCalled(null);
      const taken = new Set(merged.takenNumbers ?? []);
      for (const n of luckyNumbersRef.current) taken.add(n);
      takenNumberSetRef.current = taken;
      return;
    }
    startTransition(() => {
      setSnapshot(snap);
      setCalledNumbers(snap.calledNumbers);
      if (snap.phase === "live" && snap.calledNumbers.length > 0) {
        setLastCalled(snap.calledNumbers[snap.calledNumbers.length - 1] ?? null);
      } else if (snap.phase !== "live") {
        setLastCalled(null);
      }
    });
  }, [roomId]);

  const patchBoardFromServer = useCallback(
    (luckyNums: number[], takenNumbers?: number[], playerCount?: number) => {
      const nums = normalizeNumbers(luckyNums);
      commitLuckyNumbers(nums, { confirmed: true });
      setSnapshot((prev) => {
        if (!prev || prev.phase !== "waiting") return prev;
        const pid = playerIdRef.current;
        const taken = new Set(takenNumbers ?? prev.takenNumbers);
        for (const n of nums) taken.add(n);
        const picks = new Map(prev.lobbyPicks.map((pick) => [pick.playerId, pick]));
        if (pid) {
          if (nums.length === 0) picks.delete(pid);
          else {
            picks.set(pid, {
              playerId: pid,
              playerName: picks.get(pid)?.playerName || displayNameRef.current || "You",
              numbers: nums,
            });
          }
        }
        const takenArr = [...taken].sort((a, b) => a - b);
        takenNumberSetRef.current = new Set(takenArr);
        for (const n of luckyNumbersRef.current) takenNumberSetRef.current.add(n);
        return {
          ...prev,
          takenNumbers: takenArr,
          lobbyPicks: [...picks.values()],
          playerCount: playerCount ?? Math.max(prev.playerCount ?? 0, picks.size),
        };
      });
    },
    [commitLuckyNumbers]
  );

  const applyPickAck = useCallback(
    (requestSeq: number, err: unknown, response?: LobbyPickAck, sent?: number[]) => {
      const stale = requestSeq < pickRequestSeqRef.current;

      // Network / timeout — keep optimistic marks and retry with backoff.
      if (err) {
        if (stale) return;
        pickInFlightRef.current = false;
        pickSyncPendingRef.current = false;
        if (phaseRef.current !== "waiting") return;
        if (pickRetryCountRef.current >= PICK_MAX_RETRIES) {
          setStatusMessage("Could not sync picks — check connection and tap again.");
          pickRetryCountRef.current = 0;
          return;
        }
        pickRetryCountRef.current += 1;
        pickDirtyRef.current = true;
        const delay = Math.min(2_000, 250 * 2 ** (pickRetryCountRef.current - 1));
        if (pickRetryTimerRef.current) window.clearTimeout(pickRetryTimerRef.current);
        pickRetryTimerRef.current = window.setTimeout(() => {
          pickRetryTimerRef.current = null;
          flushPickEmitRef.current();
        }, delay);
        setStatusMessage("Connection slow — retrying your card picks…");
        return;
      }

      // Wallet first — balance must reflect payment before/with confirmed seats.
      if (response?.wallet) {
        onWalletFromPickRef.current?.(response.wallet);
      }

      if (response?.ok === false) {
        if (stale) return;
        pickInFlightRef.current = false;
        pickDirtyRef.current = false;
        pickRetryCountRef.current = 0;
        pickSyncPendingRef.current = false;
        const rejectMsg = response.message ?? "Could not update pick. Please try again.";
        setStatusMessage(
          /maximum cards reached/i.test(rejectMsg) ? "Maximum cards reached" : rejectMsg,
        );
        // Unpaid / rejected seats never stick — revert to server (paid) picks only.
        patchBoardFromServer(
          response.luckyNumbers ?? confirmedLuckyNumbersRef.current,
          response.takenNumbers,
          response.playerCount
        );
        return;
      }

      // Success: ignore outdated acks entirely (do not clobber newer confirmed state).
      if (stale) return;
      pickInFlightRef.current = false;
      pickRetryCountRef.current = 0;
      const serverNums = normalizeNumbers(
        response?.luckyNumbers ?? sent ?? confirmedLuckyNumbersRef.current
      );
      const intent = luckyNumbersRef.current;
      confirmedLuckyNumbersRef.current = serverNums;
      lastSentPicksRef.current = serverNums;

      // If the user changed picks while this request was in flight, keep their intent
      // and immediately bill the newer set — never drop unpaid-looking stale seats.
      const intentMovedAhead = Boolean(sent && !sameNumbers(intent, sent));
      if (intentMovedAhead) {
        pickDirtyRef.current = true;
        pickSyncPendingRef.current = true;
      } else {
        commitLuckyNumbers(serverNums, { confirmed: true });
        pickSyncPendingRef.current = false;
        pickDirtyRef.current = false;
      }

      const displayNums = intentMovedAhead ? intent : serverNums;
      if (response?.takenNumbers) {
        const taken = new Set(response.takenNumbers);
        for (const n of displayNums) taken.add(n);
        takenNumberSetRef.current = taken;
        setSnapshot((prev) => {
          if (!prev || prev.phase !== "waiting") return prev;
          const pid = playerIdRef.current;
          const picks = new Map(prev.lobbyPicks.map((pick) => [pick.playerId, pick]));
          if (pid) {
            if (displayNums.length === 0) picks.delete(pid);
            else {
              picks.set(pid, {
                playerId: pid,
                playerName: picks.get(pid)?.playerName || displayNameRef.current || "You",
                numbers: [...displayNums],
              });
            }
          }
          return {
            ...prev,
            takenNumbers: [...taken].sort((a, b) => a - b),
            lobbyPicks: [...picks.values()],
            playerCount: response.playerCount ?? Math.max(prev.playerCount ?? 0, picks.size),
          };
        });
      }

      if (pickDirtyRef.current) {
        flushPickEmitRef.current();
      }
    },
    [commitLuckyNumbers, patchBoardFromServer]
  );

  const liveCallLabel = useCallback((snap: GameSnapshot) => {
    const secs = ((snap.callIntervalMs ?? 3000) / 1000).toFixed(
      (snap.callIntervalMs ?? 3000) % 1000 === 0 ? 0 : 1
    );
    if (snap.claimSettling) {
      return `Bingo claimed — calls paused ${snap.countdownSeconds}s for co-winners`;
    }
    return `Live! Numbers every ${secs}s`;
  }, []);

  useEffect(() => {
    if (!enabled) return;

    const s = io(getSocketUrl(), {
      auth: { initData },
      query: {
        roomId,
        ...(stake !== undefined ? { stake: String(stake) } : {}),
        ...(isTelegram ? {} : { name: displayName }),
      },
      transports: ["websocket", "polling"],
      reconnection: true,
      // Keep retrying across deploys / brief outages (exponential backoff).
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1_000,
      reconnectionDelayMax: 16_000,
      randomizationFactor: 0.5,
      timeout: 20_000,
    });

    let serverForcedReconnectTimer: ReturnType<typeof setTimeout> | null = null;
    const clearForcedReconnect = () => {
      if (serverForcedReconnectTimer) {
        clearTimeout(serverForcedReconnectTimer);
        serverForcedReconnectTimer = null;
      }
    };

    s.on("connect", () => {
      clearForcedReconnect();
      setConnected(true);
      setAuthError(null);
      setStatusMessage("Connected");
      claimPendingRef.current = false;
      setClaimPending(false);
      // Re-sync any optimistic picks that queued while offline.
      if (phaseRef.current === "waiting" && (pickDirtyRef.current || pickSyncPendingRef.current)) {
        window.setTimeout(() => flushPickEmitRef.current(), 50);
      }
    });

    s.on("connect_error", (err) => {
      setConnected(false);
      setAuthError(err.message);
      setStatusMessage(isOffline() ? "Offline — will reconnect when online" : "Reconnecting…");
    });

    s.on("disconnect", (reason) => {
      setConnected(false);
      setStatusMessage("Reconnecting…");
      // Server-initiated disconnect does not auto-reconnect — force it (deploys).
      if (reason === "io server disconnect") {
        clearForcedReconnect();
        serverForcedReconnectTimer = setTimeout(() => {
          if (!s.connected) s.connect();
        }, 1_000);
      }
    });

    s.io.on("reconnect_attempt", (attempt) => {
      setConnected(false);
      setStatusMessage(attempt > 1 ? `Reconnecting… (${attempt})` : "Reconnecting…");
    });

    s.io.on("reconnect", () => {
      clearForcedReconnect();
      setConnected(true);
      setStatusMessage("Connected");
    });

    s.io.on("reconnect_failed", () => {
      setConnected(false);
      setStatusMessage("Reconnecting…");
      // Infinity attempts normally never fires; keep trying if it does.
      clearForcedReconnect();
      serverForcedReconnectTimer = setTimeout(() => {
        if (!s.connected) s.connect();
      }, 2_000);
    });

    s.on("server:draining", () => {
      setConnected(false);
      setStatusMessage("Reconnecting…");
    });

    let lastPhase: GamePhase | null = null;
    let selfId: string | null = null;

    s.on("game:joined", (payload: JoinPayload) => {
      lastPhase = payload.snapshot.phase;
      selfId = payload.playerId;
      playerIdRef.current = payload.playerId;
      setPlayerId(payload.playerId);
      // Open lobby: never keep a stale spectating flag from a prior join payload.
      const joinedQueued =
        payload.snapshot.phase === "waiting" ? false : Boolean(payload.queued);
      setQueued(joinedQueued);
      queuedRef.current = joinedQueued;
      setEliminated(false);
      setClaimEffect("idle");
      selfWinnerRef.current = false;
      setCards(applyCards(payload));
      pickSyncPendingRef.current = false;

      const round = payload.snapshot.roundNumber;
      if (round > 0) {
        roundNumberRef.current = round;
        gameSessionRef.current = gameSessionId(roomId, round);
      }

      if (payload.snapshot.phase === "waiting") {
        applySnapshot(payload.snapshot);
        const serverPicks = normalizeNumbers(payload.luckyNumbers ?? []);
        const sessionId = gameSessionId(roomId, round);
        if (serverPicks.length > 0) {
          commitLuckyNumbers(serverPicks, { confirmed: true });
          saveLobbyPicks(roomId, round, serverPicks);
        } else {
          const cached = loadLobbyPicks(roomId, round);
          if (
            cached &&
            cached.roundNumber === round &&
            cached.gameId === sessionId &&
            cached.luckyNumbers.length > 0
          ) {
            commitLuckyNumbers(cached.luckyNumbers, { confirmed: false });
            const requestSeq = pickRequestSeqRef.current + 1;
            pickRequestSeqRef.current = requestSeq;
            pickSyncPendingRef.current = true;
            const sent = [...cached.luckyNumbers];
            s.timeout(PICK_ACK_TIMEOUT_MS).emit(
              "lobby:pick-numbers",
              sent,
              (err: unknown, response?: LobbyPickAck) => applyPickAck(requestSeq, err, response, sent)
            );
          } else {
            commitLuckyNumbers([], { confirmed: true });
            clearLobbyPicks(roomId, round);
          }
        }
      } else {
        // Locked / live / ended — keep server luckyNumbers for card labels.
        applySnapshot(payload.snapshot);
        commitLuckyNumbers(normalizeNumbers(payload.luckyNumbers ?? []), { confirmed: true });
        clearLobbyPicks(roomId);
      }

      if (payload.snapshot.phase === "ended" && payload.endedResult) {
        setEndedResult(payload.endedResult);
        startWinnerHold();
      } else if (payload.snapshot.phase !== "ended") {
        setEndedResult(null);
        clearWinnerHold();
      }
      if (payload.queued) {
        setStatusMessage("Waiting for next round...");
      } else if (payload.snapshot.phase === "waiting") {
        setStatusMessage(`Lobby open — ${payload.snapshot.countdownSeconds}s to pick numbers`);
      } else if (payload.snapshot.phase === "ended") {
        setStatusMessage("Round complete — next lobby soon");
      } else {
        setStatusMessage(`Connected — ${payload.snapshot.playerCount} players`);
      }
    });

    s.on("game:phase-changed", (snap: GameSnapshot) => {
      const prevPhase = lastPhase;
      lastPhase = snap.phase;
      // Keep phaseRef in sync immediately so back-to-back round-state packets
      // are not dropped while React useEffect has not flushed yet.
      phaseRef.current = snap.phase;

      if (snap.phase === "waiting" && prevPhase !== "waiting") {
        setQueued(false);
        queuedRef.current = false;
        setSkippedRound(false);
        setEliminated(false);
        setClaimEffect("idle");
        selfWinnerRef.current = false;
        setCards([]);
        pickSyncPendingRef.current = false;
        pickInFlightRef.current = false;
        pickDirtyRef.current = false;
        pickRetryCountRef.current = 0;
        lastSentPicksRef.current = [];
        pickRequestSeqRef.current += 1;
        if (pickEmitTimerRef.current) {
          window.clearTimeout(pickEmitTimerRef.current);
          pickEmitTimerRef.current = null;
        }
        if (pickRetryTimerRef.current) {
          window.clearTimeout(pickRetryTimerRef.current);
          pickRetryTimerRef.current = null;
        }
        // New lobby — forcibly wipe all local pick state before applying snapshot.
        resetLobbyBoard();
        clearOfflineGame(roomId);
        setLastCalled(null);
        // Apply snapshot with guaranteed empty board so no prior-round numbers leak in.
        const freshSnap = { ...snap, takenNumbers: [], lobbyPicks: [] };
        applySnapshot(freshSnap);
        persistOffline(freshSnap, [], [], null, []);
        const holdRemaining = winnerHoldUntilRef.current - Date.now();
        if (holdRemaining > 0) {
          window.setTimeout(() => {
            setEndedResult(null);
            clearWinnerHold();
            setCalledNumbers([]);
            setStatusMessage(`Lobby open — ${snap.countdownSeconds}s to pick numbers`);
          }, holdRemaining);
          setStatusMessage(`Round complete — lobby opens in ${Math.ceil(holdRemaining / 1000)}s`);
        } else {
          setEndedResult(null);
          clearWinnerHold();
          setCalledNumbers([]);
          setStatusMessage(`Lobby open — ${snap.countdownSeconds}s to pick numbers`);
        }
      } else {
        applySnapshot(snap);
        if (snap.phase === "locked" && prevPhase !== "locked") {
          // Permanent cards: layout is determined by card ID — show instantly.
          const ids = luckyNumbersRef.current;
          if (ids.length > 0) {
            try {
              const localCards = ids.map((id) => getPermanentCard(id));
              setCards(localCards);
              console.info("[cards] local-locked", { ids, cardCount: localCards.length });
            } catch (err) {
              console.warn("[cards] local-locked-failed", err);
            }
          }
          // Keep luckyNumbers so live cards stay labeled with their real card #.
          clearLobbyPicks(roomId);
          setSnapshot((prev) =>
            prev ? { ...prev, takenNumbers: [], lobbyPicks: [] } : prev
          );
          takenNumberSetRef.current = new Set();
          setStatusMessage("Cards locked — game starting...");
        } else if (snap.phase === "live" && prevPhase !== "live") {
          clearLobbyPicks(roomId);
          setStatusMessage(liveCallLabel(snap));
        } else if (snap.phase === "live" && snap.claimSettling) {
          if (!selfWinnerRef.current) {
            setStatusMessage(liveCallLabel(snap));
          }
        } else if (snap.phase === "live" && prevPhase === "live" && !snap.claimSettling) {
          setStatusMessage(liveCallLabel(snap));
        } else if (snap.phase === "ended" && prevPhase !== "ended") {
          clearLobbyPicks(roomId);
          setStatusMessage("Round complete — next lobby soon");
        }
      }
    });

    s.on("game:round-state", (payload: {
      cards?: BingoCard[];
      card?: BingoCard | null;
      queued: boolean;
      skippedRound?: boolean;
      eliminated?: boolean;
    }) => {
      // Late mid-round packets must not stick "queued/spectating" into an open lobby —
      // that blocks lucky-number taps until a full page reload.
      if (phaseRef.current === "waiting") {
        setQueued(false);
        queuedRef.current = false;
        setSkippedRound(false);
        setEliminated(false);
        return;
      }
      const nextCards = applyCards(payload);
      console.info("[cards] round-state", {
        phase: phaseRef.current,
        cardCount: nextCards.length,
        queued: payload.queued,
      });
      // Prefer server cards; if empty but not queued, restore permanent layouts from card IDs.
      if (nextCards.length > 0 || payload.queued) {
        setCards(nextCards);
      } else if (luckyNumbersRef.current.length > 0) {
        try {
          setCards(luckyNumbersRef.current.map((id) => getPermanentCard(id)));
        } catch {
          setCards([]);
        }
      } else {
        setCards([]);
      }
      setQueued(payload.queued);
      queuedRef.current = payload.queued;
      setSkippedRound(payload.skippedRound ?? false);
      setEliminated(payload.eliminated ?? false);
      if (payload.eliminated) {
        setClaimEffect("false");
      }
      if (payload.queued) {
        setStatusMessage(
          payload.skippedRound
            ? "Spectating — pick numbers in the lobby to join"
            : "Waiting for next round..."
        );
      }
    });

    s.on("game:card-dealt", (payload: { cards?: BingoCard[]; card?: BingoCard; queued?: boolean }) => {
      if (phaseRef.current === "waiting") {
        setQueued(false);
        queuedRef.current = false;
        return;
      }
      setCards(applyCards(payload));
      const nextQueued = payload.queued ?? false;
      setQueued(nextQueued);
      queuedRef.current = nextQueued;
    });

    s.on("number:called", ({ number, snapshot: snap }: { number: number; snapshot: GameSnapshot }) => {
      startTransition(() => {
        setLastCalled(number);
        setCalledNumbers((prev) => {
          if (prev.length + 1 === snap.calledNumbers.length && snap.calledNumbers.at(-1) === number) {
            if (prev.at(-1) === number) return prev;
            return [...prev, number];
          }
          return snap.calledNumbers;
        });
        setSnapshot(snap);
      });
    });

    s.on("winners:history", (winners: WinnerRecord[]) => {
      setRecentWinners(winners);
    });

    s.on("winners:updated", (winners: WinnerRecord[]) => {
      setRecentWinners(winners);
    });

    s.on("game:ended", ({ snapshot: snap, result }: { snapshot: GameSnapshot; result: EndedResult }) => {
      // Keep luckyNumbers so winner/card labels still show real card #s.
      clearLobbyPicks(roomId);
      takenNumberSetRef.current = new Set();
      applySnapshot({ ...snap, takenNumbers: [], lobbyPicks: [] });
      setEndedResult(result);
      startWinnerHold();
      const winners = result.winners ?? [];
      if (winners.length > 1) {
        setStatusMessage(
          `${winners.length} winners split ${result.prizePool} ETB — ${winners.map((w) => w.winnerName).join(", ")}`
        );
      } else if (winners.length === 1) {
        const w = winners[0];
        setStatusMessage(
          w.winningCardNumbers.length > 1
            ? `${w.winnerName} wins ${w.prizeShare} ETB on ${w.winningCardNumbers.length} cards!`
            : `${w.winnerName} wins ${w.prizeShare} ETB!`
        );
      } else if (result.winnerId) {
        setStatusMessage(`${result.winnerName} wins ${result.prizePool} ETB!`);
      } else {
        setStatusMessage("Round over — no winner");
      }
    });

    s.on("player:joined", ({ snapshot: snap }: { snapshot: GameSnapshot }) => {
      // During winner-hold phase appears as "ended" locally but server sends "waiting" —
      // honour the snapshot as-is; board is already cleared by game:ended handler.
      applySnapshot(snap);
    });

    s.on("player:left", ({ snapshot: snap }: { snapshot: GameSnapshot }) => {
      applySnapshot(snap);
    });

    s.on("bingo:validated", ({
      message,
      snapshot: snap,
      playerId: claimerId,
    }: {
      message: string;
      snapshot: GameSnapshot;
      playerId: string;
    }) => {
      claimPendingRef.current = false;
      setClaimPending(false);
      applySnapshot(snap);
      if (selfId && claimerId === selfId) {
        selfWinnerRef.current = true;
        setClaimEffect("win");
        setStatusMessage("Valid Bingo!");
      } else {
        setStatusMessage(message);
      }
    });

    s.on("bingo:rejected", ({
      message,
      eliminated: wasEliminated,
    }: {
      message: string;
      eliminated?: boolean;
    }) => {
      claimPendingRef.current = false;
      setClaimPending(false);
      setStatusMessage(message);
      if (wasEliminated) {
        setEliminated(true);
        setClaimEffect("false");
      }
    });

    s.on("lobby:picks-sync", ({ luckyNumbers: nums }: { luckyNumbers: number[] }) => {
      // Confirmation only — never overwrite optimistic local selection.
      confirmedLuckyNumbersRef.current = normalizeNumbers(nums);
    });

    s.on("lobby:picks-diff", ({
      diffs,
      takenNumbers,
      roundNumber: diffRound,
    }: {
      diffs: LobbyPickDiff[];
      takenNumbers: number[];
      roundNumber?: number;
    }) => {
      setSnapshot((prev) => {
        if (!prev || prev.phase !== "waiting") return prev;

        // Drop diffs from a previous round — they resurrect taken cells on a fresh board.
        if (diffRound !== undefined && diffRound !== roundNumberRef.current) return prev;

        // Ignore stale empty boards while we still have optimistic local picks this round.
        if (
          takenNumbers.length === 0 &&
          (luckyNumbersRef.current.length > 0 || pickSyncPendingRef.current)
        ) {
          return prev;
        }

        if (takenNumbers.length === 0) {
          confirmedLuckyNumbersRef.current = [];
          takenNumberSetRef.current = new Set();
          return { ...prev, takenNumbers: [], lobbyPicks: [], playerCount: 0 };
        }

        const picks = new Map(prev.lobbyPicks.map((pick) => [pick.playerId, pick]));
        for (const diff of diffs) {
          // Self selection is driven by local state only; still refresh others.
          if (diff.playerId === selfId) {
            confirmedLuckyNumbersRef.current = normalizeNumbers(diff.numbers);
            const local = luckyNumbersRef.current;
            if (local.length > 0) {
              picks.set(diff.playerId, {
                playerId: diff.playerId,
                playerName: diff.playerName,
                numbers: [...local],
              });
            } else {
              picks.delete(diff.playerId);
            }
            continue;
          }
          if (diff.numbers.length > 0) {
            picks.set(diff.playerId, {
              playerId: diff.playerId,
              playerName: diff.playerName,
              numbers: [...diff.numbers].sort((a, b) => a - b),
            });
          } else {
            picks.delete(diff.playerId);
          }
        }

        // Ensure our optimistic picks remain visible on the shared board.
        const mergedTaken = new Set(takenNumbers);
        for (const n of luckyNumbersRef.current) mergedTaken.add(n);

        return {
          ...prev,
          takenNumbers: [...mergedTaken].sort((a, b) => a - b),
          lobbyPicks: [...picks.values()].sort((a, b) => a.playerName.localeCompare(b.playerName)),
          // Keep playerCount aligned with live pick diffs (humans + bots with cards).
          playerCount: picks.size,
        };
      });
    });

    s.on("lobby:pick-rejected", ({
      message,
      luckyNumbers: nums,
      takenNumbers,
      playerCount,
    }: {
      message: string;
      luckyNumbers?: number[];
      takenNumbers?: number[];
      playerCount?: number;
    }) => {
      setStatusMessage(message);
      if (nums) {
        pickInFlightRef.current = false;
        pickDirtyRef.current = false;
        pickSyncPendingRef.current = false;
        pickRetryCountRef.current = 0;
        patchBoardFromServer(nums, takenNumbers, playerCount);
      }
    });

    s.on("game:error", (payload: { message: string; maintenance?: boolean }) => {
      const message = payload.message;
      setStatusMessage(message);
      setAuthError(payload.maintenance ? message || "Platform is under maintenance." : message);
    });

    setSocket(s);
    return () => {
      clearForcedReconnect();
      if (pickEmitTimerRef.current) {
        window.clearTimeout(pickEmitTimerRef.current);
        pickEmitTimerRef.current = null;
      }
      if (pickRetryTimerRef.current) {
        window.clearTimeout(pickRetryTimerRef.current);
        pickRetryTimerRef.current = null;
      }
      s.disconnect();
    };
  }, [
    initData,
    roomId,
    displayName,
    isTelegram,
    enabled,
    stake,
    applySnapshot,
    liveCallLabel,
    startWinnerHold,
    clearWinnerHold,
    commitLuckyNumbers,
    persistOffline,
    applyPickAck,
    resetLobbyBoard,
    patchBoardFromServer,
  ]);

  const flushPickEmit = useCallback(() => {
    if (phaseRef.current !== "waiting") return;
    if (!socket?.connected) {
      pickDirtyRef.current = true;
      pickSyncPendingRef.current = true;
      return;
    }
    if (pickInFlightRef.current) {
      pickDirtyRef.current = true;
      return;
    }

    const sent = normalizeNumbers(luckyNumbersRef.current);
    // Skip duplicate in-flight payloads that already match the last confirmed sync.
    if (
      sameNumbers(sent, confirmedLuckyNumbersRef.current) &&
      sameNumbers(sent, lastSentPicksRef.current) &&
      !pickDirtyRef.current
    ) {
      pickSyncPendingRef.current = false;
      return;
    }

    pickDirtyRef.current = false;
    pickInFlightRef.current = true;
    pickSyncPendingRef.current = true;
    lastSentPicksRef.current = sent;
    const requestSeq = pickRequestSeqRef.current + 1;
    pickRequestSeqRef.current = requestSeq;
    // Always send the full pick list — never delta against a possibly-stale server seat.
    socket
      .timeout(PICK_ACK_TIMEOUT_MS)
      .emit("lobby:pick-numbers", sent, (err: unknown, response?: LobbyPickAck) =>
        applyPickAck(requestSeq, err, response, sent)
      );
  }, [socket, applyPickAck]);

  useEffect(() => {
    flushPickEmitRef.current = flushPickEmit;
  }, [flushPickEmit]);

  const schedulePickEmit = useCallback(() => {
    if (pickEmitTimerRef.current) window.clearTimeout(pickEmitTimerRef.current);
    const delay = pickEmitDebounceMs();
    // Instant flush so reserve+debit ack (and wallet sync) is not delayed.
    if (delay <= 0) {
      pickEmitTimerRef.current = null;
      flushPickEmit();
      return;
    }
    pickEmitTimerRef.current = window.setTimeout(() => {
      pickEmitTimerRef.current = null;
      flushPickEmit();
    }, delay);
  }, [flushPickEmit]);

  useEffect(() => {
    if (!claimPending) return;
    const timer = window.setTimeout(() => {
      claimPendingRef.current = false;
      setClaimPending(false);
    }, 10_000);
    return () => window.clearTimeout(timer);
  }, [claimPending]);

  const claimBingo = useCallback(() => {
    if (
      !socket ||
      claimPendingRef.current ||
      snapshot?.phase !== "live" ||
      queued ||
      eliminated ||
      cards.length === 0
    ) {
      return;
    }
    claimPendingRef.current = true;
    setClaimPending(true);
    setClaimEffect("idle");
    socket.emit("bingo:claim");
  }, [socket, snapshot?.phase, queued, eliminated, cards.length]);

  const submitLuckyNumbers = useCallback(
    (numbers: number[]) => {
      if (!socket || snapshot?.phase !== "waiting") return;
      // Lobby picks must work even if a stale queued/spectating flag lingered.
      if (queuedRef.current) {
        queuedRef.current = false;
        setQueued(false);
      }
      const sent = normalizeNumbers(numbers);
      commitLuckyNumbers(sent);
      const requestSeq = pickRequestSeqRef.current + 1;
      pickRequestSeqRef.current = requestSeq;
      pickSyncPendingRef.current = true;
      socket
        .timeout(PICK_ACK_TIMEOUT_MS)
        .emit("lobby:pick-numbers", sent, (err: unknown, response?: LobbyPickAck) =>
          applyPickAck(requestSeq, err, response, sent)
        );
    },
    [socket, snapshot?.phase, applyPickAck, commitLuckyNumbers]
  );

  const toggleLuckyNumber = useCallback(
    (n: number): false | "added" | "removed" => {
      if (phaseRef.current !== "waiting") {
        setStatusMessage("Card selection is only available during the lobby countdown.");
        return false;
      }
      // Never block lobby picks on a leftover spectating flag.
      if (queuedRef.current) {
        queuedRef.current = false;
        setQueued(false);
      }

      const current = luckyNumbersRef.current;
      const takenSet = takenNumberSetRef.current;
      let next: number[];
      let action: "added" | "removed";

      if (current.includes(n)) {
        next = current.filter((x) => x !== n);
        action = "removed";
      } else {
        const maxCards = maxCardsPerPlayerRef.current;
        if (current.length >= maxCards) {
          setStatusMessage("Maximum cards reached");
          return false;
        }
        if (takenSet.has(n) && !current.includes(n)) {
          setStatusMessage(`Number ${n} already taken.`);
          return false;
        }
        next = normalizeNumbers([...current, n]);
        action = "added";
      }

      // Optimistic local UI — instant, never waits on the network.
      commitLuckyNumbers(next);
      pickSyncPendingRef.current = true;
      pickDirtyRef.current = true;

      const pid = playerIdRef.current;
      const name = displayNameRef.current;
      // Patch only taken + self entry — avoid re-sorting the full lobby list on every tap.
      setSnapshot((prev) => {
        if (!prev || prev.phase !== "waiting") return prev;
        const taken = new Set(prev.takenNumbers);
        for (const x of current) taken.delete(x);
        for (const x of next) taken.add(x);
        let lobbyPicks = prev.lobbyPicks;
        if (pid) {
          const idx = lobbyPicks.findIndex((pick) => pick.playerId === pid);
          if (next.length === 0) {
            if (idx >= 0) {
              lobbyPicks = lobbyPicks.slice(0, idx).concat(lobbyPicks.slice(idx + 1));
            }
          } else {
            const entry = {
              playerId: pid,
              playerName: (idx >= 0 ? lobbyPicks[idx]?.playerName : null) || name || "You",
              numbers: next,
            };
            if (idx >= 0) {
              lobbyPicks = lobbyPicks.slice();
              lobbyPicks[idx] = entry;
            } else {
              lobbyPicks = lobbyPicks.concat(entry);
            }
          }
        }
        const takenArr = [...taken].sort((a, b) => a - b);
        takenNumberSetRef.current = new Set(takenArr);
        return {
          ...prev,
          takenNumbers: takenArr,
          lobbyPicks,
          playerCount: Math.max(prev.playerCount ?? 0, lobbyPicks.length),
        };
      });

      if (!socket?.connected) {
        setStatusMessage("Offline — picks saved, syncing when reconnected…");
        return action;
      }
      schedulePickEmit();
      return action;
    },
    [socket, commitLuckyNumbers, schedulePickEmit]
  );

  const takenNumbers = useMemo(() => snapshot?.takenNumbers ?? [], [snapshot?.takenNumbers]);
  const takenNumberSet = useMemo(() => new Set(takenNumbers), [takenNumbers]);
  /** Waiting room: players (humans + bots) who have selected at least one card. */
  const selectedPlayerCount = useMemo(() => {
    if (snapshot?.phase === "waiting") {
      const fromPicks = (snapshot.lobbyPicks ?? []).filter((p) => p.numbers.length > 0).length;
      return Math.max(fromPicks, snapshot.playerCount ?? 0);
    }
    return snapshot?.playerCount ?? 0;
  }, [snapshot?.phase, snapshot?.lobbyPicks, snapshot?.playerCount]);

  const calledSet = useMemo(() => new Set(calledNumbers), [calledNumbers]);

  const isMarked = useCallback(
    (cell: number | "FREE") => cell === "FREE" || calledSet.has(cell),
    [calledSet]
  );

  const bindPickWalletSync = useCallback((fn: ((snap: WalletSnapshot) => void) | null) => {
    onWalletFromPickRef.current = fn;
  }, []);

  const rawPhase = snapshot?.phase ?? "waiting";
  const phase =
    winnerHoldActive && endedResult && rawPhase === "waiting" ? "ended" : rawPhase;

  return {
    socket,
    card: cards[0] ?? null,
    cards,
    calledNumbers,
    lastCalled,
    snapshot,
    endedResult,
    statusMessage,
    claimPending,
    authError,
    connected,
    queued,
    skippedRound,
    eliminated,
    claimEffect,
    recentWinners,
    claimBingo,
    submitLuckyNumbers,
    toggleLuckyNumber,
    luckyNumbers,
    takenNumbers,
    takenNumberSet,
    selectedCardCount: selectedPlayerCount,
    selectedPlayerCount,
    lobbyPicks: snapshot?.lobbyPicks ?? [],
    isMarked,
    phase,
    playerId,
    gameOver: phase === "ended",
    roundId: snapshot?.roomId ?? roomId,
    roundNumber: snapshot?.roundNumber ?? lastRoundRef.current,
    playerCount: snapshot?.playerCount ?? 0,
    prizePool: snapshot?.prizePool ?? 0,
    countdownSeconds: snapshot?.countdownSeconds ?? 0,
    reportPickBlocked: (message: string) => setStatusMessage(message),
    bindPickWalletSync,
  };
}

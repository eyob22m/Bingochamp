import type {
  BingoCard,

  BingoCell,

  ClaimResult,

  EndedResult,

  GameSnapshot,

  JoinResult,

  LobbyLeaveRefund,

  PlayerRoundScore,

  PlayerRoundWin,

  RoomState,

  SetLuckyNumbersResult,

  GamePhase,

  WinnerRecord,

  WinPattern,

} from "./types.js";

import { DEFAULT_ROOM_CONFIG as DEFAULT_CONFIG } from "./types.js";
import {
  computeGameScore,
  resolveCardsPlayed,
} from "./tournament/scoring.js";
import { RoundCounterStore } from "./rounds/RoundCounterStore.js";
import { RoomConfigStore } from "./rooms/RoomConfigStore.js";
import { JACKPOT_ROOM_ID } from "./jackpot/types.js";
import {
  findAllWinningCards as findAllWinningCardsWithConfig,
  labelForPattern,
  type WinPatternsConfig,
} from "./winPatterns.js";
import { createBingoCallOrder, secureShuffleInPlace } from "./cryptoRandom.js";
import { allocatePrizeSharesByCards, computePool, roundEtb } from "./economy/poolMath.js";
import { getPermanentCard, PERMANENT_CARD_COUNT } from "./permanentCards.js";



const CALL_INTERVAL_MS = 3_000;

const TICK_INTERVAL_MS = 1_000;

const CLAIM_SETTLEMENT_MS = 3_000;

const MAX_NUMBER = 75;
/** Cap lobby pick rows in snapshots to keep payloads small at high player counts. */
const MAX_LOBBY_PICKS_IN_SNAPSHOT = 300;
/** Keep lobby seat + picks while a player reloads/reconnects. */
const LOBBY_RECONNECT_GRACE_MS = 60_000;



function cardCountForPlayer(player: { luckyNumbers: number[] }, maxCards = 4): number {
  if (player.luckyNumbers.length === 0) return 0;
  return Math.min(maxCards, player.luckyNumbers.length);
}

type EngineSettingsSlice = {
  defaultRoomConfig: import("./types.js").RoomConfig;
  gameTimers: { callIntervalMs: number; tickIntervalMs: number };
  maxCardsPerPlayer: number;
  winPatterns: WinPatternsConfig;
};

type TimerKind = "tick" | "call";



export class BingoEngine {

  private rooms = new Map<string, RoomState>();

  private recentWinners = new Map<string, WinnerRecord[]>();

  private timers = new Map<string, Partial<Record<TimerKind, ReturnType<typeof setTimeout>>>>();

  /** Cryptographically shuffled 1..75 call order per round (no number repeats). */
  private callOrders = new Map<string, number[]>();

  private lobbyPickIndexes = new Map<string, { numberOwners: Map<number, string>; playerNumbers: Map<string, number[]> }>();

  private pendingLobbyRefunds = new Map<string, LobbyLeaveRefund[]>();

  private readonly roundStore = new RoundCounterStore();
  private readonly roomConfigStore = new RoomConfigStore();



  private onPhaseChanged?: (roomId: string, snapshot: GameSnapshot) => void;

  private onNumberCalled?: (roomId: string, number: number, snapshot: GameSnapshot) => void;

  private onGameEnded?: (roomId: string, snapshot: GameSnapshot, result: EndedResult) => void;

  private onWinnersRecorded?: (roomId: string, records: WinnerRecord[]) => void;
  private onRoundPerformanceRecorded?: (roomId: string, scores: PlayerRoundScore[]) => void;

  private settingsProvider?: () => EngineSettingsSlice;

  private getBalance?: (playerId: string) => number;

  drainLobbyRefunds(roomId: string): LobbyLeaveRefund[] {
    const refunds = this.pendingLobbyRefunds.get(roomId) ?? [];
    this.pendingLobbyRefunds.delete(roomId);
    return refunds;
  }

  setWalletHooks(hooks: { getBalance: (playerId: string) => number }): void {
    this.getBalance = hooks.getBalance;
  }

  private playerBalance(playerId: string): number {
    return this.getBalance?.(playerId) ?? 0;
  }

  private roundStakeCost(room: RoomState, cardCount: number): number {
    if (cardCount <= 0) return 0;
    return roundEtb(room.config.stake * cardCount);
  }

  private canAffordRound(room: RoomState, playerId: string, cardCount: number): boolean {
    return this.playerBalance(playerId) >= this.roundStakeCost(room, cardCount);
  }

  private insufficientBalanceMessage(room: RoomState, cardCount: number): string {
    const cost = this.roundStakeCost(room, cardCount);
    return `Insufficient balance. You need ${cost} ETB for ${cardCount} card${cardCount === 1 ? "" : "s"} (${room.config.stake} ETB each).`;
  }

  private getLobbyPickIndex(roomId: string, room: RoomState) {
    let index = this.lobbyPickIndexes.get(roomId);
    if (index) return index;

    index = { numberOwners: new Map<number, string>(), playerNumbers: new Map<string, number[]>() };
    for (const player of room.players.values()) {
      if (player.queued || player.luckyNumbers.length === 0) continue;
      const numbers = [...player.luckyNumbers];
      index.playerNumbers.set(player.id, numbers);
      for (const n of numbers) index.numberOwners.set(n, player.id);
    }
    this.lobbyPickIndexes.set(roomId, index);
    return index;
  }

  private updateLobbyPickIndex(roomId: string, room: RoomState, playerId: string, numbers: number[]): void {
    const index = this.getLobbyPickIndex(roomId, room);
    const previous = index.playerNumbers.get(playerId) ?? [];
    for (const n of previous) {
      if (index.numberOwners.get(n) === playerId) index.numberOwners.delete(n);
    }
    if (numbers.length === 0) {
      index.playerNumbers.delete(playerId);
      return;
    }
    index.playerNumbers.set(playerId, [...numbers]);
    for (const n of numbers) index.numberOwners.set(n, playerId);
  }

  setSettingsProvider(provider: () => EngineSettingsSlice): void {
    this.settingsProvider = provider;
  }

  private getDefaultRoomConfig(): RoomState["config"] {
    const fromSettings = this.settingsProvider?.().defaultRoomConfig;
    if (!fromSettings) {
      throw new Error("Settings not loaded: defaultRoomConfig missing");
    }
    return { ...fromSettings };
  }

  private getMaxCardsPerPlayer(): number {
    const n = this.settingsProvider?.().maxCardsPerPlayer;
    if (n === undefined) throw new Error("Settings not loaded: platform.maxCardsPerPlayer missing");
    return Math.max(1, Math.min(4, Math.round(n)));
  }

  /** Platform max wins — room config cannot raise the ceiling above settings. */
  private resolveMaxCardsPerPlayer(room: RoomState): number {
    const platform = this.getMaxCardsPerPlayer();
    const roomMax = room.config.maxCardsPerPlayer;
    if (typeof roomMax === "number" && Number.isFinite(roomMax) && roomMax >= 1) {
      return Math.max(1, Math.min(platform, Math.round(roomMax)));
    }
    return platform;
  }

  private getCallIntervalMs(): number {
    const ms = this.settingsProvider?.().gameTimers.callIntervalMs;
    if (ms === undefined) throw new Error("Settings not loaded: gameTimers.callIntervalMs missing");
    return ms;
  }

  private getTickIntervalMs(): number {
    const ms = this.settingsProvider?.().gameTimers.tickIntervalMs;
    if (ms === undefined) throw new Error("Settings not loaded: gameTimers.tickIntervalMs missing");
    return ms;
  }

  private getWinPatterns(): WinPatternsConfig {
    const wp = this.settingsProvider?.().winPatterns;
    if (!wp?.patterns?.length) {
      throw new Error("Settings not loaded: winPatterns missing");
    }
    return wp;
  }

  private getPatternLabel(patternId: string): string {
    return labelForPattern(patternId, this.getWinPatterns(), "en");
  }

  setCallbacks(callbacks: {

    onPhaseChanged?: (roomId: string, snapshot: GameSnapshot) => void;

    onNumberCalled?: (roomId: string, number: number, snapshot: GameSnapshot) => void;

    onGameEnded?: (roomId: string, snapshot: GameSnapshot, result: EndedResult) => void;

    onWinnersRecorded?: (roomId: string, records: WinnerRecord[]) => void;

    onRoundPerformanceRecorded?: (roomId: string, scores: PlayerRoundScore[]) => void;

  }): void {

    this.onPhaseChanged = callbacks.onPhaseChanged;

    this.onNumberCalled = callbacks.onNumberCalled;

    this.onGameEnded = callbacks.onGameEnded;

    this.onWinnersRecorded = callbacks.onWinnersRecorded;

    this.onRoundPerformanceRecorded = callbacks.onRoundPerformanceRecorded;

  }

  seedRecentWinners(roomId: string, winners: WinnerRecord[]): void {
    if (winners.length === 0) return;
    const existing = this.recentWinners.get(roomId) ?? [];
    const byId = new Map<string, WinnerRecord>();
    for (const w of [...winners, ...existing]) byId.set(w.id, w);
    this.recentWinners.set(
      roomId,
      [...byId.values()].sort((a, b) => b.endedAt - a.endedAt).slice(0, 50)
    );
  }



  /** Restore in-memory rooms from persisted round counters (after server restart). */
  hydratePersistedRooms(): void {
    const ids = new Set([
      ...this.roundStore.listRoomIds(),
      ...this.roomConfigStore.listRoomIds(),
    ]);
    for (const roomId of ids) {
      this.getOrCreateRoom(roomId);
    }
  }

  /** Keep non-paused waiting rooms on the lobby → live cycle (survives restarts). */
  private ensureRoomLobbyRunning(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (!room || room.archived || room.paused) return;
    if (room.phase === "waiting" && room.phaseEndsAt === null) {
      this.startLobbyCountdown(roomId);
    }
  }

  /** Start all persisted active rooms that should cycle continuously. */
  bootstrapActiveRooms(): void {
    this.hydratePersistedRooms();
    const ids = new Set([
      ...this.roundStore.listRoomIds(),
      ...this.roomConfigStore.listRoomIds(),
    ]);
    for (const roomId of ids) {
      if (!this.recentWinners.has(roomId)) {
        this.recentWinners.set(roomId, []);
      }
      this.ensureRoomLobbyRunning(roomId);
    }
  }

  hasRoomConfig(roomId: string): boolean {
    return this.roomConfigStore.has(roomId);
  }

  /** Start a persistent room that cycles rounds even with zero players. */

  bootstrapRoom(roomId: string): GameSnapshot {

    this.hydratePersistedRooms();

    const room = this.getOrCreateRoom(roomId);

    if (!this.recentWinners.has(roomId)) {
      this.recentWinners.set(roomId, []);
    }

    this.ensureRoomLobbyRunning(roomId);

    return this.getSnapshot(roomId);

  }



  joinRoom(roomId: string, playerId: string, playerName: string, _stake?: number): JoinResult {

    const room = this.getOrCreateRoom(roomId);

    const existing = room.players.get(playerId);

    if (existing) {
      existing.connected = true;
      existing.disconnectedAt = undefined;
      existing.name = playerName;
      // Open lobby must never keep a leftover spectating/queued flag from a prior round.
      if (room.phase === "waiting") {
        existing.queued = false;
        existing.skippedRound = false;
        existing.eliminated = false;
      }
      return {
        playerId,
        card: existing.cards[0] ?? null,
        cards: existing.cards,
        snapshot: this.getSnapshot(roomId),
        queued: room.phase === "waiting" ? false : existing.queued,
        luckyNumbers: [...existing.luckyNumbers],
        endedResult: room.phase === "ended" ? room.lastEndedResult ?? null : null,
        prunedLobbyLeaves: [],
      };
    }

    const prunedLobbyLeaves = this.pruneDisconnectedPlayers(room);

    // Capacity matches UI playerCount (paid seats), not raw Map size (ghosts from
    // verified disconnects used to inflate players.size and block joins falsely).
    if (this.isRoomFullState(room) && !room.players.has(playerId)) {
      throw new Error("Room is full.");
    }

    // Always use room stake — never trust client-supplied stake.
    const playerStake = room.config.stake;

    const queued = room.phase === "locked" || room.phase === "live" || room.phase === "ended";

    const player = {
      id: playerId,
      name: playerName,
      isBot: playerId.startsWith("bot_"),
      cards: [] as BingoCard[],
      stake: playerStake,
      hasClaimed: false,
      queued,
      luckyNumbers: [] as number[],
      paidCardCount: 0,
      connected: true,
    };

    room.players.set(playerId, player);



    return {
      playerId,
      card: null,
      cards: [],
      snapshot: this.getSnapshot(roomId),
      queued,
      luckyNumbers: [],
      endedResult: room.phase === "ended" ? room.lastEndedResult ?? null : null,
      prunedLobbyLeaves,
    };

  }



  getPlayerLuckyNumbers(roomId: string, playerId: string): number[] {
    const player = this.rooms.get(roomId)?.players.get(playerId);
    return player ? [...player.luckyNumbers] : [];
  }

  getPlayerPaidCardCount(roomId: string, playerId: string): number {
    const player = this.rooms.get(roomId)?.players.get(playerId);
    return player?.paidCardCount ?? 0;
  }

  setPlayerPaidCardCount(roomId: string, playerId: string, count: number): void {
    const player = this.rooms.get(roomId)?.players.get(playerId);
    if (!player) return;
    player.paidCardCount = Math.max(0, count);
  }

  isPlayerStakePrepaid(roomId: string, playerId: string): boolean {
    return this.getPlayerPaidCardCount(roomId, playerId) > 0;
  }

  setLuckyNumbers(
    roomId: string,
    playerId: string,
    numbers: number[],
    options: { emitPhase?: boolean } = {}
  ): SetLuckyNumbersResult {
    const room = this.rooms.get(roomId);
    const player = room?.players.get(playerId);

    // Allow picks whenever lobby is open and the player is seated — do not require
    // the room to be full, and do not block on leftover mid-round queued flags once
    // phase is waiting (transitionToWaiting clears queued).
    if (!room || !player) {
      return { ok: false, message: "Cannot pick numbers right now. Rejoin the lobby and try again." };
    }
    if (room.phase !== "waiting") {
      return { ok: false, message: "Card selection is only available during the lobby countdown." };
    }
    if (this.isRoomFullState(room) && (player.paidCardCount ?? 0) === 0 && numbers.length > 0) {
      return { ok: false, message: "Game full — this lobby has no free seats." };
    }
    // Lobby is open — never keep a leftover spectating flag from the prior round.
    if (player.queued) {
      player.queued = false;
      player.skippedRound = false;
      player.eliminated = false;
    }
    player.connected = true;
    player.disconnectedAt = undefined;

    const maxLucky = Math.min(room.config.maxPlayers, PERMANENT_CARD_COUNT);
    const maxCards = this.resolveMaxCardsPerPlayer(room);
    const unique = [
      ...new Set(
        numbers
          .map((n) => Number(n))
          .filter((n) => Number.isInteger(n) && n >= 1 && n <= maxLucky),
      ),
    ];
    if (unique.length > maxCards) {
      return {
        ok: false,
        message: `Maximum cards reached (${maxCards}). Deselect a card to pick another.`,
      };
    }
    const conflicting: number[] = [];
    const pickIndex = this.getLobbyPickIndex(roomId, room);

    for (const n of unique) {
      const ownerId = pickIndex.numberOwners.get(n);
      if (ownerId && ownerId !== playerId) conflicting.push(n);
    }

    if (conflicting.length > 0) {
      const list = [...new Set(conflicting)].sort((a, b) => a - b).join(", ");
      return {
        ok: false,
        message: `Number${conflicting.length > 1 ? "s" : ""} already taken: ${list}`,
        conflicting: [...new Set(conflicting)],
      };
    }

    // Regular rooms debit upfront in index.ts — jackpot debits in JackpotService.
    if (roomId !== JACKPOT_ROOM_ID && unique.length > 0) {
      const cardCount = cardCountForPlayer({ luckyNumbers: unique }, maxCards);
      const deltaCards = cardCount - (player.paidCardCount ?? 0);
      if (deltaCards > 0 && this.playerBalance(playerId) < this.roundStakeCost(room, deltaCards)) {
        const cost = this.roundStakeCost(room, deltaCards);
        const bal = this.playerBalance(playerId);
        return {
          ok: false,
          message: `Insufficient balance. Need ${cost} ETB (you have ${bal} ETB).`,
        };
      }
    }

    player.luckyNumbers = unique;
    this.updateLobbyPickIndex(roomId, room, playerId, unique);
    if (options.emitPhase !== false) this.emitPhase(roomId);
    return { ok: true };
  }

  private getTakenNumbers(room: RoomState): number[] {
    if (room.phase !== "waiting") return [];
    // Always derive from live player seats — never trust a cached index that may
    // still hold prior-round numbers after a lobby reset.
    const taken = new Set<number>();
    for (const player of room.players.values()) {
      if (player.queued) continue;
      // Soft-disconnected seats keep reserved numbers during reconnect grace.
      // Count any seated pick (paid or just committed) so the board never flickers empty.
      if (player.luckyNumbers.length === 0) continue;
      for (const n of player.luckyNumbers) taken.add(n);
    }
    return [...taken].sort((a, b) => a - b);
  }

  private getLobbyPicks(room: RoomState): { playerId: string; playerName: string; numbers: number[] }[] {
    if (room.phase !== "waiting") return [];
    const picks: { playerId: string; playerName: string; numbers: number[] }[] = [];
    for (const player of room.players.values()) {
      if (player.queued) continue;
      if (player.luckyNumbers.length === 0) continue;
      picks.push({
        playerId: player.id,
        playerName: player.name,
        numbers: [...player.luckyNumbers].sort((a, b) => a - b),
      });
    }
    return picks.sort((a, b) => a.playerName.localeCompare(b.playerName)).slice(0, MAX_LOBBY_PICKS_IN_SNAPSHOT);
  }



  leaveRoom(roomId: string, playerId: string): { refundCards: number; stake: number; roundNumber: number } | null {

    const room = this.rooms.get(roomId);

    if (!room) return null;

    const player = room.players.get(playerId);
    if (!player) return null;

    if (room.phase === "waiting") {
      // Reload/reconnect grace — keep seat and picks; prune after LOBBY_RECONNECT_GRACE_MS.
      player.connected = false;
      player.disconnectedAt = Date.now();
      return null;
    }

    // Mid-round: keep seat for reconnect, but free capacity for new joiners.
    player.connected = false;
    return null;
  }

  /** True when paid seats this round have reached maxPlayers. */
  isRoomFull(roomId: string): boolean {
    const room = this.rooms.get(roomId);
    return room ? this.isRoomFullState(room) : false;
  }

  private isRoomFullState(room: RoomState): boolean {
    return this.countPaidPlayers(room) >= room.config.maxPlayers;
  }

  private pruneDisconnectedPlayers(
    room: RoomState,
    options: { force?: boolean; emit?: boolean } = {}
  ): LobbyLeaveRefund[] {
    const refunds: LobbyLeaveRefund[] = [];
    if (room.phase !== "waiting") return refunds;
    const now = Date.now();
    for (const [id, player] of [...room.players.entries()]) {
      if (player.connected === false) {
        const disconnectedAt = player.disconnectedAt ?? 0;
        if (
          !options.force &&
          disconnectedAt > 0 &&
          now - disconnectedAt < LOBBY_RECONNECT_GRACE_MS
        ) {
          continue;
        }
        const refundCards = player.paidCardCount ?? 0;
        if (refundCards > 0) {
          refunds.push({
            playerId: id,
            refundCards,
            stake: player.stake,
            roundNumber: room.roundNumber,
          });
        }
        this.updateLobbyPickIndex(room.id, room, id, []);
        room.players.delete(id);
        continue;
      }
      // Pre-fix seats: never marked connected and never picked — safe to drop.
      if (
        player.connected === undefined &&
        (player.paidCardCount ?? 0) === 0 &&
        player.luckyNumbers.length === 0 &&
        player.cards.length === 0
      ) {
        room.players.delete(id);
      }
    }
    // Caller emits after state is fully reset — avoid broadcasting a stale index mid-prune.
    if (options.emit !== false && refunds.length > 0) {
      this.emitPhase(room.id);
    }
    return refunds;
  }



  claimBingo(roomId: string, playerId: string): ClaimResult {

    const room = this.rooms.get(roomId);

    if (!room) return { valid: false, message: "Room not found." };



    if (room.phase !== "live") {

      return { valid: false, message: "Claims only allowed during live play." };

    }

    if (room.claimSettling && room.phaseEndsAt !== null && Date.now() >= room.phaseEndsAt) {
      return { valid: false, message: "Claim window closed." };
    }



    const player = room.players.get(playerId);
    if (!player?.cards.length || player.queued) {
      return { valid: false, message: "You are not in this round yet." };
    }

    if (player.hasClaimed) {
      return {
        valid: false,
        message: player.eliminated
          ? "You're out of this round."
          : "You already claimed Bingo.",
      };
    }

    if (player.eliminated) {
      return { valid: false, message: "You're out of this round." };
    }

    const prepaid = (player.paidCardCount ?? 0) > 0;
    if (!prepaid && !this.canAffordRound(room, playerId, player.cards.length)) {
      return { valid: false, message: "Insufficient balance for this round." };
    }

    const cardWins = findAllWinningCardsWithConfig(player.cards, room.calledNumbers, this.getWinPatterns());

    if (cardWins.length === 0) {
      player.hasClaimed = true;
      player.eliminated = true;

      return {
        valid: false,
        message: "False Bingo! You're out of this round.",
        eliminated: true,
      };
    }



    player.hasClaimed = true;
    const winCallCount = room.calledNumbers.length;
    const entry = this.buildPlayerRoundWin(player, cardWins, winCallCount);

    if (room.claimSettling) {
      if (room.roundWinners?.some((w) => w.playerId === playerId)) {
        return { valid: false, message: "You already claimed Bingo." };
      }
      room.roundWinners = [...(room.roundWinners ?? []), entry];
      this.emitPhase(roomId);
      return this.buildClaimSuccess(room, player, entry);
    }

    room.claimSettling = true;
    room.roundWinners = [entry];
    room.phaseEndsAt = Date.now() + CLAIM_SETTLEMENT_MS;
    this.stopCallLoop(roomId);
    this.ensureTickLoop(roomId);
    this.emitPhase(roomId);

    return {
      ...this.buildClaimSuccess(room, player, entry),
      message:
        cardWins.length > 1
          ? `Bingo on ${cardWins.length} cards! Other winners can claim for ${CLAIM_SETTLEMENT_MS / 1000}s…`
          : `Valid Bingo! Other winners can claim for ${CLAIM_SETTLEMENT_MS / 1000}s…`,
    };

  }

  canPlayerClaimBingo(roomId: string, playerId: string): boolean {
    const room = this.rooms.get(roomId);
    const player = room?.players.get(playerId);
    if (!room || !player || room.phase !== "live" || player.queued || player.hasClaimed || player.eliminated) {
      return false;
    }
    return findAllWinningCardsWithConfig(player.cards, room.calledNumbers, this.getWinPatterns()).length > 0;
  }

  private buildPlayerRoundWin(
    player: { id: string; name: string; cards: BingoCard[]; luckyNumbers: number[] },
    cardWins: { index: number; pattern: WinPattern }[],
    winCallCount: number
  ): PlayerRoundWin {
    return {
      playerId: player.id,
      playerName: player.name,
      winningCardIndices: cardWins.map((w) => w.index),
      patterns: cardWins.map((w) => w.pattern),
      winCallCount,
    };
  }

  private buildClaimSuccess(
    room: RoomState,
    player: { name: string; luckyNumbers: number[] },
    entry: PlayerRoundWin
  ): ClaimResult {
    const totalPrize = this.calcPrizePool(room);
    const winners = room.roundWinners ?? [entry];
    const cardCounts = winners.map((w) => Math.max(1, w.winningCardIndices.length));
    const prizeShares = allocatePrizeSharesByCards(totalPrize, cardCounts);
    const winnerIndex = Math.max(
      0,
      winners.findIndex((w) => w.playerId === entry.playerId)
    );
    const prizeShare = prizeShares[winnerIndex] ?? prizeShares[0] ?? totalPrize;
    const primaryIndex = entry.winningCardIndices[0] ?? 0;
    const pattern = entry.patterns[0] ?? "row-0";
    const patternLabel = this.getPatternLabel(pattern);
    const winningCardNumber = player.luckyNumbers[primaryIndex];

    return {
      valid: true,
      pattern: patternLabel,
      prizeAmount: prizeShare,
      message:
        entry.winningCardIndices.length > 1
          ? winningCardNumber !== undefined
            ? `Bingo! ${player.name} on ${entry.winningCardIndices.length} cards (e.g. #${winningCardNumber}, ${patternLabel}).`
            : `Bingo! ${player.name} on ${entry.winningCardIndices.length} cards (${patternLabel}).`
          : winningCardNumber !== undefined
            ? `Bingo! ${player.name} on card #${winningCardNumber} (${patternLabel}).`
            : `Bingo! ${player.name} (${patternLabel}).`,
    };
  }

  private finalizeRoundWinners(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (!room || !room.claimSettling) return;

    const winners = room.roundWinners ?? [];
    if (winners.length === 0) {
      room.claimSettling = false;
      room.phaseEndsAt = null;
      room.roundWinners = [];
      return;
    }

    const primary = winners[0];
    room.winnerId = primary.playerId;
    room.winnerName = primary.playerName;
    room.winnerPattern = primary.patterns[0] ?? null;

    this.transitionToEnded(roomId);
  }



  getPlayerCards(roomId: string, playerId: string): BingoCard[] {
    return this.rooms.get(roomId)?.players.get(playerId)?.cards ?? [];
  }

  getPlayerCard(roomId: string, playerId: string): BingoCard | null {
    return this.getPlayerCards(roomId, playerId)[0] ?? null;
  }

  getPlayerRoundState(
    roomId: string,
    playerId: string
  ): { cards: BingoCard[]; card: BingoCard | null; queued: boolean; skippedRound: boolean; eliminated: boolean } {
    const player = this.rooms.get(roomId)?.players.get(playerId);
    if (!player) {
      return { cards: [], card: null, queued: true, skippedRound: false, eliminated: false };
    }
    return {
      cards: player.cards,
      card: player.cards[0] ?? null,
      queued: player.queued,
      skippedRound: player.skippedRound ?? false,
      eliminated: player.eliminated ?? false,
    };
  }

  /** Players who bought into the current round (for wallet settlement). */
  getRoundBillingParticipants(roomId: string): { playerId: string; stake: number; cardCount: number }[] {
    const room = this.rooms.get(roomId);
    if (!room) return [];
    const roomStake = room.config.stake;
    return [...room.players.values()]
      .filter((p) => !p.queued && !p.skippedRound && p.cards.length > 0 && (p.paidCardCount ?? 0) > 0)
      .map((p) => ({
        playerId: p.id,
        stake: roomStake,
        cardCount: Math.min(p.paidCardCount ?? 0, p.cards.length),
      }));
  }

  getRoomRoundNumber(roomId: string): number {
    return this.rooms.get(roomId)?.roundNumber ?? 0;
  }



  getSnapshot(roomId: string): GameSnapshot {

    const room = this.rooms.get(roomId);

    if (!room) {

      return emptySnapshot(roomId);

    }

    return this.buildSnapshot(room);

  }

  getRecentWinners(roomId: string): WinnerRecord[] {
    return this.recentWinners.get(roomId) ?? [];
  }

  listRooms(): {
    roomId: string;
    snapshot: GameSnapshot;
    config: RoomState["config"];
    paused: boolean;
    archived: boolean;
    players: {
      id: string;
      name: string;
      queued: boolean;
      cards: number;
      selectedCards: number;
      luckyNumbers: number[];
      eliminated: boolean;
    }[];
  }[] {
    this.hydratePersistedRooms();
    for (const roomId of this.rooms.keys()) {
      this.ensureRoomLobbyRunning(roomId);
    }
    return [...this.rooms.entries()].map(([roomId, room]) => ({
      roomId,
      snapshot: this.buildSnapshot(room),
      config: { ...room.config },
      paused: room.paused ?? false,
      archived: room.archived ?? false,
      players: [...room.players.values()].map((p) => ({
        id: p.id,
        name: p.name,
        queued: p.queued,
        cards: p.cards.length,
        selectedCards: p.paidCardCount ?? 0,
        luckyNumbers: [...p.luckyNumbers],
        eliminated: p.eliminated ?? false,
      })),
    }));
  }

  /** Active rooms exposed to the player app (non-archived, not paused). */
  listPublicRooms(): {
    roomId: string;
    stake: number;
    phase: GamePhase;
    playerCount: number;
    maxPlayers: number;
    prizePool: number;
    countdownSeconds: number;
    roundNumber: number;
    paused: boolean;
  }[] {
    return this.listRooms()
      .filter((r) => !r.archived && !r.paused && r.roomId !== JACKPOT_ROOM_ID)
      .map((r) => ({
        roomId: r.roomId,
        stake: r.config.stake,
        phase: r.snapshot.phase,
        playerCount: r.snapshot.playerCount,
        maxPlayers: r.config.maxPlayers,
        prizePool: r.snapshot.prizePool,
        countdownSeconds: r.snapshot.countdownSeconds,
        roundNumber: r.snapshot.roundNumber,
        paused: r.paused,
      }))
      .sort((a, b) => a.roomId.localeCompare(b.roomId));
  }

  createRoom(roomId: string, config?: Partial<RoomState["config"]>): GameSnapshot {
    const room = this.getOrCreateRoom(roomId);
    if (config) room.config = { ...room.config, ...config };
    room.archived = false;
    room.paused = false;
    this.persistRoomMeta(roomId);
    this.ensureRoomLobbyRunning(roomId);
    return this.getSnapshot(roomId);
  }

  updateRoomConfig(roomId: string, config: Partial<RoomState["config"]>): GameSnapshot {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error("Room not found.");
    room.config = { ...room.config, ...config };
    this.persistRoomMeta(roomId);
    this.emitPhase(roomId);
    return this.getSnapshot(roomId);
  }

  setRoomPaused(roomId: string, paused: boolean): GameSnapshot {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error("Room not found.");
    room.paused = paused;
    this.persistRoomMeta(roomId);
    if (!paused && room.phase === "waiting" && room.phaseEndsAt === null) {
      this.ensureRoomLobbyRunning(roomId);
    }
    this.emitPhase(roomId);
    return this.getSnapshot(roomId);
  }

  setRoomArchived(roomId: string, archived: boolean): void {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error("Room not found.");
    room.archived = archived;
    if (archived) {
      room.paused = true;
      this.stopCallLoop(roomId);
    }
    this.persistRoomMeta(roomId);
  }

  adminForcePhase(roomId: string, target: GamePhase): GameSnapshot {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error("Room not found.");
    this.stopCallLoop(roomId);
    if (target === "locked" || target === "live") {
      room.paused = false;
    }
    if (target === "locked") this.transitionToLocked(roomId);
    else if (target === "live") this.transitionToLive(roomId);
    else if (target === "ended") this.transitionToEnded(roomId);
    else this.transitionToWaiting(roomId);
    return this.getSnapshot(roomId);
  }

  scheduleLobby(roomId: string): GameSnapshot {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error("Room not found.");
    if (room.archived) throw new Error("Cannot schedule an archived room.");
    if (room.phase !== "waiting") throw new Error("Lobby can only be scheduled during the waiting phase.");
    room.paused = false;
    this.startLobbyCountdown(roomId);
    return this.getSnapshot(roomId);
  }

  stopRoom(roomId: string): GameSnapshot {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error("Room not found.");
    room.paused = true;
    this.stopCallLoop(roomId);
    this.emitPhase(roomId);
    return this.getSnapshot(roomId);
  }

  getRoomDetail(roomId: string) {
    const entry = this.listRooms().find((r) => r.roomId === roomId);
    if (!entry) throw new Error("Room not found.");
    return { ...entry, winners: this.getRecentWinners(roomId) };
  }

  getAllWinners(limit = 100): WinnerRecord[] {
    const all: WinnerRecord[] = [];
    for (const list of this.recentWinners.values()) all.push(...list);
    return all.sort((a, b) => b.endedAt - a.endedAt).slice(0, limit);
  }

  getWinnerAnalytics(days: number) {
    const start = Date.now() - days * 24 * 60 * 60 * 1000;
    const byRoom = new Map<string, { roomId: string; rounds: number; totalPrizes: number; playerSum: number }>();
    const dailyGamePayouts = new Map<string, number>();
    let totalPayouts = 0;
    let totalRounds = 0;

    for (const [roomId, wins] of this.recentWinners) {
      for (const w of wins) {
        if (w.endedAt < start) continue;
        totalRounds++;
        totalPayouts += w.prizePool;
        const day = new Date(w.endedAt).toISOString().slice(0, 10);
        dailyGamePayouts.set(day, (dailyGamePayouts.get(day) ?? 0) + w.prizePool);
        const cur = byRoom.get(roomId) ?? { roomId, rounds: 0, totalPrizes: 0, playerSum: 0 };
        cur.rounds++;
        cur.totalPrizes += w.prizePool;
        cur.playerSum += w.playerCount;
        byRoom.set(roomId, cur);
      }
    }

    return {
      totalPayouts,
      totalRounds,
      gamePopularity: [...byRoom.values()]
        .map((r) => ({
          roomId: r.roomId,
          rounds: r.rounds,
          totalPrizes: r.totalPrizes,
          avgPlayers: r.rounds ? Math.round(r.playerSum / r.rounds) : 0,
        }))
        .sort((a, b) => b.rounds - a.rounds),
      dailyGamePayouts: [...dailyGamePayouts.entries()]
        .map(([date, amount]) => ({ date, amount }))
        .sort((a, b) => a.date.localeCompare(b.date)),
    };
  }

  private recordWinner(roomId: string, room: RoomState, result: EndedResult): void {
    if (result.winners.length === 0) return;

    const totalStake = this.calcTotalStakes(room);
    const rakeAmount = this.calcRoundRake(room);
    const coWinnerCount = result.winners.length;
    const list = this.recentWinners.get(roomId) ?? [];
    const newRecords: WinnerRecord[] = [];

    for (const winner of result.winners) {
      const player = room.players.get(winner.winnerId);
      const cardsPlayed = resolveCardsPlayed(player ?? { luckyNumbers: winner.winningCardNumbers });
      const patternIds = winner.patterns?.map(String) ?? [];
      const tournamentPoints = computeGameScore({
        cardsPlayed,
        won: true,
        patternIds,
        patternId: patternIds[0],
        patternLabel: winner.pattern,
      }).totalPoints;

      const record: WinnerRecord = {
        id: `${room.roundNumber}-${winner.winnerId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        roundNumber: room.roundNumber,
        winnerId: winner.winnerId,
        winnerName: winner.winnerName,
        prizePool: winner.prizeShare,
        totalPrizePool: result.prizePool,
        coWinnerCount,
        pattern: winner.pattern,
        patternIds,
        cardsPlayed,
        tournamentPoints,
        playerCount: result.playerCount,
        endedAt: Date.now(),
        winningCardNumber: winner.winningCardNumbers[0],
        winningCardNumbers: winner.winningCardNumbers,
        totalStake,
        rakeAmount,
        roomId,
        winCallCount: winner.winCallCount,
      };
      list.unshift(record);
      newRecords.push(record);
    }

    this.recentWinners.set(roomId, list.slice(0, 50));
    if (newRecords.length > 0) {
      this.onWinnersRecorded?.(roomId, newRecords);
    }
  }

  private recordRoundPerformance(roomId: string, room: RoomState, result: EndedResult): void {
    const winnerIds = new Set(result.winners.map((w) => w.winnerId));
    const endedAt = Date.now();
    const scores: PlayerRoundScore[] = [];

    for (const player of room.players.values()) {
      if (player.queued) continue;
      const paid = player.paidCardCount ?? 0;
      if (paid <= 0 || player.skippedRound) continue;
      if (player.cards.length === 0 && player.luckyNumbers.length === 0) continue;

      // Every active player, every game: 1 pt × cards + pattern bonus if they won.
      const cardsPlayed = resolveCardsPlayed(player);
      if (cardsPlayed <= 0) continue;

      const won = winnerIds.has(player.id);
      const winner = won ? result.winners.find((w) => w.winnerId === player.id) : undefined;
      const patternIds = won ? winner?.patterns?.map(String) ?? [] : [];
      const breakdown = computeGameScore({
        cardsPlayed,
        won,
        patternIds,
        patternId: patternIds[0],
        patternLabel: winner?.pattern,
      });

      const gameId = `${roomId}:r${room.roundNumber}:${player.id}:${endedAt}`;
      scores.push({
        id: gameId,
        gameId,
        playerId: player.id,
        playerName: player.name.replace(/^@/, ""),
        roomId,
        roundNumber: room.roundNumber,
        score: breakdown.totalPoints,
        cardsPlayed: breakdown.cardsPlayed,
        bonusType: breakdown.bonusType,
        basePoints: breakdown.basePoints,
        bonusPoints: breakdown.bonusPoints,
        totalPoints: breakdown.totalPoints,
        won,
        endedAt,
        winCallCount: won ? winner?.winCallCount : undefined,
      });
    }

    if (scores.length > 0) {
      this.onRoundPerformanceRecorded?.(roomId, scores);
    }
  }



  private getOrCreateRoom(roomId: string): RoomState {

    let room = this.rooms.get(roomId);

    if (!room) {
      const saved = this.roomConfigStore.get(roomId);

      room = {

        id: roomId,

        phase: "waiting",

        phaseEndsAt: null,

        roundNumber: this.roundStore.get(roomId),

        config: saved ? { ...saved.config } : this.getDefaultRoomConfig(),

        players: new Map(),

        calledNumbers: [],

        winnerId: null,

        winnerName: null,

        winnerPattern: null,

        lastEndedResult: null,

        paused: saved?.paused ?? false,

        archived: saved?.archived ?? false,

      };

      this.rooms.set(roomId, room);

      this.recentWinners.set(roomId, []);

    }

    this.ensureRoomLobbyRunning(roomId);

    return room;

  }

  private persistRoomMeta(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) return;
    this.roomConfigStore.set(roomId, {
      config: { ...room.config },
      paused: room.paused ?? false,
      archived: room.archived ?? false,
    });
  }



  private startLobbyCountdown(roomId: string): void {

    const room = this.rooms.get(roomId);

    if (!room || room.phase !== "waiting") return;



    room.phaseEndsAt = Date.now() + room.config.lobbySeconds * 1000;

    this.ensureTickLoop(roomId);

    this.emitPhase(roomId);

  }



  private ensureTickLoop(roomId: string): void {

    if (this.timers.get(roomId)?.tick) return;



    const tick = setInterval(() => this.onTick(roomId), this.getTickIntervalMs());

    const entry = this.timers.get(roomId) ?? {};

    entry.tick = tick;

    this.timers.set(roomId, entry);

  }



  private onTick(roomId: string): void {

    const room = this.rooms.get(roomId);

    if (!room || room.phaseEndsAt === null || room.paused) return;



    const remaining = Math.ceil((room.phaseEndsAt - Date.now()) / 1000);



    if (remaining <= 0) {

      if (room.phase === "waiting") {

        this.transitionToLocked(roomId);

      } else if (room.phase === "locked") {

        this.transitionToLive(roomId);

      } else if (room.phase === "live" && room.claimSettling) {

        this.finalizeRoundWinners(roomId);

      } else if (room.phase === "ended") {

        this.transitionToWaiting(roomId);

      }

      return;

    }

    // During live play only broadcast ticks while co-winners can still claim.
    if (room.phase !== "live" || room.claimSettling) {
      this.emitPhase(roomId);
    }

  }



  private transitionToLocked(roomId: string): void {

    const room = this.rooms.get(roomId);

    if (!room) return;



    room.phase = "locked";

    room.phaseEndsAt = Date.now() + room.config.lockSeconds * 1000;

    room.calledNumbers = [];

    // One CSPRNG Fisher–Yates permutation of 1..75 for the whole round (no repeats, no column bias).
    this.callOrders.set(roomId, createBingoCallOrder(MAX_NUMBER));

    room.winnerId = null;

    room.winnerName = null;

    room.winnerPattern = null;

    room.claimSettling = false;

    room.roundWinners = [];

    this.roundStore.set(roomId, room.roundNumber);



    this.lobbyPickIndexes.delete(roomId);

    let dealtPlayers = 0;
    let skippedPlayers = 0;

    for (const player of room.players.values()) {
      if (player.queued) {
        player.cards = [];
        skippedPlayers++;
        continue;
      }
      if (player.luckyNumbers.length === 0 || (player.paidCardCount ?? 0) === 0) {
        player.queued = true;
        player.cards = [];
        player.skippedRound = true;
        skippedPlayers++;
        continue;
      }
      const count = Math.min(
        player.paidCardCount ?? 0,
        cardCountForPlayer(player, this.getMaxCardsPerPlayer()),
      );
      if (count <= 0) {
        player.queued = true;
        player.skippedRound = true;
        player.cards = [];
        player.luckyNumbers = [];
        skippedPlayers++;
        continue;
      }
      player.skippedRound = false;
      const cardIds = player.luckyNumbers.slice(0, count).map((n) => Number(n));
      try {
        // Permanent layouts: card ID → fixed 5×5 forever; ball draw stays random.
        player.cards = cardIds.map((cardId) => getPermanentCard(cardId));
        player.hasClaimed = false;
        dealtPlayers++;
        console.info("[cards] dealt", {
          roomId,
          round: room.roundNumber,
          playerId: player.id,
          cardIds,
          cardCount: player.cards.length,
        });
      } catch (err) {
        console.error("[cards] deal-failed", {
          roomId,
          round: room.roundNumber,
          playerId: player.id,
          cardIds,
          error: err instanceof Error ? err.message : String(err),
        });
        // Never abort the whole room lock — isolate the bad seat.
        player.queued = true;
        player.skippedRound = true;
        player.cards = [];
        skippedPlayers++;
      }
    }

    console.info("[cards] lock-complete", {
      roomId,
      round: room.roundNumber,
      dealtPlayers,
      skippedPlayers,
      prizePool: this.calcPrizePool(room),
    });

    this.emitPhase(roomId);

  }



  private transitionToLive(roomId: string): void {

    const room = this.rooms.get(roomId);

    if (!room) return;



    room.phase = "live";

    room.phaseEndsAt = null;

    this.emitPhase(roomId);

    this.startCallLoop(roomId);

  }



  private transitionToEnded(roomId: string): void {

    const room = this.rooms.get(roomId);

    if (!room) return;



    room.phase = "ended";

    // Timer starts after game:ended is broadcast so settlement cannot eat the winner screen.
    room.phaseEndsAt = null;

    room.claimSettling = false;



    const { totalStakes, totalRake, prizePool: totalPrize } = computePool(
      this.calcTotalStakes(room),
      room.config.rakePercent
    );
    const roundWinners = room.roundWinners ?? [];
    const cardCounts = roundWinners.map((entry) =>
      Math.max(1, entry.winningCardIndices.length)
    );
    const prizeShares = allocatePrizeSharesByCards(totalPrize, cardCounts);

    const endedWinners = roundWinners.map((entry, index) => {
      const player = room.players.get(entry.playerId);
      const winnerCards = entry.winningCardIndices.map((i) => player?.cards[i]).filter(Boolean) as BingoCard[];
      const winningCardNumbers = entry.winningCardIndices
        .map((i) => player?.luckyNumbers[i])
        .filter((n): n is number => n !== undefined);

      return {
        winnerId: entry.playerId,
        winnerName: entry.playerName.replace(/^@/, ""),
        pattern: this.getPatternLabel(entry.patterns[0] ?? "row-0"),
        patterns: entry.patterns,
        prizeShare: prizeShares[index] ?? 0,
        winnerCards,
        winningCardIndices: entry.winningCardIndices,
        winningCardNumbers,
        winCallCount: entry.winCallCount,
      };
    });

    const primary = endedWinners[0];
    const result: EndedResult = {
      prizePool: totalPrize,
      totalStakes,
      totalRake,
      rakePercent: room.config.rakePercent,
      playerCount: this.countActivePlayers(room),
      winners: endedWinners,
      winnerId: primary?.winnerId ?? room.winnerId ?? "",
      winnerName: primary?.winnerName ?? room.winnerName ?? "No winner",
      pattern: primary?.pattern ?? this.getPatternLabel(room.winnerPattern ?? "row-0"),
      winnerCards: primary?.winnerCards,
      winningCardIndex: primary?.winningCardIndices[0],
      winningCardNumber: primary?.winningCardNumbers[0],
    };



    room.roundWinners = [];

    room.lastEndedResult = result;

    this.recordWinner(roomId, room, result);
    this.recordRoundPerformance(roomId, room, result);

    // Broadcast winner payload first; settlement runs after clients have the result.
    this.onGameEnded?.(roomId, this.buildSnapshot(room), result);

    const endedMs = Math.max(1, room.config.endedResetSeconds) * 1000;

    room.phaseEndsAt = Date.now() + endedMs;

    this.emitPhase(roomId);

  }



  private transitionToWaiting(roomId: string): void {

    const room = this.rooms.get(roomId);

    if (!room) return;



    room.phase = "waiting";

    room.calledNumbers = [];

    this.callOrders.delete(roomId);

    room.winnerId = null;

    room.winnerName = null;

    room.winnerPattern = null;

    room.lastEndedResult = null;

    room.roundNumber = this.roundStore.advance(roomId);



    // Clear every seat's picks BEFORE any emit/rebuild so takenNumbers cannot
    // resurrect prior-round selections via a stale lobbyPickIndexes cache.
    for (const player of room.players.values()) {
      player.cards = [];
      player.hasClaimed = false;
      player.luckyNumbers = [];
      player.paidCardCount = 0;
      player.queued = false;
      player.skippedRound = false;
      player.eliminated = false;
    }

    this.lobbyPickIndexes.delete(roomId);

    // New game — drop soft-disconnected seats immediately (reload grace is mid-lobby only).
    const refunds = this.pruneDisconnectedPlayers(room, { force: true, emit: false });
    if (refunds.length > 0) {
      const existing = this.pendingLobbyRefunds.get(roomId) ?? [];
      this.pendingLobbyRefunds.set(roomId, [...existing, ...refunds]);
    }

    this.startLobbyCountdown(roomId);

  }



  private startCallLoop(roomId: string): void {

    this.stopCallLoop(roomId);

    this.callNextNumber(roomId);

    this.scheduleNextCall(roomId);

  }



  /** Wall-clock spaced calls — avoids setInterval drift and bunching. */
  private scheduleNextCall(roomId: string): void {

    const room = this.rooms.get(roomId);

    if (!room || room.phase !== "live" || room.claimSettling) return;



    const entry = this.timers.get(roomId) ?? {};

    entry.call = setTimeout(() => {

      this.callNextNumber(roomId);

      if (this.timers.get(roomId)?.call !== undefined) {

        this.scheduleNextCall(roomId);

      }

    }, this.getCallIntervalMs());

    this.timers.set(roomId, entry);

  }



  private stopCallLoop(roomId: string): void {

    const entry = this.timers.get(roomId);

    if (entry?.call) {

      clearTimeout(entry.call);

      delete entry.call;

    }

  }



  private clearTimers(roomId: string): void {

    const entry = this.timers.get(roomId);

    if (entry?.tick) clearInterval(entry.tick);

    if (entry?.call) clearTimeout(entry.call);

    this.timers.delete(roomId);

  }



  private callNextNumber(roomId: string): void {

    const room = this.rooms.get(roomId);

    if (!room || room.phase !== "live" || room.winnerId || room.claimSettling) return;



    let order = this.callOrders.get(roomId);

    if (!order) {
      const calledSet = new Set(room.calledNumbers);
      const remaining = Array.from({ length: MAX_NUMBER }, (_, i) => i + 1).filter((n) => !calledSet.has(n));
      order =
        room.calledNumbers.length > 0
          ? [...room.calledNumbers, ...secureShuffleInPlace(remaining)]
          : createBingoCallOrder(MAX_NUMBER);
      this.callOrders.set(roomId, order);
    }



    const nextIndex = room.calledNumbers.length;

    if (nextIndex >= order.length) {

      this.stopCallLoop(roomId);

      this.transitionToEnded(roomId);

      return;

    }



    const number = order[nextIndex];

    room.calledNumbers.push(number);



    this.onNumberCalled?.(roomId, number, this.buildSnapshot(room));

  }



  private countActivePlayers(room: RoomState): number {
    return [...room.players.values()].filter(
      (p) => !p.queued && p.cards.length > 0 && (p.paidCardCount ?? 0) > 0,
    ).length;
  }

  private countPaidPlayers(room: RoomState): number {
    return [...room.players.values()].filter((p) => {
      if (p.queued) return false;
      const paid = p.paidCardCount ?? 0;
      if (paid <= 0) return false;
      if (room.phase === "waiting") return true;
      return !p.skippedRound && p.cards.length > 0;
    }).length;
  }

  private calcTotalStakes(room: RoomState): number {
    const roomStake = room.config.stake;
    return roundEtb(
      [...room.players.values()].reduce((sum, p) => {
        if (p.queued) return sum;
        const paid = p.paidCardCount ?? 0;
        if (paid <= 0) return sum;

        // Lobby: billable picks. In-round: only active dealt cards (never exceed prepaid).
        const units =
          room.phase === "waiting"
            ? paid
            : p.skippedRound || p.cards.length === 0
              ? 0
              : Math.min(paid, p.cards.length);

        return sum + roomStake * units;
      }, 0)
    );
  }

  private calcRoundRake(room: RoomState): number {
    return computePool(this.calcTotalStakes(room), room.config.rakePercent).totalRake;
  }

  private calcPrizePool(room: RoomState): number {
    return computePool(this.calcTotalStakes(room), room.config.rakePercent).prizePool;
  }



  private buildSnapshot(room: RoomState): GameSnapshot {

    const countdownSeconds =

      room.phaseEndsAt === null ? 0 : Math.max(0, Math.ceil((room.phaseEndsAt - Date.now()) / 1000));



    return {

      roomId: room.id,

      phase: room.phase,

      phaseEndsAt: room.phaseEndsAt,

      countdownSeconds,

      roundNumber: room.roundNumber,

      calledNumbers: [...room.calledNumbers],

      winnerId: room.winnerId,

      winnerName: room.winnerName,

      winnerPattern: room.winnerPattern,

      playerCount: this.countPaidPlayers(room),

      minPlayers: room.config.minPlayers,

      maxPlayers: room.config.maxPlayers,

      isFull: this.isRoomFullState(room),

      maxCardsPerPlayer: this.resolveMaxCardsPerPlayer(room),

      stake: room.config.stake,

      totalStakes: this.calcTotalStakes(room),

      totalRake: this.calcRoundRake(room),

      prizePool: this.calcPrizePool(room),

      rakePercent: room.config.rakePercent,

      takenNumbers: this.getTakenNumbers(room),

      lobbyPicks: this.getLobbyPicks(room),

      claimSettling: Boolean(room.claimSettling),

      callIntervalMs: this.getCallIntervalMs(),

    };

  }



  private emitPhase(roomId: string): void {

    const room = this.rooms.get(roomId);

    if (!room) return;

    this.onPhaseChanged?.(roomId, this.buildSnapshot(room));

  }

}



function emptySnapshot(roomId: string): GameSnapshot {

  return {

    roomId,

    phase: "waiting",

    phaseEndsAt: null,

    countdownSeconds: 0,

    roundNumber: 0,

    calledNumbers: [],

    winnerId: null,

    winnerName: null,

    winnerPattern: null,

    playerCount: 0,

    minPlayers: DEFAULT_CONFIG.minPlayers,

    maxPlayers: DEFAULT_CONFIG.maxPlayers,

    isFull: false,

    maxCardsPerPlayer: DEFAULT_CONFIG.maxCardsPerPlayer,

    stake: DEFAULT_CONFIG.stake,

    totalStakes: 0,

    totalRake: 0,

    prizePool: 0,

    rakePercent: DEFAULT_CONFIG.rakePercent,

    takenNumbers: [],

    lobbyPicks: [],

    claimSettling: false,

  };

}



function isMarked(cell: BingoCell, calledNumbers: number[]): boolean {

  if (cell === "FREE") return true;

  return calledNumbers.includes(cell);

}



export function findAllWinningCards(
  cards: BingoCard[],
  calledNumbers: number[]
): { index: number; pattern: WinPattern }[] {
  const wins: { index: number; pattern: WinPattern }[] = [];
  for (let i = 0; i < cards.length; i++) {
    const pattern = findWinningPattern(cards[i], calledNumbers);
    if (pattern) wins.push({ index: i, pattern });
  }
  return wins;
}

export function findWinningPattern(

  card: BingoCard,

  calledNumbers: number[]

): WinPattern | null {

  for (let row = 0; row < 5; row++) {

    if (card[row].every((cell) => isMarked(cell, calledNumbers))) {

      return `row-${row}` as WinPattern;

    }

  }



  for (let col = 0; col < 5; col++) {

    if (card.every((row) => isMarked(row[col], calledNumbers))) {

      return `col-${col}` as WinPattern;

    }

  }



  if ([0, 1, 2, 3, 4].every((i) => isMarked(card[i][i], calledNumbers))) return "diag-main";

  if ([0, 1, 2, 3, 4].every((i) => isMarked(card[i][4 - i], calledNumbers))) return "diag-anti";



  return null;

}



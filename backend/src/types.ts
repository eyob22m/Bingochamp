export type BingoCell = number | "FREE";
export type BingoCard = BingoCell[][];
export type GamePhase = "waiting" | "locked" | "live" | "ended";

export type WinPattern = string;

export interface Player {
  id: string;
  name: string;
  isBot?: boolean;
  cards: BingoCard[];
  stake: number;
  hasClaimed: boolean;
  /** True while watching an in-progress round; enters lobby when phase → waiting */
  queued: boolean;
  luckyNumbers: number[];
  /** Cards prepaid during lobby card selection this round */
  paidCardCount?: number;
  /** True if player did not pick numbers before lobby closed this round */
  skippedRound?: boolean;
  /** True after a false Bingo claim — out for the rest of this round */
  eliminated?: boolean;
  /** False after disconnect mid-round; pruned when the next lobby opens */
  connected?: boolean;
  /** Wall-clock ms when connected became false (lobby reconnect grace) */
  disconnectedAt?: number;
}

export interface RoomConfig {
  stake: number;
  minPlayers: number;
  maxPlayers: number;
  lobbySeconds: number;
  lockSeconds: number;
  endedResetSeconds: number;
  /** Platform rake as a fraction of total stakes (e.g. 0.3 = 30% → 100 ETB stakes ⇒ 30 ETB rake, 70 ETB prize). */
  rakePercent: number;
  /** Max lucky-number cards a player may select in this room (1–6). */
  maxCardsPerPlayer: number;
}

export interface PlayerRoundWin {
  playerId: string;
  playerName: string;
  winningCardIndices: number[];
  patterns: WinPattern[];
  /** Numbers called before this player claimed BINGO */
  winCallCount?: number;
}

export interface RoomState {
  id: string;
  phase: GamePhase;
  phaseEndsAt: number | null;
  roundNumber: number;
  config: RoomConfig;
  players: Map<string, Player>;
  calledNumbers: number[];
  winnerId: string | null;
  winnerName: string | null;
  winnerPattern: WinPattern | null;
  /** Collecting simultaneous valid bingo claims before splitting the prize */
  claimSettling?: boolean;
  roundWinners?: PlayerRoundWin[];
  /** Last round result — kept while phase is ended for late joiners / reconnects */
  lastEndedResult?: EndedResult | null;
  paused?: boolean;
  archived?: boolean;
}

export interface GameSnapshot {
  roomId: string;
  phase: GamePhase;
  phaseEndsAt: number | null;
  countdownSeconds: number;
  roundNumber: number;
  calledNumbers: number[];
  winnerId: string | null;
  winnerName: string | null;
  winnerPattern: WinPattern | null;
  playerCount: number;
  minPlayers: number;
  maxPlayers: number;
  /** True when playerCount >= maxPlayers (aligned with lobby seat capacity) */
  isFull: boolean;
  /** Max cards a player may pick in this room (from platform settings) */
  maxCardsPerPlayer: number;
  stake: number;
  /** Sum of all card stakes this round */
  totalStakes: number;
  /** Platform rake = totalStakes × rakePercent */
  totalRake: number;
  /** Net prize pool = totalStakes − totalRake */
  prizePool: number;
  rakePercent: number;
  /** Lucky numbers reserved by any player during the lobby countdown */
  takenNumbers: number[];
  /** Who picked which numbers during the lobby (waiting phase only) */
  lobbyPicks: LobbyNumberPick[];
  /** True while co-winners can claim during live play */
  claimSettling?: boolean;
  /** Milliseconds between number calls during live play (from platform settings) */
  callIntervalMs?: number;
}

export interface LobbyNumberPick {
  playerId: string;
  playerName: string;
  numbers: number[];
}

export interface LobbyLeaveRefund {
  playerId: string;
  refundCards: number;
  stake: number;
  roundNumber: number;
}

export interface JoinResult {
  playerId: string;
  card: BingoCard | null;
  cards: BingoCard[];
  snapshot: GameSnapshot;
  queued: boolean;
  luckyNumbers: number[];
  /** Present when joining/reconnecting during the ended winner screen */
  endedResult?: EndedResult | null;
  /** Lobby seats pruned after reconnect grace expired */
  prunedLobbyLeaves?: LobbyLeaveRefund[];
}

export interface SetLuckyNumbersResult {
  ok: boolean;
  message?: string;
  conflicting?: number[];
}

export interface ClaimResult {
  valid: boolean;
  pattern?: WinPattern;
  message: string;
  prizeAmount?: number;
  eliminated?: boolean;
}

export interface EndedWinner {
  winnerId: string;
  winnerName: string;
  pattern: WinPattern;
  patterns: WinPattern[];
  prizeShare: number;
  winnerCards: BingoCard[];
  winningCardIndices: number[];
  winningCardNumbers: number[];
  /** Numbers called before this winner claimed BINGO */
  winCallCount?: number;
}

export interface EndedResult {
  /** Net prize pool = totalStakes − totalRake */
  prizePool: number;
  totalStakes: number;
  totalRake: number;
  rakePercent: number;
  playerCount: number;
  winners: EndedWinner[];
  /** Primary winner — backward compatible */
  winnerId: string;
  winnerName: string;
  pattern: WinPattern;
  winnerCards?: BingoCard[];
  winningCardIndex?: number;
  winningCardNumber?: number;
}

export interface PlayerRoundScore {
  id: string;
  /** Same as id — stable game score key (room + round + player + time). */
  gameId: string;
  playerId: string;
  playerName: string;
  roomId: string;
  roundNumber: number;
  /** Alias of totalPoints for older callers */
  score: number;
  cardsPlayed: number;
  /** none | line | fourCorners | doubleOrFull */
  bonusType: "none" | "line" | "fourCorners" | "doubleOrFull";
  basePoints: number;
  bonusPoints: number;
  totalPoints: number;
  won: boolean;
  endedAt: number;
  /** Numbers called before BINGO claim; only set when won */
  winCallCount?: number;
}

export interface WinnerRecord {
  id: string;
  roundNumber: number;
  winnerId: string;
  winnerName: string;
  /** This winner's share (may be split among multiple winners) */
  prizePool: number;
  /** Total pool before split */
  totalPrizePool?: number;
  coWinnerCount?: number;
  pattern: WinPattern;
  playerCount: number;
  endedAt: number;
  winningCardNumber?: number;
  winningCardNumbers?: number[];
  /** Cards the winner played in this round */
  cardsPlayed?: number;
  /** Tournament points earned this round (cards + pattern weights) */
  tournamentPoints?: number;
  /** Pattern id(s) from win engine */
  patternIds?: string[];
  /** Total player stakes collected before rake */
  totalStake?: number;
  /** Platform rake retained from the pool */
  rakeAmount?: number;
  roomId?: string;
  /** Numbers called before this winner claimed BINGO */
  winCallCount?: number;
}

export const DEFAULT_ROOM_CONFIG: RoomConfig = {
  stake: 10,
  minPlayers: 1,
  maxPlayers: 50,
  lobbySeconds: 36,
  lockSeconds: 3,
  endedResetSeconds: 12,
  rakePercent: 0.1,
  maxCardsPerPlayer: 4,
};

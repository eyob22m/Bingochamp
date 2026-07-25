export type TabId = "home" | "jackpot" | "trends" | "wallet" | "profile";

export type ProfileSection = "main" | "rules" | "ads" | "support";
export type BingoCell = number | "FREE";
export type BingoCard = BingoCell[][];
export type GamePhase = "waiting" | "locked" | "live" | "ended";

export interface GameSnapshot {
  roomId: string;
  phase: GamePhase;
  phaseEndsAt: number | null;
  countdownSeconds: number;
  roundNumber: number;
  calledNumbers: number[];
  winnerId: string | null;
  winnerName: string | null;
  winnerPattern: string | null;
  playerCount: number;
  minPlayers: number;
  maxPlayers: number;
  /** True when playerCount >= maxPlayers */
  isFull?: boolean;
  /** Max cards a player may select this round */
  maxCardsPerPlayer?: number;
  stake: number;
  totalStakes: number;
  totalRake: number;
  prizePool: number;
  rakePercent: number;
  takenNumbers: number[];
  lobbyPicks: LobbyNumberPick[];
  claimSettling?: boolean;
  /** Milliseconds between number calls during live play */
  callIntervalMs?: number;
}

export interface LobbyNumberPick {
  playerId: string;
  playerName: string;
  numbers: number[];
}

export interface EndedWinner {
  winnerId: string;
  winnerName: string;
  pattern: string;
  patterns: string[];
  prizeShare: number;
  winnerCards: BingoCard[];
  winningCardIndices: number[];
  winningCardNumbers: number[];
}

export interface EndedResult {
  prizePool: number;
  totalStakes: number;
  totalRake: number;
  rakePercent: number;
  playerCount: number;
  winners: EndedWinner[];
  winnerId: string;
  winnerName: string;
  pattern: string;
  winnerCards?: BingoCard[];
  winningCardIndex?: number;
  winningCardNumber?: number;
}

export interface WinnerRecord {
  id: string;
  roundNumber: number;
  winnerId: string;
  winnerName: string;
  prizePool: number;
  totalPrizePool?: number;
  coWinnerCount?: number;
  pattern: string;
  playerCount: number;
  endedAt: number;
  winningCardNumber?: number;
  winningCardNumbers?: number[];
  cardsPlayed?: number;
  tournamentPoints?: number;
  patternIds?: string[];
  roomId?: string;
}

export interface JoinPayload {
  playerId: string;
  card: BingoCard | null;
  cards?: BingoCard[];
  snapshot: GameSnapshot;
  playerName?: string;
  isVerified?: boolean;
  queued: boolean;
  luckyNumbers?: number[];
  /** Present when joining/reconnecting during the ended winner screen */
  endedResult?: EndedResult | null;
}

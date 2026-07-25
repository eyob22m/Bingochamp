import type { BingoEngine } from "../BingoEngine.js";
import type { GameSnapshot } from "../types.js";
import type { WalletStore } from "../wallet/WalletStore.js";
import type { BotProfile, BotStore } from "./BotStore.js";

type BotJoinResult = {
  snapshot: GameSnapshot;
  prunedLobbyLeaves?: { playerId: string; refundCards: number; stake: number; roundNumber: number }[];
};

/**
 * Win chance = probability the bot claims Bingo once it has a valid pattern.
 * Decision is made once per bot per round (not re-rolled on every ball).
 */
export class BotOrchestrator {
  private readonly lobbyTimers = new Map<string, ReturnType<typeof setTimeout>[]>();
  private lastScheduledRound = new Map<string, number>();
  /** roomId → playerId → shouldClaim this round */
  private readonly claimDecisions = new Map<string, Map<string, boolean>>();

  constructor(
    private readonly engine: BingoEngine,
    private readonly botStore: BotStore,
    private readonly walletStore: WalletStore,
    private readonly hooks: {
      joinRoom: (roomId: string, playerId: string, playerName: string) => BotJoinResult;
      commitLobbyPick: (
        roomId: string,
        playerId: string,
        playerName: string,
        numbers: number[]
      ) => { ok: boolean; numbers: number[]; previous: number[] };
      topUpBot: (playerId: string, amount: number, note: string) => void;
      announceClaim: (
        roomId: string,
        playerId: string,
        playerName: string,
        result: { pattern?: string; prizeAmount?: number; message: string }
      ) => void;
    }
  ) {}

  onPhaseChanged(roomId: string, snapshot: GameSnapshot): void {
    if (snapshot.phase === "waiting" || snapshot.phase === "locked" || snapshot.phase === "ended") {
      this.claimDecisions.delete(roomId);
    }

    // After the first Bingo, calls stop — still let other bots co-claim if their win chance allows.
    if (snapshot.phase === "live" && snapshot.claimSettling) {
      this.tryBotClaims(roomId, "claim-window");
    }

    if (snapshot.phase !== "waiting" || snapshot.countdownSeconds <= 3) return;
    if (this.lastScheduledRound.get(roomId) === snapshot.roundNumber) return;
    this.clearRoomTimers(roomId);
    this.lastScheduledRound.set(roomId, snapshot.roundNumber);

    const bots = this.getEligibleBots(roomId);
    const latestDelayMs = Math.max(1500, (snapshot.countdownSeconds - 3) * 1000);
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (const bot of bots) {
      const delayMs = this.randomInt(1200, latestDelayMs);
      const timer = setTimeout(() => {
        void this.executeLobbyPick(roomId, bot);
      }, delayMs);
      timers.push(timer);
    }
    this.lobbyTimers.set(roomId, timers);
  }

  onNumberCalled(roomId: string): void {
    this.tryBotClaims(roomId, "number-called");
  }

  private tryBotClaims(roomId: string, reason: string): void {
    for (const bot of this.getEligibleBots(roomId)) {
      if (!this.engine.canPlayerClaimBingo(roomId, bot.playerId)) continue;
      if (!this.shouldClaimThisRound(roomId, bot)) continue;

      const result = this.engine.claimBingo(roomId, bot.playerId);
      console.info("[bots] claim-attempt", {
        roomId,
        reason,
        bot: bot.name,
        playerId: bot.playerId,
        winProbability: bot.winProbability,
        valid: result.valid,
        message: result.message,
      });
      if (result.valid) {
        this.hooks.announceClaim(roomId, bot.playerId, bot.name, result);
      }
    }
  }

  /** One roll per bot per round when they first become eligible to claim. */
  private shouldClaimThisRound(roomId: string, bot: BotProfile): boolean {
    let roomMap = this.claimDecisions.get(roomId);
    if (!roomMap) {
      roomMap = new Map();
      this.claimDecisions.set(roomId, roomMap);
    }
    const cached = roomMap.get(bot.playerId);
    if (cached !== undefined) return cached;

    const p = Math.max(0, Math.min(1, bot.winProbability));
    const roll = Math.random();
    const shouldClaim = roll < p;
    roomMap.set(bot.playerId, shouldClaim);
    console.info("[bots] win-chance", {
      roomId,
      bot: bot.name,
      playerId: bot.playerId,
      winProbability: p,
      roll,
      shouldClaim,
    });
    return shouldClaim;
  }

  private clearRoomTimers(roomId: string): void {
    const timers = this.lobbyTimers.get(roomId);
    if (!timers) return;
    for (const timer of timers) clearTimeout(timer);
    this.lobbyTimers.delete(roomId);
  }

  private getEligibleBots(roomId: string): BotProfile[] {
    return this.botStore
      .list()
      .filter((bot) => bot.enabled && (bot.enabledRoomIds.length === 0 || bot.enabledRoomIds.includes(roomId)));
  }

  private async executeLobbyPick(roomId: string, bot: BotProfile): Promise<void> {
    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const snapshot = this.engine.getSnapshot(roomId);
        if (snapshot.phase !== "waiting") return;

        const maxCards = Math.max(1, snapshot.maxCardsPerPlayer ?? 4);
        const targetCards = Math.max(1, Math.min(maxCards, bot.defaultCardCount));
        const stakeCost = snapshot.stake * targetCards;
        const balance = this.walletStore.getBalance(bot.playerId);
        if (balance < stakeCost && bot.autoTopUpEnabled && bot.balanceTopUpAmount > 0) {
          this.hooks.topUpBot(bot.playerId, bot.balanceTopUpAmount, "Auto top-up for lobby play");
        }
        if (this.walletStore.getBalance(bot.playerId) < snapshot.stake) return;

        const availableNumbers = Array.from({ length: snapshot.maxPlayers }, (_, i) => i + 1).filter(
          (n) => !snapshot.takenNumbers.includes(n),
        );
        if (availableNumbers.length === 0) return;

        const chosenCount = Math.min(targetCards, availableNumbers.length);
        const numbers = this.pickRandomNumbers(availableNumbers, chosenCount);
        this.hooks.joinRoom(roomId, bot.playerId, bot.name);
        const result = this.hooks.commitLobbyPick(roomId, bot.playerId, bot.name, numbers);
        if (result.ok) return;
      }
    } catch {
      // Ignore transient room-state races: another bot or player may have taken the slot first.
    }
  }

  private pickRandomNumbers(pool: number[], count: number): number[] {
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled.slice(0, count).sort((a, b) => a - b);
  }

  private randomInt(min: number, max: number): number {
    if (max <= min) return min;
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }
}

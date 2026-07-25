import type { BingoEngine } from "../BingoEngine.js";
import type { PerformanceRankingStore } from "../leaderboard/PerformanceRankingStore.js";
import { buildDeliveryLogEntries } from "../notifications/logTelegramDelivery.js";
import {
  renderTelegramTemplate,
  type TelegramTemplateOverrides,
} from "../notifications/telegramTemplates.js";
import { personalizeReferralLinksInTelegramHtml } from "../referrals/referralLinks.js";
import { getBotInfo } from "../telegram/botInfo.js";
import {
  TelegramNotifier,
  telegramChatIdFromPlayerId,
  type BroadcastDeliveryItem,
} from "../notifications/TelegramNotifier.js";
import type { TelegramMessageLogStore } from "../notifications/TelegramMessageLogStore.js";
import type { PlayerRegistry } from "../players/PlayerRegistry.js";
import type { WalletStore } from "../wallet/WalletStore.js";
import { JackpotStore } from "./JackpotStore.js";
import {
  JACKPOT_ROOM_ID,
  computeJackpotPrizes,
  normalizeJackpotConfig,
  type JackpotConfig,
  type JackpotLeaderPreview,
  type JackpotPublicStatus,
} from "./types.js";

type ConfigProvider = () => unknown;

const RANK_MEDALS = ["🥇", "🥈", "🥉"] as const;

export class JackpotService {
  private onUpdated?: () => void;
  private onPrizePaid?: (playerId: string) => void;

  constructor(
    private readonly store: JackpotStore,
    private readonly wallet: WalletStore,
    private readonly performance: PerformanceRankingStore,
    private readonly telegram: TelegramNotifier,
    private readonly engine: BingoEngine,
    private readonly getRawConfig: ConfigProvider,
    private readonly templateStore?: {
      getOverrides(): TelegramTemplateOverrides;
      getCustomTemplates(): import("../notifications/telegramTemplates.js").TelegramMessageTemplateDef[];
    },
    private readonly messageLog?: TelegramMessageLogStore,
    private readonly playerRegistry?: PlayerRegistry
  ) {}

  private getConfig(): JackpotConfig {
    return normalizeJackpotConfig(this.getRawConfig());
  }

  setOnUpdated(handler: () => void): void {
    this.onUpdated = handler;
  }

  setOnPrizePaid(handler: (playerId: string) => void): void {
    this.onPrizePaid = handler;
  }

  start(): void {
    if (this.engine.hasRoomConfig(JACKPOT_ROOM_ID)) {
      this.engine.setRoomPaused(JACKPOT_ROOM_ID, true);
    }
  }

  stop(): void {
    // no-op (rolling jackpot has no scheduler)
  }

  registerPlayer(playerId: string): void {
    this.store.registerNotifyPlayer(playerId);
  }

  getPublicStatus(playerId?: string): JackpotPublicStatus {
    const config = this.getConfig();
    const poolEtb = this.store.getPoolEtb();
    const [first, second, third] = computeJackpotPrizes(poolEtb);
    const projected = [first, second, third];

    const topRaw = this.performance.getTopPlayers({ period: "last10", limit: 3 });
    const topPlayers: JackpotLeaderPreview[] = topRaw.map((p, i) => ({
      rank: i + 1,
      playerId: p.winnerId,
      playerName: p.winnerName,
      totalPoints: p.totalPoints,
      gamesPlayed: p.gamesPlayed ?? 0,
      wins: p.wins,
      projectedPrizeEtb: projected[i] ?? 0,
    }));

    let myRank: number | null = null;
    let myPoints: number | null = null;
    let myGamesPlayed: number | null = null;
    if (playerId) {
      const standing = this.performance.getPlayerStanding(playerId, "last10");
      myPoints = standing.totalPoints;
      myGamesPlayed = standing.gamesPlayed;
      myRank = standing.gamesPlayed > 0 ? standing.rank : null;
    }

    return {
      enabled: config.enabled,
      poolEtb,
      cycleGame: this.store.getCycleGame(),
      gamesPerCycle: config.gamesPerCycle,
      contributionPercent: config.contributionPercent,
      topPlayers,
      myRank,
      myPoints,
      myGamesPlayed,
      lastPayout: this.store.getLastPayout(),
      recentPayouts: this.store.listRecentPayouts(5),
    };
  }

  /** Called after each lobby game ends (all rooms except legacy jackpot room). */
  onLobbyGameEnded(roomId: string, totalStakes: number): void {
    const config = this.getConfig();
    if (!config.enabled) return;
    if (roomId === JACKPOT_ROOM_ID) return;
    if (totalStakes <= 0) return;

    const contribution =
      Math.round(totalStakes * config.contributionPercent * 100) / 100;
    if (contribution > 0) {
      this.store.addToPool(contribution);
    }

    const cycleGame = this.store.incrementCycleGame();
    this.emitUpdated();

    if (cycleGame >= config.gamesPerCycle) {
      void this.payoutAndReset();
    }
  }

  private async payoutAndReset(): Promise<void> {
    const config = this.getConfig();
    const poolEtb = this.store.getPoolEtb();
    const cycleNumber = this.store.getCycleNumber() + 1;
    const top = this.performance.getTopPlayers({ period: "last10", limit: 3 });

    if (poolEtb <= 0 || top.length === 0) {
      this.store.recordPayout({
        paidAt: Date.now(),
        poolEtb,
        cycleNumber,
        winners: [],
      });
      this.emitUpdated();
      return;
    }

    const [firstPrize, secondPrize, thirdPrize] = computeJackpotPrizes(poolEtb);
    const prizes = [firstPrize, secondPrize, thirdPrize];
    const winners = top.slice(0, 3).map((p, i) => ({
      rank: (i + 1) as 1 | 2 | 3,
      playerId: p.winnerId,
      playerName: p.winnerName,
      points: p.totalPoints,
      prizeEtb: prizes[i] ?? 0,
    }));

    for (const winner of winners) {
      if (winner.prizeEtb <= 0) continue;
      this.wallet.adjustBalance(winner.playerId, winner.prizeEtb, {
        type: "jackpot_prize",
        note: `Rolling jackpot #${cycleNumber} — rank ${winner.rank}`,
      });
      this.onPrizePaid?.(winner.playerId);
    }

    const record = this.store.recordPayout({
      paidAt: Date.now(),
      poolEtb,
      cycleNumber,
      winners,
    });

    const lines = winners.map(
      (w, i) =>
        `${RANK_MEDALS[i]} <b>${escapeHtml(w.playerName)}</b> — ${w.points} pts → <b>${w.prizeEtb} ETB</b>`
    );
    const overrides = this.templateStore?.getOverrides() ?? {};
    const customTemplates = this.templateStore?.getCustomTemplates() ?? [];
    const body = renderTelegramTemplate(
      "jackpot_payout_broadcast",
      {
        cycleNumber,
        poolEtb,
        winnersList: lines.join("\n"),
      },
      overrides,
      customTemplates
    );

    const playerIds = this.collectNotifyTargets();
    const referralConfig = this.referralBotConfig();
    const delivery = await this.telegram.broadcastToPlayerIds(playerIds, (playerId) =>
      personalizeReferralLinksInTelegramHtml(body, playerId, referralConfig)
    );
    this.logDeliveries(
      delivery.deliveries,
      (playerId) => personalizeReferralLinksInTelegramHtml(body, playerId, referralConfig),
      "jackpot",
      `cycle-${cycleNumber}`,
      `Jackpot payout (Cycle #${cycleNumber})`,
      "jackpot_payout_broadcast"
    );

    for (const winner of winners) {
      if (winner.prizeEtb <= 0) continue;
      const chatId = telegramChatIdFromPlayerId(winner.playerId);
      if (!chatId) continue;
      const dmBody = personalizeReferralLinksInTelegramHtml(
        renderTelegramTemplate(
          "jackpot_winner_dm",
          {
            rank: winner.rank,
            points: winner.points,
            prizeEtb: winner.prizeEtb,
            playerName: winner.playerName,
          },
          overrides,
          customTemplates
        ),
        winner.playerId,
        referralConfig
      );
      const ok = await this.telegram.sendMessage(chatId, dmBody);
      this.logDeliveries(
        [{ playerId: winner.playerId, chatId, ok }],
        () => dmBody,
        "jackpot",
        `cycle-${cycleNumber}-winner-${winner.rank}`,
        `Jackpot winner #${winner.rank}`,
        "jackpot_winner_dm"
      );
    }

    this.emitUpdated();
    void record;
  }

  private collectNotifyTargets(): string[] {
    const fromStore = this.store.listNotifyPlayerIds();
    const fromWallet = this.wallet.listPlayers().map((p) => p.playerId);
    return [...new Set([...fromStore, ...fromWallet])];
  }

  private logDeliveries(
    deliveries: BroadcastDeliveryItem[],
    html: string | ((playerId: string) => string),
    source: "jackpot",
    sourceId: string,
    sourceTitle: string,
    templateId?: string
  ): void {
    if (!this.messageLog || deliveries.length === 0) return;
    const playersById = new Map(
      (this.playerRegistry?.list() ?? []).map((p) => [p.playerId, p])
    );
    this.messageLog.appendMany(
      buildDeliveryLogEntries({
        deliveries,
        playersById,
        html,
        source,
        sourceId,
        sourceTitle,
        templateId,
        trigger: "event",
      })
    );
  }

  private referralBotConfig() {
    const bot = getBotInfo();
    if (!bot?.username) return null;
    return { botUsername: bot.username, miniAppShortName: bot.miniAppShortName };
  }

  private emitUpdated(): void {
    this.onUpdated?.();
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

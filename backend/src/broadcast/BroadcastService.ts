import type { Server } from "socket.io";
import type { BroadcastStore } from "./BroadcastStore.js";
import type { AudienceSegment, BroadcastInput, BroadcastRecord } from "./types.js";
import type { PlayerRegistry } from "../players/PlayerRegistry.js";
import type { WalletStore } from "../wallet/WalletStore.js";
import type { TelegramNotifier } from "../notifications/TelegramNotifier.js";
import type { MessagingService } from "../messaging/MessagingService.js";
import { readBroadcastAttachmentFile } from "./attachments.js";
import { computeNextScheduledAt } from "./schedule.js";
import { assertBroadcastContent, hasBroadcastContent } from "./validate.js";
import { extractFirstBcAttachment, prepareTelegramCaption, stripOrphanMediaPlaceholders, stripBcAttachMarkers } from "./mediaMarkers.js";
import {
  personalizeReferralLinksInTelegramHtml,
  messageContainsReferralContent,
} from "../referrals/referralLinks.js";
import { getBotInfo } from "../telegram/botInfo.js";
import { audienceSizeForSegment, resolveAudiencePlayerIds } from "../messaging/audience.js";
import { buildPlayerTemplateVars } from "../messaging/playerContext.js";
import { AUDIENCE_SEGMENTS } from "../messaging/types.js";

function resolveAttachmentId(input: BroadcastInput): string | null {
  if (input.attachmentId?.trim()) return input.attachmentId.trim();
  return extractFirstBcAttachment(input.textAm ?? "", input.textEn ?? "")?.id ?? null;
}

function withResolvedAttachment(input: BroadcastInput): BroadcastInput {
  return {
    ...input,
    attachmentId: resolveAttachmentId(input),
  };
}

export class BroadcastService {
  private schedulerTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly store: BroadcastStore,
    private readonly playerRegistry: PlayerRegistry,
    private readonly notifier: TelegramNotifier,
    private readonly messaging: MessagingService,
    private readonly walletStore?: WalletStore,
    private readonly io?: Server
  ) {}

  startScheduler(intervalMs = 30_000): void {
    if (this.schedulerTimer) return;
    this.schedulerTimer = setInterval(() => {
      void this.processDueScheduled();
    }, intervalMs);
    void this.processDueScheduled();
  }

  stopScheduler(): void {
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  audienceSegments() {
    return AUDIENCE_SEGMENTS;
  }

  audienceSize(segment: AudienceSegment = "all"): number {
    return audienceSizeForSegment(
      this.playerRegistry.list(),
      segment,
      this.walletStore
    );
  }

  preview(input: BroadcastInput): {
    html: string;
    audienceSize: number;
    hasAttachment: boolean;
    templateId: string | null;
    audienceSegment: AudienceSegment;
  } {
    const resolved = withResolvedAttachment(input);
    assertBroadcastContent(resolved);
    const segment = resolved.audienceSegment ?? "all";
    const sampleVars = buildPlayerTemplateVars(
      this.playerRegistry.list()[0] ?? {
        playerId: "tg_sample",
        telegramUserId: 0,
        phone: "+251911000000",
        firstName: "Abebe",
        registeredAt: Date.now(),
      },
      this.walletStore
    );
    const html = this.messaging.renderCampaign({
      templateId: resolved.templateId,
      title: resolved.title,
      textEn: resolved.textEn,
      textAm: resolved.textAm,
      allowEmpty: Boolean(resolved.attachmentId),
      vars: sampleVars,
    });
    return {
      html: stripOrphanMediaPlaceholders(stripBcAttachMarkers(html)),
      audienceSize: this.audienceSize(segment),
      hasAttachment: Boolean(resolved.attachmentId),
      templateId: resolved.templateId?.trim() || null,
      audienceSegment: segment,
    };
  }

  list(): BroadcastRecord[] {
    return this.store.list();
  }

  listDeliveryLog(options: Parameters<MessagingService["listDeliveryLog"]>[0]) {
    return this.messaging.listDeliveryLog(options);
  }

  deliveryLogStats() {
    return this.messaging.deliveryLogStats();
  }

  listTelegramTemplates() {
    return this.messaging.listTemplatesForAdmin();
  }

  async sendTemplateTest(templateId: string, playerId: string): Promise<{ ok: boolean }> {
    const target = this.playerRegistry.get(playerId);
    if (!target) {
      throw new Error("Unknown player ID. Use a registered Telegram player ID.");
    }
    if (!this.notifier.enabled) {
      throw new Error("Telegram bot is not configured on the server.");
    }
    const html = this.messaging.renderCampaign({
      templateId,
      vars: buildPlayerTemplateVars(target, this.walletStore),
    });
    const result = await this.notifier.broadcastToPlayerIds([playerId], html, null, {
      disableNotification: false,
      disablePreview: true,
    });
    if (result.sent !== 1) {
      throw new Error(
        "Telegram delivery failed. Confirm the player ID is correct and the player has opened/started the bot."
      );
    }
    return { ok: true };
  }

  updateTelegramTemplate(id: string, body: string) {
    return this.messaging.updateTemplateBody(id, body);
  }

  updateBotMessageTemplate(
    id: string,
    input: Parameters<MessagingService["updateTemplate"]>[1]
  ) {
    return this.messaging.updateTemplate(id, input);
  }

  createBotMessageTemplate(
    input: Parameters<MessagingService["createTemplate"]>[0]
  ) {
    return this.messaging.createTemplate(input);
  }

  deleteBotMessageTemplate(id: string) {
    return this.messaging.deleteTemplate(id);
  }

  resetTelegramTemplate(id: string) {
    return this.messaging.resetTemplate(id);
  }

  getTelegramTemplateOverrides() {
    return this.messaging.getOverrides();
  }

  get(id: string): BroadcastRecord | undefined {
    return this.store.get(id);
  }

  createDraft(input: BroadcastInput, admin: { id: string; email: string }): BroadcastRecord {
    const resolved = withResolvedAttachment(input);
    if (!hasBroadcastContent(resolved) && !resolved.title?.trim()) {
      // allow empty draft only when explicitly saving without content is blocked at UI
    }
    return this.store.create(resolved, admin, "draft", null);
  }

  update(id: string, input: BroadcastInput): BroadcastRecord | null {
    return this.store.update(id, withResolvedAttachment(input));
  }

  schedule(id: string, scheduledAt: number, input?: BroadcastInput): BroadcastRecord | null {
    if (scheduledAt <= Date.now()) {
      throw new Error("Scheduled time must be in the future.");
    }
    const record = this.store.get(id);
    if (!record) return null;
    const resolvedInput = input ? withResolvedAttachment(input) : undefined;
    assertBroadcastContent({ ...record, ...resolvedInput });
    return this.store.schedule(id, scheduledAt, resolvedInput);
  }

  cancel(id: string): BroadcastRecord | null {
    return this.store.cancel(id);
  }

  delete(id: string): boolean {
    return this.store.delete(id);
  }

  async sendNow(id: string): Promise<BroadcastRecord | null> {
    const record = this.store.get(id);
    if (!record) return null;
    if (record.status === "sending") {
      throw new Error("Broadcast is already sending.");
    }
    if (record.status === "sent" || record.status === "completed") {
      throw new Error("Broadcast already completed.");
    }
    return this.executeSend(record);
  }

  async createAndSend(
    input: BroadcastInput,
    admin: { id: string; email: string },
    scheduledAt: number | null
  ): Promise<BroadcastRecord> {
    const resolved = withResolvedAttachment(input);
    assertBroadcastContent(resolved);

    if (scheduledAt && scheduledAt > Date.now()) {
      return this.store.create(resolved, admin, "scheduled", scheduledAt);
    }

    const draft = this.store.create(resolved, admin, "draft", null);
    const sent = await this.executeSend(draft);
    return sent ?? draft;
  }

  private async processDueScheduled(): Promise<void> {
    const due = this.store.listDueScheduled();
    for (const record of due) {
      try {
        await this.executeSend(record);
      } catch (err) {
        console.error(`Broadcast ${record.id} failed:`, err);
      }
    }
  }

  private loadMedia(record: BroadcastRecord) {
    let attachment = record.attachment;
    if (!attachment) {
      const extracted = extractFirstBcAttachment(record.textAm, record.textEn);
      if (extracted) {
        attachment = {
          id: extracted.id,
          fileName: extracted.fileName,
          mime: extracted.mime,
          kind: extracted.kind,
          size: extracted.size,
        };
      }
    }
    if (!attachment) return null;
    const file = readBroadcastAttachmentFile(attachment.id);
    if (!file) return null;
    return {
      buffer: file.buffer,
      mime: file.mime,
      fileName: attachment.fileName,
      kind: attachment.kind,
    };
  }

  private buildMessageForPlayer(record: BroadcastRecord, playerId: string): string {
    const player = this.playerRegistry.get(playerId);
    const vars = player
      ? buildPlayerTemplateVars(player, this.walletStore)
      : buildPlayerTemplateVars(
          {
            playerId,
            telegramUserId: 0,
            phone: "",
            firstName: "Player",
            registeredAt: Date.now(),
          },
          this.walletStore
        );

    const html = this.messaging.renderCampaign({
      templateId: record.templateId,
      title: record.title,
      textEn: record.textEn,
      textAm: record.textAm,
      allowEmpty: Boolean(record.attachment) || Boolean(extractFirstBcAttachment(record.textAm, record.textEn)),
      vars,
    });

    const bot = getBotInfo();
    const referralConfig = bot?.username
      ? { botUsername: bot.username, miniAppShortName: bot.miniAppShortName }
      : null;
    return prepareTelegramCaption(personalizeReferralLinksInTelegramHtml(html, playerId, referralConfig));
  }

  private async executeSend(record: BroadcastRecord): Promise<BroadcastRecord | null> {
    this.store.setStatus(record.id, "sending");

    try {
      assertBroadcastContent(record);
      const players = this.playerRegistry.list();
      const playerIds = resolveAudiencePlayerIds(
        players,
        record.audienceSegment ?? "all",
        this.walletStore
      );
      const recipientCount = playerIds.length;

      if (!this.notifier.enabled) {
        throw new Error("Telegram bot is not configured. Cannot deliver broadcast.");
      }

      const media = this.loadMedia(record);
      const sampleHtml = this.buildMessageForPlayer(record, playerIds[0] ?? "tg_sample");
      const textForPlayer = (playerId: string) => this.buildMessageForPlayer(record, playerId);
      const delivery = await this.notifier.broadcastToPlayerIds(playerIds, textForPlayer, media, {
        disableNotification: record.deliveryOptions.silent,
        disablePreview:
          messageContainsReferralContent(sampleHtml) || !record.deliveryOptions.linkPreview,
      });
      const sentCount = delivery.sent;
      const failedCount = delivery.failed;
      const now = Date.now();
      const playersById = new Map(players.map((p) => [p.playerId, p]));
      const trigger = record.scheduledAt ? "scheduled" : "manual";

      this.messaging.appendDeliveries({
        deliveries: delivery.deliveries,
        playersById,
        html: textForPlayer,
        source: "broadcast",
        sourceId: record.id,
        sourceTitle: record.title || record.templateId || undefined,
        templateId: record.templateId ?? undefined,
        trigger,
        sentAt: now,
      });

      const runCount = record.runCount + 1;
      const deliveryFailed = failedCount === recipientCount && recipientCount > 0;

      const nextAt =
        record.scheduleMode === "recurring"
          ? computeNextScheduledAt({ ...record, runCount }, now)
          : null;

      let status: BroadcastRecord["status"];
      let scheduledAt: number | null = null;

      if (deliveryFailed) {
        status = "failed";
      } else if (record.scheduleMode === "recurring" && nextAt) {
        status = "scheduled";
        scheduledAt = nextAt;
      } else if (record.scheduleMode === "recurring") {
        status = "completed";
      } else {
        status = "sent";
      }

      const updated = this.store.setStatus(record.id, status, {
        sentAt: now,
        lastRunAt: now,
        runCount,
        scheduledAt,
        recipientCount,
        sentCount,
        failedCount,
        errorMessage: failedCount > 0 ? `${failedCount} delivery failures` : undefined,
      });

      if (updated && this.io) {
        this.io.emit("platform:broadcast", {
          id: updated.id,
          title: updated.title,
          textEn: updated.textEn,
          textAm: updated.textAm,
          templateId: updated.templateId,
          sentAt: updated.sentAt,
          runCount: updated.runCount,
        });
      }

      return updated;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Broadcast failed";
      return this.store.setStatus(record.id, "failed", {
        errorMessage: message,
        scheduledAt: record.scheduleMode === "recurring" ? record.scheduledAt : null,
      });
    }
  }
}

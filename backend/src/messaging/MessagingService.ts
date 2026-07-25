import type { TelegramMessageLogStore } from "../notifications/TelegramMessageLogStore.js";
import type { TelegramTemplateStore } from "../notifications/TelegramTemplateStore.js";
import {
  appendTelegramDeliveries,
  type buildDeliveryLogEntries,
} from "../notifications/logTelegramDelivery.js";
import { renderCampaignMessage, type CampaignRenderInput } from "./renderPipeline.js";
import {
  MESSAGE_CATEGORIES,
  MESSAGE_PLACEHOLDERS,
  MESSAGE_SOURCES,
  MESSAGE_TRIGGERS,
  triggerForCategory,
} from "./meta.js";
import { AUDIENCE_SEGMENTS } from "./types.js";

export class MessagingService {
  constructor(
    private readonly templateStore: TelegramTemplateStore,
    private readonly messageLog: TelegramMessageLogStore
  ) {}

  meta() {
    return {
      audienceSegments: AUDIENCE_SEGMENTS,
      categories: MESSAGE_CATEGORIES,
      triggers: MESSAGE_TRIGGERS,
      sources: MESSAGE_SOURCES,
      placeholders: MESSAGE_PLACEHOLDERS,
    };
  }

  triggerForCategory(category: string) {
    return triggerForCategory(category);
  }

  listTemplates() {
    return this.templateStore.listForAdmin();
  }

  listTemplatesForAdmin() {
    return this.templateStore.listForAdmin().map((item) => ({
      ...item,
      trigger: triggerForCategory(item.category),
    }));
  }

  updateTemplateBody(id: string, body: string) {
    const updated = this.templateStore.updateTemplateBody(id, body);
    if (!updated) throw new Error("Unknown template");
    return this.listTemplatesForAdmin();
  }

  updateTemplate(id: string, input: Parameters<TelegramTemplateStore["updateTemplate"]>[1]) {
    const items = this.templateStore.updateTemplate(id, input);
    if (!items) throw new Error("Unknown template");
    return items.map((item) => ({ ...item, trigger: triggerForCategory(item.category) }));
  }

  createTemplate(input: Parameters<TelegramTemplateStore["createTemplate"]>[0]) {
    const items = this.templateStore.createTemplate(input);
    if (!items) throw new Error("Title and English body are required");
    return items.map((item) => ({ ...item, trigger: triggerForCategory(item.category) }));
  }

  deleteTemplate(id: string) {
    const items = this.templateStore.deleteTemplate(id);
    if (!items) throw new Error("Unknown or built-in template");
    return items.map((item) => ({ ...item, trigger: triggerForCategory(item.category) }));
  }

  resetTemplate(id: string) {
    const items = this.templateStore.resetTemplate(id);
    if (!items) throw new Error("Unknown template");
    return items.map((item) => ({ ...item, trigger: triggerForCategory(item.category) }));
  }

  getOverrides() {
    return this.templateStore.getOverrides();
  }

  getCustomTemplates() {
    return this.templateStore.getCustomTemplates();
  }

  renderCampaign(input: CampaignRenderInput): string {
    return renderCampaignMessage({
      ...input,
      overrides: input.overrides ?? this.templateStore.getOverrides(),
      customTemplates: input.customTemplates ?? this.templateStore.getCustomTemplates(),
    });
  }

  listDeliveryLog(options: Parameters<TelegramMessageLogStore["list"]>[0]) {
    return this.messageLog.list(options);
  }

  deliveryLogStats() {
    return this.messageLog.stats();
  }

  allDeliveryEntries() {
    return this.messageLog.allEntries();
  }

  appendDeliveries(options: Parameters<typeof buildDeliveryLogEntries>[0]) {
    appendTelegramDeliveries(this.messageLog, options);
  }
}

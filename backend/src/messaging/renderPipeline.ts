import { escapeTelegramHtml } from "./html.js";
import {
  renderTelegramMessageTemplate,
  renderTelegramTemplate,
  type RenderedTelegramMessage,
  type TelegramLocale,
  type TelegramMessageTemplateDef,
  type TelegramTemplateOverrides,
  type TelegramUrlContext,
} from "../notifications/telegramTemplates.js";

/** Canonical bilingual separator — matches template renderer. */
export const BILINGUAL_SEPARATOR = "———";

export interface CampaignRenderInput {
  templateId?: string | null;
  title?: string;
  textEn?: string;
  textAm?: string;
  allowEmpty?: boolean;
  vars?: Record<string, string | number>;
  overrides?: TelegramTemplateOverrides;
  customTemplates?: TelegramMessageTemplateDef[];
}

/** Render inline campaign content (legacy broadcast body) through the unified bilingual format. */
export function renderInlineCampaignMessage(input: CampaignRenderInput): string {
  const parts: string[] = [];
  const title = input.title?.trim();
  const textAm = input.textAm?.trim() ?? "";
  const textEn = input.textEn?.trim() ?? "";

  if (title) {
    parts.push(`<b>${escapeTelegramHtml(title)}</b>`);
  }

  if (textAm && textEn && textAm !== textEn) {
    if (textAm) parts.push(textAm);
    parts.push(BILINGUAL_SEPARATOR);
    if (textEn) parts.push(textEn);
  } else if (textAm) {
    parts.push(textAm);
  } else if (textEn) {
    parts.push(textEn);
  }

  if (parts.length === 0 && !input.allowEmpty) {
    throw new Error("Message body is empty. Add Amharic or English text.");
  }

  return parts.join("\n\n");
}

/**
 * Unified campaign renderer — template-based or inline content.
 * Template sends use the same bilingual merge as jackpot/bot templates.
 */
export function renderCampaignMessage(input: CampaignRenderInput): string {
  const templateId = input.templateId?.trim();
  if (templateId) {
    return renderTelegramTemplate(
      templateId,
      input.vars ?? {},
      input.overrides ?? {},
      input.customTemplates ?? []
    );
  }
  return renderInlineCampaignMessage(input);
}

export type MessageRenderMode = "campaign" | "bot";

export interface UnifiedRenderInput extends CampaignRenderInput {
  mode?: MessageRenderMode;
  locale?: TelegramLocale;
  urlContext?: TelegramUrlContext;
  supportEnabled?: boolean;
}

/**
 * Unified render entry — campaigns use bilingual merge; bot replies use per-locale text + keyboards.
 */
export function renderUnifiedMessage(input: UnifiedRenderInput): RenderedTelegramMessage {
  const templateId = input.templateId?.trim();
  if (templateId && input.mode === "bot") {
    return renderTelegramMessageTemplate(templateId, input.vars ?? {}, input.overrides ?? {}, {
      locale: input.locale,
      customTemplates: input.customTemplates,
      urlContext: input.urlContext,
      supportEnabled: input.supportEnabled,
    });
  }
  if (templateId) {
    return {
      text: renderTelegramTemplate(
        templateId,
        input.vars ?? {},
        input.overrides ?? {},
        input.customTemplates ?? []
      ),
    };
  }
  return { text: renderInlineCampaignMessage(input) };
}

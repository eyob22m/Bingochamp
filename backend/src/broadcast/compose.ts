import { renderInlineCampaignMessage } from "../messaging/renderPipeline.js";
import { escapeTelegramHtml, stripHtmlForPreview } from "../messaging/html.js";

export { escapeTelegramHtml };

/** @deprecated Prefer renderInlineCampaignMessage from messaging/renderPipeline */
export function composeBroadcastHtml(input: {
  title?: string;
  textEn?: string;
  textAm?: string;
  allowEmpty?: boolean;
}): string {
  return renderInlineCampaignMessage(input);
}

export { stripHtmlForPreview };

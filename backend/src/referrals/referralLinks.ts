export interface ReferralBotConfig {
  botUsername: string;
  miniAppShortName?: string;
}

export function referralCodeFromPlayerId(playerId: string): string | null {
  if (!playerId.startsWith("tg_")) return null;
  return playerId.replace(/^tg_/, "ref_");
}

export function buildReferralDeepLink(
  playerId: string,
  config: ReferralBotConfig
): string | null {
  const code = referralCodeFromPlayerId(playerId);
  if (!code) return null;
  const bot = config.botUsername.replace(/^@/, "");
  const base = config.miniAppShortName?.trim()
    ? `https://t.me/${bot}/${config.miniAppShortName.trim()}`
    : `https://t.me/${bot}`;
  return `${base}?startapp=${encodeURIComponent(code)}`;
}

function escapeHtmlAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

export function buildReferralMentionHtml(
  playerId: string,
  config: ReferralBotConfig
): string | null {
  const href = buildReferralDeepLink(playerId, config);
  if (!href) return null;
  const label = `@${config.botUsername.replace(/^@/, "")}`;
  return `<a href="${escapeHtmlAttr(href)}">${label}</a>`;
}

/** t.me links that carry a referral ref_ payload (any path/query shape). */
const REFERRAL_TME_URL =
  /https?:\/\/t\.me\/[A-Za-z0-9_]+(?:\/[A-Za-z0-9_]+)?\?(?:[^\s<>"']*&)?(?:startapp|start)=[^\s<>"']*ref_[A-Za-z0-9_%]+/gi;

const REFERRAL_TME_ANCHOR =
  /<a\s+href="https?:\/\/t\.me\/[^"]*(?:startapp|start)=[^"]*ref_[^"]*"[^>]*>[^<]*<\/a>/gi;

export function messageContainsReferralContent(html: string): boolean {
  return (
    /\{referral(?:Mention|DeepLink|Code)\}/i.test(html) ||
    /(?:startapp|start)=[^\s<>"']*ref_/i.test(html) ||
    /t\.me\/[^\s<>"']*ref_/i.test(html)
  );
}

export function personalizeReferralLinksInTelegramHtml(
  html: string,
  playerId: string,
  config: ReferralBotConfig | null
): string {
  if (!config) return html;

  const mention = buildReferralMentionHtml(playerId, config);
  const code = referralCodeFromPlayerId(playerId);
  if (!mention) return html;

  let out = html;
  if (code) {
    out = out.split("{referralCode}").join(code);
  }
  // In Telegram delivery, never show naked referral URLs — always @bot mention.
  out = out.split("{referralDeepLink}").join(mention);
  out = out.split("{referralMention}").join(mention);
  out = out.replace(REFERRAL_TME_ANCHOR, mention);
  out = out.replace(REFERRAL_TME_URL, mention);

  return out;
}

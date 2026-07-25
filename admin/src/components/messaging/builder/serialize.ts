import type { BuilderBlock } from "./types";
import { encodeBcAttachHref } from "../../../lib/messaging/broadcastMedia";

function str(value: string | number | boolean | undefined): string {
  return String(value ?? "");
}

function isRealHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url) && !/^https?:\/\/$/i.test(url);
}

function progressBar(current: number, max: number): string {
  const safeMax = Math.max(1, max);
  const pct = Math.min(100, Math.round((current / safeMax) * 100));
  const filled = Math.round(pct / 10);
  return `${"▓".repeat(filled)}${"░".repeat(10 - filled)} ${pct}%`;
}

function mediaLabel(prefix: string, label: string): string {
  return `${prefix} ${label}`.trim();
}

function serializeUploadedMedia(
  prefix: string,
  label: string,
  props: Record<string, string | number | boolean>
): string | null {
  const attachmentId = str(props.attachmentId).trim();
  if (!attachmentId) return null;
  const kindRaw = str(props.kind) || "image";
  const kind =
    kindRaw === "video" || kindRaw === "document" || kindRaw === "image" ? kindRaw : "image";
  const href = encodeBcAttachHref({
    id: attachmentId,
    fileName: str(props.fileName) || label,
    mime: str(props.mime) || "application/octet-stream",
    kind,
    size: Number(props.size) || 0,
  });
  return `<a href="${href}">${mediaLabel(prefix, label)}</a>`;
}

export function serializeBlock(block: BuilderBlock): string {
  const p = block.props;
  switch (block.type) {
    case "heading":
      return `<b>${str(p.text)}</b>`;
    case "paragraph":
      return str(p.text);
    case "image": {
      const alt = str(p.alt) || str(p.fileName) || "Image";
      const uploaded = serializeUploadedMedia("🖼", alt, p);
      if (uploaded) return uploaded;
      const url = str(p.url).trim();
      // Never emit a bare placeholder — Telegram would show "🖼 Promo image" as text.
      return isRealHttpUrl(url) ? `<a href="${url}">🖼 ${alt}</a>` : "";
    }
    case "video": {
      const caption = str(p.caption) || str(p.fileName) || "Video";
      const uploaded = serializeUploadedMedia("▶️", caption, p);
      if (uploaded) return uploaded;
      const url = str(p.url).trim();
      return isRealHttpUrl(url) ? `<a href="${url}">▶️ ${caption}</a>` : "";
    }
    case "gif": {
      const alt = str(p.alt) || str(p.fileName) || "GIF";
      const uploaded = serializeUploadedMedia("🎞", alt, p);
      if (uploaded) return uploaded;
      const url = str(p.url).trim();
      return isRealHttpUrl(url) ? `<a href="${url}">🎞 ${alt}</a>` : "";
    }
    case "divider":
      return "————————";
    case "button": {
      const url = str(p.url);
      const label = str(p.label) || "Button";
      return url ? `<a href="${url}">${label}</a>` : label;
    }
    case "reward_card":
      return `<b>🎁 ${str(p.title)}</b>\n${str(p.description)}\n<b>${str(p.amount)}</b>`;
    case "countdown":
      return `<b>⏰ ${str(p.label)}</b>\n${str(p.targetDate)}`;
    case "jackpot_banner":
      return `<b>💰 JACKPOT</b>\n<b>${str(p.amount)}</b>\n${str(p.subtitle)}`;
    case "progress_bar":
      return `<b>${str(p.label)}</b>\n${progressBar(Number(p.current) || 0, Number(p.max) || 10)}`;
    case "emoji_block":
      return str(p.emojis);
    default:
      return "";
  }
}

export function serializeBlocks(blocks: BuilderBlock[]): string {
  return blocks
    .map(serializeBlock)
    .map((s) => s.trim())
    .filter(Boolean)
    .join("\n\n");
}

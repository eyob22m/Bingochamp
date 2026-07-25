import { defaultPropsForType, newBlockId } from "./constants";
import { parseBcAttachHref } from "../../../lib/messaging/broadcastMedia";
import type { BuilderBlock, BuilderBlockType } from "./types";

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, "").trim();
}

function isDividerLine(line: string): boolean {
  return /^[─\-—_=]{4,}$/.test(line.trim());
}

function mediaPropsFromHref(
  url: string,
  label: string,
  type: "image" | "video" | "gif"
): Record<string, string | number | boolean> {
  const attach = parseBcAttachHref(url);
  if (attach) {
    const base: Record<string, string | number | boolean> = {
      attachmentId: attach.id,
      fileName: attach.fileName,
      mime: attach.mime,
      kind: attach.kind,
      size: attach.size,
      url: "",
    };
    if (type === "video") base.caption = label;
    else base.alt = label;
    return base;
  }
  if (type === "video") return { url, caption: label };
  return { url, alt: label };
}

function detectBlockType(chunk: string): { type: BuilderBlockType; props: Record<string, string | number | boolean> } {
  const trimmed = chunk.trim();
  if (!trimmed) return { type: "paragraph", props: { text: "" } };

  if (isDividerLine(trimmed)) {
    return { type: "divider", props: {} };
  }

  if (/^<b>🎁/.test(trimmed)) {
    const lines = trimmed.split(/\n/).map(stripTags);
    return {
      type: "reward_card",
      props: { title: lines[0]?.replace(/^🎁\s*/, "") ?? "", description: lines[1] ?? "", amount: lines[2] ?? "" },
    };
  }

  if (/^<b>⏰/.test(trimmed)) {
    const lines = trimmed.split(/\n/).map(stripTags);
    return { type: "countdown", props: { label: lines[0]?.replace(/^⏰\s*/, "") ?? "", targetDate: lines[1] ?? "" } };
  }

  if (/^<b>💰 JACKPOT<\/b>/i.test(trimmed)) {
    const lines = trimmed.split(/\n/).map(stripTags);
    return { type: "jackpot_banner", props: { amount: lines[1] ?? "", subtitle: lines[2] ?? "" } };
  }

  const linkMatch = trimmed.match(/^<a href="([^"]*)">(.+)<\/a>$/s);
  if (linkMatch) {
    const [, url, inner] = linkMatch;
    const label = stripTags(inner);
    if (inner.startsWith("🖼 ") || label.startsWith("🖼 ")) {
      return { type: "image", props: mediaPropsFromHref(url, label.replace(/^🖼\s*/, ""), "image") };
    }
    if (inner.startsWith("▶️ ") || label.startsWith("▶️ ")) {
      return { type: "video", props: mediaPropsFromHref(url, label.replace(/^▶️\s*/, ""), "video") };
    }
    if (inner.startsWith("🎞 ") || label.startsWith("🎞 ")) {
      return { type: "gif", props: mediaPropsFromHref(url, label.replace(/^🎞\s*/, ""), "gif") };
    }
    return { type: "button", props: { url, label: inner } };
  }

  if (/^🖼\s+/.test(trimmed)) {
    return { type: "image", props: { url: "", alt: trimmed.replace(/^🖼\s+/, "") } };
  }
  if (/^▶️\s+/.test(trimmed)) {
    return { type: "video", props: { url: "", caption: trimmed.replace(/^▶️\s+/, "") } };
  }
  if (/^🎞\s+/.test(trimmed)) {
    return { type: "gif", props: { url: "", alt: trimmed.replace(/^🎞\s+/, "") } };
  }

  if (/^<b>.*<\/b>$/s.test(trimmed) && (trimmed.match(/<b>/g)?.length ?? 0) === 1) {
    return { type: "heading", props: { text: stripTags(trimmed) } };
  }

  if (/^[🎉🎰🏆💰🔥⭐✨🎯🎲🃏🀄\s]+$/.test(trimmed) && /[\u{1F300}-\u{1FAFF}]/u.test(trimmed)) {
    return { type: "emoji_block", props: { emojis: trimmed } };
  }

  if (/^<b>.+<\/b>\n[▓░]+ \d+%$/.test(trimmed)) {
    const lines = trimmed.split("\n");
    const label = stripTags(lines[0] ?? "");
    const bar = lines[1] ?? "";
    const pct = Number(bar.match(/(\d+)%$/)?.[1] ?? 0);
    const max = 10;
    const current = Math.round((pct / 100) * max);
    return { type: "progress_bar", props: { label, current, max } };
  }

  return { type: "paragraph", props: { text: trimmed } };
}

export function parseHtmlToBlocks(html: string): BuilderBlock[] {
  if (!html.trim()) return [];
  const chunks = html.split(/\n\n+/);
  return chunks
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      const detected = detectBlockType(chunk);
      return {
        id: newBlockId(),
        type: detected.type,
        props: { ...defaultPropsForType(detected.type), ...detected.props },
      };
    });
}

export function createBlock(type: BuilderBlockType): BuilderBlock {
  return {
    id: newBlockId(),
    type,
    props: { ...defaultPropsForType(type) },
  };
}

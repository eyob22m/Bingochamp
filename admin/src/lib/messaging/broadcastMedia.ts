/** Encode uploaded broadcast media so it survives visual-builder text round-trips. */

export interface EncodedBroadcastMedia {
  id: string;
  fileName: string;
  mime: string;
  kind: "image" | "document" | "video";
  size: number;
}

export const BC_ATTACH_PREFIX = "bc-attach://";

export function encodeBcAttachHref(meta: EncodedBroadcastMedia): string {
  const q = new URLSearchParams({
    kind: meta.kind,
    name: meta.fileName,
    mime: meta.mime,
    size: String(meta.size || 0),
  });
  return `${BC_ATTACH_PREFIX}${encodeURIComponent(meta.id)}?${q.toString()}`;
}

export function parseBcAttachHref(href: string): EncodedBroadcastMedia | null {
  const raw = href.trim().replace(/&amp;/g, "&");
  if (!raw.startsWith(BC_ATTACH_PREFIX)) return null;
  try {
    const rest = raw.slice(BC_ATTACH_PREFIX.length);
    const [idPart, query = ""] = rest.split("?");
    const id = decodeURIComponent(idPart);
    if (!/^ba_[a-z0-9_]+$/i.test(id)) return null;
    const params = new URLSearchParams(query);
    const kindRaw = params.get("kind") ?? "image";
    const kind =
      kindRaw === "video" || kindRaw === "document" || kindRaw === "image" ? kindRaw : "image";
    return {
      id,
      fileName: params.get("name") || id,
      mime: params.get("mime") || "application/octet-stream",
      kind,
      size: Number(params.get("size") || 0),
    };
  } catch {
    return null;
  }
}

/** Remove internal attach markers before Telegram delivery / plain API preview text. */
export function stripBcAttachMarkers(html: string): string {
  return html.replace(/<a\s+href="bc-attach:\/\/[^"]*">([\s\S]*?)<\/a>/gi, "$1");
}

/** Drop bare media placeholders saved without a file/URL (e.g. "🖼 Promo image"). */
export function stripOrphanMediaPlaceholders(html: string): string {
  return html
    .split(/\n\n+/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .filter((chunk) => {
      if (/<a\s+href="/i.test(chunk)) return true;
      return !/^(🖼|▶️|🎞)\s+\S/.test(chunk);
    })
    .join("\n\n");
}

export function prepareTelegramCaption(html: string): string {
  return stripOrphanMediaPlaceholders(stripBcAttachMarkers(html)).trim();
}

export function extractFirstBcAttachment(...htmlParts: string[]): EncodedBroadcastMedia | null {
  const re = /<a\s+href="(bc-attach:\/\/[^"]*)"/gi;
  for (const html of htmlParts) {
    let match: RegExpExecArray | null;
    re.lastIndex = 0;
    while ((match = re.exec(html))) {
      const parsed = parseBcAttachHref(match[1]);
      if (parsed) return parsed;
    }
  }
  return null;
}

function isRealHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url.trim()) && !/^https?:\/\/$/i.test(url.trim());
}

function stripTags(s: string): string {
  return s.replace(/<[^>]+>/g, "");
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Admin preview only: turn media links into visible images/videos.
 * Does not change what Telegram receives.
 */
export function enhanceMediaPreviewHtml(html: string): string {
  return html.replace(/<a\s+href="([^"]*)">([\s\S]*?)<\/a>/gi, (full, href: string, label: string) => {
    const decodedHref = href.replace(/&amp;/g, "&");
    const attach = parseBcAttachHref(decodedHref);
    if (attach) {
      if (attach.kind === "video") {
        return `<div class="my-2 rounded-lg bg-black/80 px-3 py-6 text-center text-white">▶️ ${escapeHtml(attach.fileName || stripTags(label))}</div>`;
      }
      return `<div class="my-2 rounded-lg border border-dashed border-white/20 bg-white/5 px-3 py-4 text-center text-sm">🖼 ${escapeHtml(attach.fileName || stripTags(label))}</div>`;
    }
    if (isRealHttpUrl(decodedHref) && /^(🖼|🎞|▶️)/.test(stripTags(label).trim())) {
      const isVideo = stripTags(label).trim().startsWith("▶️");
      if (isVideo) {
        return `<div class="my-2"><a href="${decodedHref}" class="text-[#3390ec] underline" target="_blank" rel="noopener noreferrer">${label}</a></div>`;
      }
      return `<div class="my-2"><img src="${decodedHref}" alt="" style="max-height:12rem;border-radius:0.5rem;object-fit:cover" /><div class="mt-1 text-[11px] opacity-70">${label}</div></div>`;
    }
    return full;
  });
}

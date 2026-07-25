/** Encode uploaded broadcast media so it survives visual-builder text round-trips. */

export type BroadcastMediaKind = "image" | "document" | "video";

export interface EncodedBroadcastMedia {
  id: string;
  fileName: string;
  mime: string;
  kind: BroadcastMediaKind;
  size: number;
}

export const BC_ATTACH_PREFIX = "bc-attach://";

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
    const kind: BroadcastMediaKind =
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

/** Remove internal attach markers before Telegram delivery. */
export function stripBcAttachMarkers(html: string): string {
  return html.replace(/<a\s+href="bc-attach:\/\/[^"]*">([\s\S]*?)<\/a>/gi, "$1");
}

/**
 * Drop bare visual-builder media placeholders that were saved without a file/URL.
 * e.g. "🖼 Promo image" — Telegram cannot display these as media in sendMessage.
 */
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

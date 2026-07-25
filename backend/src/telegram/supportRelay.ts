export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function parseTelegramIdSet(raw: string | undefined): Set<string> {
  const ids = new Set<string>();
  if (!raw) return ids;
  for (const part of raw.split(/[,\s]+/)) {
    const t = part.trim();
    if (t) ids.add(t);
  }
  return ids;
}

export function isPrivateChat(chatId: string): boolean {
  return /^-?\d+$/.test(chatId) && !chatId.startsWith("-");
}

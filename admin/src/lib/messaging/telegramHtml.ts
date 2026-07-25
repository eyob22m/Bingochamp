/** Render Telegram HTML tags for admin preview (not for sending). */
export function renderTelegramHtml(html: string): string {
  return html
    .replace(/<b>/g, '<strong class="font-bold text-inherit">')
    .replace(/<\/b>/g, "</strong>")
    .replace(/<i>/g, '<em class="italic">')
    .replace(/<\/i>/g, "</em>")
    .replace(/<u>/g, '<span class="underline">')
    .replace(/<\/u>/g, "</span>")
    .replace(/<s>/g, '<span class="line-through opacity-80">')
    .replace(/<\/s>/g, "</span>")
    .replace(/<code>/g, '<code class="rounded bg-black/10 px-1 py-0.5 font-mono text-[0.85em] dark:bg-white/10">')
    .replace(/<a href="([^"]*)">/g, '<a href="$1" class="text-[#3390ec] underline" target="_blank" rel="noopener noreferrer">')
    .replace(/\n/g, "<br />");
}

export const TELEGRAM_MAX_LENGTH = 4096;

export function getCharCount(text: string): { count: number; isOverLimit: boolean; remaining: number } {
  const count = text.length;
  return {
    count,
    isOverLimit: count > TELEGRAM_MAX_LENGTH,
    remaining: Math.max(0, TELEGRAM_MAX_LENGTH - count),
  };
}

export function isAmharicMissing(bodyAm: string, bodyEn: string): boolean {
  return !bodyAm.trim() && bodyEn.trim().length > 0;
}

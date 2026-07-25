/** Normalize Ethiopian mobile numbers to 09XXXXXXXX. */
export function normalizePlayerPhone(raw: string): string | null {
  let digits = String(raw ?? "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("251")) {
    digits = digits.slice(3);
    if (digits.startsWith("0")) digits = digits.slice(1);
  } else if (digits.startsWith("0")) {
    digits = digits.slice(1);
  }
  if (!/^9\d{8}$/.test(digits)) return null;
  return `0${digits}`;
}

/**
 * Accept any Telegram-style display name: Latin, Amharic, emoji, digits,
 * decorative symbols (e.g. circled letters), and mixed Unicode.
 * Only empty / control-only / overlong values are rejected.
 */
export function normalizePlayerName(raw: string): string | null {
  const trimmed = String(raw ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .trim()
    .replace(/\s+/g, " ");
  if (!trimmed || trimmed.length > 64) return null;
  return trimmed;
}

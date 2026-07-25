import type { Lang } from "../i18n/translations";

/** Western civil hour (Addis Ababa) → Ethiopian clock hour. */
export function westernHourToEthiopian(westernHour: number): number {
  if (westernHour >= 18) return westernHour - 18;
  if (westernHour >= 6) return westernHour - 6;
  return westernHour + 6;
}

function parseSlot(slot: string): { hour: number; minute: string } {
  const [h, m] = slot.split(":");
  return { hour: Number(h), minute: (m ?? "00").padStart(2, "0") };
}

/** Format a configured slot like "10:00" for display. */
export function formatJackpotSlotTime(slot: string, lang: Lang): string {
  const { hour, minute } = parseSlot(slot);

  if (lang === "am") {
    const eth = westernHourToEthiopian(hour);
    return `${eth}:${minute}`;
  }

  const hour12 = hour % 12 || 12;
  const period = hour >= 12 ? "PM" : "AM";
  return `${hour12}:${minute} ${period}`;
}

export function formatJackpotSlotList(slots: string[], lang: Lang): string {
  return slots.map((slot) => formatJackpotSlotTime(slot, lang)).join(" · ");
}

function addisAbabaParts(ms: number): { hour: number; minute: string } {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Addis_Ababa",
    hour: "numeric",
    minute: "2-digit",
    hour12: false,
  });
  const parts = Object.fromEntries(
    dtf.formatToParts(new Date(ms)).filter((p) => p.type !== "literal").map((p) => [p.type, p.value])
  );
  return {
    hour: Number(parts.hour),
    minute: String(parts.minute).padStart(2, "0"),
  };
}

/** Format a session start timestamp for the jackpot UI. */
export function formatJackpotSessionTime(ms: number, lang: Lang): string {
  const { hour, minute } = addisAbabaParts(ms);

  if (lang === "am") {
    const eth = westernHourToEthiopian(hour);
    return `${eth}:${minute}`;
  }

  const hour12 = hour % 12 || 12;
  const period = hour >= 12 ? "PM" : "AM";
  return `${hour12}:${minute} ${period}`;
}

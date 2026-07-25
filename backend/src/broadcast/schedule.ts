import type { BroadcastRecord, RecurrenceInterval } from "./types.js";

export function computeNextScheduledAt(
  record: Pick<
    BroadcastRecord,
    | "scheduleMode"
    | "recurrenceInterval"
    | "recurrenceEndsAt"
    | "recurrenceMaxRuns"
    | "runCount"
  >,
  afterTs: number
): number | null {
  if (record.scheduleMode !== "recurring" || !record.recurrenceInterval) return null;

  if (
    record.recurrenceMaxRuns != null &&
    record.recurrenceMaxRuns > 0 &&
    record.runCount >= record.recurrenceMaxRuns
  ) {
    return null;
  }

  const next = advanceByInterval(new Date(afterTs), record.recurrenceInterval);
  if (record.recurrenceEndsAt && next.getTime() > record.recurrenceEndsAt) {
    return null;
  }
  return next.getTime();
}

function advanceByInterval(from: Date, interval: RecurrenceInterval): Date {
  const next = new Date(from);
  switch (interval) {
    case "daily":
      next.setDate(next.getDate() + 1);
      break;
    case "weekly":
      next.setDate(next.getDate() + 7);
      break;
    case "monthly":
      next.setMonth(next.getMonth() + 1);
      break;
  }
  return next;
}

export function recurrenceLabel(interval: RecurrenceInterval | null): string {
  if (!interval) return "";
  return interval.charAt(0).toUpperCase() + interval.slice(1);
}

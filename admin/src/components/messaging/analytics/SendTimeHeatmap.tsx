import { cn } from "../../../lib/utils";

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function SendTimeHeatmap({
  cells,
  className,
}: {
  cells: { day: number; hour: number; count: number }[];
  className?: string;
}) {
  const max = Math.max(1, ...cells.map((c) => c.count));

  return (
    <div className={cn("overflow-x-auto", className)}>
      <div className="min-w-[640px]">
        <div className="mb-2 grid grid-cols-[40px_repeat(24,minmax(0,1fr))] gap-0.5 text-[9px] text-muted">
          <div />
          {Array.from({ length: 24 }, (_, h) => (
            <div key={h} className="text-center">{h % 6 === 0 ? `${h}h` : ""}</div>
          ))}
        </div>
        {DAY_LABELS.map((dayLabel, day) => (
          <div key={day} className="mb-0.5 grid grid-cols-[40px_repeat(24,minmax(0,1fr))] gap-0.5">
            <div className="flex items-center text-[10px] font-medium text-muted">{dayLabel}</div>
            {Array.from({ length: 24 }, (_, hour) => {
              const cell = cells.find((c) => c.day === day && c.hour === hour);
              const intensity = (cell?.count ?? 0) / max;
              return (
                <div
                  key={hour}
                  title={`${dayLabel} ${hour}:00 — ${cell?.count ?? 0} sends`}
                  className="aspect-square rounded-sm transition hover:ring-1 hover:ring-primary/40"
                  style={{
                    backgroundColor: intensity > 0
                      ? `color-mix(in srgb, var(--color-primary, #3b82f6) ${Math.round(intensity * 85 + 10)}%, transparent)`
                      : "var(--surface-muted, rgba(128,128,128,0.12))",
                  }}
                />
              );
            })}
          </div>
        ))}
        <p className="mt-2 text-[10px] text-muted">Darker = more messages sent · Last 7 days from delivery log</p>
      </div>
    </div>
  );
}

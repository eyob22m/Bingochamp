import { memo } from "react";
import type { BingoCard } from "../types";

const HEADERS = ["B", "I", "N", "G", "O"] as const;

type CardSize = "default" | "compact" | "mini" | "fit";

interface BingoCardGridProps {
  card: BingoCard;
  isMarked: (cell: number | "FREE") => boolean;
  size?: CardSize;
  /** @deprecated use size="compact" */
  compact?: boolean;
  label?: string;
  manualMode?: boolean;
  calledNumbers?: number[];
  onMarkCell?: (cell: number) => void;
  /** Cell keys `"row-col"` in the winning pattern — styled distinctly and stay highlighted. */
  winPatternKeys?: Set<string>;
}

const sizeStyles: Record<
  CardSize,
  {
    wrap: string;
    label: string;
    header: string;
    headerGap: string;
    cellGrid: string;
    cell: string;
    free: string;
  }
> = {
  default: {
    wrap: "rounded-2xl p-3",
    label: "mb-2 text-[10px]",
    header: "text-xs",
    headerGap: "gap-1.5",
    cellGrid: "gap-1.5",
    cell: "aspect-square rounded-lg text-sm",
    free: "text-sm",
  },
  compact: {
    wrap: "rounded-xl p-2",
    label: "mb-1 text-[9px]",
    header: "text-[10px]",
    headerGap: "gap-0.5",
    cellGrid: "gap-0.5",
    cell: "aspect-square rounded-md text-[10px]",
    free: "text-[10px]",
  },
  mini: {
    wrap: "rounded-lg p-1.5",
    label: "mb-0.5 text-[8px]",
    header: "text-[8px]",
    headerGap: "gap-px",
    cellGrid: "gap-px",
    cell: "h-[1.35rem] rounded text-[8px] sm:h-[1.5rem] sm:text-[9px]",
    free: "text-[8px]",
  },
  fit: {
    wrap: "rounded-xl p-2 h-full min-h-0 flex flex-col",
    label: "mb-1 shrink-0 truncate text-[10px] sm:text-xs",
    header: "text-[clamp(10px,3vw,14px)]",
    headerGap: "gap-0.5",
    cellGrid: "grid-rows-5 flex-1 min-h-0 gap-0.5",
    cell: "flex h-full w-full min-h-0 min-w-0 items-center justify-center rounded font-black text-[clamp(10px,3.8vw,16px)]",
    free: "text-[clamp(10px,3.8vw,16px)]",
  },
};

export const BingoCardGrid = memo(function BingoCardGrid({
  card,
  isMarked,
  size,
  compact,
  label,
  manualMode,
  calledNumbers = [],
  onMarkCell,
  winPatternKeys,
}: BingoCardGridProps) {
  const resolvedSize: CardSize = size ?? (compact ? "compact" : "default");
  const s = sizeStyles[resolvedSize];
  const calledSet = new Set(calledNumbers);

  return (
    <div className={`border border-border bg-surface-elevated/98 ${s.wrap}`}>
      {label && (
        <p className={`truncate font-bold uppercase tracking-wider text-accent/90 ${s.label}`}>
          {label}
        </p>
      )}
      <div className={`mb-0.5 grid shrink-0 grid-cols-5 ${s.headerGap} text-center`}>
        {HEADERS.map((h) => (
          <div key={h} className={`font-black tracking-wider text-primary ${s.header}`}>
            {h}
          </div>
        ))}
      </div>
      <div className={`grid grid-cols-5 ${s.cellGrid}`}>
        {card.flatMap((row, ri) =>
          row.map((cell, ci) => {
            const marked = isMarked(cell);
            const inWinPattern = winPatternKeys?.has(`${ri}-${ci}`) ?? false;
            const isFree = cell === "FREE";
            const isNumber = typeof cell === "number";
            const canTap = manualMode && isNumber && calledSet.has(cell) && onMarkCell;

            const cellClass = `flex items-center justify-center font-bold transition-none ${s.cell} ${
              inWinPattern && !isFree
                ? "bg-gradient-to-br from-amber-400 to-yellow-500 text-slate-900 ring-1 ring-amber-200/80"
                : isFree
                  ? "bg-gradient-to-br from-violet-500 to-indigo-600 text-white dark:from-violet-600 dark:to-indigo-700"
                  : marked || inWinPattern
                    ? "bg-gradient-to-br from-emerald-400 to-green-600 text-white dark:text-slate-900"
                    : canTap
                      ? "bingo-cell cursor-pointer border-accent/30 hover:border-accent/50 hover:bg-accent/10 active:scale-95"
                      : "bingo-cell"
            }`;

            if (canTap) {
              return (
                <button
                  key={`${ri}-${ci}`}
                  type="button"
                  onClick={() => onMarkCell(cell)}
                  className={cellClass}
                  aria-label={`Mark ${cell}`}
                  aria-pressed={marked || inWinPattern}
                >
                  {cell}
                </button>
              );
            }

            return (
              <div key={`${ri}-${ci}`} className={cellClass}>
                {isFree ? <span className={s.free}>★</span> : cell}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
});

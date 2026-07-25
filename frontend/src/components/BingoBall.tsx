import { memo, useMemo } from "react";
import { cn, getBingoLetter } from "../lib/utils";

const LETTER_COLORS: Record<string, string> = {
  B: "from-sky-400 to-blue-700",
  I: "from-rose-400 to-red-700",
  N: "from-emerald-400 to-green-700",
  G: "from-amber-300 to-orange-600",
  O: "from-violet-400 to-purple-700",
};

interface BingoBallProps {
  number: number | null;
  size?: "sm" | "md" | "hero";
  showBadge?: boolean;
}

export function BingoBall({ number, size = "hero", showBadge = true }: BingoBallProps) {
  const letter = number !== null ? getBingoLetter(number) : null;
  const ringGradient = letter ? LETTER_COLORS[letter] : "from-slate-400 to-slate-600";

  const shell =
    size === "hero"
      ? "h-[88px] w-[88px]"
      : size === "md"
        ? "h-16 w-16"
        : "h-12 w-12";

  const numText =
    size === "hero" ? "text-3xl" : size === "md" ? "text-xl" : "text-base";

  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className={`relative ${shell}`}>
        {/* Outer glow */}
        <div
          className={`absolute -inset-1 rounded-full bg-gradient-to-br ${ringGradient} opacity-60 blur-sm`}
        />
        {/* Colored ring */}
        <div
          className={`absolute inset-0 rounded-full bg-gradient-to-br ${ringGradient} p-[3px] shadow-lg`}
        >
          {/* Sphere body */}
          <div className="relative h-full w-full overflow-hidden rounded-full bg-gradient-to-br from-white via-slate-100 to-slate-300 shadow-[inset_0_-6px_12px_rgba(0,0,0,0.12)]">
            {/* Specular highlight */}
            <div className="absolute left-[18%] top-[12%] h-[35%] w-[40%] rounded-full bg-white/70 blur-[1px]" />
            <div className="absolute bottom-[15%] right-[15%] h-[20%] w-[25%] rounded-full bg-black/5" />

            {number !== null ? (
              <span
                className={`absolute inset-0 flex items-center justify-center font-black tracking-tight text-slate-900 ${numText}`}
              >
                {number}
              </span>
            ) : (
              <span className="absolute inset-0 flex items-center justify-center text-xl text-muted">
                ···
              </span>
            )}
          </div>
        </div>
      </div>

      {showBadge && letter && (
        <span
          className={`rounded-full bg-gradient-to-r ${ringGradient} px-3 py-0.5 text-[11px] font-black tracking-widest text-white shadow-md`}
        >
          {letter}-{number}
        </span>
      )}
    </div>
  );
}

/** Compact horizontal current-call — ticket-style, not a hero ball */
export function CurrentCallStrip({
  number,
  label,
}: {
  number: number | null;
  label: string;
}) {
  const letter = number !== null ? getBingoLetter(number) : null;
  const accent = letter ? LETTER_COLORS[letter] : "from-slate-600 to-slate-800";
  const live = number !== null;

  return (
    <div
      className={`mb-3 flex items-center gap-0 overflow-hidden rounded-2xl border transition-colors ${
        live
          ? "app-panel border-primary/20 dark:shadow-glow-sm"
          : "app-inset"
      }`}
    >
      <div className="flex shrink-0 items-center gap-1.5 border-r border-border-faint px-3 py-2.5">
        <span
          className={`h-2 w-2 rounded-full ${live ? "animate-pulse bg-primary" : "bg-subtle"}`}
        />
        <span className="text-[10px] font-bold uppercase tracking-wider text-muted">{label}</span>
      </div>

      {live && letter ? (
        <>
          <div
            className={`flex w-10 shrink-0 items-center justify-center self-stretch bg-gradient-to-b ${accent} text-base font-black text-white`}
          >
            {letter}
          </div>
          <div className="flex min-w-0 flex-1 items-baseline gap-2 px-3 py-2">
            <span className="text-3xl font-black tabular-nums leading-none text-heading">{number}</span>
            <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-bold text-accent">
              LIVE
            </span>
          </div>
        </>
      ) : (
        <div className="flex flex-1 items-center px-3 py-2.5">
          <span className="text-sm font-medium text-muted">—</span>
        </div>
      )}
    </div>
  );
}

interface CalledStripProps {
  numbers: number[];
  latest: number | null;
}

const BOARD_LETTERS = ["B", "I", "N", "G", "O"] as const;
const BOARD_RANGES: [number, number][] = [
  [1, 15],
  [16, 30],
  [31, 45],
  [46, 60],
  [61, 75],
];

const BOARD_CALLED: Record<string, string> = {
  B: "bg-sky-500/35 text-sky-100 ring-sky-400/50 dark:shadow-[0_0_10px_rgba(56,189,248,0.35)]",
  I: "bg-rose-500/35 text-rose-100 ring-rose-400/50 dark:shadow-[0_0_10px_rgba(251,113,133,0.35)]",
  N: "bg-emerald-500/35 text-emerald-100 ring-emerald-400/50 dark:shadow-[0_0_10px_rgba(52,211,153,0.35)]",
  G: "bg-amber-500/35 text-amber-100 ring-amber-400/50 dark:shadow-[0_0_10px_rgba(251,191,36,0.4)]",
  O: "bg-violet-500/35 text-violet-100 ring-violet-400/50 dark:shadow-[0_0_10px_rgba(167,139,250,0.35)]",
};

export function CalledNumberStrip({ numbers, latest }: CalledStripProps) {
  const recent = numbers.slice(-12).reverse();

  if (recent.length === 0) {
    return <span className="text-xs text-muted">Waiting for calls...</span>;
  }

  return (
    <div className="flex gap-1.5 overflow-x-auto pb-0.5 scrollbar-hide">
      {recent.map((n) => {
        const isLatest = n === latest;
        const letter = getBingoLetter(n);
        return (
          <div
            key={`${n}-${isLatest}`}
            className={`flex shrink-0 flex-col items-center rounded-xl px-2.5 py-1.5 min-w-[40px] ${
              isLatest
                ? "bg-accent/20 ring-1 ring-accent/50 dark:shadow-glow-accent-sm"
                : "app-card-muted"
            }`}
          >
            <span className="text-[8px] font-bold text-accent">{letter}</span>
            <span className={`text-sm font-bold ${isLatest ? "text-accent" : "text-heading"}`}>
              {n}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export const CalledNumberBoard = memo(function CalledNumberBoard({
  numbers,
  latest,
  compact = false,
  cardsMode = false,
  fillHeight = false,
  spectatorMode = false,
}: CalledStripProps & {
  compact?: boolean;
  cardsMode?: boolean;
  fillHeight?: boolean;
  spectatorMode?: boolean;
}) {
  const calledSet = useMemo(() => new Set(numbers), [numbers]);

  return (
    <div className={cn("grid grid-cols-5 gap-px", fillHeight && "h-full min-h-0")}>
      {BOARD_LETTERS.map((letter, col) => {
        const [min, max] = BOARD_RANGES[col];
        const cells = Array.from({ length: max - min + 1 }, (_, i) => min + i);
        return (
          <div key={letter} className={cn("flex flex-col gap-px", fillHeight && "h-full min-h-0")}>
            <div
              className={cn(
                "shrink-0 py-px text-center font-black tracking-wider text-gold",
                cardsMode
                  ? fillHeight
                    ? spectatorMode
                      ? "text-lg leading-none sm:text-xl"
                      : "text-base leading-none"
                    : spectatorMode
                      ? "text-sm leading-none sm:text-base"
                    : "text-sm leading-none"
                  : compact
                    ? "text-[7px]"
                    : "text-[8px] sm:text-[9px]"
              )}
            >
              {letter}
            </div>
            {cells.map((n) => {
              const called = calledSet.has(n);
              const isLatest = n === latest;
              return (
                <div
                  key={n}
                  className={cn(
                    "flex items-center justify-center font-black tabular-nums leading-none",
                    fillHeight
                      ? spectatorMode
                        ? "min-h-0 flex-1 rounded-sm text-sm sm:text-base"
                        : "min-h-0 flex-1 rounded-sm text-xs sm:text-sm"
                      : cardsMode
                        ? spectatorMode
                          ? "h-8 min-h-8 rounded-sm text-sm sm:h-9 sm:text-base"
                          : "h-3 min-h-3 rounded-sm text-[10px] sm:text-[11px]"
                        : compact
                          ? "h-[0.95rem] rounded text-[7px]"
                          : "h-[1.15rem] rounded text-[8px] sm:h-[1.25rem] sm:text-[9px]",
                    called
                      ? `${BOARD_CALLED[letter]} ring-1 ${isLatest ? "!ring-2 !ring-accent animate-cell-called shadow-[0_0_12px_rgba(251,191,36,0.55)]" : ""}`
                      : "bingo-cell"
                  )}
                >
                  {n}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
});

interface CalledNumbersPanelProps extends CalledStripProps {
  expanded: boolean;
  onToggle: () => void;
  progress: string;
  title: string;
  showLabel: string;
  hideLabel: string;
  waitingLabel: string;
}

export function CalledNumbersPanel({
  numbers,
  latest,
  expanded,
  onToggle,
  progress,
  title,
  showLabel,
  hideLabel,
  waitingLabel,
}: CalledNumbersPanelProps) {
  return (
    <div className="app-panel mb-3 overflow-hidden p-3 dark:border-white/10">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[10px] font-black uppercase tracking-wider text-muted">
          {title}
        </span>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 shadow-[0_0_12px_rgba(34,211,238,0.15)]">
            <span className="h-1.5 w-1.5 rounded-full bg-primary shadow-[0_0_6px_rgba(34,211,238,0.8)]" />
            <span className="text-[10px] font-black tabular-nums text-primary">{progress}</span>
          </div>
          <button
            type="button"
            onClick={onToggle}
            className={`rounded-full px-2.5 py-0.5 text-[9px] font-black uppercase tracking-wide transition ${
              expanded
                ? "neo-pill-live"
                : "neo-pill text-muted hover:text-heading"
            }`}
          >
            {expanded ? hideLabel : showLabel}
          </button>
        </div>
      </div>

      {expanded ? (
        numbers.length === 0 ? (
          <span className="text-xs text-muted">{waitingLabel}</span>
        ) : (
          <CalledNumberBoard numbers={numbers} latest={latest} />
        )
      ) : numbers.length === 0 ? (
        <span className="text-xs text-muted">{waitingLabel}</span>
      ) : (
        <CalledNumberStrip numbers={numbers} latest={latest} />
      )}
    </div>
  );
}

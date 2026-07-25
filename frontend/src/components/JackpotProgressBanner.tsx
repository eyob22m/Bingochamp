import { useLanguage } from "../i18n/LanguageContext";
import type { JackpotStatus } from "../lib/jackpotApi";
import { cn } from "../lib/utils";

interface JackpotProgressBannerProps {
  status: JackpotStatus | null;
  className?: string;
  variant?: "default" | "header";
}

export function JackpotProgressBanner({ status, className, variant = "default" }: JackpotProgressBannerProps) {
  const { t } = useLanguage();

  if (!status?.enabled) return null;

  const { poolEtb, cycleGame, gamesPerCycle } = status;
  const progress = gamesPerCycle > 0 ? Math.min(100, (cycleGame / gamesPerCycle) * 100) : 0;
  const label = t("jackpotBanner", { pool: poolEtb, current: cycleGame, total: gamesPerCycle });

  if (variant === "header") {
    return (
      <div
        className={cn(
          "min-w-0 overflow-hidden rounded-xl border border-amber-500/25 bg-gradient-to-r from-amber-500/12 via-primary/8 to-transparent px-2.5 py-1.5",
          className
        )}
      >
        <p className="truncate text-[10px] font-bold leading-tight text-heading sm:text-[11px]">{label}</p>
        <div className="mt-1 h-1 overflow-hidden rounded-full bg-surface-muted/50">
          <div
            className="h-full rounded-full bg-gradient-to-r from-amber-500 to-primary transition-all duration-500"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "mx-3 mt-2 shrink-0 rounded-2xl border border-amber-500/30 bg-gradient-to-r from-amber-500/15 via-primary/10 to-transparent px-4 py-3",
        className
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-bold text-heading">{label}</p>
        <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
          {t("jackpotCycleProgress", { current: cycleGame, total: gamesPerCycle })}
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-muted/60">
        <div
          className="h-full rounded-full bg-gradient-to-r from-amber-500 to-primary transition-all duration-500"
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  );
}

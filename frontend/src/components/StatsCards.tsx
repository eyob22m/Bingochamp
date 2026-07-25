import { useLanguage } from "../i18n/LanguageContext";
import { formatCountdown } from "../lib/utils";
import type { GamePhase } from "../types";

interface StatsCardsProps {
  balance: number;
  prizePool: number;
  roundNumber: number;
  /** Players (humans + bots) who have selected cards in the waiting room */
  selectedPlayerCount: number;
  isFull?: boolean;
  countdownSeconds: number;
  phase: GamePhase;
  inLobby?: boolean;
}

export function StatsCards({
  balance,
  prizePool,
  roundNumber,
  selectedPlayerCount,
  isFull = false,
  countdownSeconds,
  phase,
  inLobby = true,
}: StatsCardsProps) {
  const { t } = useLanguage();

  const labelClass = "text-[clamp(0.5rem,2vw,0.5625rem)] font-bold uppercase tracking-wide text-muted";
  const valueClass = "mt-0.5 text-[clamp(0.8125rem,3.2vw,0.875rem)] font-black tabular-nums leading-tight";

  return (
    <div className="grid grid-cols-5 gap-[clamp(0.125rem,1vw,0.25rem)] text-center">
      <div className="min-w-0">
        <p className={labelClass}>{t("wallet")}</p>
        <p className={`${valueClass} text-primary`}>
          {balance.toFixed(2)}
          <span className="ml-0.5 text-[10px] font-bold text-primary/70">{t("etb")}</span>
        </p>
      </div>

      <div className="min-w-0">
        <p className={labelClass}>{t("prizePool")}</p>
        <p className={`${valueClass} text-accent`}>
          {prizePool}
          <span className="ml-0.5 text-[10px] font-bold text-accent/70">{t("etb")}</span>
        </p>
      </div>

      <div className="min-w-0">
        <p className={labelClass}>{t("round")}</p>
        <p className={`${valueClass} text-heading`}>#{roundNumber}</p>
      </div>

      <div className="min-w-0">
        <p className={labelClass}>{t("players")}</p>
        <p className={`${valueClass} ${isFull ? "text-red-400" : "text-heading"}`}>
          {selectedPlayerCount}
        </p>
      </div>

      <div className="min-w-0">
        <p className={labelClass}>{inLobby ? t("startsIn") : t("status")}</p>
        <p className={`${valueClass} font-mono text-heading`}>
          {inLobby ? formatCountdown(countdownSeconds) : phase.slice(0, 4).toUpperCase()}
        </p>
      </div>
    </div>
  );
}

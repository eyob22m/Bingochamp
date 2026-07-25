import { AppHeader } from "../components/AppHeader";
import { useLanguage } from "../i18n/LanguageContext";
import type { JackpotStatus } from "../lib/jackpotApi";
import { cn } from "../lib/utils";

interface JackpotScreenProps {
  playerId: string | null;
  displayName: string;
  balance: number;
  status: JackpotStatus | null;
  loading?: boolean;
  onRefresh: () => void;
  onProfileClick?: () => void;
  profileActive?: boolean;
}

const MEDALS = ["🥇", "🥈", "🥉"] as const;

function formatDate(ms: number, lang: string): string {
  return new Intl.DateTimeFormat(lang === "am" ? "am-ET" : "en-ET", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(ms));
}

export function JackpotScreen({
  playerId,
  balance,
  status,
  loading,
  onRefresh,
  onProfileClick,
  profileActive,
}: JackpotScreenProps) {
  const { t, lang } = useLanguage();

  const poolEtb = status?.poolEtb ?? 0;
  const cycleGame = status?.cycleGame ?? 0;
  const gamesPerCycle = status?.gamesPerCycle ?? 10;
  const progress = gamesPerCycle > 0 ? Math.min(100, (cycleGame / gamesPerCycle) * 100) : 0;

  return (
    <div className="flex min-h-0 flex-col pb-28">
      <AppHeader onProfileClick={onProfileClick} profileActive={profileActive} />

      <div className="flex-1 overflow-y-auto px-4 pt-4">
        <div className="mb-4 rounded-3xl border border-primary/25 bg-gradient-to-br from-primary/15 via-secondary/10 to-transparent p-5">
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-primary">{t("jackpotTitle")}</p>
          <h1 className="mt-1 text-2xl font-black text-heading">{t("jackpotHeadline")}</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">{t("jackpotDesc")}</p>

          <div className="mt-4 rounded-2xl app-inset p-4">
            <p className="text-center text-lg font-black text-amber-500">
              {t("jackpotBanner", { pool: poolEtb, current: cycleGame, total: gamesPerCycle })}
            </p>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-muted/60">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-500 to-primary transition-all duration-500"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="mt-2 text-center text-[10px] text-subtle">
              {t("jackpotCycleProgress", { current: cycleGame, total: gamesPerCycle })}
            </p>
          </div>
        </div>

        {loading && !status ? (
          <p className="text-center text-sm text-muted">{t("connecting")}</p>
        ) : !status?.enabled ? (
          <p className="rounded-2xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted">
            {t("jackpotDisabled")}
          </p>
        ) : (
          <>
            {playerId && status.myRank != null && (
              <div className="mb-4 rounded-2xl border border-primary/30 bg-primary/10 px-4 py-3">
                <p className="text-sm font-bold text-heading">{t("jackpotMyStanding")}</p>
                <p className="mt-1 text-xs text-muted">
                  {t("jackpotMyStandingDetail", {
                    rank: status.myRank,
                    points: status.myPoints ?? 0,
                    games: status.myGamesPlayed ?? 0,
                  })}
                </p>
              </div>
            )}

            <div className="mb-4 rounded-2xl app-card p-4">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-bold uppercase tracking-wider text-subtle">{t("jackpotLeaderboard")}</p>
                <button type="button" onClick={onRefresh} className="text-[10px] font-semibold text-primary">
                  {t("jackpotRefresh")}
                </button>
              </div>
              <p className="mt-1 text-xs text-muted">{t("jackpotLeaderboardHint")}</p>

              {status.topPlayers.length === 0 ? (
                <p className="mt-4 text-center text-sm text-muted">{t("jackpotNoStandings")}</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {status.topPlayers.map((p) => (
                    <li
                      key={p.playerId}
                      className={cn(
                        "flex items-center justify-between rounded-xl app-inset px-3 py-2.5",
                        playerId === p.playerId && "ring-1 ring-primary/40"
                      )}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-heading">
                          {MEDALS[p.rank - 1] ?? `#${p.rank}`} {p.playerName}
                        </p>
                        <p className="text-[10px] text-subtle">
                          {p.totalPoints} {t("tournamentPoints")} · {p.gamesPlayed} {t("trendsGames")}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-black tabular-nums text-amber-500">
                          {p.projectedPrizeEtb} {t("etb")}
                        </p>
                        <p className="text-[9px] text-subtle">{t("jackpotProjected")}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="mb-4 rounded-2xl app-card p-4">
              <p className="text-[10px] font-bold uppercase tracking-wider text-subtle">{t("jackpotPayoutRules")}</p>
              <ul className="mt-2 space-y-1 text-xs leading-relaxed text-muted">
                <li>{t("jackpotRuleFirst")}</li>
                <li>{t("jackpotRuleSecond")}</li>
                <li>{t("jackpotRuleThird")}</li>
              </ul>
              <p className="mt-3 text-[10px] leading-relaxed text-muted">{t("jackpotHowItWorks")}</p>
            </div>

            {status.recentPayouts.length > 0 && (
              <div className="mb-4 rounded-2xl app-card p-4">
                <p className="text-[10px] font-bold uppercase tracking-wider text-subtle">{t("jackpotRecentPayouts")}</p>
                <ul className="mt-3 space-y-3">
                  {status.recentPayouts.map((payout) => (
                    <li key={payout.id} className="rounded-xl app-inset px-3 py-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-heading">
                          {t("jackpotCycle", { n: payout.cycleNumber })}
                        </span>
                        <span className="text-subtle">{formatDate(payout.paidAt, lang)}</span>
                      </div>
                      <p className="mt-1 text-[10px] text-muted">
                        {t("jackpotPoolPaid", { pool: payout.poolEtb })}
                      </p>
                      {payout.winners.length > 0 && (
                        <ul className="mt-2 space-y-1">
                          {payout.winners.map((w) => (
                            <li key={w.playerId} className="text-[10px] text-muted">
                              {MEDALS[w.rank - 1]} {w.playerName} — {w.prizeEtb} {t("etb")}
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mb-4 flex items-center justify-between rounded-xl app-inset px-3 py-2.5 text-sm">
              <span className="text-muted">{t("balance")}</span>
              <span className="font-black tabular-nums text-heading">
                {balance} {t("etb")}
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

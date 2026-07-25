import { useMemo } from "react";

import { AppHeader } from "../components/AppHeader";
import { ProfileAvatar } from "../components/ProfileAvatar";
import { useLanguage } from "../i18n/LanguageContext";
import type { LeaderboardPeriod, LeaderboardRewardPreview, LeaderboardSummary, TopPlayer } from "../lib/leaderboardApi";
import { rewardForPlayer } from "../lib/leaderboardApi";
import type { WinnerRecord } from "../types";

interface TrendsScreenProps {
  winners: WinnerRecord[];
  topPlayers: TopPlayer[];
  summary: LeaderboardSummary;
  connected: boolean;
  playerId: string | null;
  period: LeaderboardPeriod;
  onPeriodChange: (period: LeaderboardPeriod) => void;
  loading?: boolean;
  refreshing?: boolean;
  error?: string | null;
  lastUpdated?: number | null;
  onRefresh?: () => void;
  onGoPlay?: () => void;
  onProfileClick?: () => void;
  profileActive?: boolean;
  activeRewards?: LeaderboardRewardPreview | null;
  rewardPreviews?: { daily: LeaderboardRewardPreview; weekly: LeaderboardRewardPreview } | null;
}

const PERIODS: LeaderboardPeriod[] = ["last10", "today", "week"];

function initials(name: string) {
  return name
    .replace("@", "")
    .split(/[\s_-]+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function timeAgo(
  ts: number,
  lang: string,
  t: (k: import("../i18n/translations").TranslationKey, vars?: Record<string, string | number>) => string
) {
  const seconds = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (seconds < 60) return t("trendsJustNow");
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return t("trendsMinutesAgo", { n: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("trendsHoursAgo", { n: hours });
  return new Intl.DateTimeFormat(lang === "am" ? "am-ET" : "en-ET", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ts));
}

function RefreshIcon({ spinning }: { spinning?: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
      className={spinning ? "animate-spin" : ""}
    >
      <path
        d="M20 12a8 8 0 11-2.34-5.66M20 4v6h-6"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function TrophyIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M8 4h8v3a4 4 0 01-8 0V4zM6 4H4a2 2 0 000 4h2M18 4h2a2 2 0 010 4h-2"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path d="M12 11v3M9 20h6M10 14h4v3H10v-3z" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}

function hasRewardPromo(preview: LeaderboardRewardPreview | null | undefined) {
  return Boolean(preview?.enabled && preview.winners.length > 0);
}

function PodiumCard({
  player,
  rank,
  isSelf,
  t,
  rewardEtb,
}: {
  player: TopPlayer;
  rank: 1 | 2 | 3;
  isSelf: boolean;
  t: (k: import("../i18n/translations").TranslationKey, vars?: Record<string, string | number>) => string;
  rewardEtb?: number | null;
}) {
  const styles = {
    1: {
      order: "order-2",
      height: "h-[7.5rem]",
      ring: "ring-amber-400/50",
      bg: "from-amber-400/25 via-amber-500/10 to-surface-elevated",
      medal: "🥇",
      text: "text-amber-500",
    },
    2: {
      order: "order-1",
      height: "h-[6.25rem]",
      ring: "ring-slate-400/40",
      bg: "from-slate-400/20 via-surface-muted to-surface-elevated",
      medal: "🥈",
      text: "text-slate-400",
    },
    3: {
      order: "order-3",
      height: "h-[5.5rem]",
      ring: "ring-amber-700/40",
      bg: "from-amber-700/20 via-surface-muted to-surface-elevated",
      medal: "🥉",
      text: "text-amber-700 dark:text-amber-600",
    },
  }[rank];

  return (
    <div className={`flex flex-1 flex-col items-center ${styles.order}`}>
      <div className="mb-2 text-lg">{styles.medal}</div>
      <div
        className={`flex w-full flex-col items-center justify-end rounded-2xl border border-border/60 bg-gradient-to-b px-2 pb-3 pt-4 ring-1 ${styles.ring} ${styles.bg} ${styles.height}`}
      >
        <ProfileAvatar name={player.winnerName} size="sm" />
        <p className="mt-2 max-w-full truncate text-center text-[11px] font-bold text-heading">
          {player.winnerName.replace(/^@/, "")}
          {isSelf && <span className="text-primary"> *</span>}
        </p>
        <p className={`text-sm font-black tabular-nums ${styles.text}`}>
          {player.totalPoints ?? 0}{" "}
          <span className="text-[10px] font-bold opacity-70">{t("tournamentPoints")}</span>
        </p>
        {rewardEtb != null && rewardEtb > 0 && (
          <p className="mt-0.5 text-[9px] font-bold text-emerald-500">
            +{rewardEtb} {t("trendsReward")}
          </p>
        )}
        <p className="text-[9px] text-subtle">
          {player.gamesPlayed != null
            ? `${player.gamesPlayed} ${t("trendsGames")} · ${player.wins} ${t("trendsWins")}`
            : `${player.wins} ${t("trendsWins")}`}
        </p>
      </div>
    </div>
  );
}

export function TrendsScreen({
  winners,
  topPlayers,
  summary,
  connected,
  playerId,
  period,
  onPeriodChange,
  loading,
  refreshing,
  error,
  lastUpdated,
  onRefresh,
  onGoPlay,
  onProfileClick,
  profileActive,
  activeRewards,
  rewardPreviews,
}: TrendsScreenProps) {
  const { t, lang } = useLanguage();

  const periodLabel = (p: LeaderboardPeriod) => {
    if (p === "today") return t("trendsFilterToday");
    if (p === "week") return t("trendsFilterWeek");
    return t("trendsFilterLast10");
  };

  const podium = topPlayers.slice(0, 3);
  const hasPodium = podium.length > 0;

  const displaySummary = useMemo(() => {
    if (summary.totalPoints > 0 || summary.uniqueWinners > 0) {
      return summary;
    }
    return {
      totalWins: winners.filter((w) => w.winnerId).length,
      totalPrizes: winners.reduce((sum, w) => sum + w.prizePool, 0),
      totalPoints: topPlayers.reduce((sum, p) => sum + p.totalPoints, 0),
      uniqueWinners: topPlayers.length,
      totalGames: topPlayers.reduce((sum, p) => sum + (p.gamesPlayed ?? 0), 0),
    };
  }, [summary, winners, topPlayers]);

  const showDailyPromo = hasRewardPromo(rewardPreviews?.daily);
  const showWeeklyPromo = hasRewardPromo(rewardPreviews?.weekly);

  return (
    <div className="flex min-h-0 flex-col pb-28">
      <AppHeader
        connected={connected}
        onProfileClick={onProfileClick}
        profileActive={profileActive}
      />

      <div className="px-4">
        <div className="relative mb-3 overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/15 via-surface-elevated to-cyan-500/10 p-2.5 shadow-md">
          <div className="absolute -right-6 -top-6 h-20 w-20 rounded-full bg-primary/15 blur-2xl" />
          <div className="absolute -bottom-4 left-0 h-16 w-16 rounded-full bg-cyan-400/10 blur-xl" />

          <div className="relative flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-primary/15 text-primary">
                  <TrophyIcon />
                </span>
                <h1 className="text-base font-black tracking-tight text-heading">{t("leaderboard")}</h1>
              </div>
              <p className="mt-0.5 text-[9px] leading-snug text-muted">{t("trendsSubtitle")}</p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              {onRefresh && (
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={refreshing}
                  className="flex items-center gap-1 rounded-full border border-border bg-surface-elevated px-2 py-0.5 text-[9px] font-bold text-muted transition hover:border-primary/30 hover:text-primary disabled:opacity-60"
                >
                  <RefreshIcon spinning={refreshing} />
                  {t("trendsRefresh")}
                </button>
              )}
            </div>
          </div>

          <div className="relative mt-2 grid grid-cols-3 gap-2">
            <div className="min-w-0 text-center">
              <p className="text-[8px] font-bold uppercase tracking-wider text-muted">{t("trendsRecentWins")}</p>
              <p className="mt-0.5 text-base font-black tabular-nums leading-none text-heading">
                {loading ? "—" : displaySummary.totalWins}
              </p>
            </div>
            <div className="min-w-0 text-center">
              <p className="text-[8px] font-bold uppercase tracking-wider text-primary/80">{t("tournamentPoints")}</p>
              <p className="mt-0.5 text-base font-black tabular-nums leading-none text-primary">
                {loading ? "—" : displaySummary.totalPoints ?? 0}
              </p>
            </div>
            <div className="min-w-0 text-center">
              <p className="text-[8px] font-bold uppercase tracking-wider text-muted">{t("trendsTopPlayers")}</p>
              <p className="mt-0.5 text-base font-black tabular-nums leading-none text-heading">
                {loading ? "—" : displaySummary.uniqueWinners}
              </p>
            </div>
          </div>

          {(showDailyPromo || showWeeklyPromo) && (
            <div className="relative mt-2 grid gap-1.5 sm:grid-cols-2">
              {showDailyPromo && (
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-2 py-1 backdrop-blur-sm">
                  <p className="text-[8px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                    {t("trendsDailyTournamentPrize")}
                  </p>
                </div>
              )}
              {showWeeklyPromo && (
                <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/10 px-2 py-1 backdrop-blur-sm">
                  <p className="text-[8px] font-bold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
                    {t("trendsWeeklyTournamentPrize")}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="mb-4 flex gap-2 overflow-x-auto scrollbar-hide">
          {PERIODS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => onPeriodChange(p)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-[11px] font-bold transition ${
                period === p
                  ? "bg-primary/15 text-primary ring-1 ring-primary/30"
                  : "border border-border bg-surface-elevated text-muted hover:text-heading"
              }`}
            >
              {periodLabel(p)}
            </button>
          ))}
        </div>

        {error && (
          <div className="mb-4 rounded-2xl border border-red-500/25 bg-red-500/10 px-3 py-2.5 text-center text-xs font-semibold text-red-500">
            {error}
          </div>
        )}

        {hasPodium && (
          <div className="mb-5">
            <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.2em] text-subtle">
              {t("trendsHallOfFame")}
            </p>
            <div className="flex items-end gap-2">
              {podium.map((player, index) => (
                <PodiumCard
                  key={player.winnerId}
                  player={player}
                  rank={(index + 1) as 1 | 2 | 3}
                  isSelf={Boolean(playerId && player.winnerId === playerId)}
                  rewardEtb={rewardForPlayer(activeRewards, player.winnerId)}
                  t={t}
                />
              ))}
            </div>
          </div>
        )}

        {hasPodium && activeRewards?.enabled && (period === "today" || period === "week") && (
          <div className="mb-5 space-y-2">
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-subtle">
              {t("trendsPrizeStandings")}
            </p>
            {(activeRewards.winners.length > 3 ? activeRewards.winners.slice(3) : []).map((row) => {
              const isSelf = Boolean(playerId && row.winnerId === playerId);
              return (
                <div
                  key={row.winnerId}
                  className="flex items-center gap-3 rounded-2xl border border-emerald-500/15 bg-emerald-500/[0.04] px-3 py-2.5"
                >
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-xs font-black text-subtle">
                    {row.rank}
                  </div>
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary/15 to-cyan-500/10 text-xs font-black text-primary">
                    {initials(row.winnerName)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-heading">
                      {row.winnerName.replace(/^@/, "")}
                      {isSelf && (
                        <span className="ml-1.5 text-[10px] font-bold text-primary">({t("trendsYou")})</span>
                      )}
                    </p>
                    <p className="text-[10px] text-subtle">
                      {row.wins} {t("trendsWins")} · {row.totalEarned} {t("etb")}
                    </p>
                  </div>
                  <p className="shrink-0 text-sm font-black tabular-nums text-emerald-600 dark:text-emerald-400">
                    +{row.rewardEtb} {t("etb")}
                  </p>
                </div>
              );
            })}
          </div>
        )}

        {topPlayers.length === 0 && !loading ? (
          <div className="relative overflow-hidden rounded-3xl border border-dashed border-primary/25 bg-gradient-to-b from-primary/5 to-transparent px-6 py-14 text-center">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(37,99,235,0.12),transparent_55%)]" />
            <p className="relative text-5xl">🏆</p>
            <p className="relative mt-4 text-base font-bold text-heading">{t("trendsEmpty")}</p>
            <p className="relative mt-1 text-xs text-muted">{t("trendsEmptyHint")}</p>
            {onGoPlay && (
              <button
                type="button"
                onClick={onGoPlay}
                className="relative mt-5 btn-primary px-6 py-3"
              >
                {t("trendsGoPlay")}
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-subtle">
                {t("trendsRankings")}
              </p>
              {lastUpdated && (
                <p className="text-[9px] text-subtle">
                  {t("trendsUpdated")} {timeAgo(lastUpdated, lang, t)}
                </p>
              )}
            </div>

            {topPlayers.map((player, index) => {
              const isSelf = Boolean(playerId && player.winnerId === playerId);
              const rank = index + 1;
              const rankStyle =
                rank === 1
                  ? "border-primary/25 bg-gradient-to-r from-primary/10 to-transparent"
                  : rank === 2
                    ? "border-cyan-500/15 bg-cyan-500/[0.04]"
                    : rank === 3
                      ? "border-accent/15 bg-accent/[0.04]"
                      : "border-border-faint app-inset";

              return (
                <div
                  key={player.winnerId}
                  className={`flex items-center gap-3 rounded-2xl border px-3 py-3 transition ${rankStyle}`}
                >
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-black ${
                      rank === 1
                        ? "bg-primary/20 text-primary"
                        : rank === 2
                          ? "bg-cyan-500/15 text-cyan-600 dark:text-cyan-400"
                          : rank === 3
                            ? "bg-accent/15 text-accent"
                            : "bg-surface-muted text-subtle"
                    }`}
                  >
                    {rank <= 3 ? ["🥇", "🥈", "🥉"][rank - 1] : rank}
                  </div>
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary/15 to-cyan-500/10 text-xs font-black text-primary">
                    {initials(player.winnerName)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-heading">
                      {player.winnerName.replace(/^@/, "")}
                      {isSelf && (
                        <span className="ml-1.5 text-[10px] font-bold text-primary">({t("trendsYou")})</span>
                      )}
                    </p>
                    <p className="text-[10px] text-subtle">
                      {player.gamesPlayed != null
                        ? `${player.gamesPlayed} ${t("trendsGames")} · ${player.wins} ${t("trendsWins")}`
                        : `${player.wins} ${t("trendsWins")}`}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-black tabular-nums text-primary">
                      {player.totalPoints ?? 0} {t("tournamentPoints")}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}

      </div>
    </div>
  );
}

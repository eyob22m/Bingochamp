import { useMemo, useState } from "react";

import { useLanguage } from "../i18n/LanguageContext";
import { cn } from "../lib/utils";
import {
  DEFAULT_TOURNAMENT_PLAYERS,
  type TournamentMetric,
  type TournamentPlayerInput,
  sortAndRankPlayers,
} from "../lib/tournamentScoring";
import type { LeaderboardRewardPreview } from "../lib/leaderboardApi";
import { ProfileAvatar } from "./ProfileAvatar";

const METRICS: TournamentMetric[] = [
  "cardsPlayed",
  "singleLineWins",
  "fourCornerWins",
  "doubleLineWins",
];

const RANK_STYLES: Record<1 | 2 | 3, string> = {
  1: "border-amber-400/40 bg-gradient-to-r from-amber-400/15 to-transparent ring-1 ring-amber-400/30",
  2: "border-slate-400/30 bg-gradient-to-r from-slate-400/10 to-transparent ring-1 ring-slate-400/20",
  3: "border-amber-700/30 bg-gradient-to-r from-amber-700/10 to-transparent ring-1 ring-amber-700/20",
};

const RANK_BADGE: Record<1 | 2 | 3, string> = {
  1: "bg-amber-400/20 text-amber-500",
  2: "bg-slate-400/15 text-slate-400",
  3: "bg-amber-700/15 text-amber-700 dark:text-amber-600",
};

function IncrementButton({
  label,
  disabled,
  onClick,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-7 min-w-[1.75rem] items-center justify-center rounded-lg border border-border bg-surface-elevated px-1.5 text-xs font-bold text-heading transition hover:border-primary/40 hover:bg-primary/10 disabled:opacity-40"
    >
      +
    </button>
  );
}

export function TournamentLeaderboard({
  dailyRewardPreview,
}: {
  dailyRewardPreview?: LeaderboardRewardPreview | null;
}) {
  const { t } = useLanguage();
  const [players, setPlayers] = useState<TournamentPlayerInput[]>(DEFAULT_TOURNAMENT_PLAYERS);
  const [search, setSearch] = useState("");

  const leaderboard = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = query
      ? players.filter((player) => player.username.toLowerCase().includes(query))
      : players;
    return sortAndRankPlayers(filtered);
  }, [players, search]);

  const bumpMetric = (id: string, metric: TournamentMetric) => {
    setPlayers((current) =>
      current.map((player) =>
        player.id === id ? { ...player, [metric]: player[metric] + 1 } : player
      )
    );
  };

  const metricLabel = (metric: TournamentMetric) => {
    if (metric === "cardsPlayed") return t("tournamentCards");
    if (metric === "singleLineWins") return t("tournamentSingle");
    if (metric === "fourCornerWins") return t("tournamentCorners");
    return t("tournamentDouble");
  };

  return (
    <section className="mt-6 rounded-3xl border border-border/60 bg-surface-elevated/80 p-4 backdrop-blur-sm">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-subtle">
            {t("tournamentTitle")}
          </p>
          <p className="mt-1 text-xs text-muted">{t("tournamentSubtitle")}</p>
          {dailyRewardPreview?.enabled && dailyRewardPreview.winners.length > 0 && (
            <p className="mt-2 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
              {t("tournamentRewardHint")} —{" "}
              {dailyRewardPreview.winners
                .slice(0, 5)
                .map((w) => `#${w.rank} ${w.rewardEtb}${t("etb")}`)
                .join(" · ")}
            </p>
          )}
        </div>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("tournamentSearch")}
          className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-heading placeholder:text-subtle focus:border-primary/50 focus:outline-none sm:max-w-xs"
        />
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-border/60 text-[10px] font-bold uppercase tracking-wider text-subtle">
              <th className="px-2 py-2">{t("tournamentRank")}</th>
              <th className="px-2 py-2">{t("tournamentPlayer")}</th>
              <th className="px-2 py-2 text-center">{t("tournamentCards")}</th>
              <th className="px-2 py-2 text-center">{t("tournamentSingle")}</th>
              <th className="px-2 py-2 text-center">{t("tournamentCorners")}</th>
              <th className="px-2 py-2 text-center">{t("tournamentDouble")}</th>
              <th className="px-2 py-2 text-right">{t("tournamentPoints")}</th>
            </tr>
          </thead>
          <tbody>
            {leaderboard.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-2 py-8 text-center text-sm text-muted">
                  {t("tournamentNoResults")}
                </td>
              </tr>
            ) : (
              leaderboard.map((player) => {
                const isPrizeRank = player.rank <= 3;
                const rankStyle = isPrizeRank ? RANK_STYLES[player.rank as 1 | 2 | 3] : "border-border-faint app-inset";

                return (
                  <tr
                    key={player.id}
                    className={cn("border-b border-border/40 transition", rankStyle)}
                  >
                    <td className="px-2 py-3">
                      <span
                        className={cn(
                          "inline-flex h-8 w-8 items-center justify-center rounded-lg text-xs font-black",
                          isPrizeRank
                            ? RANK_BADGE[player.rank as 1 | 2 | 3]
                            : "bg-surface-muted text-subtle"
                        )}
                      >
                        {isPrizeRank ? ["🥇", "🥈", "🥉"][player.rank - 1] : player.rank}
                      </span>
                    </td>
                    <td className="px-2 py-3">
                      <div className="flex items-center gap-2">
                        <ProfileAvatar name={player.username} size="sm" />
                        <span className="font-semibold text-heading">{player.username}</span>
                      </div>
                    </td>
                    {METRICS.map((metric) => (
                      <td key={metric} className="px-2 py-3">
                        <div className="flex items-center justify-center gap-1.5">
                          <span className="min-w-[1.25rem] text-center font-bold tabular-nums text-heading">
                            {player[metric]}
                          </span>
                          <IncrementButton
                            label={`${t("tournamentIncrement")} ${metricLabel(metric)}`}
                            onClick={() => bumpMetric(player.id, metric)}
                          />
                        </div>
                      </td>
                    ))}
                    <td className="px-2 py-3 text-right">
                      <span className="text-base font-black tabular-nums text-primary">
                        {player.totalPoints}
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <p className="mt-3 text-[10px] leading-relaxed text-subtle">{t("tournamentScoringHint")}</p>
    </section>
  );
}

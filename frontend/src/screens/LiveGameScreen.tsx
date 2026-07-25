import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalledNumberBoard } from "../components/BingoBall";
import { BingoCardGrid } from "../components/BingoCardGrid";
import { CardBoardGrid } from "../components/CardBoardGrid";
import { CallDice } from "../components/CallDice";
import { AppHeader } from "../components/AppHeader";
import { StatusBanner } from "../components/StatusBanner";
import { useWinPatterns } from "../hooks/useWinPatterns";
import { getWinPatternCellKeys, hasAnyWinningCard } from "../lib/winPatterns";
import { cn } from "../lib/utils";
import {
  getLiveGameCardsGridClass,
  getLiveGameCardsPanelClass,
} from "../lib/cardBoardLayout";
import type { VoicePlaybackState } from "../lib/voiceCallouts";
import { useLanguage } from "../i18n/LanguageContext";
import type { JackpotStatus } from "../lib/jackpotApi";
import type { BingoCard, EndedResult, EndedWinner, GamePhase } from "../types";

function winnerDisplayName(
  w: EndedWinner,
  playerId: string | undefined | null,
  selfDisplayName: string
) {
  return w.winnerId === playerId ? selfDisplayName : w.winnerName.replace(/^@/, "");
}

function winnerCardNumbers(w: EndedWinner, luckyNumbers: number[]): number[] {
  if (w.winningCardNumbers.length > 0) return w.winningCardNumbers;
  return w.winningCardIndices
    .map((i) => luckyNumbers[i])
    .filter((n): n is number => n !== undefined);
}

function winnerCards(
  w: EndedWinner,
  playerId: string | undefined | null,
  selfCards: BingoCard[]
): BingoCard[] {
  if (w.winnerCards.length > 0) return w.winnerCards;
  if (playerId && w.winnerId === playerId && selfCards.length > 0) return selfCards;
  return [];
}

function collectCalledCellsOnCards(cards: BingoCard[], calledNumbers: number[]): Set<number> {
  const called = new Set(calledNumbers);
  const marks = new Set<number>();
  for (const card of cards) {
    for (const row of card) {
      for (const cell of row) {
        if (cell !== "FREE" && called.has(cell)) {
          marks.add(cell);
        }
      }
    }
  }
  return marks;
}

interface LiveGameScreenProps {
  roundNumber: number;
  balance: number;
  lastCalled: number | null;
  calledNumbers: number[];
  cards: BingoCard[];
  luckyNumbers: number[];
  isMarked: (cell: number | "FREE") => boolean;
  prizePool: number;
  stake: number;
  connected: boolean;
  claimPending: boolean;
  queued: boolean;
  skippedRound: boolean;
  eliminated: boolean;
  claimEffect: "idle" | "win" | "false";
  phase: GamePhase;
  endedResult: EndedResult | null;
  statusMessage: string;
  voiceStatus?: VoicePlaybackState;
  autoMode: boolean;
  countdownSeconds: number;
  onAutoModeChange: (auto: boolean) => void;
  onClaim: () => void;
  playerId: string | null;
  selfDisplayName: string;
  jackpotStatus?: JackpotStatus | null;
  onProfileClick?: () => void;
  profileActive?: boolean;
}

const FAB_SIZE = 76;
const FAB_MARGIN = 16;
const FAB_NAV_CLEARANCE = 88;
const FAB_DRAG_THRESHOLD = 6;

function defaultFabPosition() {
  if (typeof window === "undefined") return { left: 0, top: 0 };
  return clampFabPosition(
    window.innerWidth - FAB_MARGIN - FAB_SIZE,
    window.innerHeight - FAB_NAV_CLEARANCE - FAB_SIZE
  );
}

function clampFabPosition(left: number, top: number) {
  if (typeof window === "undefined") return { left, top };
  return {
    left: Math.max(
      FAB_MARGIN,
      Math.min(left, window.innerWidth - FAB_SIZE - FAB_MARGIN)
    ),
    top: Math.max(
      FAB_MARGIN,
      Math.min(top, window.innerHeight - FAB_SIZE - FAB_NAV_CLEARANCE)
    ),
  };
}

export function LiveGameScreen({
  roundNumber,
  balance,
  lastCalled,
  calledNumbers,
  cards,
  luckyNumbers,
  isMarked,
  prizePool,
  stake,
  connected,
  claimPending,
  queued,
  skippedRound: _skippedRound,
  eliminated,
  claimEffect,
  phase,
  endedResult,
  statusMessage,
  voiceStatus = { state: "idle", number: null },
  autoMode,
  countdownSeconds,
  onAutoModeChange,
  onClaim,
  playerId,
  selfDisplayName,
  jackpotStatus,
  onProfileClick,
  profileActive,
}: LiveGameScreenProps) {
  const { t } = useLanguage();
  const winPatterns = useWinPatterns();
  const [manualMarks, setManualMarks] = useState<Set<number>>(new Set());
  const [showCalledBoard, setShowCalledBoard] = useState(queued);
  const displayCalledBoard = showCalledBoard || queued;

  useEffect(() => {
    if (queued) setShowCalledBoard(true);
  }, [queued]);
  const [fabPos, setFabPos] = useState(defaultFabPosition);
  const [fabDragging, setFabDragging] = useState(false);
  const fabDragRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const fabDidDragRef = useRef(false);

  useEffect(() => {
    if (phase === "waiting") {
      setManualMarks(new Set());
    }
  }, [phase, roundNumber]);

  useEffect(() => {
    const onResize = () => setFabPos((p) => clampFabPosition(p.left, p.top));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const canClaim =
    phase === "live" && connected && cards.length > 0 && !claimPending && !queued && !eliminated;

  const hasWinningPattern = useMemo(
    () => hasAnyWinningCard(cards, calledNumbers, winPatterns),
    [cards, calledNumbers, winPatterns]
  );

  const canClaimManual = canClaim && !autoMode;
  const showBingoFab = !queued && (!autoMode || phase !== "live");

  const autoClaimAtLengthRef = useRef(0);
  const autoClaimWindowRef = useRef("");

  useEffect(() => {
    if (phase === "waiting") {
      autoClaimAtLengthRef.current = 0;
      autoClaimWindowRef.current = "";
    }
  }, [phase, roundNumber]);

  useEffect(() => {
    if (!autoMode || !canClaim || !hasWinningPattern || claimEffect === "win") return;

    const inClaimWindow = phase === "live" && countdownSeconds > 0;
    const callCount = calledNumbers.length;
    const windowKey = `${roundNumber}:${callCount}`;

    if (inClaimWindow) {
      if (autoClaimWindowRef.current === windowKey) return;
      autoClaimWindowRef.current = windowKey;
    } else {
      if (callCount <= autoClaimAtLengthRef.current) return;
      autoClaimAtLengthRef.current = callCount;
    }

    onClaim();
  }, [
    autoMode,
    canClaim,
    hasWinningPattern,
    claimEffect,
    calledNumbers.length,
    countdownSeconds,
    phase,
    roundNumber,
    onClaim,
  ]);

  const handleFabPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    fabDidDragRef.current = false;
    fabDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: fabPos.left,
      originY: fabPos.top,
    };
  };

  const handleFabPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = fabDragRef.current;
    if (!drag) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!fabDidDragRef.current) {
      if (Math.abs(dx) <= FAB_DRAG_THRESHOLD && Math.abs(dy) <= FAB_DRAG_THRESHOLD) {
        return;
      }
      fabDidDragRef.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      setFabDragging(true);
    }

    setFabPos(clampFabPosition(drag.originX + dx, drag.originY + dy));
  };

  const handleFabPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const wasDrag = fabDidDragRef.current;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    fabDragRef.current = null;
    setFabDragging(false);
    fabDidDragRef.current = false;

    if (!wasDrag && canClaimManual) {
      onClaim();
    }
  };

  const cellMarked = useCallback(
    (cell: number | "FREE") => {
      if (cell === "FREE") return true;
      if (autoMode) return isMarked(cell);
      return manualMarks.has(cell);
    },
    [autoMode, isMarked, manualMarks]
  );

  const calledSet = useMemo(() => new Set(calledNumbers), [calledNumbers]);

  // Winner overlay must ignore manual-mode gaps and stay tied to called numbers.
  const endedCellMarked = useCallback(
    (cell: number | "FREE") => cell === "FREE" || calledSet.has(cell),
    [calledSet]
  );

  const toggleManualMark = useCallback(
    (cell: number) => {
      if (autoMode || !calledSet.has(cell)) return;
      setManualMarks((prev) => {
        const next = new Set(prev);
        if (next.has(cell)) next.delete(cell);
        else next.add(cell);
        return next;
      });
    },
    [autoMode, calledSet]
  );

  const switchToAuto = useCallback(() => {
    if (autoMode) return;
    onAutoModeChange(true);
  }, [autoMode, onAutoModeChange]);

  const switchToManual = useCallback(() => {
    if (!autoMode) return;
    setManualMarks((prev) => {
      const next = new Set(prev);
      for (const n of collectCalledCellsOnCards(cards, calledNumbers)) {
        next.add(n);
      }
      return next;
    });
    onAutoModeChange(false);
  }, [autoMode, cards, calledNumbers, onAutoModeChange]);

  const callProgress = `${calledNumbers.length}/75`;
  const currentCall = phase === "live" ? lastCalled : null;
  const showVoiceCue =
    phase === "live" &&
    currentCall !== null &&
    voiceStatus.number === currentCall;

  const winners = endedResult?.winners ?? [];
  const hasWinner = winners.length > 0 || Boolean(endedResult?.winnerId);
  const multiWinner = winners.length > 1;
  const displayWinners: EndedWinner[] =
    winners.length > 0
      ? winners
      : endedResult?.winnerId
        ? [{
            winnerId: endedResult.winnerId,
            winnerName: endedResult.winnerName,
            pattern: endedResult.pattern,
            patterns: [endedResult.pattern],
            prizeShare: endedResult.prizePool,
            winnerCards: endedResult.winnerCards ?? [],
            winningCardIndices: endedResult.winningCardIndex !== undefined ? [endedResult.winningCardIndex] : [],
            winningCardNumbers: endedResult.winningCardNumber !== undefined ? [endedResult.winningCardNumber] : [],
          }]
        : [];

  return (
    <div
      className={cn(
        "flex min-h-0 flex-1 flex-col pb-28",
        phase === "live" && (queued || !displayCalledBoard) && "min-h-0 overflow-hidden"
      )}
    >
      <AppHeader
        connected={connected}
        showThemeToggle={false}
        jackpotStatus={jackpotStatus}
        onProfileClick={onProfileClick}
        profileActive={profileActive}
      />

      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col px-4",
          queued && phase === "live"
            ? "min-h-0 flex-1 basis-0 gap-1 overflow-hidden pb-0"
            : phase !== "live" || (showCalledBoard && !queued)
              ? "gap-2 pb-2"
              : "min-h-0 gap-1.5 overflow-hidden pb-0"
        )}
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <span className="text-[9px] font-bold uppercase tracking-widest text-muted">
            {t("round")} #{String(roundNumber).padStart(4, "0")}
          </span>
          <div className="flex items-center gap-1.5">
            {!queued && (
              <div className="flex rounded-full neo-pill p-0.5">
                <button
                  type="button"
                  onClick={switchToAuto}
                  className={`rounded-full px-2 py-0.5 text-[9px] font-black transition ${
                    autoMode ? "bg-primary/20 text-primary shadow-[0_0_12px_rgba(34,211,238,0.2)]" : "text-muted"
                  }`}
                >
                  {t("auto")}
                </button>
                <button
                  type="button"
                  onClick={switchToManual}
                  className={`rounded-full px-2 py-0.5 text-[9px] font-black transition ${
                    !autoMode ? "bg-primary/20 text-primary shadow-[0_0_12px_rgba(34,211,238,0.2)]" : "text-muted"
                  }`}
                >
                  {t("manual")}
                </button>
              </div>
            )}
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-black tabular-nums ${
                phase === "live"
                  ? "neo-pill-live"
                  : phase === "locked"
                    ? "border-accent/30 bg-accent/10 text-accent ring-1 ring-accent/25 backdrop-blur-md"
                    : phase === "ended"
                      ? "border-secondary/30 bg-secondary/10 text-secondary ring-1 ring-secondary/25 backdrop-blur-md"
                      : "neo-pill text-primary"
              }`}
            >
              {callProgress}
            </span>
          </div>
        </div>

        {phase === "live" && countdownSeconds > 0 && claimEffect !== "win" && (
          <StatusBanner
            title={t("claimWindowOpen", { s: countdownSeconds })}
            variant="info"
            compact
          />
        )}

        {eliminated && phase === "live" && !queued && (
          <StatusBanner title={t("falseBingo")} description={t("eliminatedRound")} variant="warning" />
        )}

        <div className="flex shrink-0 items-end justify-between gap-3">
          <div className="flex min-w-0 items-end gap-4 sm:gap-5">
            <div className="min-w-0">
              <p className="text-[9px] font-bold uppercase tracking-wide text-muted">{t("wallet")}</p>
              <p className="mt-0.5 text-base font-black tabular-nums leading-none text-primary">
                {balance.toFixed(0)}
                <span className="ml-0.5 text-[10px] font-bold text-primary/70">{t("etb")}</span>
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[9px] font-bold uppercase tracking-wide text-muted">{t("stake")}</p>
              <p className="mt-0.5 text-base font-black tabular-nums leading-none text-heading">
                {stake}
                <span className="ml-0.5 text-[10px] font-bold text-muted">{t("etb")}</span>
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3 sm:gap-4">
            <div className="relative">
              <CallDice
                number={currentCall}
                className={cn(
                  "scale-[0.8] sm:scale-90",
                  showVoiceCue && voiceStatus.state === "silent" && "animate-pulse ring-2 ring-warning/70"
                )}
              />
            </div>
            <div className="min-w-0 text-right">
              <p className="text-[9px] font-bold uppercase tracking-wide text-muted">{t("prizePool")}</p>
              <p className="mt-0.5 text-xl font-black tabular-nums leading-none text-accent sm:text-2xl">
                {prizePool}
                <span className="ml-0.5 text-xs font-bold text-accent/70 sm:text-sm">{t("etb")}</span>
              </p>
            </div>
          </div>
        </div>

        {phase === "live" && (
          <div
            className={cn(
              "flex min-h-0 flex-col",
              queued
                ? "min-h-0 flex-1 basis-0 gap-1"
                : displayCalledBoard
                  ? "flex-1 gap-1.5"
                  : "min-h-0 flex-1 basis-0 gap-1 overflow-hidden"
            )}
          >
            {queued && (
              <div className="flex min-h-0 flex-1 basis-0 flex-col overflow-hidden">
                <div className="mb-1 flex shrink-0 items-center justify-between gap-1">
                  <p className="text-[9px] font-bold uppercase tracking-wide text-muted">
                    {t("calledNumbers")}
                  </p>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-xl border border-border-faint bg-surface-muted/60 p-1.5 scrollbar-hide touch-pan-y">
                  {calledNumbers.length === 0 ? (
                    <p className="py-3 text-center text-[10px] text-muted">{t("waitingForCalls")}</p>
                  ) : (
                    <CalledNumberBoard
                      numbers={calledNumbers}
                      latest={lastCalled}
                      cardsMode
                      spectatorMode
                    />
                  )}
                </div>
              </div>
            )}

            {!queued && (
              <div className={getLiveGameCardsPanelClass(showCalledBoard, cards.length)}>
                <div className="mb-1 flex shrink-0 items-center justify-between gap-1">
                  <p className="text-[9px] font-bold uppercase tracking-wide text-muted">
                    {`${t("yourCards")} (${cards.length})`}
                  </p>
                  <div className="flex min-w-0 items-center gap-1.5">
                    {showCalledBoard && !(claimEffect === "win" && phase === "live") && (
                      <p className="truncate text-[8px] text-muted">{statusMessage}</p>
                    )}
                    {!showCalledBoard && (
                      <button
                        type="button"
                        onClick={() => setShowCalledBoard(true)}
                        className="shrink-0 rounded-full bg-primary/15 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-primary ring-1 ring-primary/25 transition hover:bg-primary/25"
                      >
                        {t("showNumberBoard")}
                      </button>
                    )}
                  </div>
                </div>
                <div className={getLiveGameCardsGridClass(showCalledBoard)}>
                  {cards.length > 0 ? (
                    <CardBoardGrid
                      count={cards.length}
                      boardVisible={showCalledBoard}
                      gapClassName={showCalledBoard ? "gap-1.5" : "gap-2"}
                    >
                      {cards.map((c, i) => (
                        <BingoCardGrid
                          key={i}
                          card={c}
                          isMarked={cellMarked}
                          size="fit"
                          manualMode={!autoMode}
                          calledNumbers={calledNumbers}
                          onMarkCell={toggleManualMark}
                          label={
                            luckyNumbers[i] != null
                              ? `#${luckyNumbers[i]}`
                              : t("cardLabel", { n: i + 1 })
                          }
                        />
                      ))}
                    </CardBoardGrid>
                  ) : connected ? (
                    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-4 text-center">
                      <span className="text-lg">⏳</span>
                      <p className="mt-1 text-[10px] font-bold text-muted">{t("loadingCard")}</p>
                    </div>
                  ) : null}
                </div>
              </div>
            )}

            {displayCalledBoard && !queued && (
              <div className="flex min-h-[28dvh] flex-1 shrink flex-col overflow-hidden">
                <div className="mb-1 flex shrink-0 items-center justify-between gap-1">
                  <p className="text-[9px] font-bold uppercase tracking-wide text-muted">
                    {t("calledNumbers")}
                  </p>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowCalledBoard(false)}
                      className="rounded-full bg-primary/15 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-primary ring-1 ring-primary/25 transition hover:bg-primary/25"
                    >
                      {t("hideNumberBoard")}
                    </button>
                  </div>
                </div>
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border-faint bg-surface-muted/60 p-1">
                  {calledNumbers.length === 0 ? (
                    <p className="py-3 text-center text-[10px] text-muted">{t("waitingForCalls")}</p>
                  ) : (
                    <CalledNumberBoard
                      numbers={calledNumbers}
                      latest={lastCalled}
                      cardsMode
                      fillHeight
                    />
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {phase === "locked" && (
          <div className="text-center">
            <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10">
              <svg width="36" height="36" viewBox="0 0 24 24" fill="none" aria-hidden>
                <rect x="5" y="11" width="14" height="10" rx="2" stroke="#fbbf24" strokeWidth="1.75" />
                <path d="M8 11V8a4 4 0 118 0v3" stroke="#fbbf24" strokeWidth="1.75" strokeLinecap="round" />
              </svg>
            </div>
            <p className="text-lg font-bold text-heading">{t("cardsLocked")}</p>
            <p className="text-sm text-muted">{t("gameStartsIn", { s: countdownSeconds })}</p>
          </div>
        )}

        {phase === "ended" && endedResult && (
          <div className="flex min-h-0 w-full flex-1 flex-col">
            <div className="win-panel flex min-h-0 flex-1 flex-col p-4 text-left">
              {hasWinner ? (
                <>
                  <div className="shrink-0 text-center">
                    <p className="text-4xl font-black tracking-[0.2em] text-gold drop-shadow-[0_0_28px_rgba(251,191,36,0.5)] sm:text-5xl">
                      {t("bingoWin")}
                    </p>
                    <p className="mt-1 text-xl font-black tabular-nums text-accent sm:text-2xl">
                      {endedResult.prizePool} {t("etb")}
                    </p>
                  </div>

                  <div className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto scrollbar-hide">
                    {displayWinners.map((w) => {
                      const name = winnerDisplayName(w, playerId, selfDisplayName);
                      const cardNums = winnerCardNumbers(w, luckyNumbers);
                      const wCards = winnerCards(w, playerId, cards);
                      const cardSize =
                        wCards.length > 2 || displayWinners.length > 1 ? "mini" : "compact";

                      return (
                        <div key={w.winnerId} className="rounded-xl app-inset p-3">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <p className="text-base font-black text-heading">{name}</p>
                            <p className="text-base font-black tabular-nums text-gold">
                              {w.prizeShare} {t("etb")}
                              {multiWinner && (
                                <span className="ml-1 text-[10px] font-bold text-muted">
                                  ({t("splitPrize", { count: displayWinners.length })})
                                </span>
                              )}
                            </p>
                          </div>

                          {cardNums.length > 0 && (
                            <p className="mt-1 text-[10px] font-bold text-muted">
                              {cardNums.map((n) => t("winningCardNumber", { n })).join(" · ")}
                            </p>
                          )}

                          {wCards.length > 0 && (
                            <div
                              className={`mt-2 grid gap-1.5 ${
                                wCards.length > 1 ? "grid-cols-2" : "grid-cols-1"
                              }`}
                            >
                              {wCards.map((card, i) => (
                                <BingoCardGrid
                                  key={`${w.winnerId}-card-${i}`}
                                  card={card}
                                  isMarked={endedCellMarked}
                                  size={cardSize}
                                  winPatternKeys={getWinPatternCellKeys(
                                    w.patterns[i] ?? w.patterns[0],
                                    winPatterns
                                  )}
                                  label={
                                    cardNums[i] !== undefined
                                      ? `#${cardNums[i]}`
                                      : t("cardLabel", { n: i + 1 })
                                  }
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center text-center">
                  <p className="text-2xl">🎱</p>
                  <p className="mt-2 text-base font-black text-fg">{t("noWinner")}</p>
                  <p className="mt-1 text-xs text-muted">
                    {t("nextLobbyIn", { s: countdownSeconds })}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {!connected && (
          <p className="text-sm font-medium text-primary">{statusMessage || t("reconnecting")}</p>
        )}
      </div>

      {!showBingoFab ? null : (
        <div
          className={`fixed z-50 touch-none select-none ${
            fabDragging ? "cursor-grabbing" : "cursor-grab"
          }`}
          style={{ left: fabPos.left, top: fabPos.top, width: FAB_SIZE, height: FAB_SIZE, touchAction: "none" }}
          onPointerDown={handleFabPointerDown}
          onPointerMove={handleFabPointerMove}
          onPointerUp={handleFabPointerEnd}
          onPointerCancel={handleFabPointerEnd}
        >
          {claimEffect === "win" && (
            <>
              <div className="bingo-win-ring bingo-win-ring-1" aria-hidden />
              <div className="bingo-win-ring bingo-win-ring-2" aria-hidden />
              <div className="bingo-win-ring bingo-win-ring-3" aria-hidden />
              <div className="bingo-win-glow" aria-hidden />
              {Array.from({ length: 14 }).map((_, i) => (
                <span
                  key={i}
                  className="bingo-win-spark"
                  style={{ ["--i" as string]: i }}
                  aria-hidden
                />
              ))}
            </>
          )}

          <button
            type="button"
            onKeyDown={(e) => {
              if ((e.key === "Enter" || e.key === " ") && canClaimManual) {
                e.preventDefault();
                onClaim();
              }
            }}
            aria-disabled={!canClaimManual && claimEffect !== "win"}
            aria-label={
              claimEffect === "win"
                ? t("youWin")
                : eliminated
                  ? t("falseBingo")
                  : phase === "ended"
                    ? t("done")
                    : t("bingo")
            }
            className={`relative z-10 flex items-center justify-center overflow-hidden rounded-full border backdrop-blur-xl transition ${
              fabDragging ? "scale-105" : "active:scale-95"
            } ${
              claimEffect === "win"
                ? "animate-bingo-win border-gold/60 bg-gradient-to-br from-gold/35 via-amber-400/25 to-gold/10 text-white shadow-[0_0_48px_rgba(245,184,0,0.65)] ring-2 ring-gold/50"
                : claimEffect === "false" || eliminated
                  ? "animate-bingo-false border-red-500/40 bg-red-500/15 text-red-300 shadow-[0_0_24px_rgba(239,68,68,0.25)] ring-1 ring-red-500/30"
                  : canClaimManual
                    ? "border-gold/35 bg-gold/10 text-gold shadow-[0_0_24px_rgba(245,184,0,0.2)] ring-1 ring-gold/20 hover:bg-gold/15"
                    : "border-border bg-surface-muted/50 text-subtle shadow-card dark:shadow-[0_8px_32px_rgba(0,0,0,0.45)]"
            } ${fabDragging ? "shadow-[0_16px_40px_rgba(245,184,0,0.35)]" : ""}`}
            style={{ width: FAB_SIZE, height: FAB_SIZE }}
          >
            {claimEffect === "win" && (
              <span className="bingo-win-shimmer pointer-events-none absolute inset-0 rounded-full" aria-hidden />
            )}
            <span
              className={`pointer-events-none text-center font-black uppercase leading-none tracking-tight drop-shadow-sm ${
                claimEffect === "win" ? "animate-bingo-win-text text-sm" : "text-xs"
              }`}
            >
              {claimPending
                ? "…"
                : claimEffect === "win"
                  ? t("youWin")
                  : eliminated
                    ? t("out")
                    : phase === "ended"
                      ? t("done")
                      : t("bingo")}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}

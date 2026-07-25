import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from "react";
import { FixedSizeList } from "react-window";
import { AppHeader } from "../components/AppHeader";
import { BingoCardGrid } from "../components/BingoCardGrid";
import { CardBoardGrid } from "../components/CardBoardGrid";
import { StatsCards } from "../components/StatsCards";
import { useLanguage } from "../i18n/LanguageContext";
import { generatePreviewCard } from "../lib/bingoCard";
import { getLobbyBottomPaddingClass, getLobbyCardsScrollAreaClass, FIXED_PANEL_CLASS } from "../lib/cardBoardLayout";
import { JACKPOT_ROOM_ID, type JackpotStatus } from "../lib/jackpotApi";
import type { PublicRoom } from "../lib/roomsApi";
import type { BingoCard, GamePhase, LobbyNumberPick } from "../types";
import type { LobbyPickIndexOutput } from "../workers/lobbyPickIndex.worker";

const GRID_COLS = 10;
const VIRTUALIZE_PICKS_THRESHOLD = 12;
const LOBBY_PICK_ROW_PX = 20;
const WORKER_PICKS_THRESHOLD = 24;
/** Ignore selection when the finger moves more than this (scroll vs tap). */
const TAP_MOVE_THRESHOLD_PX = 5;

interface LobbyScreenProps {
  displayName: string;
  balance: number;
  stake: number;
  rooms?: PublicRoom[];
  selectedRoomId?: string;
  onSelectRoom?: (roomId: string) => void;
  selectedNumbers: number[];
  takenNumbers?: number[];
  takenNumberSet?: Set<number>;
  lobbyPicks?: LobbyNumberPick[];
  selfPlayerId?: string | null;
  cards?: BingoCard[];
  onToggleNumber: (n: number) => void;
  /** Fired when the player taps a board cell while already at the max card limit */
  onMaxCardsReached?: () => void;
  connected: boolean;
  selectedPlayerCount: number;
  minPlayers: number;
  prizePool: number;
  countdownSeconds: number;
  roundNumber: number;
  phase: GamePhase;
  maxPlayers?: number;
  /** Platform/room max cards per player (default 4) */
  maxCardsPerPlayer?: number;
  walletCostPerCard?: number;
  jackpotStatus?: JackpotStatus | null;
  onProfileClick?: () => void;
  profileActive?: boolean;
  statusMessage?: string;
  walletLoading?: boolean;
}

interface LuckyNumberCellProps {
  n: number;
  selected: boolean;
  takenByOther: boolean;
  unaffordable: boolean;
  maxReached: boolean;
  owner?: string;
  yourPickLabel: string;
  numberTakenLabel: string;
  numberTakenByLabel: (name: string) => string;
  walletInsufficientLabel: string;
  maxCardsReachedLabel: string;
}

const LuckyNumberCell = memo(function LuckyNumberCell({
  n,
  selected,
  takenByOther,
  unaffordable,
  maxReached,
  owner,
  yourPickLabel,
  numberTakenLabel,
  numberTakenByLabel,
  walletInsufficientLabel,
  maxCardsReachedLabel,
}: LuckyNumberCellProps) {
      const blocked = takenByOther || (maxReached && !selected);
  return (
    <button
      type="button"
      data-lucky-n={n}
      aria-disabled={blocked || undefined}
      tabIndex={blocked ? -1 : 0}
      title={
        takenByOther
          ? owner
            ? numberTakenByLabel(owner)
            : numberTakenLabel
          : maxReached && !selected
            ? maxCardsReachedLabel
            : unaffordable
              ? walletInsufficientLabel
              : selected
                ? yourPickLabel
                : undefined
      }
      className={`lucky-number-cell flex h-full w-full min-h-0 min-w-0 items-center justify-center font-bold touch-manipulation select-none ${
        selected
          ? "bg-primary text-white ring-1 ring-primary/50"
          : takenByOther
            ? "cursor-not-allowed bg-red-500/20 text-red-400 ring-1 ring-red-500/45"
            : maxReached
              ? "cursor-not-allowed bg-surface-elevated/50 text-muted/35"
              : unaffordable
                ? "bg-surface-elevated/50 text-muted/40 hover:bg-amber-500/15 hover:text-amber-200"
                : "bg-surface-elevated text-heading hover:bg-primary/15 hover:text-primary"
      }`}
    >
      <span className="pointer-events-none leading-none">{n}</span>
    </button>
  );
}, (prev, next) =>
  prev.n === next.n &&
  prev.selected === next.selected &&
  prev.takenByOther === next.takenByOther &&
  prev.unaffordable === next.unaffordable &&
  prev.maxReached === next.maxReached &&
  prev.owner === next.owner &&
  prev.yourPickLabel === next.yourPickLabel &&
  prev.numberTakenLabel === next.numberTakenLabel &&
  prev.walletInsufficientLabel === next.walletInsufficientLabel &&
  prev.maxCardsReachedLabel === next.maxCardsReachedLabel
);

function buildPickIndex(picks: LobbyNumberPick[]) {
  const numberOwners = new Map<number, string>();
  const takenNumbers = new Set<number>();
  for (const pick of picks) {
    for (const n of pick.numbers) {
      numberOwners.set(n, pick.playerName);
      takenNumbers.add(n);
    }
  }
  return { numberOwners, takenNumbers };
}

function applyWorkerPickIndex(output: LobbyPickIndexOutput) {
  return {
    numberOwners: new Map<number, string>(output.numberOwners),
    takenNumbers: new Set<number>(output.takenNumbers),
  };
}

export function LobbyScreen({
  displayName,
  balance,
  stake,
  rooms = [],
  selectedRoomId,
  onSelectRoom,
  selectedNumbers,
  takenNumbers: _takenNumbers = [],
  takenNumberSet,
  lobbyPicks = [],
  selfPlayerId,
  cards = [],
  onToggleNumber,
  onMaxCardsReached,
  connected,
  selectedPlayerCount,
  minPlayers: _minPlayers,
  prizePool,
  countdownSeconds,
  roundNumber,
  phase,
  maxPlayers = 50,
  maxCardsPerPlayer = 4,
  walletCostPerCard,
  jackpotStatus,
  onProfileClick,
  profileActive,
  statusMessage,
  walletLoading = false,
}: LobbyScreenProps) {
  const { t } = useLanguage();
  const inLobby = phase === "waiting";
  const maxCards = Math.max(1, Math.min(4, Math.round(maxCardsPerPlayer) || 4));
  const pickNumbers = useMemo(
    () => Array.from({ length: maxPlayers }, (_, i) => i + 1),
    [maxPlayers]
  );
  const selectedSet = useMemo(() => new Set(selectedNumbers), [selectedNumbers]);
  const [pickIndexLoading, setPickIndexLoading] = useState(false);
  const [pickIndex, setPickIndex] = useState(() => buildPickIndex(lobbyPicks));
  const previewCardCacheRef = useRef(new Map<number, BingoCard>());

  useEffect(() => {
    previewCardCacheRef.current.clear();
    // New round — wipe prior taken/owner cells before lobbyPicks updates.
    setPickIndex({ numberOwners: new Map(), takenNumbers: new Set() });
  }, [roundNumber]);

  useEffect(() => {
    if (selectedNumbers.length === 0) {
      previewCardCacheRef.current.clear();
    }
  }, [selectedNumbers.length]);

  useEffect(() => {
    if (!inLobby) {
      setPickIndex({ numberOwners: new Map(), takenNumbers: new Set() });
      setPickIndexLoading(false);
      return;
    }
    if (lobbyPicks.length < WORKER_PICKS_THRESHOLD) {
      setPickIndex(buildPickIndex(lobbyPicks));
      setPickIndexLoading(false);
      return;
    }

    let cancelled = false;
    let worker: Worker | null = null;
    setPickIndexLoading(true);
    // Debounce heavy index rebuilds while many players pick concurrently.
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      worker = new Worker(new URL("../workers/lobbyPickIndex.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = (event: MessageEvent<LobbyPickIndexOutput>) => {
        if (cancelled) return;
        setPickIndex(applyWorkerPickIndex(event.data));
        setPickIndexLoading(false);
        worker?.terminate();
        worker = null;
      };
      worker.onerror = () => {
        if (cancelled) return;
        setPickIndex(buildPickIndex(lobbyPicks));
        setPickIndexLoading(false);
        worker?.terminate();
        worker = null;
      };
      worker.postMessage({ lobbyPicks });
    }, 80);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      worker?.terminate();
    };
  }, [lobbyPicks, inLobby]);

  const onToggleRef = useRef(onToggleNumber);
  onToggleRef.current = onToggleNumber;
  const atMaxCardsRef = useRef(false);
  const selectedSetRef = useRef(selectedSet);
  const onMaxCardsReachedRef = useRef<() => void>(() => {});
  const gridGestureRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    cardN: number;
    scrolling: boolean;
  } | null>(null);
  const suppressGridClickUntilRef = useRef(0);

  const resolveLuckyCell = (el: EventTarget | null): HTMLElement | null =>
    (el as HTMLElement | null)?.closest?.("[data-lucky-n]") as HTMLElement | null;

  const handleGridPointerDown = useCallback((e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = resolveLuckyCell(e.target);
    if (!target) return;
    const n = Number(target.dataset.luckyN);
    if (!Number.isFinite(n)) return;

    gridGestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      cardN: n,
      scrolling: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }, []);

  const handleGridPointerMove = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const g = gridGestureRef.current;
    if (!g || g.pointerId !== e.pointerId || g.scrolling) return;
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    if (Math.hypot(dx, dy) >= TAP_MOVE_THRESHOLD_PX) {
      g.scrolling = true;
      suppressGridClickUntilRef.current = Date.now() + 500;
    }
  }, []);

  const endGridGesture = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const g = gridGestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gridGestureRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (g.scrolling) {
      suppressGridClickUntilRef.current = Date.now() + 500;
      e.preventDefault();
      return;
    }

    const under = document.elementFromPoint(e.clientX, e.clientY);
    const endCell = resolveLuckyCell(under) ?? resolveLuckyCell(e.target);
    const endN = endCell ? Number(endCell.dataset.luckyN) : NaN;
    if (endN !== g.cardN) return;

    // Blocked cells: still show why (max cards / taken) instead of silent ignore.
    if (endCell?.getAttribute("aria-disabled") === "true") {
      if (atMaxCardsRef.current && !selectedSetRef.current.has(g.cardN)) {
        onMaxCardsReachedRef.current();
      }
      return;
    }

    e.preventDefault();
    suppressGridClickUntilRef.current = Date.now() + 400;
    onToggleRef.current(g.cardN);
  }, []);

  const handleGridPointerCancel = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const g = gridGestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gridGestureRef.current = null;
    suppressGridClickUntilRef.current = Date.now() + 500;
  }, []);

  const handleGridClickCapture = useCallback((e: MouseEvent<HTMLDivElement>) => {
    if (Date.now() < suppressGridClickUntilRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, []);

  const numberOwners = pickIndex.numberOwners;
  // Board marks come only from current-round takenNumbers — never from a stale owner map alone.
  const resolvedTakenSet = takenNumberSet ?? pickIndex.takenNumbers;

  const payPerCard = walletCostPerCard ?? stake;
  const totalCost = payPerCard * selectedNumbers.length;
  const previewCards = useMemo(() => {
    const cache = previewCardCacheRef.current;
    return selectedNumbers.map((n, i) => {
      if (cards[i]) return cards[i];
      let cached = cache.get(n);
      if (!cached) {
        cached = generatePreviewCard(n);
        cache.set(n, cached);
      }
      return cached;
    });
  }, [selectedNumbers, cards]);
  const hasCardBoard = selectedNumbers.length > 0;

  const lobbyPlayersWithCards = useMemo(
    () => lobbyPicks.filter((p) => p.numbers.length > 0),
    [lobbyPicks]
  );

  const lobbyRooms = rooms.filter((r) => r.roomId !== JACKPOT_ROOM_ID);
  const showRoomPickerFiltered = lobbyRooms.length > 0 && onSelectRoom;
  const isChooseRoom = showRoomPickerFiltered;
  const hidePlayerPicksOnChooseRoom = isChooseRoom;
  const showCardsPanel = !isChooseRoom && hasCardBoard;
  const virtualizePicks = lobbyPlayersWithCards.length >= VIRTUALIZE_PICKS_THRESHOLD;
  const numberRowCount = Math.ceil(pickNumbers.length / GRID_COLS);

  const yourPickLabel = t("yourPick");
  const numberTakenLabel = t("numberTaken");
  const numberTakenByLabel = useCallback((name: string) => t("numberTakenBy", { name }), [t]);
  const walletInsufficientLabel = t("walletInsufficient");
  const maxCardsReachedLabel = t("maxCardsReached");
  const atMaxCards = selectedNumbers.length >= maxCards;
  atMaxCardsRef.current = atMaxCards;
  selectedSetRef.current = selectedSet;
  onMaxCardsReachedRef.current = () => {
    onMaxCardsReached?.();
  };

  const bottomPadding = showCardsPanel
    ? getLobbyBottomPaddingClass(selectedNumbers.length)
    : "pb-[calc(var(--bottom-nav-height)+var(--safe-area-bottom)+0.5rem)]";

  const renderLobbyPickRow = useCallback(
    ({ index, style }: { index: number; style: CSSProperties }) => {
      const pick = lobbyPlayersWithCards[index];
      if (!pick) return null;
      return (
        <p
          style={style}
          className={`truncate px-1 text-[8px] leading-snug ${
            pick.playerId === selfPlayerId ? "font-bold text-primary" : "text-muted"
          }`}
        >
          {pick.playerId === selfPlayerId ? t("you") : pick.playerName}
          {": "}
          {pick.numbers.map((n) => `#${n}`).join(" · ")}
        </p>
      );
    },
    [lobbyPlayersWithCards, selfPlayerId, t]
  );

  return (
    <div className={`flex min-h-0 flex-1 flex-col ${bottomPadding}`}>
      <AppHeader
        connected={connected}
        showThemeToggle={false}
        jackpotStatus={jackpotStatus}
        onProfileClick={onProfileClick}
        profileActive={profileActive}
      />

      <div className="shrink-0 content-gutter-x pb-1.5 pt-2">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <StatsCards
              balance={balance}
              prizePool={prizePool}
              roundNumber={roundNumber}
              selectedPlayerCount={selectedPlayerCount}
              isFull={Boolean(
                phase === "waiting" && selectedPlayerCount >= maxPlayers
              )}
              countdownSeconds={countdownSeconds}
              phase={phase}
              inLobby={inLobby}
            />
          </div>
        </div>
        {statusMessage && inLobby && (
          <p
            className={`mt-1.5 truncate rounded-md px-2 py-1 text-center text-[10px] font-semibold ${
              statusMessage === maxCardsReachedLabel ||
              /insufficient|full|taken|already|register|not connected|only available|maximum cards|ከፍተኛው/i.test(
                statusMessage
              )
                ? "bg-amber-500/15 text-amber-200 ring-1 ring-amber-500/30"
                : "bg-surface-muted/50 text-muted"
            }`}
            role="status"
          >
            {statusMessage}
          </p>
        )}
        {inLobby && lobbyPlayersWithCards.length > 0 && !hidePlayerPicksOnChooseRoom && (
          <div className="mt-1.5 max-h-[min(72px,12vh)] overflow-hidden text-center">
            {pickIndexLoading ? (
              <p className="text-[8px] text-muted">{t("connecting")}</p>
            ) : virtualizePicks ? (
              <FixedSizeList
                height={Math.min(lobbyPlayersWithCards.length * LOBBY_PICK_ROW_PX, 72)}
                itemCount={lobbyPlayersWithCards.length}
                itemSize={LOBBY_PICK_ROW_PX}
                width="100%"
                className="scrollbar-hide"
              >
                {renderLobbyPickRow}
              </FixedSizeList>
            ) : (
              <div className="max-h-[min(72px,12vh)] space-y-0.5 overflow-y-auto scrollbar-hide">
                {lobbyPlayersWithCards.map((pick) => (
                  <p
                    key={pick.playerId}
                    className={`truncate text-[8px] leading-snug ${
                      pick.playerId === selfPlayerId ? "font-bold text-primary" : "text-muted"
                    }`}
                  >
                    {pick.playerId === selfPlayerId ? t("you") : pick.playerName}
                    {": "}
                    {pick.numbers.map((n) => `#${n}`).join(" · ")}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {showRoomPickerFiltered && (
        <div className="relative z-10 mx-3 mt-1 shrink-0">
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-muted">
            {t("selectRoom")}
          </p>
          <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
            {lobbyRooms.map((room) => {
              const active = room.roomId === selectedRoomId;
              return (
                <button
                  key={room.roomId}
                  type="button"
                  onClick={() => onSelectRoom(room.roomId)}
                  className={`shrink-0 px-1 py-1 transition ${
                    active ? "text-primary" : "text-heading hover:text-primary/80"
                  }`}
                >
                  <span className="flex items-center gap-2 whitespace-nowrap text-sm font-bold">
                    <span className="capitalize">{room.roomId}</span>
                    <span className={`tabular-nums ${active ? "text-primary" : "text-heading"}`}>
                      {room.stake} {t("etb")}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="content-gutter-x shrink-0 pb-1 pt-1">
          <div className="mb-2 flex items-center justify-between">
            <p className="font-bold text-heading">{t("pickNumbers")}</p>
            <span
              className={`rounded-full px-2.5 py-1 text-xs font-black ${
                atMaxCards
                  ? "bg-amber-500/20 text-amber-800 ring-1 ring-amber-500/40"
                  : "bg-primary/15 text-primary"
              }`}
            >
              {selectedNumbers.length} / {maxCards}
            </span>
          </div>
          {atMaxCards && (
            <div
              role="alert"
              aria-live="assertive"
              className="mb-2 rounded-lg border border-amber-400 bg-amber-100 px-3 py-2.5 text-center text-sm font-black tracking-wide text-amber-950 shadow-sm"
            >
              {maxCardsReachedLabel}
            </div>
          )}

          {!isChooseRoom && selectedNumbers.length > 0 && (
            <div className="mb-2 grid grid-cols-4 gap-1.5">
              {selectedNumbers.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => onToggleNumber(n)}
                  className="flex h-8 w-full items-center justify-center rounded-md bg-secondary/15 text-xs font-black text-secondary ring-1 ring-secondary/25 touch-manipulation"
                >
                  {n} ×
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="mt-auto flex min-h-0 flex-1 basis-0 flex-col overflow-y-auto overscroll-contain">
          <div
            key={`lucky-board-r${roundNumber}`}
            className="grid h-full min-h-0 w-full grid-cols-10 gap-0"
            style={{ gridTemplateRows: `repeat(${numberRowCount}, minmax(2.5rem, 1fr))` }}
            onPointerDown={handleGridPointerDown}
            onPointerMove={handleGridPointerMove}
            onPointerUp={endGridGesture}
            onPointerCancel={handleGridPointerCancel}
            onClickCapture={handleGridClickCapture}
          >
            {pickNumbers.map((n) => {
              const selected = selectedSet.has(n);
              const taken = resolvedTakenSet.has(n);
              const owner = taken ? numberOwners.get(n) : undefined;
              const takenByOther = !selected && taken;
              const unaffordable =
                !walletLoading && !selected && !takenByOther && balance < payPerCard;
              return (
                <LuckyNumberCell
                  key={n}
                  n={n}
                  selected={selected}
                  takenByOther={takenByOther}
                  unaffordable={unaffordable}
                  maxReached={atMaxCards}
                  owner={owner}
                  yourPickLabel={yourPickLabel}
                  numberTakenLabel={numberTakenLabel}
                  numberTakenByLabel={numberTakenByLabel}
                  walletInsufficientLabel={walletInsufficientLabel}
                  maxCardsReachedLabel={maxCardsReachedLabel}
                />
              );
            })}
          </div>
        </div>

        {!hidePlayerPicksOnChooseRoom && (
          <p className="content-gutter-x shrink-0 pb-1 pt-1.5 text-center text-[10px] text-muted">
            {displayName} · {stake} {t("etb")} {t("stake")}
            {walletCostPerCard != null && walletCostPerCard !== stake && (
              <> · {walletCostPerCard} {t("etb")} {t("stake").toLowerCase()}</>
            )}
            {hasCardBoard && ` · ${totalCost} ${t("etb")}`}
          </p>
        )}
      </div>

      {showCardsPanel && (
      <div className={FIXED_PANEL_CLASS}>
        <div className="pointer-events-auto app-panel flex max-h-[min(72dvh,28rem)] flex-col overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="text-[9px] uppercase tracking-wider text-muted">{t("selectedCards")}</p>
              <p className="text-xl font-black tabular-nums text-heading">
                {t("cardsSelected", { count: selectedNumbers.length, max: maxCards })}
              </p>
              {hasCardBoard && (
                <p className="text-[10px] text-primary/80">
                  {totalCost} {t("etb")} · {payPerCard} {t("etb")}/{t("selected").toLowerCase()}
                  {walletCostPerCard != null && stake !== payPerCard && (
                    <> · {stake} {t("etb")} {t("stake").toLowerCase()}</>
                  )}
                </p>
              )}
            </div>
            {hasCardBoard && (
              <p className="max-w-[8rem] shrink-0 text-right text-[8px] leading-snug text-muted">
                {t("cardPreviewHint")}
              </p>
            )}
          </div>

          {hasCardBoard && (
            <div
              className={`shrink-0 border-t border-border-faint px-3 pb-3 pt-2 ${getLobbyCardsScrollAreaClass(selectedNumbers.length)}`}
            >
              <CardBoardGrid count={selectedNumbers.length} gapClassName="gap-1.5" scrollable>
                {previewCards.map((card, i) => (
                  <BingoCardGrid
                    key={selectedNumbers[i]}
                    card={card}
                    isMarked={(cell) => cell === "FREE"}
                    size="fit"
                    label={`${t("cardLabel", { n: i + 1 })} · #${selectedNumbers[i]}`}
                  />
                ))}
              </CardBoardGrid>
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
}

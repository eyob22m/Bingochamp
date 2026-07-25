/** Grid layout for 1–4 equal-size bingo cards. */
export function getCardBoardGridClass(
  count: number,
  options: { boardVisible?: boolean; variant?: "default" | "wide" } = {}
): string {
  const { boardVisible = true, variant = "default" } = options;
  const expanded = !boardVisible;

  if (count <= 1) {
    return expanded ? "grid-cols-1 grid-rows-[minmax(0,1fr)]" : "grid-cols-1 grid-rows-1";
  }
  if (count === 2) {
    return expanded
      ? "grid-cols-1 grid-rows-[minmax(0,1fr)_minmax(0,1fr)]"
      : "grid-cols-2 grid-rows-1";
  }
  if (count === 3) {
    if (variant === "wide") return "grid-cols-3 grid-rows-1";
    return boardVisible
      ? "grid-cols-2 grid-rows-[auto_auto]"
      : "grid-cols-2 grid-rows-[minmax(0,1fr)_minmax(0,1fr)]";
  }
  return boardVisible
    ? "grid-cols-2 grid-rows-[auto_auto]"
    : "grid-cols-2 grid-rows-[minmax(0,1fr)_minmax(0,1fr)]";
}

/** Outer slot wrapper — centers the 3rd card in a 2×2 grid at the same width as the top row. */
export function getCardBoardSlotClass(
  count: number,
  index: number,
  variant: "default" | "wide" = "default"
): string {
  if (count === 3 && index === 2 && variant === "default") {
    return "col-span-2 flex min-h-0 justify-center";
  }
  return "min-h-0 min-w-0 h-full";
}

/** Inner wrapper for the 3rd card so it matches one column width in the 2×2 layout. */
export function getCardBoardSlotInnerClass(
  count: number,
  index: number,
  variant: "default" | "wide" = "default"
): string | null {
  if (count === 3 && index === 2 && variant === "default") {
    return "flex h-full min-h-0 w-[calc(50%-0.25rem)] flex-col";
  }
  return null;
}

/** Viewport-capped scroll area for lobby card previews — cards grow naturally; scroll when needed. */
export function getLobbyCardsScrollAreaClass(count: number): string {
  const maxH =
    count >= 4
      ? "max-h-[min(58dvh,24rem)]"
      : count === 3
        ? "max-h-[min(52dvh,22rem)]"
        : count === 2
          ? "max-h-[min(44dvh,18rem)]"
          : "max-h-[min(38dvh,15rem)]";
  return `${maxH} min-h-0 overflow-y-auto overscroll-contain scrollbar-hide touch-pan-y`;
}

/** @deprecated Use getLobbyCardsScrollAreaClass */
export function getLobbyCardAreaHeightClass(count: number): string {
  return getLobbyCardsScrollAreaClass(count);
}

/** Min height per card slot in the lobby scroll grid. */
export const LOBBY_CARD_SLOT_MIN_CLASS = "min-h-[9.25rem] sm:min-h-[10rem]";

/** Lobby preview grid — explicit row mins so 3–4 cards stay fully visible inside a scroll area. */
export function getLobbyCardBoardGridClass(count: number): string {
  const oneRow = "grid-rows-[minmax(9.25rem,auto)] sm:grid-rows-[minmax(10rem,auto)]";
  const twoRows =
    "grid-rows-[minmax(9.25rem,auto)_minmax(9.25rem,auto)] sm:grid-rows-[minmax(10rem,auto)_minmax(10rem,auto)]";
  if (count <= 1) return `grid-cols-1 auto-rows-[minmax(9.25rem,auto)] sm:auto-rows-[minmax(10rem,auto)]`;
  if (count === 2) return `grid-cols-2 ${oneRow}`;
  if (count === 3) return `grid-cols-2 ${twoRows}`;
  return `grid-cols-2 ${twoRows}`;
}

/** Main content bottom padding so it clears the lobby card panel. */
export function getLobbyBottomPaddingClass(count: number): string {
  const nav = "calc(var(--bottom-nav-height)_+_var(--safe-area-bottom)";
  if (count <= 0) return `pb-[calc(${nav}_+_1rem)]`;
  if (count === 1) return `pb-[calc(${nav}_+_min(19rem,40dvh))]`;
  if (count === 2) return `pb-[calc(${nav}_+_min(21rem,44dvh))]`;
  if (count === 3) return `pb-[calc(${nav}_+_min(25rem,52dvh))]`;
  return `pb-[calc(${nav}_+_min(28rem,58dvh))]`;
}

/** Live game: card panel when the called-number board is visible (split layout). */
export function getLiveGameCardsPanelClass(boardVisible: boolean, cardCount = 0): string {
  if (!boardVisible) {
    return "flex min-h-0 flex-1 basis-0 flex-col overflow-hidden";
  }
  const maxH =
    cardCount >= 4
      ? "max-h-[min(52dvh,26rem)]"
      : cardCount === 3
        ? "max-h-[min(46dvh,22rem)]"
        : "max-h-[min(40dvh,18rem)]";
  return `flex ${maxH} min-h-0 shrink-0 flex-col overflow-y-auto overscroll-contain scrollbar-hide touch-pan-y`;
}

/** Live game: card grid container — fills space down to the bottom nav when board is hidden. */
export function getLiveGameCardsGridClass(boardVisible: boolean): string {
  return boardVisible ? "min-h-0 w-full" : "min-h-0 flex-1 basis-0 overflow-hidden";
}

/** Fixed panel width — full width minus gutters, capped at app shell max. */
export const FIXED_PANEL_CLASS =
  "pointer-events-none fixed fixed-above-nav left-1/2 z-40 w-[min(100%-2rem,30rem)] max-w-[calc(32rem-2rem)] -translate-x-1/2";

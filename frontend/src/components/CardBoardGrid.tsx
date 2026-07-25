import { Children, type ReactNode } from "react";
import {
  getCardBoardGridClass,
  getCardBoardSlotClass,
  getCardBoardSlotInnerClass,
  getLobbyCardBoardGridClass,
  LOBBY_CARD_SLOT_MIN_CLASS,
} from "../lib/cardBoardLayout";
import { cn } from "../lib/utils";

interface CardBoardGridProps {
  count: number;
  className?: string;
  gapClassName?: string;
  /** When false (hidden number board), cards use expanded vertical / 2+1 / 2+2 layouts. */
  boardVisible?: boolean;
  /** `wide` = single row for 3 cards (more horizontal space) */
  variant?: "default" | "wide";
  /** Lobby preview: intrinsic card heights + parent scroll (no clipping). */
  scrollable?: boolean;
  children: ReactNode;
}

export function CardBoardGrid({
  count,
  className,
  gapClassName = "gap-2",
  boardVisible = true,
  variant = "default",
  scrollable = false,
  children,
}: CardBoardGridProps) {
  const items = Children.toArray(children);

  return (
    <div
      className={cn(
        "grid w-full min-h-0",
        !boardVisible && !scrollable && "h-full",
        scrollable && "h-auto",
        gapClassName,
        scrollable
          ? getLobbyCardBoardGridClass(count)
          : getCardBoardGridClass(count, { boardVisible, variant }),
        className
      )}
    >
      {items.map((child, index) => {
        const innerClass = getCardBoardSlotInnerClass(count, index, variant);
        return (
          <div key={index} className={getCardBoardSlotClass(count, index, variant)}>
            <div
              className={cn(
                scrollable && LOBBY_CARD_SLOT_MIN_CLASS,
                innerClass ?? "flex h-full min-h-0 w-full min-w-0 flex-col"
              )}
            >
              {child}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** @deprecated CardBoardGrid handles slot layout internally */
export function CardBoardSlot({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

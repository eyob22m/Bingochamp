import {
  createContext,
  useContext,
  useMemo,
  type ReactNode,
} from "react";
import {
  isLowBalance,
  resolveContentContext,
  type ContentGameContext,
} from "./contentContext";
import type { GamePhase, TabId } from "../types";

export interface LiveGameContextValue {
  context: ContentGameContext;
  phase: GamePhase | null;
  balance: number;
  stake: number;
  lowBalance: boolean;
  tab: TabId;
}

const LiveGameContext = createContext<LiveGameContextValue | null>(null);

export function LiveGameContextProvider({
  phase,
  balance,
  stake,
  tab,
  children,
}: {
  phase: GamePhase | null;
  balance: number;
  stake: number;
  tab: TabId;
  children: ReactNode;
}) {
  const value = useMemo<LiveGameContextValue>(() => {
    const context = resolveContentContext(phase, tab);
    const lowBalance = isLowBalance(balance, stake);
    return { context, phase, balance, stake, lowBalance, tab };
  }, [phase, balance, stake, tab]);

  return <LiveGameContext.Provider value={value}>{children}</LiveGameContext.Provider>;
}

export function useLiveGameContext(): LiveGameContextValue {
  const ctx = useContext(LiveGameContext);
  if (!ctx) {
    return {
      context: "lobby",
      phase: null,
      balance: 0,
      stake: 10,
      lowBalance: true,
      tab: "home",
    };
  }
  return ctx;
}

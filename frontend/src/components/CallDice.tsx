import { useEffect, useRef, useState } from "react";

import { cn, getBingoLetter } from "../lib/utils";
import { isPerfLiteMode } from "../lib/network";

const LETTER_GRADIENT: Record<string, string> = {
  B: "from-sky-400 via-sky-500 to-blue-700",
  I: "from-rose-400 via-rose-500 to-red-700",
  N: "from-emerald-400 via-emerald-500 to-green-700",
  G: "from-amber-300 via-amber-400 to-orange-600",
  O: "from-violet-400 via-violet-500 to-purple-700",
};

const LETTER_EDGE: Record<string, string> = {
  B: "bg-blue-800",
  I: "bg-red-900",
  N: "bg-green-800",
  G: "bg-orange-700",
  O: "bg-purple-900",
};

interface CallDiceProps {
  number: number | null;
  className?: string;
}

export function CallDice({ number, className }: CallDiceProps) {
  const letter = number !== null ? getBingoLetter(number) : null;
  const [display, setDisplay] = useState({ number, letter });
  const [flipping, setFlipping] = useState(false);
  const prevNumber = useRef<number | null>(number);

  useEffect(() => {
    if (number === null || letter === null) {
      setDisplay({ number: null, letter: null });
      prevNumber.current = number;
      setFlipping(false);
      return;
    }
    if (prevNumber.current === number) return;

    // Show the new call immediately — flip animation is cosmetic only.
    setDisplay({ number, letter });
    setFlipping(true);
    const end = window.setTimeout(() => {
      setFlipping(false);
      prevNumber.current = number;
    }, 480);

    return () => {
      window.clearTimeout(end);
    };
  }, [number, letter]);

  const activeLetter = display.letter ?? letter;
  const gradient = activeLetter ? LETTER_GRADIENT[activeLetter] : "from-slate-500 to-slate-700";
  const edge = activeLetter ? LETTER_EDGE[activeLetter] : "bg-slate-800";
  const live = display.number !== null && activeLetter;

  const lite = isPerfLiteMode();

  return (
    <div className={cn("mx-auto inline-flex w-fit items-center justify-center", className)}>
      {live ? (
          <div className={lite ? undefined : "call-dice-scene"}>
            <div className={cn("call-dice-cube", !lite && flipping && "call-dice-cube--flip")}>
              <div className={lite ? undefined : "call-dice-stack"}>
                <div
                  className={cn(
                    lite
                      ? "relative flex h-[clamp(3rem,12vw,4rem)] w-[clamp(3rem,12vw,4rem)] flex-col items-center justify-center rounded-lg bg-gradient-to-br shadow-md"
                      : "call-dice-top relative flex h-16 w-16 flex-col items-center justify-center rounded-lg bg-gradient-to-br shadow-lg",
                    gradient
                  )}
                >
                  <span className="text-sm font-black leading-none text-white/90 drop-shadow">
                    {activeLetter}
                  </span>
                  <span className="text-[clamp(1.25rem,5vw,1.5rem)] font-black leading-none tabular-nums text-white drop-shadow-md">
                    {display.number}
                  </span>
                  {!lite && (
                    <>
                      <div className="pointer-events-none absolute inset-0 rounded-lg bg-gradient-to-tr from-white/35 via-transparent to-black/20" />
                      <div className="pointer-events-none absolute left-1 top-1 h-1.5 w-1.5 rounded-full bg-white/50" />
                      <div className="pointer-events-none absolute bottom-1 right-1 h-1 w-1 rounded-full bg-black/25" />
                    </>
                  )}
                </div>
                {!lite && (
                  <>
                    <div className={cn("call-dice-edge-right", edge)} />
                    <div className={cn("call-dice-edge-bottom", edge)} />
                  </>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="call-dice-scene opacity-50">
            <div className="call-dice-stack">
              <div className="call-dice-top flex h-16 w-16 items-center justify-center rounded-lg bg-gradient-to-br from-slate-600 to-slate-800 text-xl font-bold text-slate-400">
                —
              </div>
              <div className="call-dice-edge-right bg-slate-900" />
              <div className="call-dice-edge-bottom bg-slate-900" />
            </div>
          </div>
        )}
    </div>
  );
}

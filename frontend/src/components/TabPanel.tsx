import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "../lib/utils";

interface TabPanelProps {
  active: boolean;
  children: ReactNode;
  className?: string;
}

/** Keeps tab content mounted; inactive panels fade out without unmounting. */
export function TabPanel({ active, children, className }: TabPanelProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (active) el.removeAttribute("inert");
    else el.setAttribute("inert", "");
  }, [active]);

  return (
    <div
      ref={ref}
      className={cn(
        "tab-panel flex min-h-0 flex-col will-change-[opacity,transform]",
        active ? "tab-panel--active relative z-10 min-h-0 flex-1" : "tab-panel--inactive",
        className
      )}
      aria-hidden={!active}
    >
      {children}
    </div>
  );
}

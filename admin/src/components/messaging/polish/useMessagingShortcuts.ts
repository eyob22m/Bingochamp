import { useEffect } from "react";
import type { MessagingHubTab } from "../hub/types";

const TAB_KEYS: Record<string, MessagingHubTab> = {
  d: "dashboard",
  c: "campaigns",
  t: "templates",
  e: "engage",
  l: "delivery",
};

export function useMessagingShortcuts(onTab: (tab: MessagingHubTab) => void) {
  useEffect(() => {
    let gPressed = false;
    let gTimer: ReturnType<typeof setTimeout> | null = null;

    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target as HTMLElement)?.isContentEditable) {
        return;
      }

      if (e.key === "g" && !e.metaKey && !e.ctrlKey) {
        gPressed = true;
        if (gTimer) clearTimeout(gTimer);
        gTimer = setTimeout(() => { gPressed = false; }, 1200);
        return;
      }

      if (gPressed && TAB_KEYS[e.key]) {
        e.preventDefault();
        onTab(TAB_KEYS[e.key]);
        gPressed = false;
      }

      if (e.key === "?" && e.shiftKey) {
        e.preventDefault();
        // handled by shortcut hint UI
      }
    };

    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (gTimer) clearTimeout(gTimer);
    };
  }, [onTab]);
}

export const MESSAGING_SHORTCUTS = [
  { keys: "g then d", action: "Go to Dashboard" },
  { keys: "g then c", action: "Go to Campaigns" },
  { keys: "g then t", action: "Go to Templates" },
  { keys: "g then e", action: "Go to Engage" },
  { keys: "g then l", action: "Go to Delivery Center" },
];

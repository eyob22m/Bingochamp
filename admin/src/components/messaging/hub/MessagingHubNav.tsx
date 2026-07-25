import {
  LayoutDashboard,
  Megaphone,
  MessageSquare,
  Radio,
  Send,
  Zap,
} from "lucide-react";
import { cn } from "../../../lib/utils";
import type { MessagingHubTab } from "./types";

const TABS: {
  id: MessagingHubTab;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
}[] = [
  { id: "dashboard", label: "Dashboard", shortLabel: "Home", icon: LayoutDashboard },
  { id: "campaigns", label: "Campaigns", shortLabel: "Send", icon: Megaphone },
  { id: "templates", label: "Templates", shortLabel: "Copy", icon: MessageSquare },
  { id: "engage", label: "Engage", shortLabel: "Flow", icon: Zap },
  { id: "delivery", label: "Delivery Center", shortLabel: "Log", icon: Send },
];

export function MessagingHubNav({
  activeTab,
  onTabChange,
  live,
}: {
  activeTab: MessagingHubTab;
  onTabChange: (tab: MessagingHubTab) => void;
  live?: boolean;
}) {
  return (
    <nav
      className="overflow-hidden rounded-2xl border border-border/60 bg-surface-elevated/70 p-1.5 shadow-card backdrop-blur-md"
      aria-label="Messaging hub"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap gap-1">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={cn(
                  "inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold transition-all duration-200 sm:flex-none sm:px-4",
                  active
                    ? "bg-gradient-to-br from-primary/20 via-surface-elevated to-secondary/10 text-heading shadow-soft ring-1 ring-primary/25"
                    : "text-muted hover:bg-surface-muted/60 hover:text-fg"
                )}
                aria-current={active ? "page" : undefined}
              >
                <Icon className={cn("h-4 w-4 shrink-0", active && "text-primary")} />
                <span className="hidden sm:inline">{tab.label}</span>
                <span className="sm:hidden">{tab.shortLabel}</span>
              </button>
            );
          })}
        </div>
        {live && (
          <div className="flex items-center justify-center gap-2 px-2 pb-1 sm:pb-0">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-success">
              <Radio className="h-3 w-3 animate-pulse" />
              Live
            </span>
          </div>
        )}
      </div>
    </nav>
  );
}

import type { ReactNode } from "react";
import { Sparkles } from "lucide-react";
import { MessagingHubNav } from "./MessagingHubNav";
import type { MessagingHubTab } from "./types";
import { MessagingAiFab, MessagingAiProvider } from "../ai/MessagingAiContext";

export function MessagingHubLayout({
  activeTab,
  onTabChange,
  children,
  shortcutsHint,
}: {
  activeTab: MessagingHubTab;
  onTabChange: (tab: MessagingHubTab) => void;
  children: ReactNode;
  shortcutsHint?: ReactNode;
}) {
  return (
    <MessagingAiProvider>
      <div className="space-y-6">
        <div className="relative overflow-hidden rounded-2xl border border-border/50 bg-gradient-to-br from-primary/[0.08] via-surface-elevated/90 to-secondary/[0.06] p-5 shadow-card backdrop-blur-sm sm:p-6">
          <div className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-primary/10 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-16 -left-8 h-36 w-36 rounded-full bg-secondary/10 blur-3xl" />
          <div className="relative flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0 max-w-2xl">
              <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-border/60 bg-surface-elevated/60 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-muted backdrop-blur-sm">
                <Sparkles className="h-3 w-3 text-primary" />
                Messaging Hub
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">
                Telegram Customer Engagement
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Campaigns, templates, automations, analytics, and delivery — enterprise-grade messaging control.
              </p>
            </div>
            {shortcutsHint}
          </div>
        </div>

        <MessagingHubNav activeTab={activeTab} onTabChange={onTabChange} live />

        <div>{children}</div>
      </div>
      <MessagingAiFab />
    </MessagingAiProvider>
  );
}

import { lazy, Suspense, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { RequirePermission } from "../lib/permissions";
import { MessagingHubLayout } from "../components/messaging/hub";
import type { MessagingHubTab } from "../components/messaging/hub";
import { MessagingDashboardPage } from "./messaging/MessagingDashboardPage";
import { MESSAGING_SHORTCUTS, useMessagingShortcuts } from "../components/messaging/polish/useMessagingShortcuts";

const BroadcastEditorPage = lazy(() =>
  import("./BroadcastEditorPage").then((m) => ({ default: m.BroadcastEditorPage }))
);
const TemplateManagerPage = lazy(() =>
  import("./messaging/TemplateManagerPage").then((m) => ({ default: m.TemplateManagerPage }))
);
const EngageHubPage = lazy(() =>
  import("./messaging/EngageHubPage").then((m) => ({ default: m.EngageHubPage }))
);
const DeliveryCenter = lazy(() =>
  import("../components/messaging/delivery/DeliveryCenter").then((m) => ({ default: m.DeliveryCenter }))
);

const VALID_TABS: MessagingHubTab[] = ["dashboard", "campaigns", "templates", "delivery", "engage"];

function resolveTab(raw: string | null): MessagingHubTab {
  if (!raw) return "dashboard";
  if (VALID_TABS.includes(raw as MessagingHubTab)) return raw as MessagingHubTab;
  return "dashboard";
}

function TabFallback() {
  return (
    <div className="flex min-h-[240px] items-center justify-center">
      <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-primary/30 border-t-primary" />
    </div>
  );
}

export function MessagingPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = resolveTab(searchParams.get("tab"));
  const [showShortcuts, setShowShortcuts] = useState(false);

  const setTab = (next: MessagingHubTab) => {
    if (next === "dashboard") {
      setSearchParams({}, { replace: true });
      return;
    }
    if (next === "engage") {
      setSearchParams({ tab: next, section: searchParams.get("section") ?? "automations" }, { replace: true });
      return;
    }
    setSearchParams({ tab: next }, { replace: true });
  };

  useMessagingShortcuts(setTab);

  const shortcutsHint = (
    <button
      type="button"
      onClick={() => setShowShortcuts((v) => !v)}
      className="shrink-0 rounded-xl border border-border/60 bg-surface-elevated/60 px-3 py-2 text-left text-[10px] text-muted backdrop-blur-sm transition hover:border-primary/30"
      aria-expanded={showShortcuts}
    >
      <span className="font-bold uppercase tracking-wide text-fg">Keyboard</span>
      {showShortcuts && (
        <ul className="mt-2 space-y-1">
          {MESSAGING_SHORTCUTS.map((s) => (
            <li key={s.keys}>
              <kbd className="rounded bg-surface-muted px-1 font-mono">{s.keys}</kbd> — {s.action}
            </li>
          ))}
        </ul>
      )}
    </button>
  );

  return (
    <RequirePermission permission="broadcast.read">
      <MessagingHubLayout activeTab={activeTab} onTabChange={setTab} shortcutsHint={shortcutsHint}>
        {activeTab === "dashboard" && <MessagingDashboardPage />}
        {activeTab === "campaigns" && (
          <Suspense fallback={<TabFallback />}>
            <BroadcastEditorPage mode="campaigns" onOpenTemplates={() => setTab("templates")} />
          </Suspense>
        )}
        {activeTab === "templates" && (
          <Suspense fallback={<TabFallback />}>
            <TemplateManagerPage embedded />
          </Suspense>
        )}
        {activeTab === "engage" && (
          <Suspense fallback={<TabFallback />}>
            <EngageHubPage />
          </Suspense>
        )}
        {activeTab === "delivery" && (
          <Suspense fallback={<TabFallback />}>
            <div className="overflow-hidden rounded-2xl border border-border/60 bg-surface-elevated/60 shadow-card backdrop-blur-sm">
              <DeliveryCenter />
            </div>
          </Suspense>
        )}
      </MessagingHubLayout>
    </RequirePermission>
  );
}

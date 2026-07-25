import { useSearchParams } from "react-router-dom";
import { FlaskConical, Route, Zap } from "lucide-react";
import { cn } from "../../lib/utils";
import { AutomationBuilderPage } from "../../components/messaging/engagement/automation/AutomationBuilderPage";
import { AbTestingPage } from "../../components/messaging/engagement/abtesting/AbTestingPage";
import { PlayerJourneyPage } from "../../components/messaging/engagement/journey/PlayerJourneyPage";

export type EngageSection = "automations" | "journey" | "ab-tests";

const SECTIONS: { id: EngageSection; label: string; icon: typeof Zap }[] = [
  { id: "automations", label: "Automations", icon: Zap },
  { id: "journey", label: "Player Journey", icon: Route },
  { id: "ab-tests", label: "A/B Tests", icon: FlaskConical },
];

function resolveSection(raw: string | null): EngageSection {
  if (raw === "journey" || raw === "ab-tests") return raw;
  return "automations";
}

export function EngageHubPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const section = resolveSection(searchParams.get("section"));

  const setSection = (next: EngageSection) => {
    setSearchParams({ tab: "engage", section: next }, { replace: true });
  };

  return (
    <div className="space-y-6">
      <nav className="flex flex-wrap gap-2 rounded-2xl border border-border/60 bg-surface-elevated/70 p-1.5 shadow-card backdrop-blur-md">
        {SECTIONS.map((s) => {
          const Icon = s.icon;
          const active = section === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setSection(s.id)}
              className={cn(
                "inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all duration-200",
                active
                  ? "bg-gradient-to-br from-primary/20 via-surface-elevated to-secondary/10 text-heading shadow-soft ring-1 ring-primary/25"
                  : "text-muted hover:bg-surface-muted/60 hover:text-fg"
              )}
            >
              <Icon className={cn("h-4 w-4", active && "text-primary")} />
              {s.label}
            </button>
          );
        })}
      </nav>

      {section === "automations" && <AutomationBuilderPage />}
      {section === "journey" && <PlayerJourneyPage />}
      {section === "ab-tests" && <AbTestingPage />}
    </div>
  );
}

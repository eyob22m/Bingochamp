import { useMemo } from "react";
import { ArrowRight, MessageSquare, Users } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getJourneyStages } from "../../../../lib/messaging/engagement/journeyMock";
import { useChartTheme } from "../../../../lib/chartTheme";
import { Badge, Card } from "../../../ui";
import { cn } from "../../../../lib/utils";
import { FeatureFlagBanner } from "../FeatureFlagBanner";

export function PlayerJourneyPage() {
  const chart = useChartTheme();
  const stages = getJourneyStages();

  const funnelData = useMemo(
    () => stages.map((s) => ({ name: s.label, players: s.players, conversion: s.conversionFromPrev })),
    [stages]
  );

  return (
    <div className="space-y-6">
      <FeatureFlagBanner feature="playerJourney" />

      <div>
        <h2 className="text-lg font-bold text-heading">Player Journey</h2>
        <p className="text-sm text-muted">Lifecycle stages, message touchpoints, and conversion flow</p>
      </div>

      <div className="overflow-x-auto pb-2">
        <div className="flex min-w-[900px] items-stretch gap-2">
          {stages.map((stage, i) => (
            <div key={stage.id} className="flex flex-1 items-center gap-2">
              <div className="flex flex-1 flex-col rounded-2xl border border-border/60 bg-surface-elevated/80 p-4 shadow-card backdrop-blur-sm">
                <p className="text-[10px] font-bold uppercase tracking-wide text-primary">{stage.label}</p>
                <p className="mt-2 flex items-center gap-1.5 text-2xl font-bold tabular-nums text-heading">
                  <Users className="h-5 w-5 text-muted" />
                  {stage.players.toLocaleString()}
                </p>
                {stage.conversionFromPrev !== null && (
                  <span className="mt-2 inline-block">
                    <Badge variant="info">{stage.conversionFromPrev}% from prev</Badge>
                  </span>
                )}
                <div className="mt-3 space-y-1.5 border-t border-border/40 pt-3">
                  <p className="text-[10px] font-bold uppercase text-subtle">Touchpoints</p>
                  {stage.touchpoints.map((tp) => (
                    <div key={tp.id} className="flex items-start gap-2 rounded-lg bg-surface-muted/30 px-2 py-1.5">
                      <MessageSquare className="mt-0.5 h-3 w-3 shrink-0 text-secondary" />
                      <div className="min-w-0">
                        <p className="truncate text-[11px] font-medium text-fg">{tp.label}</p>
                        <p className="text-[10px] text-muted">{tp.channel} · {tp.sent.toLocaleString()} sent</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              {i < stages.length - 1 && (
                <ArrowRight className="h-5 w-5 shrink-0 text-muted" />
              )}
            </div>
          ))}
        </div>
      </div>

      <Card title="Stage conversion funnel" subtitle="Players reaching each lifecycle stage">
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={funnelData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 9, fill: chart.tick }} interval={0} angle={-25} textAnchor="end" height={60} />
              <YAxis tick={{ fontSize: 10, fill: chart.tick }} />
              <Tooltip
                contentStyle={{ backgroundColor: chart.tooltipBg, border: `1px solid ${chart.tooltipBorder}`, borderRadius: 12, fontSize: 12 }}
              />
              <Bar dataKey="players" fill={chart.primary} radius={[6, 6, 0, 0]} name="Players" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card title="Conversion rates" subtitle="% of players advancing from previous stage">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {stages.filter((s) => s.conversionFromPrev !== null).map((s) => (
            <div key={s.id} className="rounded-xl border border-border/50 bg-surface-muted/20 p-3">
              <p className="text-xs text-muted">{s.label}</p>
              <p className={cn("mt-1 text-2xl font-bold tabular-nums", s.conversionFromPrev! >= 50 ? "text-success" : "text-warning")}>
                {s.conversionFromPrev}%
              </p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

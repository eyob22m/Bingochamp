import { useMemo, useState } from "react";
import { FlaskConical, Plus, Trash2, Trophy } from "lucide-react";
import {
  createAbTest,
  deleteAbTest,
  loadAbTests,
  pickWinnerByRule,
  saveAbTest,
} from "../../../../lib/messaging/engagement/abTestStore";
import type { AbTest, AbWinnerRule } from "../../../../lib/messaging/engagement/types";
import { usePermissions } from "../../../../lib/permissions";
import { useToast } from "../../../../lib/toast";
import { Badge, Button, Card, EmptyState, Input, Label, Select, Textarea } from "../../../ui";
import { FeatureFlagBanner } from "../FeatureFlagBanner";
import { AbTestComparisonChart } from "./AbTestComparisonChart";

const WINNER_RULES: { id: AbWinnerRule; label: string }[] = [
  { id: "manual", label: "Manual selection" },
  { id: "ctr", label: "Highest CTR" },
  { id: "open_rate", label: "Highest open rate" },
  { id: "deposits", label: "Most deposits" },
  { id: "games", label: "Most games joined" },
  { id: "revenue", label: "Highest revenue" },
];

export function AbTestingPage() {
  const { can } = usePermissions();
  const { push } = useToast();
  const canManage = can("broadcast.*");

  const [tests, setTests] = useState<AbTest[]>(loadAbTests);
  const [selectedId, setSelectedId] = useState<string | null>(tests[0]?.id ?? null);

  const selected = useMemo(() => tests.find((t) => t.id === selectedId) ?? null, [tests, selectedId]);

  const updateTest = (patch: Partial<AbTest>) => {
    if (!selected) return;
    const next = { ...selected, ...patch };
    setTests(saveAbTest(next));
  };

  const updateVariant = (variantId: string, field: "bodyEn" | "bodyAm" | "subject" | "name", value: string) => {
    if (!selected) return;
    const variants = selected.variants.map((v) => (v.id === variantId ? { ...v, [field]: value } : v));
    updateTest({ variants });
  };

  const winnerId = selected ? pickWinnerByRule(selected) : null;

  const handleStart = () => {
    if (!selected) return;
    updateTest({ status: "running" });
    push("success", "A/B test started (preview mode)");
  };

  const handleComplete = () => {
    if (!selected) return;
    updateTest({ status: "completed" });
    push("success", "Test marked complete");
  };

  const setManualWinner = (variantId: string) => {
    if (!selected) return;
    updateTest({ manualWinnerId: variantId, winnerRule: "manual" });
    push("success", "Winner selected manually");
  };

  return (
    <div className="space-y-4">
      <FeatureFlagBanner feature="abTesting" />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-heading">A/B Testing</h2>
          <p className="text-sm text-muted">Compare message variants with split audiences and pick a winner</p>
        </div>
        {canManage && (
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              const t = createAbTest(`Test ${tests.length + 1}`);
              setTests(loadAbTests());
              setSelectedId(t.id);
            }}
          >
            <Plus className="h-4 w-4" /> New test
          </Button>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
        <Card title="Tests" subtitle={`${tests.length} experiments`}>
          <div className="space-y-2">
            {tests.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedId(t.id)}
                className={`w-full rounded-xl border p-3 text-left ${selectedId === t.id ? "border-primary/40 bg-primary/5" : "border-border"}`}
              >
                <div className="flex items-center gap-2">
                  <FlaskConical className="h-4 w-4 text-primary" />
                  <span className="font-semibold text-heading">{t.name}</span>
                </div>
                <Badge variant={t.status === "running" ? "success" : t.status === "completed" ? "info" : "default"}>
                  {t.status}
                </Badge>
              </button>
            ))}
          </div>
        </Card>

        {selected ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3 rounded-xl border border-border/60 bg-surface-muted/20 p-4">
              <div className="min-w-[180px] flex-1">
                <Label className="text-[10px]">Test name</Label>
                <Input className="mt-1" value={selected.name} disabled={!canManage} onChange={(e) => updateTest({ name: e.target.value })} />
              </div>
              <div>
                <Label className="text-[10px]">Audience split (A %)</Label>
                <Input className="mt-1 w-24" type="number" min={10} max={90} value={selected.audienceSplit} disabled={!canManage} onChange={(e) => {
                  const v = Number(e.target.value);
                  updateTest({
                    audienceSplit: v,
                    variants: selected.variants.map((vr, i) => ({ ...vr, weight: i === 0 ? v : 100 - v })),
                  });
                }} />
              </div>
              <div>
                <Label className="text-[10px]">Winner rule</Label>
                <Select className="mt-1 text-xs" value={selected.winnerRule} disabled={!canManage} onChange={(e) => updateTest({ winnerRule: e.target.value as AbWinnerRule, manualWinnerId: null })}>
                  {WINNER_RULES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                </Select>
              </div>
              {canManage && (
                <div className="flex items-end gap-2">
                  {selected.status === "draft" && <Button size="sm" variant="primary" onClick={handleStart}>Start test</Button>}
                  {selected.status === "running" && <Button size="sm" variant="secondary" onClick={handleComplete}>Complete</Button>}
                  <Button size="sm" variant="ghost" onClick={() => { setTests(deleteAbTest(selected.id)); setSelectedId(tests[0]?.id ?? null); }}><Trash2 className="h-3.5 w-3.5" /></Button>
                </div>
              )}
            </div>

            {winnerId && (
              <div className="flex items-center gap-2 rounded-xl border border-warning/30 bg-warning/10 px-4 py-2 text-sm">
                <Trophy className="h-4 w-4 text-warning" />
                <span>Leading variant: <strong>{selected.variants.find((v) => v.id === winnerId)?.name}</strong></span>
              </div>
            )}

            <div className="grid gap-4 lg:grid-cols-2">
              {selected.variants.map((v) => (
                <Card
                  key={v.id}
                  title={v.name}
                  subtitle={`${v.weight}% of audience`}
                  action={
                    canManage && (
                      <Button size="sm" variant={winnerId === v.id ? "primary" : "ghost"} onClick={() => setManualWinner(v.id)}>
                        <Trophy className="h-3.5 w-3.5" /> Pick winner
                      </Button>
                    )
                  }
                >
                  <div className="space-y-2">
                    <div>
                      <Label className="text-[10px]">Subject</Label>
                      <Input className="mt-1 text-xs" value={v.subject} disabled={!canManage} onChange={(e) => updateVariant(v.id, "subject", e.target.value)} />
                    </div>
                    <div>
                      <Label className="text-[10px]">Body (EN)</Label>
                      <Textarea className="mt-1 min-h-[80px] font-mono text-xs" value={v.bodyEn} disabled={!canManage} onChange={(e) => updateVariant(v.id, "bodyEn", e.target.value)} />
                    </div>
                    <div>
                      <Label className="text-[10px]">Body (AM)</Label>
                      <Textarea className="mt-1 min-h-[80px] font-mono text-xs font-ethiopic" value={v.bodyAm} disabled={!canManage} onChange={(e) => updateVariant(v.id, "bodyAm", e.target.value)} />
                    </div>
                  </div>
                </Card>
              ))}
            </div>

            <Card title="Comparison" subtitle="Simulated metrics — connect backend for live data">
              <AbTestComparisonChart test={selected} />
            </Card>
          </div>
        ) : (
          <EmptyState title="Select a test" description="Create an A/B test to compare variants" />
        )}
      </div>
    </div>
  );
}

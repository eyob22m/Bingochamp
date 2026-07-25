import { useEffect, useMemo, useState } from "react";
import { Copy, Pause, Play, Plus, Trash2, Zap } from "lucide-react";
import {
  createAutomation,
  deleteAutomation,
  duplicateWelcomeTemplate,
  loadAutomations,
  saveAutomation,
  setAutomationStatus,
} from "../../../../lib/messaging/engagement/automationStore";
import type { AutomationWorkflow } from "../../../../lib/messaging/engagement/types";
import { usePermissions } from "../../../../lib/permissions";
import { useToast } from "../../../../lib/toast";
import { Badge, Button, Card, EmptyState, Input, Label } from "../../../ui";
import { FeatureFlagBanner } from "../FeatureFlagBanner";
import { AutomationCanvas } from "./AutomationCanvas";
import { summarizeWorkflow } from "./definitions";

export function AutomationBuilderPage() {
  const { can } = usePermissions();
  const { push } = useToast();
  const canManage = can("broadcast.*");

  const [workflows, setWorkflows] = useState<AutomationWorkflow[]>(loadAutomations);
  const [selectedId, setSelectedId] = useState<string | null>(workflows[0]?.id ?? null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  const selected = useMemo(() => workflows.find((w) => w.id === selectedId) ?? null, [workflows, selectedId]);

  useEffect(() => {
    if (!selected) return;
    setName(selected.name);
    setDescription(selected.description);
  }, [selected]);

  const persist = (wf: AutomationWorkflow) => {
    const all = saveAutomation(wf);
    setWorkflows(all);
  };

  const handleSave = () => {
    if (!selected) return;
    persist({ ...selected, name, description });
    push("success", "Automation draft saved");
  };

  const handleActivate = (active: boolean) => {
    if (!selected) return;
    const status = active ? "active" : "paused";
    setWorkflows(setAutomationStatus(selected.id, status));
    push("success", active ? "Automation activated (preview)" : "Automation paused");
  };

  const loadExample = () => {
    if (!selected) return;
    persist({ ...selected, nodes: duplicateWelcomeTemplate(), name: name || "Welcome journey" });
    push("success", "Example workflow loaded");
  };

  const summary = selected ? summarizeWorkflow(selected.nodes) : "";

  return (
    <div className="space-y-4">
      <FeatureFlagBanner feature="automations" />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-heading">Automation Builder</h2>
          <p className="text-sm text-muted">Visual workflows — drag nodes, connect steps, save drafts</p>
        </div>
        {canManage && (
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              const wf = createAutomation(`Automation ${workflows.length + 1}`);
              setWorkflows(loadAutomations());
              setSelectedId(wf.id);
            }}
          >
            <Plus className="h-4 w-4" /> New automation
          </Button>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
        <Card title="Automations" subtitle={`${workflows.length} saved`}>
          {workflows.length === 0 ? (
            <EmptyState title="No automations" description="Create your first workflow" />
          ) : (
            <div className="space-y-2">
              {workflows.map((wf) => (
                <button
                  key={wf.id}
                  type="button"
                  onClick={() => setSelectedId(wf.id)}
                  className={`w-full rounded-xl border p-3 text-left transition ${selectedId === wf.id ? "border-primary/40 bg-primary/5" : "border-border hover:border-primary/20"}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-semibold text-heading">
                      <Zap className="h-4 w-4 text-primary" />
                      {wf.name}
                    </span>
                    <Badge variant={wf.status === "active" ? "success" : wf.status === "paused" ? "warning" : "default"}>{wf.status}</Badge>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11px] text-muted">{summarizeWorkflow(wf.nodes)}</p>
                </button>
              ))}
            </div>
          )}
        </Card>

        {selected ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2 rounded-xl border border-border/60 bg-surface-muted/20 p-3">
              <div className="min-w-[200px] flex-1">
                <Label className="text-[10px]">Name</Label>
                <Input className="mt-1" value={name} disabled={!canManage} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="min-w-[200px] flex-1">
                <Label className="text-[10px]">Description</Label>
                <Input className="mt-1" value={description} disabled={!canManage} onChange={(e) => setDescription(e.target.value)} />
              </div>
              {canManage && (
                <div className="flex flex-wrap items-end gap-2">
                  <Button size="sm" variant="secondary" onClick={handleSave}>Save draft</Button>
                  <Button size="sm" variant="ghost" onClick={loadExample}><Copy className="h-3.5 w-3.5" /> Load example</Button>
                  {selected.status !== "active" ? (
                    <Button size="sm" variant="primary" onClick={() => handleActivate(true)}><Play className="h-3.5 w-3.5" /> Activate</Button>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={() => handleActivate(false)}><Pause className="h-3.5 w-3.5" /> Pause</Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => {
                    const next = deleteAutomation(selected.id);
                    setWorkflows(next);
                    setSelectedId(next[0]?.id ?? null);
                  }}><Trash2 className="h-3.5 w-3.5" /></Button>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-border/40 bg-surface-muted/10 px-4 py-3">
              <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Workflow summary</p>
              <p className="mt-1 text-sm leading-relaxed text-fg">{summary}</p>
            </div>

            <AutomationCanvas
              nodes={selected.nodes}
              selectedId={selectedNodeId}
              onSelect={setSelectedNodeId}
              disabled={!canManage}
              onChange={(nodes) => persist({ ...selected, nodes, name, description })}
            />
          </div>
        ) : (
          <EmptyState title="Select an automation" description="Or create a new workflow" />
        )}
      </div>
    </div>
  );
}

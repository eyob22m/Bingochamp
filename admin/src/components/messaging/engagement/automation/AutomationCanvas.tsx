import { useRef } from "react";
import { Plus } from "lucide-react";
import { Button, Input, Label, Select } from "../../../ui";
import { NODE_PALETTE, newNodeId } from "./definitions";
import { AutomationNodeCard } from "./AutomationNodeCard";
import type { AutomationNode, AutomationNodeType } from "../../../../lib/messaging/engagement/types";

export function AutomationCanvas({
  nodes,
  selectedId,
  onSelect,
  onChange,
  disabled,
}: {
  nodes: AutomationNode[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChange: (nodes: AutomationNode[]) => void;
  disabled?: boolean;
}) {
  const dragIndex = useRef(-1);

  const addNode = (type: AutomationNodeType) => {
    const def = NODE_PALETTE.find((p) => p.type === type)!;
    const endIdx = nodes.findIndex((n) => n.type === "end");
    const newNode: AutomationNode = {
      id: newNodeId(),
      type,
      label: def.defaultLabel,
      config: { ...def.defaultConfig },
      position: { x: 120, y: (nodes.length + 1) * 90 },
    };
    if (endIdx >= 0) {
      const next = [...nodes];
      next.splice(endIdx, 0, newNode);
      onChange(next);
    } else {
      onChange([...nodes, newNode]);
    }
    onSelect(newNode.id);
  };

  const updateSelected = (patch: Partial<AutomationNode>) => {
    if (!selectedId) return;
    onChange(nodes.map((n) => (n.id === selectedId ? { ...n, ...patch, config: { ...n.config, ...(patch.config ?? {}) } } : n)));
  };

  const selected = nodes.find((n) => n.id === selectedId);

  const reorder = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0) return;
    const next = [...nodes];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[200px_minmax(0,1fr)_240px]">
      <div className="overflow-hidden rounded-2xl border border-border/60 bg-surface-elevated/80 shadow-card">
        <div className="border-b border-border/60 px-3 py-2">
          <p className="text-xs font-bold uppercase tracking-wide text-muted">Nodes</p>
        </div>
        <div className="space-y-1 p-2">
          {NODE_PALETTE.map((item) => (
            <button
              key={item.type}
              type="button"
              disabled={disabled || (item.type === "trigger" && nodes.some((n) => n.type === "trigger"))}
              draggable={!disabled}
              onDragStart={(e) => e.dataTransfer.setData("application/x-auto-node", item.type)}
              onClick={() => addNode(item.type)}
              className="flex w-full items-start gap-2 rounded-xl px-2 py-2 text-left transition hover:bg-primary/5 disabled:opacity-40"
            >
              <Plus className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <span>
                <span className="block text-xs font-semibold text-heading">{item.label}</span>
                <span className="block text-[10px] text-muted">{item.description}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      <div
        className="relative min-h-[520px] overflow-auto rounded-2xl border border-border/60 bg-[radial-gradient(circle_at_1px_1px,rgba(128,128,128,0.12)_1px,transparent_0)] bg-[length:20px_20px] bg-surface-muted/20 p-6 shadow-card"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const type = e.dataTransfer.getData("application/x-auto-node") as AutomationNodeType;
          if (type) addNode(type);
        }}
      >
        <div className="mx-auto flex max-w-sm flex-col">
          {nodes.map((node, index) => (
            <AutomationNodeCard
              key={node.id}
              node={node}
              index={index}
              selected={selectedId === node.id}
              onSelect={() => onSelect(node.id)}
              onDragStart={() => { dragIndex.current = index; }}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragIndex.current >= 0 && dragIndex.current !== index) {
                  reorder(dragIndex.current, index);
                  dragIndex.current = index;
                }
              }}
              onDrop={() => { dragIndex.current = -1; }}
            />
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-border/60 bg-surface-elevated/80 shadow-card">
        <div className="border-b border-border/60 px-3 py-2">
          <p className="text-xs font-bold uppercase tracking-wide text-muted">Properties</p>
        </div>
        {selected ? (
          <div className="space-y-3 p-3">
            <div>
              <Label className="text-[10px]">Label</Label>
              <Input className="mt-1 text-xs" value={selected.label} disabled={disabled} onChange={(e) => updateSelected({ label: e.target.value })} />
            </div>
            {selected.type === "wait" && (
              <>
                <div>
                  <Label className="text-[10px]">Duration</Label>
                  <Input className="mt-1 text-xs" type="number" value={selected.config.duration ?? ""} disabled={disabled} onChange={(e) => updateSelected({ config: { duration: e.target.value } })} />
                </div>
                <div>
                  <Label className="text-[10px]">Unit</Label>
                  <Select className="mt-1 text-xs" value={selected.config.unit ?? "hours"} disabled={disabled} onChange={(e) => updateSelected({ config: { unit: e.target.value } })}>
                    <option value="minutes">Minutes</option>
                    <option value="hours">Hours</option>
                    <option value="days">Days</option>
                  </Select>
                </div>
              </>
            )}
            {selected.type === "send_message" && (
              <div>
                <Label className="text-[10px]">Template ID</Label>
                <Input className="mt-1 text-xs font-mono" value={selected.config.template ?? ""} disabled={disabled} onChange={(e) => updateSelected({ config: { template: e.target.value } })} placeholder="welcome_bonus" />
              </div>
            )}
            {selected.type === "condition" && (
              <>
                <div>
                  <Label className="text-[10px]">Field</Label>
                  <Select className="mt-1 text-xs" value={selected.config.field ?? ""} disabled={disabled} onChange={(e) => updateSelected({ config: { field: e.target.value } })}>
                    <option value="has_deposit">Has deposit</option>
                    <option value="balance">Balance</option>
                    <option value="games_played">Games played</option>
                  </Select>
                </div>
                <div>
                  <Label className="text-[10px]">Value</Label>
                  <Input className="mt-1 text-xs" value={selected.config.value ?? ""} disabled={disabled} onChange={(e) => updateSelected({ config: { value: e.target.value } })} />
                </div>
              </>
            )}
            {selected.type === "reward" && (
              <div>
                <Label className="text-[10px]">Amount (ETB)</Label>
                <Input className="mt-1 text-xs" value={selected.config.amount ?? ""} disabled={disabled} onChange={(e) => updateSelected({ config: { amount: e.target.value } })} />
              </div>
            )}
            {!disabled && selected.type !== "trigger" && (
              <Button size="sm" variant="ghost" className="text-error" onClick={() => onChange(nodes.filter((n) => n.id !== selected.id))}>
                Remove node
              </Button>
            )}
          </div>
        ) : (
          <p className="p-4 text-xs text-muted">Select a node to edit</p>
        )}
      </div>
    </div>
  );
}

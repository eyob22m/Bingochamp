import { FolderPlus, Plus, Trash2 } from "lucide-react";
import { Button, Input, Label, Select } from "../../ui";
import { cn } from "../../../lib/utils";
import { FILTER_DEFINITIONS, OPERATOR_LABELS, newGroupId, newRuleId } from "./constants";
import { defaultOperatorForField } from "./rules";
import type { AudienceFilterField, AudienceRule, AudienceRuleGroup } from "./types";

function RuleRow({
  rule,
  onChange,
  onRemove,
  disabled,
}: {
  rule: AudienceRule;
  onChange: (patch: Partial<AudienceRule>) => void;
  onRemove: () => void;
  disabled?: boolean;
}) {
  const def = FILTER_DEFINITIONS.find((d) => d.field === rule.field)!;

  return (
    <div className="grid gap-2 rounded-xl border border-border/50 bg-surface-muted/20 p-3 sm:grid-cols-[1.2fr_1fr_1fr_auto]">
      <div>
        <Label className="text-[10px]">Filter</Label>
        <Select
          className="mt-1 text-xs"
          disabled={disabled}
          value={rule.field}
          onChange={(e) => {
            const field = e.target.value as AudienceFilterField;
            onChange({ field, operator: defaultOperatorForField(field), value: "0" });
          }}
        >
          {FILTER_DEFINITIONS.map((f) => (
            <option key={f.field} value={f.field}>{f.label}</option>
          ))}
        </Select>
      </div>
      <div>
        <Label className="text-[10px]">Operator</Label>
        <Select
          className="mt-1 text-xs"
          disabled={disabled}
          value={rule.operator}
          onChange={(e) => onChange({ operator: e.target.value as AudienceRule["operator"] })}
        >
          {def.operators.map((op) => (
            <option key={op} value={op}>{OPERATOR_LABELS[op]}</option>
          ))}
        </Select>
      </div>
      <div>
        <Label className="text-[10px]">Value</Label>
        {def.valueType === "select" ? (
          <Select className="mt-1 text-xs" disabled={disabled} value={rule.value} onChange={(e) => onChange({ value: e.target.value })}>
            {(def.options ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        ) : (
          <Input
            className="mt-1 text-xs"
            type={def.valueType === "number" ? "number" : def.valueType === "date" ? "date" : "text"}
            disabled={disabled}
            value={rule.value}
            placeholder={def.placeholder}
            onChange={(e) => onChange({ value: e.target.value })}
          />
        )}
      </div>
      <div className="flex items-end">
        <button type="button" disabled={disabled} onClick={onRemove} className="rounded-lg p-2 text-muted hover:bg-error/10 hover:text-error">
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

export function RuleGroupEditor({
  group,
  depth = 0,
  onChange,
  disabled,
}: {
  group: AudienceRuleGroup;
  depth?: number;
  onChange: (next: AudienceRuleGroup) => void;
  disabled?: boolean;
}) {
  const addRule = () => {
    onChange({
      ...group,
      rules: [...group.rules, { id: newRuleId(), field: "balance", operator: "gt", value: "0" }],
    });
  };

  const addNestedGroup = () => {
    onChange({
      ...group,
      groups: [...group.groups, { id: newGroupId(), combinator: "or", rules: [], groups: [] }],
    });
  };

  return (
    <div className={cn("space-y-3", depth > 0 && "rounded-xl border border-dashed border-primary/25 bg-primary/[0.03] p-3")}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] font-bold uppercase tracking-wide text-muted">
          {depth === 0 ? "Audience rules" : "Nested group"}
        </span>
        <div className="flex rounded-lg border border-border bg-surface-muted/30 p-0.5">
          {(["and", "or"] as const).map((c) => (
            <button
              key={c}
              type="button"
              disabled={disabled}
              onClick={() => onChange({ ...group, combinator: c })}
              className={cn(
                "rounded-md px-3 py-1 text-xs font-bold uppercase transition",
                group.combinator === c ? "bg-surface-elevated text-heading shadow-soft" : "text-muted"
              )}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        {group.rules.map((rule) => (
          <RuleRow
            key={rule.id}
            rule={rule}
            disabled={disabled}
            onChange={(patch) =>
              onChange({
                ...group,
                rules: group.rules.map((r) => (r.id === rule.id ? { ...r, ...patch } : r)),
              })
            }
            onRemove={() => onChange({ ...group, rules: group.rules.filter((r) => r.id !== rule.id) })}
          />
        ))}
      </div>

      {group.groups.map((child) => (
        <RuleGroupEditor
          key={child.id}
          group={child}
          depth={depth + 1}
          disabled={disabled}
          onChange={(next) =>
            onChange({ ...group, groups: group.groups.map((g) => (g.id === child.id ? next : g)) })
          }
        />
      ))}

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={disabled} onClick={addRule}>
          <Plus className="h-3.5 w-3.5" />
          Add filter
        </Button>
        <Button size="sm" variant="ghost" disabled={disabled} onClick={addNestedGroup}>
          <FolderPlus className="h-3.5 w-3.5" />
          Add {group.combinator === "and" ? "OR" : "AND"} group
        </Button>
      </div>
    </div>
  );
}

import { FILTER_DEFINITIONS, newGroupId, newRuleId } from "./constants";
import type {
  AudienceFilterField,
  AudienceOperator,
  AudienceRule,
  AudienceRuleGroup,
  BackendAudienceSegment,
} from "./types";

export function createEmptyGroup(): AudienceRuleGroup {
  return { id: newGroupId(), combinator: "and", rules: [], groups: [] };
}

export function createRule(field: AudienceFilterField = "balance"): AudienceRule {
  const def = FILTER_DEFINITIONS.find((d) => d.field === field) ?? FILTER_DEFINITIONS[0];
  return {
    id: newRuleId(),
    field,
    operator: def.operators[0],
    value: def.valueType === "select" ? (def.options?.[0]?.value ?? "") : "0",
  };
}

export function groupFromBackendSegment(segment: BackendAudienceSegment): AudienceRuleGroup {
  const root = createEmptyGroup();
  if (segment === "has_balance") {
    root.rules.push({ id: newRuleId(), field: "balance", operator: "gt", value: "0" });
  } else if (segment === "active_30d") {
    root.rules.push({ id: newRuleId(), field: "last_active", operator: "within_days", value: "30" });
  } else if (segment === "registered_7d") {
    root.rules.push({ id: newRuleId(), field: "registered", operator: "within_days", value: "7" });
  }
  return root;
}

function flattenRules(group: AudienceRuleGroup): AudienceRule[] {
  return [...group.rules, ...group.groups.flatMap(flattenRules)];
}

const BACKEND_SUPPORTED_FIELDS = new Set<AudienceFilterField>(["registered", "balance", "last_active"]);

export function countUnsupportedRules(group: AudienceRuleGroup): number {
  return flattenRules(group).filter((r) => !BACKEND_SUPPORTED_FIELDS.has(r.field)).length;
}

export function mapGroupToBackendSegment(group: AudienceRuleGroup): BackendAudienceSegment {
  const rules = flattenRules(group);
  if (rules.length === 0) return "all";

  const hasRegistered7 = rules.some(
    (r) => r.field === "registered" && r.operator === "within_days" && Number(r.value) <= 7
  );
  const hasActive30 = rules.some(
    (r) => r.field === "last_active" && r.operator === "within_days" && Number(r.value) <= 30
  );
  const hasBalance = rules.some((r) => r.field === "balance" && ["gt", "gte"].includes(r.operator));

  if (hasRegistered7 && !hasBalance && !hasActive30) return "registered_7d";
  if (hasActive30 && !hasBalance) return "active_30d";
  if (hasBalance) return "has_balance";
  return "all";
}

export function summarizeGroup(group: AudienceRuleGroup): string {
  if (group.rules.length === 0 && group.groups.length === 0) {
    return "All registered players";
  }
  const parts: string[] = [];
  for (const rule of group.rules) {
    const def = FILTER_DEFINITIONS.find((d) => d.field === rule.field);
    const label = def?.label ?? rule.field;
  const op = rule.operator === "within_days" ? `in the last ${rule.value} days` : `${rule.operator} ${rule.value}`;
    parts.push(`${label} ${op}`);
  }
  for (const child of group.groups) {
    parts.push(`(${summarizeGroup(child)})`);
  }
  const joined = parts.join(group.combinator === "and" ? " AND " : " OR ");
  const mapped = mapGroupToBackendSegment(group);
  const segmentNote =
    mapped !== "all"
      ? ` · Campaign delivery uses “${mapped.replace(/_/g, " ")}” segment`
      : "";
  return `Players where ${joined}${segmentNote}`;
}

export function estimateAudienceCount(
  group: AudienceRuleGroup,
  sizes: Record<BackendAudienceSegment, number>
): { count: number; exact: boolean } {
  const segment = mapGroupToBackendSegment(group);
  const base = sizes[segment] ?? sizes.all ?? 0;
  const unsupported = countUnsupportedRules(group);
  const extraRules = Math.max(0, flattenRules(group).length - 1);
  if (unsupported === 0 && extraRules === 0) {
    return { count: base, exact: true };
  }
  const factor = Math.pow(0.84, unsupported + extraRules * 0.5);
  return { count: Math.max(1, Math.round(base * factor)), exact: false };
}

export function updateGroup(
  root: AudienceRuleGroup,
  groupId: string,
  updater: (g: AudienceRuleGroup) => AudienceRuleGroup
): AudienceRuleGroup {
  if (root.id === groupId) return updater(root);
  return {
    ...root,
    groups: root.groups.map((g) => updateGroup(g, groupId, updater)),
  };
}

export function defaultOperatorForField(field: AudienceFilterField): AudienceOperator {
  return FILTER_DEFINITIONS.find((d) => d.field === field)?.operators[0] ?? "eq";
}

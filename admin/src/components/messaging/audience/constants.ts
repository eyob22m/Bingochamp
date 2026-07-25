import type { AudienceFilterField, AudienceOperator } from "./types";

export const FILTER_DEFINITIONS: {
  field: AudienceFilterField;
  label: string;
  operators: AudienceOperator[];
  valueType: "number" | "text" | "date" | "select";
  options?: { value: string; label: string }[];
  placeholder?: string;
}[] = [
  { field: "registered", label: "Registered", operators: ["within_days", "before", "after"], valueType: "number", placeholder: "Days ago" },
  { field: "balance", label: "Balance (ETB)", operators: ["gt", "gte", "lt", "lte", "eq"], valueType: "number", placeholder: "0" },
  { field: "vip_level", label: "VIP level", operators: ["eq", "neq", "gte"], valueType: "select", options: [
    { value: "bronze", label: "Bronze" }, { value: "silver", label: "Silver" }, { value: "gold", label: "Gold" }, { value: "platinum", label: "Platinum" },
  ]},
  { field: "last_active", label: "Last active", operators: ["within_days", "before", "after"], valueType: "number", placeholder: "Days" },
  { field: "last_deposit", label: "Last deposit", operators: ["within_days", "before", "after"], valueType: "number", placeholder: "Days" },
  { field: "total_deposits", label: "Total deposits", operators: ["gt", "gte", "lt", "lte"], valueType: "number", placeholder: "ETB" },
  { field: "games_played", label: "Games played", operators: ["gt", "gte", "lt", "lte", "eq"], valueType: "number", placeholder: "Count" },
  { field: "wins", label: "Wins", operators: ["gt", "gte", "lt", "lte", "eq"], valueType: "number", placeholder: "Count" },
  { field: "loss_streak", label: "Loss streak", operators: ["gte", "eq"], valueType: "number", placeholder: "Games" },
  { field: "language", label: "Language", operators: ["eq", "neq"], valueType: "select", options: [
    { value: "am", label: "Amharic" }, { value: "en", label: "English" },
  ]},
  { field: "referral_count", label: "Referral count", operators: ["gt", "gte", "eq"], valueType: "number", placeholder: "Count" },
  { field: "inactive_days", label: "Inactive days", operators: ["gte", "eq"], valueType: "number", placeholder: "Days" },
];

export function newRuleId(): string {
  return `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function newGroupId(): string {
  return `grp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export const OPERATOR_LABELS: Record<AudienceOperator, string> = {
  eq: "equals",
  neq: "not equals",
  gt: "greater than",
  gte: "at least",
  lt: "less than",
  lte: "at most",
  contains: "contains",
  before: "before",
  after: "after",
  within_days: "within last (days)",
};

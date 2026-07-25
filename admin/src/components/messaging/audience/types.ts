export type BackendAudienceSegment = "all" | "has_balance" | "active_30d" | "registered_7d";

export type AudienceFilterField =
  | "registered"
  | "balance"
  | "vip_level"
  | "last_active"
  | "last_deposit"
  | "total_deposits"
  | "games_played"
  | "wins"
  | "loss_streak"
  | "language"
  | "referral_count"
  | "inactive_days";

export type AudienceOperator =
  | "eq"
  | "neq"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "contains"
  | "before"
  | "after"
  | "within_days";

export interface AudienceRule {
  id: string;
  field: AudienceFilterField;
  operator: AudienceOperator;
  value: string;
}

export interface AudienceRuleGroup {
  id: string;
  combinator: "and" | "or";
  rules: AudienceRule[];
  groups: AudienceRuleGroup[];
}

export interface SavedAudienceSegment {
  id: string;
  name: string;
  root: AudienceRuleGroup;
  mappedSegment: BackendAudienceSegment;
  createdAt: number;
  updatedAt: number;
}

export interface AudienceEstimate {
  count: number;
  exact: boolean;
  mappedSegment: BackendAudienceSegment;
  summary: string;
}

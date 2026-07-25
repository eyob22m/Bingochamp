export type AudienceSegment = "all" | "has_balance" | "active_30d" | "registered_7d";

export type MessageTrigger = "manual" | "scheduled" | "event" | "bot";

export const AUDIENCE_SEGMENTS: { id: AudienceSegment; label: string; description: string }[] = [
  { id: "all", label: "All registered", description: "Every player with a Telegram account" },
  { id: "has_balance", label: "Has balance", description: "Players with wallet balance greater than 0 ETB" },
  { id: "active_30d", label: "Active (30 days)", description: "Players with wallet activity in the last 30 days" },
  { id: "registered_7d", label: "New (7 days)", description: "Registered within the last 7 days" },
];

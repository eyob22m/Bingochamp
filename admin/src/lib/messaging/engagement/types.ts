export type AutomationNodeType =
  | "trigger"
  | "send_message"
  | "wait"
  | "condition"
  | "reward"
  | "branch"
  | "end";

export type AutomationStatus = "draft" | "active" | "paused";

export interface AutomationNode {
  id: string;
  type: AutomationNodeType;
  label: string;
  config: Record<string, string>;
  position: { x: number; y: number };
}

export interface AutomationWorkflow {
  id: string;
  name: string;
  description: string;
  status: AutomationStatus;
  nodes: AutomationNode[];
  createdAt: number;
  updatedAt: number;
}

export type AbWinnerRule = "manual" | "ctr" | "open_rate" | "deposits" | "games" | "revenue";

export interface AbVariant {
  id: string;
  name: string;
  subject: string;
  bodyAm: string;
  bodyEn: string;
  weight: number;
}

export interface AbTestMetrics {
  sent: number;
  ctr: number;
  openRate: number;
  deposits: number;
  gamesJoined: number;
  revenue: number;
}

export interface AbTest {
  id: string;
  name: string;
  status: "draft" | "running" | "completed";
  audienceSplit: number;
  winnerRule: AbWinnerRule;
  manualWinnerId: string | null;
  variants: AbVariant[];
  metrics: Record<string, AbTestMetrics>;
  createdAt: number;
  updatedAt: number;
}

export type JourneyStageId =
  | "registration"
  | "first_deposit"
  | "first_game"
  | "win"
  | "loss"
  | "vip_upgrade"
  | "referral"
  | "retention";

export interface JourneyStage {
  id: JourneyStageId;
  label: string;
  players: number;
  conversionFromPrev: number | null;
  touchpoints: { id: string; label: string; channel: string; sent: number }[];
}

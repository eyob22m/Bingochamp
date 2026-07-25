import type { AutomationNode, AutomationNodeType } from "../../../../lib/messaging/engagement/types";

export const NODE_PALETTE: {
  type: AutomationNodeType;
  label: string;
  description: string;
  defaultLabel: string;
  defaultConfig: Record<string, string>;
}[] = [
  { type: "trigger", label: "Trigger", description: "Start when event fires", defaultLabel: "Player registered", defaultConfig: { event: "player_registered" } },
  { type: "send_message", label: "Send Message", description: "Send Telegram message", defaultLabel: "Send message", defaultConfig: { template: "" } },
  { type: "wait", label: "Wait", description: "Delay before next step", defaultLabel: "Wait 24 hours", defaultConfig: { duration: "24", unit: "hours" } },
  { type: "condition", label: "Condition", description: "Branch on player data", defaultLabel: "Deposited?", defaultConfig: { field: "has_deposit", operator: "eq", value: "true" } },
  { type: "reward", label: "Reward", description: "Grant bonus or credit", defaultLabel: "Grant bonus", defaultConfig: { amount: "100", currency: "ETB" } },
  { type: "branch", label: "Branch", description: "Yes / No paths", defaultLabel: "Yes / No", defaultConfig: { yesLabel: "Yes path", noLabel: "No path" } },
  { type: "end", label: "End", description: "Stop workflow", defaultLabel: "End", defaultConfig: {} },
];

export function summarizeWorkflow(nodes: AutomationNode[]): string {
  if (!nodes.length) return "Empty workflow";
  return nodes
    .map((n, i) => {
      const step = `${i + 1}. ${n.label}`;
      if (n.type === "wait") return `${step} (${n.config.duration ?? "?"} ${n.config.unit ?? "hours"})`;
      if (n.type === "condition") return `${step} [${n.config.field} ${n.config.operator} ${n.config.value}]`;
      return step;
    })
    .join(" → ");
}

export function newNodeId(): string {
  return `node_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

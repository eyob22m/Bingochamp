import type { AutomationNode, AutomationWorkflow } from "./types";

const STORAGE_KEY = "bc-messaging-automations";

function newId(): string {
  return `auto_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function loadAutomations(): AutomationWorkflow[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AutomationWorkflow[]) : [];
  } catch {
    return [];
  }
}

function persist(items: AutomationWorkflow[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
}

export function saveAutomation(workflow: AutomationWorkflow): AutomationWorkflow[] {
  const all = loadAutomations();
  const idx = all.findIndex((w) => w.id === workflow.id);
  const next = { ...workflow, updatedAt: Date.now() };
  if (idx >= 0) all[idx] = next;
  else all.push(next);
  persist(all);
  return all;
}

export function createAutomation(name: string): AutomationWorkflow {
  const workflow: AutomationWorkflow = {
    id: newId(),
    name,
    description: "",
    status: "draft",
    nodes: [
      {
        id: `node_${Date.now()}`,
        type: "trigger",
        label: "Player registered",
        config: { event: "player_registered" },
        position: { x: 120, y: 40 },
      },
      {
        id: `node_${Date.now() + 1}`,
        type: "end",
        label: "End",
        config: {},
        position: { x: 120, y: 320 },
      },
    ],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  saveAutomation(workflow);
  return workflow;
}

export function deleteAutomation(id: string): AutomationWorkflow[] {
  const next = loadAutomations().filter((w) => w.id !== id);
  persist(next);
  return next;
}

export function setAutomationStatus(id: string, status: AutomationWorkflow["status"]): AutomationWorkflow[] {
  const all = loadAutomations();
  const idx = all.findIndex((w) => w.id === id);
  if (idx < 0) return all;
  all[idx] = { ...all[idx], status, updatedAt: Date.now() };
  persist(all);
  return all;
}

export function duplicateWelcomeTemplate(): AutomationNode[] {
  return [
    { id: newId(), type: "trigger", label: "Player registered", config: { event: "player_registered" }, position: { x: 100, y: 30 } },
    { id: newId(), type: "send_message", label: "Welcome message", config: { template: "welcome_bonus" }, position: { x: 100, y: 120 } },
    { id: newId(), type: "wait", label: "Wait 24 hours", config: { duration: "24", unit: "hours" }, position: { x: 100, y: 210 } },
    { id: newId(), type: "condition", label: "Deposited?", config: { field: "has_deposit", operator: "eq", value: "true" }, position: { x: 100, y: 300 } },
    { id: newId(), type: "branch", label: "Yes / No", config: { yesLabel: "VIP Welcome", noLabel: "Reminder" }, position: { x: 100, y: 390 } },
    { id: newId(), type: "send_message", label: "VIP Welcome", config: { template: "vip_welcome" }, position: { x: 20, y: 480 } },
    { id: newId(), type: "send_message", label: "Deposit reminder", config: { template: "deposit_reminder" }, position: { x: 220, y: 480 } },
    { id: newId(), type: "end", label: "End", config: {}, position: { x: 100, y: 570 } },
  ];
}

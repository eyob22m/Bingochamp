import type { AbTest, AbTestMetrics, AbVariant } from "./types";

const STORAGE_KEY = "bc-messaging-ab-tests";

function newId(): string {
  return `ab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function mockMetrics(seed: number): AbTestMetrics {
  const r = (n: number) => Math.round((seed * n * 17) % 1000) / 10;
  return {
    sent: Math.round(800 + (seed % 400)),
    ctr: r(0.12) + 2,
    openRate: r(0.35) + 18,
    deposits: Math.round(20 + (seed % 40)),
    gamesJoined: Math.round(100 + (seed % 200)),
    revenue: Math.round(5000 + (seed % 8000)),
  };
}

export function loadAbTests(): AbTest[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as AbTest[];
  } catch {
    /* ignore */
  }
  return getDefaultAbTests();
}

function getDefaultAbTests(): AbTest[] {
  const vA: AbVariant = { id: "var_a", name: "Variant A", subject: "Welcome bonus", bodyEn: "<b>Get 100 ETB</b> on your first deposit!", bodyAm: "<b>100 ብር</b> ቦነስ ይቀበሉ!", weight: 50 };
  const vB: AbVariant = { id: "var_b", name: "Variant B", subject: "Double your fun", bodyEn: "<b>Play now</b> — jackpot waiting!", bodyAm: "<b>አሁን ይጫወቱ</b> — ጃክፖት ይጠብቅዎታል!", weight: 50 };
  return [
    {
      id: "ab_default_welcome",
      name: "Welcome bonus copy test",
      status: "running",
      audienceSplit: 50,
      winnerRule: "deposits",
      manualWinnerId: null,
      variants: [vA, vB],
      metrics: { var_a: mockMetrics(3), var_b: mockMetrics(7) },
      createdAt: Date.now() - 86400000 * 5,
      updatedAt: Date.now() - 3600000,
    },
  ];
}

function persist(items: AbTest[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
}

export function saveAbTest(test: AbTest): AbTest[] {
  const all = loadAbTests();
  const idx = all.findIndex((t) => t.id === test.id);
  const next = { ...test, updatedAt: Date.now() };
  if (idx >= 0) all[idx] = next;
  else all.push(next);
  persist(all);
  return all;
}

export function createAbTest(name: string): AbTest {
  const test: AbTest = {
    id: newId(),
    name,
    status: "draft",
    audienceSplit: 50,
    winnerRule: "manual",
    manualWinnerId: null,
    variants: [
      { id: "var_a", name: "Variant A", subject: "", bodyEn: "", bodyAm: "", weight: 50 },
      { id: "var_b", name: "Variant B", subject: "", bodyEn: "", bodyAm: "", weight: 50 },
    ],
    metrics: { var_a: mockMetrics(1), var_b: mockMetrics(2) },
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  saveAbTest(test);
  return test;
}

export function deleteAbTest(id: string): AbTest[] {
  const next = loadAbTests().filter((t) => t.id !== id);
  persist(next);
  return next;
}

export function pickWinnerByRule(test: AbTest): string | null {
  if (test.manualWinnerId) return test.manualWinnerId;
  const [a, b] = test.variants;
  if (!a || !b) return null;
  const ma = test.metrics[a.id];
  const mb = test.metrics[b.id];
  if (!ma || !mb) return null;
  const rule = test.winnerRule;
  if (rule === "ctr") return ma.ctr >= mb.ctr ? a.id : b.id;
  if (rule === "open_rate") return ma.openRate >= mb.openRate ? a.id : b.id;
  if (rule === "deposits") return ma.deposits >= mb.deposits ? a.id : b.id;
  if (rule === "games") return ma.gamesJoined >= mb.gamesJoined ? a.id : b.id;
  if (rule === "revenue") return ma.revenue >= mb.revenue ? a.id : b.id;
  return null;
}

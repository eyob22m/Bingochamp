/** True on save-data or very slow mobile links — skip heavy prefetch work. */
export function isSlowNetwork(): boolean {
  if (typeof navigator === "undefined") return false;
  const conn = (navigator as Navigator & {
    connection?: { effectiveType?: string; saveData?: boolean };
  }).connection;
  if (!conn) return false;
  if (conn.saveData) return true;
  const t = conn.effectiveType;
  return t === "slow-2g" || t === "2g" || t === "3g";
}

/** True on the slowest links — prefer TTS over downloading audio clips. */
export function isVerySlowNetwork(): boolean {
  if (typeof navigator === "undefined") return false;
  const conn = (navigator as Navigator & {
    connection?: { effectiveType?: string; saveData?: boolean };
  }).connection;
  if (!conn) return false;
  if (conn.saveData) return true;
  const t = conn.effectiveType;
  return t === "slow-2g" || t === "2g";
}

export function isOffline(): boolean {
  if (typeof navigator === "undefined") return false;
  return navigator.onLine === false;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Heuristic for low-RAM / low-CPU phones common in emerging markets. */
export function isLowEndDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & { deviceMemory?: number };
  if (nav.deviceMemory !== undefined && nav.deviceMemory <= 3) return true;
  if (navigator.hardwareConcurrency !== undefined && navigator.hardwareConcurrency <= 4) {
    return true;
  }
  return false;
}

export function isPerfLiteMode(): boolean {
  return isSlowNetwork() || isLowEndDevice() || prefersReducedMotion();
}

/** Stretch polling intervals on slow links to save battery and data. */
export function getAdaptivePollMs(baseMs: number): number {
  if (isSlowNetwork()) return Math.round(baseMs * 2.5);
  if (isLowEndDevice()) return Math.round(baseMs * 1.5);
  return baseMs;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export interface FetchWithRetryOptions {
  attempts?: number;
  timeoutMs?: number;
  backoffBaseMs?: number;
}

/** Fetch with per-attempt timeout and exponential backoff between retries. */
export async function fetchWithRetry(
  url: string,
  init?: RequestInit,
  opts?: FetchWithRetryOptions
): Promise<Response> {
  const attempts = opts?.attempts ?? 3;
  const timeoutMs = opts?.timeoutMs ?? 12_000;
  const backoffBaseMs = opts?.backoffBaseMs ?? 400;
  let lastError: unknown;

  for (let attempt = 0; attempt < attempts; attempt++) {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: ctrl.signal });
      window.clearTimeout(timer);
      if (res.ok || res.status < 500) return res;
      lastError = new Error(`HTTP ${res.status}`);
    } catch (err) {
      window.clearTimeout(timer);
      lastError = err;
    }
    if (attempt < attempts - 1) {
      await sleep(Math.min(backoffBaseMs * 2 ** attempt, 8_000));
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Network request failed");
}

/** Apply perf-lite class before React paints (called from main.tsx). */
export function initPerformanceClass(): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (isPerfLiteMode()) root.classList.add("perf-lite");
  if (prefersReducedMotion()) root.classList.add("motion-safe-off");
}

import type { Server as HttpServer } from "http";
import type { Server as SocketServer } from "socket.io";

export type ReadinessState = {
  ready: boolean;
  draining: boolean;
};

const state: ReadinessState = {
  ready: false,
  draining: false,
};

export function getReadiness(): ReadinessState {
  return { ...state };
}

export function markReady(): void {
  state.ready = true;
}

export function markDraining(): void {
  state.draining = true;
  state.ready = false;
}

/** True when the process should accept traffic. */
export function isAcceptingTraffic(): boolean {
  return state.ready && !state.draining;
}

/**
 * Drain sockets, stop HTTP, then exit. Safe to call once.
 */
export function installGracefulShutdown(opts: {
  httpServer: HttpServer;
  io: SocketServer;
  /** Max wait for in-flight requests / socket close (ms). */
  timeoutMs?: number;
  onBeforeClose?: () => void | Promise<void>;
}): void {
  let shuttingDown = false;
  const timeoutMs = opts.timeoutMs ?? 25_000;

  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    markDraining();
    console.warn(`[shutdown] ${signal} — draining connections (≤${timeoutMs}ms)`);

    try {
      opts.io.emit("server:draining", {
        message: "Server restarting — reconnecting automatically…",
        at: Date.now(),
      });
    } catch {
      /* ignore */
    }

    try {
      await opts.onBeforeClose?.();
    } catch (err) {
      console.error("[shutdown] onBeforeClose error", err);
    }

    const forceTimer = setTimeout(() => {
      console.error("[shutdown] timeout — forcing exit");
      process.exit(1);
    }, timeoutMs);
    forceTimer.unref?.();

    try {
      await new Promise<void>((resolve) => {
        opts.io.close(() => resolve());
      });
    } catch (err) {
      console.error("[shutdown] io.close error", err);
    }

    try {
      await new Promise<void>((resolve, reject) => {
        opts.httpServer.close((err) => (err ? reject(err) : resolve()));
      });
    } catch (err) {
      console.error("[shutdown] httpServer.close error", err);
    }

    clearTimeout(forceTimer);
    console.info("[shutdown] clean exit");
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

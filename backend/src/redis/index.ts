import { createClient, type RedisClientType } from "redis";
import { createAdapter } from "@socket.io/redis-adapter";
import type { Server } from "socket.io";

export type RedisHealthStatus = "healthy" | "degraded" | "down" | "not_configured";

export interface RedisHealth {
  status: RedisHealthStatus;
  message: string;
}

let pubClient: RedisClientType | null = null;
let lastHealth: RedisHealth = {
  status: "not_configured",
  message: "Redis not configured — using in-memory store",
};

export function getRedisOverviewStatus(): RedisHealthStatus {
  return lastHealth.status;
}

export function getRedisHealthSnapshot(): RedisHealth {
  return lastHealth;
}

export function getRedisClient(): RedisClientType | null {
  return pubClient?.isOpen ? pubClient : null;
}

export async function initRedis(io?: Server): Promise<void> {
  const url = process.env.REDIS_URL?.trim();
  if (!url) {
    lastHealth = {
      status: "not_configured",
      message: "Set REDIS_URL in deploy/.env to enable Redis (optional on single-server setups)",
    };
    return;
  }

  try {
    pubClient = createClient({ url });
    pubClient.on("error", (err) => {
      lastHealth = { status: "down", message: `Redis error: ${err.message}` };
    });

    await pubClient.connect();
    const started = Date.now();
    await pubClient.ping();
    const pingMs = Date.now() - started;

    if (io) {
      const subClient = pubClient.duplicate();
      await subClient.connect();
      io.adapter(createAdapter(pubClient, subClient));
    }

    lastHealth = {
      status: "healthy",
      message: io
        ? `Redis connected · ${pingMs}ms ping · Socket.IO adapter active`
        : `Redis connected · ${pingMs}ms ping`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    lastHealth = { status: "down", message: `Redis unreachable: ${msg}` };
    console.error("[redis] init failed:", msg);
  }
}

export async function refreshRedisHealth(): Promise<RedisHealth> {
  const url = process.env.REDIS_URL?.trim();
  if (!url) return lastHealth;
  if (!pubClient?.isOpen) {
    lastHealth = { status: "down", message: "Redis client not connected" };
    return lastHealth;
  }
  try {
    const started = Date.now();
    await pubClient.ping();
    const adapterNote = lastHealth.message.includes("Socket.IO") ? " · Socket.IO adapter active" : "";
    lastHealth = {
      status: "healthy",
      message: `Redis connected · ${Date.now() - started}ms ping${adapterNote}`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    lastHealth = { status: "down", message: `Redis ping failed: ${msg}` };
  }
  return lastHealth;
}

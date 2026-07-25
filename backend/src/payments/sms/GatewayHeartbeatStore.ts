import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../data");
const STORE_FILE = join(DATA_DIR, "gateway-heartbeats.json");

export interface GatewayDeviceHeartbeat {
  deviceId: string;
  deviceLabel?: string;
  lastSeenAt: number;
  appVersion?: string;
  simSlot?: number;
  simSubscriptionId?: number;
  simSubscriptionIds?: number[];
  gatewayEnabled?: boolean;
  pendingQueue?: number;
  telebirrEnabled?: boolean;
  cbeEnabled?: boolean;
}

interface PersistedHeartbeats {
  devices: Record<string, GatewayDeviceHeartbeat>;
}

function load(): PersistedHeartbeats {
  mkdirSync(DATA_DIR, { recursive: true });
  if (!existsSync(STORE_FILE)) return { devices: {} };
  try {
    const raw = JSON.parse(readFileSync(STORE_FILE, "utf8")) as PersistedHeartbeats;
    return { devices: raw.devices ?? {} };
  } catch {
    return { devices: {} };
  }
}

const ONLINE_MS = 3 * 60 * 1000;

export class GatewayHeartbeatStore {
  private store: PersistedHeartbeats;

  constructor() {
    this.store = load();
  }

  private persist(): void {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(STORE_FILE, JSON.stringify(this.store, null, 2), "utf8");
  }

  record(deviceId: string, patch: Omit<GatewayDeviceHeartbeat, "deviceId" | "lastSeenAt">): GatewayDeviceHeartbeat {
    const key = deviceId.trim();
    const existing = this.store.devices[key];
    const next: GatewayDeviceHeartbeat = {
      deviceId: key,
      deviceLabel: patch.deviceLabel ?? existing?.deviceLabel,
      lastSeenAt: Date.now(),
      appVersion: patch.appVersion ?? existing?.appVersion,
      simSlot: patch.simSlot ?? existing?.simSlot,
      simSubscriptionId: patch.simSubscriptionId ?? existing?.simSubscriptionId,
      simSubscriptionIds: patch.simSubscriptionIds ?? existing?.simSubscriptionIds,
      gatewayEnabled: patch.gatewayEnabled ?? existing?.gatewayEnabled,
      pendingQueue: patch.pendingQueue ?? existing?.pendingQueue,
      telebirrEnabled: patch.telebirrEnabled ?? existing?.telebirrEnabled,
      cbeEnabled: patch.cbeEnabled ?? existing?.cbeEnabled,
    };
    this.store.devices[key] = next;
    this.persist();
    return { ...next };
  }

  list(): GatewayDeviceHeartbeat[] {
    return Object.values(this.store.devices).sort((a, b) => b.lastSeenAt - a.lastSeenAt);
  }

  isOnline(device: GatewayDeviceHeartbeat, now = Date.now()): boolean {
    return now - device.lastSeenAt <= ONLINE_MS;
  }

  listWithStatus(now = Date.now()): (GatewayDeviceHeartbeat & { online: boolean })[] {
    return this.list().map((d) => ({ ...d, online: this.isOnline(d, now) }));
  }
}

export const GATEWAY_ONLINE_THRESHOLD_MS = ONLINE_MS;

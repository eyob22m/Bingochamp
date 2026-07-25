import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";
import {
  DEFAULT_DELIVERY_OPTIONS,
  type BroadcastAttachment,
  type BroadcastDeliveryOptions,
  type BroadcastInput,
  type BroadcastRecord,
  type BroadcastStatus,
  type RecurrenceInterval,
  type ScheduleMode,
} from "./types.js";
import { resolveAttachmentMeta } from "./validate.js";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../data");
const STORE_FILE = join(DATA_DIR, "broadcasts.json");

interface PersistedBroadcastStore {
  broadcasts: Record<string, BroadcastRecord>;
}

function loadStore(): PersistedBroadcastStore {
  mkdirSync(DATA_DIR, { recursive: true });
  if (!existsSync(STORE_FILE)) {
    return { broadcasts: {} };
  }
  try {
    const raw = JSON.parse(readFileSync(STORE_FILE, "utf8")) as PersistedBroadcastStore;
    const broadcasts: Record<string, BroadcastRecord> = {};
    for (const [id, record] of Object.entries(raw.broadcasts ?? {})) {
      broadcasts[id] = normalizeRecord(record);
    }
    return { broadcasts };
  } catch {
    return { broadcasts: {} };
  }
}

function normalizeRecord(raw: Partial<BroadcastRecord> & { id: string }): BroadcastRecord {
  return {
    id: raw.id,
    title: raw.title ?? "",
    textEn: raw.textEn ?? "",
    textAm: raw.textAm ?? "",
    templateId: raw.templateId ?? null,
    audienceSegment: raw.audienceSegment ?? "all",
    status: raw.status ?? "draft",
    scheduleMode: raw.scheduleMode ?? "once",
    recurrenceInterval: raw.recurrenceInterval ?? null,
    recurrenceEndsAt: raw.recurrenceEndsAt ?? null,
    recurrenceMaxRuns: raw.recurrenceMaxRuns ?? null,
    runCount: raw.runCount ?? 0,
    lastRunAt: raw.lastRunAt ?? null,
    scheduledAt: raw.scheduledAt ?? null,
    sentAt: raw.sentAt ?? null,
    createdAt: raw.createdAt ?? Date.now(),
    updatedAt: raw.updatedAt ?? Date.now(),
    createdByAdminId: raw.createdByAdminId ?? "",
    createdByEmail: raw.createdByEmail ?? "",
    recipientCount: raw.recipientCount ?? 0,
    sentCount: raw.sentCount ?? 0,
    failedCount: raw.failedCount ?? 0,
    attachment: raw.attachment ?? null,
    deliveryOptions: {
      ...DEFAULT_DELIVERY_OPTIONS,
      ...(raw.deliveryOptions ?? {}),
    },
    errorMessage: raw.errorMessage,
  };
}

function applyInput(
  existing: Partial<BroadcastRecord>,
  input: BroadcastInput
): Partial<BroadcastRecord> {
  const patch: Partial<BroadcastRecord> = { updatedAt: Date.now() };

  if (input.title !== undefined) patch.title = input.title.trim();
  if (input.textEn !== undefined) patch.textEn = input.textEn.trim();
  if (input.textAm !== undefined) patch.textAm = input.textAm.trim();
  if (input.templateId !== undefined) patch.templateId = input.templateId?.trim() || null;
  if (input.audienceSegment !== undefined) patch.audienceSegment = input.audienceSegment;
  if (input.scheduleMode !== undefined) patch.scheduleMode = input.scheduleMode;
  if (input.recurrenceInterval !== undefined) patch.recurrenceInterval = input.recurrenceInterval;
  if (input.recurrenceEndsAt !== undefined) patch.recurrenceEndsAt = input.recurrenceEndsAt;
  if (input.recurrenceMaxRuns !== undefined) patch.recurrenceMaxRuns = input.recurrenceMaxRuns;
  if (input.deliveryOptions) {
    patch.deliveryOptions = {
      ...DEFAULT_DELIVERY_OPTIONS,
      ...(existing.deliveryOptions ?? DEFAULT_DELIVERY_OPTIONS),
      ...input.deliveryOptions,
    };
  }
  if (input.attachmentId !== undefined) {
    patch.attachment = input.attachmentId
      ? (resolveAttachmentMeta(input.attachmentId) as BroadcastAttachment)
      : null;
  }

  return patch;
}

export class BroadcastStore {
  private store: PersistedBroadcastStore;

  constructor() {
    this.store = loadStore();
  }

  private persist(): void {
    writeFileSync(STORE_FILE, JSON.stringify(this.store, null, 2), "utf8");
  }

  list(): BroadcastRecord[] {
    return Object.values(this.store.broadcasts).sort((a, b) => b.createdAt - a.createdAt);
  }

  get(id: string): BroadcastRecord | undefined {
    const record = this.store.broadcasts[id];
    return record ? normalizeRecord(record) : undefined;
  }

  create(
    input: BroadcastInput,
    admin: { id: string; email: string },
    status: BroadcastStatus = "draft",
    scheduledAt: number | null = null
  ): BroadcastRecord {
    const now = Date.now();
    const scheduleMode: ScheduleMode = input.scheduleMode ?? "once";
    const recurrenceInterval: RecurrenceInterval | null =
      scheduleMode === "recurring" ? input.recurrenceInterval ?? "daily" : null;

    const record: BroadcastRecord = {
      id: randomUUID(),
      title: input.title?.trim() ?? "",
      textEn: input.textEn?.trim() ?? "",
      textAm: input.textAm?.trim() ?? "",
      templateId: input.templateId?.trim() || null,
      audienceSegment: input.audienceSegment ?? "all",
      status,
      scheduleMode,
      recurrenceInterval,
      recurrenceEndsAt: input.recurrenceEndsAt ?? null,
      recurrenceMaxRuns: input.recurrenceMaxRuns ?? null,
      runCount: 0,
      lastRunAt: null,
      scheduledAt,
      sentAt: null,
      createdAt: now,
      updatedAt: now,
      createdByAdminId: admin.id,
      createdByEmail: admin.email,
      recipientCount: 0,
      sentCount: 0,
      failedCount: 0,
      attachment: input.attachmentId ? resolveAttachmentMeta(input.attachmentId) : null,
      deliveryOptions: {
        ...DEFAULT_DELIVERY_OPTIONS,
        ...input.deliveryOptions,
      },
    };
    this.store.broadcasts[record.id] = record;
    this.persist();
    return record;
  }

  update(id: string, input: BroadcastInput): BroadcastRecord | null {
    const existing = this.store.broadcasts[id];
    if (!existing) return null;
    if (existing.status !== "draft" && existing.status !== "scheduled") {
      return null;
    }
    const normalized = normalizeRecord(existing);
    const patch = applyInput(normalized, input);
    let status = normalized.status;
    let scheduledAt = normalized.scheduledAt;

    if (input.scheduledAt !== undefined) {
      scheduledAt = input.scheduledAt;
      if (scheduledAt && scheduledAt > Date.now() && normalized.status === "draft") {
        status = "scheduled";
      }
      if (!scheduledAt && normalized.status === "scheduled") {
        status = "draft";
      }
    }

    const updated: BroadcastRecord = normalizeRecord({
      ...normalized,
      ...patch,
      status,
      scheduledAt,
    });
    this.store.broadcasts[id] = updated;
    this.persist();
    return updated;
  }

  setStatus(
    id: string,
    status: BroadcastStatus,
    patch: Partial<
      Pick<
        BroadcastRecord,
        | "scheduledAt"
        | "sentAt"
        | "lastRunAt"
        | "runCount"
        | "recipientCount"
        | "sentCount"
        | "failedCount"
        | "errorMessage"
      >
    > = {}
  ): BroadcastRecord | null {
    const existing = this.store.broadcasts[id];
    if (!existing) return null;
    const updated: BroadcastRecord = normalizeRecord({
      ...existing,
      ...patch,
      status,
      updatedAt: Date.now(),
    });
    this.store.broadcasts[id] = updated;
    this.persist();
    return updated;
  }

  schedule(id: string, scheduledAt: number, input?: BroadcastInput): BroadcastRecord | null {
    const existing = this.store.broadcasts[id];
    if (!existing || (existing.status !== "draft" && existing.status !== "scheduled")) {
      return null;
    }
    const merged = normalizeRecord({
      ...existing,
      ...(input ? applyInput(existing, input) : {}),
      scheduledAt,
      status: "scheduled",
      updatedAt: Date.now(),
    });
    this.store.broadcasts[id] = merged;
    this.persist();
    return merged;
  }

  cancel(id: string): BroadcastRecord | null {
    const existing = this.store.broadcasts[id];
    if (!existing || existing.status !== "scheduled") return null;
    return this.setStatus(id, "cancelled", { scheduledAt: null });
  }

  delete(id: string): boolean {
    const existing = this.store.broadcasts[id];
    if (!existing) return false;
    if (!["draft", "cancelled", "failed", "completed", "sent"].includes(existing.status)) {
      return false;
    }
    delete this.store.broadcasts[id];
    this.persist();
    return true;
  }

  listDueScheduled(now = Date.now()): BroadcastRecord[] {
    return Object.values(this.store.broadcasts)
      .map((b) => normalizeRecord(b))
      .filter((b) => b.status === "scheduled" && b.scheduledAt !== null && b.scheduledAt <= now);
  }
}

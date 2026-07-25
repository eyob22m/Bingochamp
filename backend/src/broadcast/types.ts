import type { AudienceSegment } from "../messaging/types.js";

export type { AudienceSegment };

export type BroadcastStatus =
  | "draft"
  | "scheduled"
  | "sending"
  | "sent"
  | "failed"
  | "cancelled"
  | "completed";

export type ScheduleMode = "once" | "recurring";
export type RecurrenceInterval = "daily" | "weekly" | "monthly";

export interface BroadcastAttachment {
  id: string;
  fileName: string;
  mime: string;
  kind: "image" | "document" | "video";
  size: number;
}

export interface BroadcastDeliveryOptions {
  silent: boolean;
  linkPreview: boolean;
}

export interface BroadcastRecord {
  id: string;
  title: string;
  textEn: string;
  textAm: string;
  /** When set, campaign sends this template instead of inline textEn/textAm. */
  templateId: string | null;
  audienceSegment: AudienceSegment;
  status: BroadcastStatus;
  scheduleMode: ScheduleMode;
  recurrenceInterval: RecurrenceInterval | null;
  recurrenceEndsAt: number | null;
  recurrenceMaxRuns: number | null;
  runCount: number;
  lastRunAt: number | null;
  scheduledAt: number | null;
  sentAt: number | null;
  createdAt: number;
  updatedAt: number;
  createdByAdminId: string;
  createdByEmail: string;
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  attachment: BroadcastAttachment | null;
  deliveryOptions: BroadcastDeliveryOptions;
  errorMessage?: string;
}

export interface BroadcastInput {
  title?: string;
  textEn?: string;
  textAm?: string;
  templateId?: string | null;
  audienceSegment?: AudienceSegment;
  scheduledAt?: number | null;
  scheduleMode?: ScheduleMode;
  recurrenceInterval?: RecurrenceInterval | null;
  recurrenceEndsAt?: number | null;
  recurrenceMaxRuns?: number | null;
  attachmentId?: string | null;
  deliveryOptions?: Partial<BroadcastDeliveryOptions>;
}

export const DEFAULT_DELIVERY_OPTIONS: BroadcastDeliveryOptions = {
  silent: false,
  linkPreview: false,
};

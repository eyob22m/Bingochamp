export type MessagingHubTab = "dashboard" | "campaigns" | "templates" | "delivery" | "engage";

export interface MessagingHubTabDef {
  id: MessagingHubTab;
  label: string;
  description: string;
}

export interface DeliveryLogRow {
  id: string;
  sentAt: number;
  status: "sent" | "failed";
  source: string;
  sourceTitle?: string;
  sourceId?: string;
}

export interface BroadcastSummary {
  id: string;
  title: string;
  status: string;
  scheduledAt: number | null;
  sentAt: number | null;
  sentCount: number;
  failedCount: number;
  recipientCount: number;
  scheduleMode?: string;
  recurrenceInterval?: string | null;
}

export interface MessagingDashboardMetrics {
  messagesSent: number;
  delivered: number;
  failed: number;
  deliveryRate: number;
  last24h: number;
  openRate: number;
  clickRate: number;
  gamesJoined: number;
  depositsAfterMessage: number;
  revenueGenerated: number;
}

export interface CtrTrendPoint {
  label: string;
  key: string;
  value: number;
}

export interface VolumePoint {
  label: string;
  key: string;
  sent: number;
  failed: number;
  total: number;
}

export interface SuccessRatePoint {
  label: string;
  rate: number;
}

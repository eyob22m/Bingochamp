import type { AdminStore } from "../admin/AdminStore.js";
import type { EmailNotificationConfig } from "../admin/types.js";

export interface ResolvedSmtpConfig {
  enabled: boolean;
  recipientEmail: string;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

function envOr(value: string, fallback: string): string {
  return value.trim() || fallback;
}

export function defaultEmailNotifications(): EmailNotificationConfig {
  return {
    enabled: false,
    recipientEmail: "",
    smtpHost: process.env.SMTP_HOST?.trim() ?? "",
    smtpPort: Number(process.env.SMTP_PORT) || 587,
    smtpSecure: process.env.SMTP_SECURE === "true",
    smtpUser: process.env.SMTP_USER?.trim() ?? "",
    smtpPass: process.env.SMTP_PASS?.trim() ?? "",
    fromEmail: process.env.SMTP_FROM?.trim() ?? "",
  };
}

export function resolveEmailConfig(
  adminStore: AdminStore,
  override?: Partial<EmailNotificationConfig>
): ResolvedSmtpConfig {
  const stored = { ...adminStore.getSettings().emailNotifications, ...override };
  const superAdminEmail =
    adminStore.listAdmins().find((a) => a.role === "super_admin" && a.active !== false)?.email ?? "";

  const host = envOr(stored.smtpHost, process.env.SMTP_HOST?.trim() ?? "");
  const user = envOr(stored.smtpUser, process.env.SMTP_USER?.trim() ?? "");
  const pass = envOr(stored.smtpPass, process.env.SMTP_PASS?.trim() ?? "");
  const from = envOr(stored.fromEmail, process.env.SMTP_FROM?.trim() ?? user);
  const recipient = envOr(stored.recipientEmail, process.env.NOTIFY_EMAIL?.trim() ?? superAdminEmail);

  return {
    enabled: stored.enabled,
    recipientEmail: recipient,
    host,
    port: stored.smtpPort || Number(process.env.SMTP_PORT) || 587,
    secure: stored.smtpSecure ?? process.env.SMTP_SECURE === "true",
    user,
    pass,
    from: from || recipient,
  };
}

export function isSmtpConfigured(config: ResolvedSmtpConfig): boolean {
  return Boolean(config.host && config.user && config.pass && config.from && config.recipientEmail);
}

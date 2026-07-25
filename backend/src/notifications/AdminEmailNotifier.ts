import type { AdminStore } from "../admin/AdminStore.js";
import type { SecurityEvent } from "../admin/types.js";
import type { DepositRequest, WithdrawalRequest } from "../wallet/types.js";
import { EmailService } from "./EmailService.js";
import { isSmtpConfigured, resolveEmailConfig } from "./emailConfig.js";

export class AdminEmailNotifier {
  private emailService = new EmailService();

  constructor(private adminStore: AdminStore) {}

  private async send(subject: string, body: string): Promise<void> {
    const config = resolveEmailConfig(this.adminStore);
    if (!config.enabled || !isSmtpConfigured(config)) return;

    try {
      await this.emailService.send(config, subject, body);
    } catch (err) {
      console.error("[email] Failed to send admin notification:", err instanceof Error ? err.message : err);
    }
  }

  async sendTestEmail(): Promise<void> {
    const config = resolveEmailConfig(this.adminStore);
    if (!isSmtpConfigured(config)) {
      throw new Error("Configure SMTP host, user, password, from address, and notification email first.");
    }
    await this.emailService.send(
      config,
      "Bingo Champ — test notification",
      `This is a test alert from Bingo Champ.\n\nNotifications will be sent to: ${config.recipientEmail}`
    );
  }

  notifyDeposit(request: DepositRequest): void {
    const notif = this.adminStore.getSettings().notifications;
    if (!notif.depositAlerts) return;

    const large = request.amount >= notif.largeTransactionThreshold;
    const subject = large ? "Large deposit pending approval" : "New deposit pending approval";
    const body = [
      `A player submitted a deposit request.`,
      ``,
      `Player: ${request.playerName} (${request.playerId})`,
      `Amount: ${request.amount} ETB`,
      `Method: ${request.method}`,
      request.transactionReference ? `Reference: ${request.transactionReference}` : "",
      ``,
      `Review it in the admin dashboard under Finance.`,
    ]
      .filter(Boolean)
      .join("\n");

    void this.send(subject, body);
  }

  notifyWithdrawal(request: WithdrawalRequest, playerName?: string): void {
    const notif = this.adminStore.getSettings().notifications;
    if (!notif.withdrawalAlerts) return;

    const large = request.amount >= notif.largeTransactionThreshold;
    const subject = large ? "Large withdrawal pending payout" : "New withdrawal pending payout";
    const body = [
      `A player requested a withdrawal.`,
      ``,
      `Player: ${playerName ?? request.playerId}`,
      `Amount: ${request.amount} ETB`,
      `Method: ${request.method}`,
      `Receiver: ${request.receiverNumber}`,
      ``,
      `Review it in the admin dashboard under Finance.`,
    ].join("\n");

    void this.send(subject, body);
  }

  notifySecurity(event: SecurityEvent): void {
    const notif = this.adminStore.getSettings().notifications;
    if (event.severity === "low") return;
    if (event.type === "fraud_alert" && !notif.fraudAlerts) return;
    if (event.type !== "fraud_alert" && !notif.securityAlerts) return;

    const subject =
      event.type === "fraud_alert"
        ? "Bingo Champ fraud alert"
        : event.type === "rate_limit"
          ? "Bingo Champ security alert — rate limit"
          : "Bingo Champ security alert";

    const body = [
      event.message,
      event.ip ? `IP: ${event.ip}` : "",
      ``,
      `Open the Security page in the admin dashboard for details.`,
    ]
      .filter(Boolean)
      .join("\n");

    void this.send(subject, body);
  }
}

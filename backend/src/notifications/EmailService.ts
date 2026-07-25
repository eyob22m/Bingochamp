import nodemailer from "nodemailer";
import type { ResolvedSmtpConfig } from "./emailConfig.js";

export class EmailService {
  private static friendlySmtpError(err: unknown): Error {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("535") || msg.includes("BadCredentials") || msg.includes("Username and Password not accepted")) {
      return new Error(
        "Gmail rejected the SMTP login. Use your full Gmail address as the username and a 16-character App Password (not your normal Gmail password). Create one at https://myaccount.google.com/apppasswords — 2-Step Verification must be enabled first."
      );
    }
    if (msg.includes("EAUTH") || msg.includes("Authentication")) {
      return new Error(`SMTP authentication failed: ${msg}`);
    }
    return err instanceof Error ? err : new Error(msg);
  }

  async send(config: ResolvedSmtpConfig, subject: string, text: string): Promise<void> {
    const transport = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: { user: config.user.trim(), pass: config.pass.replace(/\s/g, "") },
      ...(config.host.includes("gmail.com") && !config.secure
        ? { requireTLS: true }
        : {}),
    });

    try {
      await transport.sendMail({
        from: config.from,
        to: config.recipientEmail,
        subject,
        text,
        html: `<div style="font-family:sans-serif;line-height:1.5;color:#111">${text
          .split("\n")
          .map((line) => `<p style="margin:0 0 8px">${line.replace(/</g, "&lt;")}</p>`)
          .join("")}</div>`,
      });
    } catch (err) {
      throw EmailService.friendlySmtpError(err);
    }
  }
}

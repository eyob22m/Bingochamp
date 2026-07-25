import type { PaymentMethod } from "../wallet/types.js";

export type BotWalletStep =
  | "deposit_amount"
  | "deposit_proof"
  | "deposit_method"
  | "withdraw_amount"
  | "withdraw_phone";

export interface BotWalletSession {
  step: BotWalletStep;
  amount?: number;
  method?: PaymentMethod;
  proofText?: string;
  updatedAt: number;
}

const SESSION_TTL_MS = 30 * 60 * 1000;

/** In-memory chatbox deposit/withdraw conversation state (per Telegram chat). */
export class BotWalletSessions {
  private readonly sessions = new Map<string, BotWalletSession>();

  get(chatId: string): BotWalletSession | undefined {
    const session = this.sessions.get(chatId);
    if (!session) return undefined;
    if (Date.now() - session.updatedAt > SESSION_TTL_MS) {
      this.sessions.delete(chatId);
      return undefined;
    }
    return session;
  }

  set(chatId: string, session: Omit<BotWalletSession, "updatedAt">): BotWalletSession {
    const next: BotWalletSession = { ...session, updatedAt: Date.now() };
    this.sessions.set(chatId, next);
    return next;
  }

  clear(chatId: string): void {
    this.sessions.delete(chatId);
  }
}

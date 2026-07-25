export type PaymentMethod = "TeleBirr" | "CBE" | (string & {});

export type DepositStatus = "pending" | "approved" | "rejected";

/** Withdrawal queue lifecycle — `paying` = merchant phone claimed for TeleBirr payout */
export type WithdrawalStatus = "pending" | "paying" | "approved" | "rejected";

export type DepositVerificationStatus =
  | "pending"
  | "processing"
  | "verified"
  | "failed"
  | "manual";

export interface WalletTransaction {
  id: string;
  type: "deposit" | "withdraw" | "game_win" | "game_loss" | "referral_bonus" | "jackpot_entry" | "jackpot_prize" | "deposit_bonus";
  amount: number;
  method?: string;
  status?: DepositStatus;
  depositRequestId?: string;
  note?: string;
  createdAt: number;
  /** Platform rake on this stake (recorded on every game_loss / stake row). */
  rake?: number;
  /** Room where the game transaction occurred. */
  roomId?: string;
  /** Dedup key for lobby stake debit/refund retries (persisted). */
  idempotencyKey?: string;
}

export interface DepositRequest {
  id: string;
  playerId: string;
  playerName: string;
  amount: number;
  method: PaymentMethod;
  status: DepositStatus;
  proofFile: string;
  proofMime: string;
  createdAt: number;
  reviewedAt?: number;
  reviewNote?: string;
  /** Optional reference pasted by player (FT number, Telebirr txn ID, receipt URL). */
  transactionReference?: string;
  verificationStatus?: DepositVerificationStatus;
  providerVerified?: boolean;
  extractedTxId?: string;
  extractedAmount?: number;
  verificationNote?: string;
  verifiedAt?: number;
  verificationRequestId?: string;
}

export interface PaymentAccountPublic {
  id: string;
  label: string;
  method: string;
  account: string;
  name: string;
}

export interface PaymentConfig {
  accounts: PaymentAccountPublic[];
  teleBirr: { account: string; name: string };
  cbe: { account: string; name: string };
}

export interface WalletSnapshot {
  balance: number;
  withdrawableBalance: number;
  bonusBalance: number;
  transactions: WalletTransaction[];
  pendingDeposits: DepositRequest[];
  /** Sum of all game_win + jackpot_prize credits for this player. */
  totalWon?: number;
  /** False until player has any approved deposit. */
  withdrawalsUnlocked?: boolean;
  minDepositToUnlock?: number;
}

export interface WithdrawalRequest {
  id: string;
  playerId: string;
  amount: number;
  method: string;
  receiverNumber?: string;
  status: WithdrawalStatus;
  createdAt: number;
  reviewedAt?: number;
  reviewNote?: string;
  /** Gateway device that claimed this payout (status paying) */
  claimedByDeviceId?: string;
  claimedAt?: number;
  /** SMS-verified payout reference when auto-matched from merchant phone */
  payoutTxnId?: string;
  verificationStatus?: "pending" | "verified" | "manual";
  verifiedAt?: number;
}

/** Audit trail for deposit submissions (fraud tracking). */
export interface DepositAttemptRecord {
  id: string;
  playerId: string;
  amount: number;
  method: string;
  transactionReference?: string;
  ip?: string;
  deviceId?: string;
  success: boolean;
  reason?: string;
  depositId?: string;
  createdAt: number;
}

export interface WalletSecurityEvent {
  id: string;
  type: "fraud_alert" | "rate_limit" | "withdrawal_2fa_required";
  playerId: string;
  detail: string;
  ip?: string;
  deviceId?: string;
  createdAt: number;
}

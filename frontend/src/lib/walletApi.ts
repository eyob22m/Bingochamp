/** API base URL — mirrors socket URL logic. */
import { getBackendUrl } from "./backendUrl";

export function getApiUrl(): string {
  return getBackendUrl();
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
  payoutRules?: {
    minDeposit?: number;
    maxDeposit?: number;
    minWithdrawal?: number;
    maxWithdrawal?: number;
    minDepositToUnlock?: number;
    depositsEnabled?: boolean;
    withdrawalsEnabled?: boolean;
  };
}

export type DepositStatus = "pending" | "approved" | "rejected";

export interface WalletTransaction {
  id: string;
  type: "deposit" | "withdraw" | "game_win" | "game_loss" | "referral_bonus" | "jackpot_entry" | "jackpot_prize" | "deposit_bonus";
  amount: number;
  bonus?: number;
  method?: string;
  status?: DepositStatus;
  depositRequestId?: string;
  note?: string;
  createdAt: number;
}

export interface DepositRequest {
  id: string;
  playerId: string;
  playerName: string;
  amount: number;
  method: string;
  status: DepositStatus;
  proofFile: string;
  proofMime: string;
  createdAt: number;
  reviewedAt?: number;
  reviewNote?: string;
  transactionReference?: string;
  verificationStatus?: string;
  verificationNote?: string;
  extractedTxId?: string;
  providerVerified?: boolean;
}

export interface WalletSnapshot {
  balance: number;
  withdrawableBalance: number;
  bonusBalance?: number;
  transactions: WalletTransaction[];
  pendingDeposits: DepositRequest[];
  /** Lifetime bingo + jackpot winnings (ETB). */
  totalWon?: number;
  /** First-deposit unlock threshold (ETB). 0 = rule disabled. */
  minDepositToUnlock?: number;
  /** False until player has any approved deposit (minDepositToUnlock is claim CTA amount; 0 disables lock). */
  withdrawalsUnlocked?: boolean;
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }
  return data;
}

export async function fetchWallet(playerId: string): Promise<WalletSnapshot> {
  const res = await fetch(
    `${getApiUrl()}/api/wallet?playerId=${encodeURIComponent(playerId)}`
  );
  return parseJson(res);
}

export async function fetchPaymentConfig(): Promise<PaymentConfig> {
  const res = await fetch(`${getApiUrl()}/api/wallet/config`);
  return parseJson(res);
}

export async function submitDepositRequest(params: {
  playerId: string;
  playerName: string;
  amount: number;
  method: string;
  transactionReference: string;
  proofBase64?: string;
  proofMime?: string;
  referralCode?: string;
  initData?: string;
}): Promise<{ request: DepositRequest; snapshot: WalletSnapshot }> {
  const res = await fetch(`${getApiUrl()}/api/wallet/deposit-request`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  return parseJson(res);
}

export async function submitWithdraw(params: {
  playerId: string;
  amount: number;
  method: string;
  receiverNumber: string;
}): Promise<WalletSnapshot> {
  const res = await fetch(`${getApiUrl()}/api/wallet/withdraw`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = await parseJson<{ snapshot: WalletSnapshot }>(res);
  return data.snapshot;
}

export async function adjustWalletBalance(params: {
  playerId: string;
  delta: number;
  type: "game_win" | "game_loss";
  note?: string;
}): Promise<WalletSnapshot> {
  const res = await fetch(`${getApiUrl()}/api/wallet/adjust`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = await parseJson<{ snapshot: WalletSnapshot }>(res);
  return data.snapshot;
}

export function proofUrl(requestId: string): string {
  return `${getApiUrl()}/api/wallet/proof/${encodeURIComponent(requestId)}`;
}

export interface ReferralStats {
  inviteCount: number;
  bonusesPaid: number;
  totalEarned: number;
  pendingInvites: number;
  minDepositEtb: number;
  bonusEtb: number;
  referralBonusEnabled?: boolean;
  referralCode: string;
}

export async function attachReferral(
  playerId: string,
  referralCode: string,
  initData?: string
): Promise<{ ok: boolean; referrerId?: string }> {
  const res = await fetch(`${getApiUrl()}/api/wallet/referral/attach`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, referralCode, initData }),
  });
  return parseJson(res);
}

export async function fetchReferralStats(playerId: string): Promise<ReferralStats> {
  const res = await fetch(
    `${getApiUrl()}/api/wallet/referral/stats?playerId=${encodeURIComponent(playerId)}`
  );
  return parseJson(res);
}

export async function prepareReferralShare(
  shareText: string,
  initData: string
): Promise<{ preparedId: string; botHandle: string }> {
  const res = await fetch(`${getApiUrl()}/api/wallet/referral/share`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ shareText, initData }),
  });
  return parseJson(res);
}

export async function fetchAdminDeposits(
  adminKey: string,
  status: DepositStatus = "pending"
): Promise<DepositRequest[]> {
  const res = await fetch(
    `${getApiUrl()}/api/wallet/admin/deposits?status=${status}`,
    { headers: { "X-Admin-Key": adminKey } }
  );
  return parseJson(res);
}

export async function approveDeposit(
  adminKey: string,
  requestId: string
): Promise<DepositRequest> {
  const res = await fetch(`${getApiUrl()}/api/wallet/admin/deposits/${requestId}/approve`, {
    method: "POST",
    headers: { "X-Admin-Key": adminKey },
  });
  const data = await parseJson<{ request: DepositRequest }>(res);
  return data.request;
}

export async function rejectDeposit(
  adminKey: string,
  requestId: string,
  note?: string
): Promise<DepositRequest> {
  const res = await fetch(`${getApiUrl()}/api/wallet/admin/deposits/${requestId}/reject`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Admin-Key": adminKey },
    body: JSON.stringify({ note }),
  });
  const data = await parseJson<{ request: DepositRequest }>(res);
  return data.request;
}

export type ReceivedTransferProvider = "telebirr" | "cbe";

export type ReceivedTransferStatus = "unclaimed" | "claimed" | "expired" | "rejected";

export interface ReceivedTransfer {
  id: string;
  provider: ReceivedTransferProvider;
  txnId: string;
  amountEtb: number;
  rawSmsBody: string;
  smsSender?: string;
  receivedAt: number;
  parsedAt: number;
  status: ReceivedTransferStatus;
  claimedBy?: string;
  claimedAt?: number;
  depositId?: string;
  sourceDevice?: string;
}

export interface ReceivedTransferStats {
  total: number;
  unclaimed: number;
  claimed: number;
  expired: number;
  rejected: number;
  telebirr: number;
  cbe: number;
}

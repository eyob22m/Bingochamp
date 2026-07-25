import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import type { WalletStore } from "../wallet/WalletStore.js";
import type { DepositRequest } from "../wallet/types.js";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../data");
const STORE_FILE = join(DATA_DIR, "referral-store.json");

export const REFERRAL_MIN_DEPOSIT_ETB = 50;
export const REFERRAL_BONUS_ETB = 50;

export interface ReferralBonusSettings {
  enabled: boolean;
  bonusAmount: number;
  minDeposit: number;
}

export const DEFAULT_REFERRAL_BONUS_SETTINGS: ReferralBonusSettings = {
  enabled: true,
  bonusAmount: REFERRAL_BONUS_ETB,
  minDeposit: REFERRAL_MIN_DEPOSIT_ETB,
};

export interface ReferralRecord {
  refereeId: string;
  referrerId: string;
  attachedAt: number;
  bonusPaid: boolean;
  bonusPaidAt?: number;
  qualifyingDepositId?: string;
  bonusAmount?: number;
}

interface PersistedReferralStore {
  byReferee: Record<string, ReferralRecord>;
}

function loadStore(): PersistedReferralStore {
  mkdirSync(DATA_DIR, { recursive: true });
  if (!existsSync(STORE_FILE)) {
    return { byReferee: {} };
  }
  try {
    const raw = JSON.parse(readFileSync(STORE_FILE, "utf8")) as PersistedReferralStore;
    return { byReferee: raw.byReferee ?? {} };
  } catch {
    return { byReferee: {} };
  }
}

export class ReferralStore {
  private store: PersistedReferralStore;
  private settingsProvider: () => ReferralBonusSettings = () => DEFAULT_REFERRAL_BONUS_SETTINGS;

  constructor() {
    this.store = loadStore();
  }

  setSettingsProvider(provider: () => ReferralBonusSettings): void {
    this.settingsProvider = provider;
  }

  getPublicConfig(): { enabled: boolean; bonusEtb: number; minDepositEtb: number } {
    const settings = this.settingsProvider();
    return {
      enabled: settings.enabled,
      bonusEtb: settings.bonusAmount,
      minDepositEtb: settings.minDeposit,
    };
  }

  private getSettings(): ReferralBonusSettings {
    return this.settingsProvider();
  }

  private persist(): void {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(STORE_FILE, JSON.stringify(this.store, null, 2), "utf8");
  }

  /** ref_8921832268 or ref_tg_8921832268 → tg_8921832268 */
  resolveReferrerId(referralCode: string): string | null {
    const code = referralCode.trim();
    if (!code.startsWith("ref_")) return null;
    const idPart = code.slice(4);
    if (!idPart) return null;
    return idPart.startsWith("tg_") ? idPart : `tg_${idPart}`;
  }

  attachReferrer(
    refereeId: string,
    referralCode: string,
    wallet?: WalletStore
  ): { ok: boolean; referrerId?: string; error?: string } {
    const referrerId = this.resolveReferrerId(referralCode);
    if (!referrerId) return { ok: false, error: "Invalid referral code." };
    if (referrerId === refereeId) return { ok: false, error: "You cannot use your own referral link." };
    if (this.store.byReferee[refereeId]) {
      if (wallet) this.awardBonusIfEligible(refereeId, wallet);
      return { ok: true, referrerId: this.store.byReferee[refereeId].referrerId };
    }

    this.store.byReferee[refereeId] = {
      refereeId,
      referrerId,
      attachedAt: Date.now(),
      bonusPaid: false,
    };
    this.persist();
    if (wallet) this.awardBonusIfEligible(refereeId, wallet);
    return { ok: true, referrerId };
  }

  /** If referee already deposited before attach ran, still pay the referrer once. */
  awardBonusIfEligible(refereeId: string, wallet: WalletStore): { referrerId: string; bonusAmount: number } | null {
    const settings = this.getSettings();
    if (!settings.enabled) return null;

    const record = this.store.byReferee[refereeId];
    if (!record || record.bonusPaid) return null;

    const qualifying = wallet
      .listDeposits("approved")
      .filter((d) => d.playerId === refereeId && d.amount >= settings.minDeposit)
      .sort((a, b) => (a.reviewedAt ?? a.createdAt) - (b.reviewedAt ?? b.createdAt));

    if (qualifying.length === 0) return null;
    return this.processDepositBonus(qualifying[0], wallet);
  }

  getReferrer(refereeId: string): string | null {
    return this.store.byReferee[refereeId]?.referrerId ?? null;
  }

  getReferrals(referrerId: string): ReferralRecord[] {
    return Object.values(this.store.byReferee)
      .filter((r) => r.referrerId === referrerId)
      .map((r) => ({ ...r }))
      .sort((a, b) => b.attachedAt - a.attachedAt);
  }

  processDepositBonus(
    deposit: DepositRequest,
    wallet: WalletStore,
    minDeposit?: number,
    bonusAmount?: number
  ): { referrerId: string; bonusAmount: number } | null {
    const settings = this.getSettings();
    if (!settings.enabled) return null;

    const min = minDeposit ?? settings.minDeposit;
    const bonus = bonusAmount ?? settings.bonusAmount;
    if (deposit.status !== "approved" || deposit.amount < min) return null;

    const record = this.store.byReferee[deposit.playerId];
    if (!record || record.bonusPaid) return null;

    wallet.creditReferralBonus(record.referrerId, bonus, {
      refereeId: deposit.playerId,
      depositId: deposit.id,
      depositAmount: deposit.amount,
    });

    record.bonusPaid = true;
    record.bonusPaidAt = Date.now();
    record.qualifyingDepositId = deposit.id;
    record.bonusAmount = bonus;
    this.persist();

    return { referrerId: record.referrerId, bonusAmount: bonus };
  }

  getStats(playerId: string): {
    inviteCount: number;
    bonusesPaid: number;
    totalEarned: number;
    pendingInvites: number;
  } {
    const invites = Object.values(this.store.byReferee).filter((r) => r.referrerId === playerId);
    const paid = invites.filter((r) => r.bonusPaid);
    return {
      inviteCount: invites.length,
      bonusesPaid: paid.length,
      totalEarned: paid.reduce((sum, r) => sum + (r.bonusAmount ?? this.getSettings().bonusAmount), 0),
      pendingInvites: invites.filter((r) => !r.bonusPaid).length,
    };
  }
}

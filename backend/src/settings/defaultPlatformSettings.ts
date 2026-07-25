import type { PlatformSettings } from "../admin/types.js";
import { defaultPaymentAccounts } from "../paymentAccounts.js";
import { defaultHeaderAds } from "../headerAds.js";
import { defaultJackpotConfig } from "../jackpot/types.js";
import { defaultLeaderboardRewards } from "../leaderboard/rewards.js";
import { defaultEmailNotifications } from "../notifications/emailConfig.js";
import { normalizePaymentVerificationSettings } from "../payments/verification-engine/types.js";
import { defaultWinPatterns } from "../winPatterns.js";
import { DEFAULT_ROOM_CONFIG } from "../types.js";
import { DEFAULT_VOICE_CALLOUTS } from "../voiceCallouts.js";
import { defaultMiniAppContent } from "../miniAppContent/normalize.js";
import { DEFAULT_FEATURE_FLAGS } from "../featureFlags.js";


export function buildDefaultPlatformSettings(): PlatformSettings {
  const teleBirrAccount = process.env.TELEBIRR_ACCOUNT?.trim() || "0900208300";
  const teleBirrName = process.env.TELEBIRR_NAME?.trim() || "Bingo Champ";
  const cbeAccount = process.env.CBE_ACCOUNT?.trim() || "1000123456789";
  const cbeName = process.env.CBE_NAME?.trim() || "Bingo Champ PLC";
  const smsGatewayConfigured = Boolean(process.env.SMS_GATEWAY_SECRET?.trim());

  return {
    maintenanceMode: false,
    maintenanceMessage: "",
    maintenanceAllowlist: [],
    featureFlags: { ...DEFAULT_FEATURE_FLAGS },
    defaultRoomConfig: { ...DEFAULT_ROOM_CONFIG },
    gameTimers: {
      callIntervalMs: 3000,
      tickIntervalMs: 500,
    },
    payoutRules: {
      minDeposit: 10,
      maxDeposit: 10000,
      minWithdrawal: 50,
      maxWithdrawal: 50000,
      withdrawalFeePercent: 0,
      autoApproveDepositLimit: 0,
      depositsEnabled: true,
      withdrawalsEnabled: true,
      minDepositToUnlock: 100,
      autoPayoutEnabled: false,
      autoPayoutMaxEtb: 0,
    },
    platform: {
      platformName: "Bingo Champ",
      supportEmail: "support@bingochamp.com",
      currency: "ETB",
      defaultPlayerBalance: 100,
      maxCardsPerPlayer: 4,
      depositBonusEnabled: false,
      depositBonusPercent: 10,
      depositBonusMinAmount: 200,
      referralBonusEnabled: true,
      referralBonusAmount: 50,
      referralBonusMinDeposit: 50,
    },
    notifications: {
      depositAlerts: true,
      withdrawalAlerts: true,
      fraudAlerts: true,
      gameAlerts: true,
      maintenanceAlerts: true,
      securityAlerts: true,
      largeTransactionThreshold: 1000,
    },
    emailNotifications: defaultEmailNotifications(),
    paymentAccounts: defaultPaymentAccounts({
      teleBirr: { account: teleBirrAccount, name: teleBirrName },
      cbe: { account: cbeAccount, name: cbeName },
    }),
    paymentVerification: normalizePaymentVerificationSettings({
      enabled: smsGatewayConfigured,
      autoApproveEnabled: smsGatewayConfigured,
    }),
    headerAds: defaultHeaderAds(),
    jackpot: defaultJackpotConfig(),
    leaderboardRewards: defaultLeaderboardRewards(),
    winPatterns: defaultWinPatterns(),
    voiceCallouts: { ...DEFAULT_VOICE_CALLOUTS },
    miniAppContent: defaultMiniAppContent(),
  };
}


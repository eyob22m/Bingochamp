import type { HeaderAdsConfig } from "../headerAds.js";
import type { MiniAppContentConfig } from "../miniAppContent/types.js";
import type { RoomConfig } from "../types.js";
import type { JackpotConfig } from "../jackpot/types.js";
import type { LeaderboardRewardsConfig } from "../leaderboard/rewards.js";
import type { WinPatternsConfig } from "../winPatterns.js";

export type AdminRole = "super_admin" | "finance" | "moderator" | "viewer";

export const ROLE_PERMISSIONS: Record<AdminRole, string[]> = {
  super_admin: ["*"],
  finance: ["wallet.*", "analytics.read", "users.read"],
  moderator: ["games.*", "rooms.*", "users.*", "monitor.read", "broadcast.*"],
  viewer: ["*.read"],
};

export const ROLE_DESCRIPTIONS: Record<AdminRole, string> = {
  super_admin: "Full platform access — all modules, settings, and administrator management",
  finance: "Wallet approvals, ledger, analytics, and read-only player profiles",
  moderator: "Games, rooms, player moderation, and live monitoring",
  viewer: "Read-only access to dashboard sections (no write actions)",
};

export interface PermissionCatalogEntry {
  id: string;
  label: string;
  group: string;
  check: string;
}

export const PERMISSION_CATALOG: PermissionCatalogEntry[] = [
  { id: "dashboard", label: "Overview dashboard", group: "General", check: "*.read" },
  { id: "notifications", label: "Notifications", group: "General", check: "*.read" },
  { id: "security", label: "Security center", group: "General", check: "*.read" },
  { id: "activity", label: "Activity logs", group: "General", check: "*.read" },
  { id: "settings_view", label: "System settings (view)", group: "General", check: "*.read" },
  { id: "admins_view", label: "Administrators (view)", group: "Administration", check: "*.read" },
  { id: "settings_edit", label: "System settings (edit)", group: "Administration", check: "*" },
  { id: "admins_manage", label: "Manage administrators", group: "Administration", check: "*" },
  { id: "monitor", label: "Live monitoring", group: "Operations", check: "monitor.read" },
  { id: "games_view", label: "Games & history (view)", group: "Games", check: "games.read" },
  { id: "games_manage", label: "Games (create & control)", group: "Games", check: "games.*" },
  { id: "rooms_view", label: "Rooms (view)", group: "Games", check: "rooms.read" },
  { id: "rooms_manage", label: "Rooms (configure)", group: "Games", check: "rooms.*" },
  { id: "users_view", label: "Players (view)", group: "Users", check: "users.read" },
  { id: "users_manage", label: "Players (suspend & manage)", group: "Users", check: "users.*" },
  { id: "wallet_view", label: "Wallet & finance (view)", group: "Finance", check: "wallet.read" },
  { id: "wallet_manage", label: "Deposits & payouts (approve)", group: "Finance", check: "wallet.*" },
  { id: "sms_gateway", label: "SMS gateway monitor", group: "Finance", check: "wallet.read" },
  { id: "analytics", label: "Financial dashboard", group: "Finance", check: "analytics.read" },
  { id: "broadcast_view", label: "Player broadcasts (view)", group: "Operations", check: "broadcast.read" },
  { id: "broadcast_manage", label: "Player broadcasts (send & schedule)", group: "Operations", check: "broadcast.*" },
];

export function roleHasPermission(role: AdminRole, permission: string): boolean {
  const perms = ROLE_PERMISSIONS[role];
  if (perms.includes("*")) return true;
  if (perms.includes(permission)) return true;
  const [group, action] = permission.split(".");
  if (perms.includes(`${group}.*`)) return true;
  if (perms.includes("*.read") && action === "read") return true;
  return false;
}

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: AdminRole;
  passwordHash: string;
  active: boolean;
  createdAt: number;
  lastLoginAt: number | null;
}

export interface AdminSession {
  token: string;
  adminId: string;
  expiresAt: number;
}

export interface AuditLogEntry {
  id: string;
  adminId: string;
  adminEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  metadata?: Record<string, unknown>;
  ip?: string;
  createdAt: number;
}

export interface SecurityEvent {
  id: string;
  type:
    | "login"
    | "failed_login"
    | "fraud_alert"
    | "rate_limit"
    | "suspension"
    | "maintenance_block"
    | "maintenance_allow";
  severity: "low" | "medium" | "high";
  message: string;
  playerId?: string;
  adminId?: string;
  ip?: string;
  createdAt: number;
}

export interface GameTimers {
  callIntervalMs: number;
  tickIntervalMs: number;
}

export interface PayoutRules {
  minDeposit: number;
  maxDeposit: number;
  minWithdrawal: number;
  maxWithdrawal: number;
  withdrawalFeePercent: number;
  autoApproveDepositLimit: number;
  /** When false, players cannot create deposit requests. Default true. */
  depositsEnabled: boolean;
  /** When false, players cannot create withdrawal requests. Default true. */
  withdrawalsEnabled: boolean;
  /**
   * First-deposit unlock: claim CTA amount (ETB) shown when withdrawals are locked.
   * Any approved deposit unlocks withdrawals. Default 100. Set 0 to disable the lock.
   */
  minDepositToUnlock: number;
  /** When enabled, gateway app auto-claims and opens TeleBirr for eligible withdrawals. */
  autoPayoutEnabled: boolean;
  /** Deprecated — gateway auto-payout removed; always false. */
  autoPayoutMaxEtb: number;
}

export interface PlatformConfig {
  platformName: string;
  supportEmail: string;
  currency: string;
  defaultPlayerBalance: number;
  maxCardsPerPlayer: number;
  depositBonusEnabled: boolean;
  depositBonusPercent: number;
  /** Minimum approved deposit (ETB) to qualify for bonus. 0 = no minimum. */
  depositBonusMinAmount: number;
  /** When on, referrers earn a fixed bonus when an invitee makes a qualifying deposit. */
  referralBonusEnabled: boolean;
  /** Fixed ETB credited to the referrer per qualifying invitee deposit. */
  referralBonusAmount: number;
  /** Minimum invitee deposit (ETB) required to trigger the referral bonus. */
  referralBonusMinDeposit: number;
}

export interface NotificationSettings {
  depositAlerts: boolean;
  withdrawalAlerts: boolean;
  fraudAlerts: boolean;
  gameAlerts: boolean;
  maintenanceAlerts: boolean;
  securityAlerts: boolean;
  largeTransactionThreshold: number;
}

export interface EmailNotificationConfig {
  enabled: boolean;
  recipientEmail: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPass: string;
  fromEmail: string;
}

export interface PaymentAccount {
  id: string;
  label: string;
  method: string;
  account: string;
  name: string;
  visible: boolean;
}

export type SmsGatewayAppId = "sms_forwarder" | "macrodroid" | "tasker" | "http_shortcuts" | "custom";

export interface PaymentVerificationSettings {
  enabled: boolean;
  provider: "sms_gateway";
  autoApproveEnabled: boolean;
  amountToleranceEtb: number;
  allowedSmsSenders: string[];
  allowedCbeSenders: string[];
  smsGatewayApp: SmsGatewayAppId;
  smsGatewayDeviceLabel: string;
  claimExpiryHours: number;
}

export type VoiceGender = "male" | "female";
export type VoiceCallStyle = "letter-number" | "number-only";
/** neural = AI assets; human = mic only; auto = human when pack complete else AI */
export type VoiceSource = "human" | "neural" | "auto";
/** Human-like playback style presets for AI voices */
export type VoiceStylePreset =
  | "natural"
  | "warm"
  | "clear"
  | "hall"
  | "energetic"
  | "custom";

export interface VoiceProfileSettings {
  /** Stable id used as activeVoiceId */
  id: string;
  /** Display label in admin voice editor */
  label: string;
  /** Edge TTS / asset voice id */
  voiceId: string;
  gender: VoiceGender;
  /** Folder under /audio/amharic/ (male, female, …) */
  audioFolder: string;
  /** Playback rate percent offset: -50..50 (0 = normal) */
  rate: number;
  /** Pitch offset: -20..20 (0 = normal) */
  pitch: number;
  /** Volume percent: 0..100 */
  volume: number;
  stylePreset: VoiceStylePreset;
}

export interface VoiceCalloutsSettings {
  enabled: boolean;
  voiceSource: VoiceSource;
  /** Selected AI/human profile id from voices[] */
  activeVoiceId: string;
  /** Derived from active voice (compat) */
  activeGender: VoiceGender;
  callStyle: VoiceCallStyle;
  /** Play bingo.mp3 on win */
  announceBingo: boolean;
  /** Play out.mp3 on false bingo / elimination */
  announceOut: boolean;
  /** Full AI voice catalog (multiple voice ids) */
  voices: VoiceProfileSettings[];
  /** Compat mirrors for older clients */
  male: VoiceProfileSettings;
  female: VoiceProfileSettings;
}

export interface FeatureFlags {
  maintenanceAllowlist: boolean;
  optimisticWalletDebit: boolean;
  lobbyBillingStaleKeyRecovery: boolean;
}

export interface PlatformSettings {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  /** Player IDs, Telegram usernames, or display names allowed during maintenance. */
  maintenanceAllowlist: string[];
  /** Kill-switches for optional / risky behaviors (defaults ON). */
  featureFlags: FeatureFlags;
  defaultRoomConfig: RoomConfig;
  gameTimers: GameTimers;
  payoutRules: PayoutRules;
  platform: PlatformConfig;
  notifications: NotificationSettings;
  emailNotifications: EmailNotificationConfig;
  paymentAccounts: PaymentAccount[];
  paymentVerification: PaymentVerificationSettings;
  headerAds: HeaderAdsConfig;
  jackpot: JackpotConfig;
  leaderboardRewards: LeaderboardRewardsConfig;
  winPatterns: WinPatternsConfig;
  voiceCallouts: VoiceCalloutsSettings;
  miniAppContent: MiniAppContentConfig;
}


export interface SuspendedUser {
  playerId: string;
  reason: string;
  suspendedBy: string;
  suspendedAt: number;
}

export interface OverviewMetrics {
  activeGames: number;
  onlineUsers: number;
  totalUsers: number;
  rakeToday: number;
  netRakeToday: number;
  depositsPending: number;
  depositsToday: number;
  withdrawalsPending: number;
  withdrawalsToday: number;
  activeRooms: number;
  alerts: { id: string; level: string; message: string; createdAt: number }[];
  systemStatus: {
    api: "healthy" | "degraded" | "down";
    websocket: "healthy" | "degraded" | "down";
    redis: "healthy" | "degraded" | "down" | "not_configured";
    jobs: "healthy" | "degraded" | "down";
  };
}

export type FinancialPeriod = "day" | "week" | "month";

export interface FinancialTimeSeriesPoint {
  key: string;
  label: string;
  rake: number;
  grossRake: number;
  netRevenue: number;
  deposits: number;
  withdrawals: number;
  prizePayouts: number;
  activePlayers: number;
}

export interface FinancialRoomRevenue {
  roomId: string;
  roomName: string;
  rake: number;
  stakes: number;
  rounds: number;
}

export interface FinancialDashboardData {
  period: { from: number; to: number; days: number; granularity: FinancialPeriod };
  rakeRevenue: number;
  grossRakeRevenue: number;
  netRevenue: number;
  totalPrizePool: number;
  /** Current rolling jackpot pool (same source as Overview jackpot card). */
  jackpotPoolEtb?: number;
  totalRakeCollected: number;
  totalPrizePayouts: number;
  totalDeposits: number;
  totalWithdrawals: number;
  playerWalletLiability: number;
  pendingDeposits: number;
  pendingWithdrawals: number;
  bonusesAndPromotions: number;
  refunds: number;
  operatingCosts: number;
  profitMargin: number;
  revenueByRoom: FinancialRoomRevenue[];
  revenueOverTime: FinancialTimeSeriesPoint[];
  activePlayers: number;
  largestPrizePaid: number;
  largestPrizePaidAt: number | null;
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Bell,
  Clock,
  Coins,
  Gamepad2,
  Globe,
  LayoutDashboard,
  RefreshCw,
  Shield,
  Wrench,
  KeyRound,
  Megaphone,
  Trophy,
  Gift,
  Plus,
  Trash2,
  ToggleLeft,
} from "lucide-react";
import { api } from "../lib/api";
import { cachedFetch, invalidateCachedQuery } from "../lib/queryCache";
import { useConfirm } from "../lib/confirm";
import { useToast } from "../lib/toast";
import { RequirePermission, usePermissions } from "../lib/permissions";
import { cn, formatDate, formatEtb, formatRelative } from "../lib/utils";
import { ChangeCredentialsForm } from "../components/ChangeCredentialsForm";
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Input,
  Label,
  LoadingPage,
  PageHeader,
  Select,
  StatCard,
  Textarea,
} from "../components/ui";

type Tab =
  | "overview"
  | "game"
  | "timers"
  | "payouts"
  | "maintenance"
  | "notifications"
  | "platform"
  | "payments"
  | "marketing"
  | "rewards"
  | "jackpot"
  | "account";

interface JackpotSettings {
  enabled: boolean;
  gamesPerCycle: number;
  contributionPercent: number;
}

const DEFAULT_JACKPOT_SETTINGS: JackpotSettings = {
  enabled: true,
  gamesPerCycle: 10,
  contributionPercent: 0.1,
};

interface JackpotLeaderPreview {
  rank: number;
  playerName: string;
  totalPoints: number;
  projectedPrizeEtb: number;
}

interface JackpotLiveStatus {
  enabled: boolean;
  poolEtb: number;
  cycleGame: number;
  gamesPerCycle: number;
  contributionPercent: number;
  topPlayers?: JackpotLeaderPreview[];
  recentPayouts?: { id: string; cycleNumber: number; poolEtb: number; paidAt: number }[];
}

function computeJackpotPrizes(poolEtb: number): [number, number, number] {
  const first = Math.round(poolEtb * 0.5 * 100) / 100;
  const remaining = Math.round((poolEtb - first) * 100) / 100;
  const second = Math.round(remaining * 0.65 * 100) / 100;
  const third = Math.round((remaining - second) * 100) / 100;
  return [first, second, third];
}

interface RoomConfig {
  stake: number;
  minPlayers: number;
  maxPlayers: number;
  lobbySeconds: number;
  lockSeconds: number;
  endedResetSeconds: number;
  rakePercent: number;
}

interface PlatformSettings {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  maintenanceAllowlist: string[];
  featureFlags: {
    maintenanceAllowlist: boolean;
    optimisticWalletDebit: boolean;
    lobbyBillingStaleKeyRecovery: boolean;
  };
  defaultRoomConfig: RoomConfig;
  gameTimers: { callIntervalMs: number; tickIntervalMs: number };
  payoutRules: {
    minDeposit: number;
    maxDeposit: number;
    minWithdrawal: number;
    maxWithdrawal: number;
    withdrawalFeePercent: number;
    autoApproveDepositLimit: number;
    depositsEnabled: boolean;
    withdrawalsEnabled: boolean;
    minDepositToUnlock: number;
    autoPayoutEnabled: boolean;
    autoPayoutMaxEtb: number;
  };
  platform: {
    platformName: string;
    supportEmail: string;
    currency: string;
    defaultPlayerBalance: number;
    maxCardsPerPlayer: number;
    depositBonusEnabled: boolean;
    depositBonusPercent: number;
    depositBonusMinAmount: number;
    referralBonusEnabled: boolean;
    referralBonusAmount: number;
    referralBonusMinDeposit: number;
  };
  notifications: {
    depositAlerts: boolean;
    withdrawalAlerts: boolean;
    fraudAlerts: boolean;
    gameAlerts: boolean;
    maintenanceAlerts: boolean;
    securityAlerts: boolean;
    largeTransactionThreshold: number;
  };
  emailNotifications: {
    enabled: boolean;
    recipientEmail: string;
    smtpHost: string;
    smtpPort: number;
    smtpSecure: boolean;
    smtpUser: string;
    smtpPass: string;
    fromEmail: string;
  };
  paymentAccounts: PaymentAccount[];
  paymentVerification: {
    enabled: boolean;
    provider: "sms_gateway";
    autoApproveEnabled: boolean;
    amountToleranceEtb: number;
    allowedSmsSenders: string[];
    allowedCbeSenders: string[];
    smsGatewayApp: "sms_forwarder" | "macrodroid" | "tasker" | "http_shortcuts" | "custom";
    smsGatewayDeviceLabel: string;
    claimExpiryHours: number;
  };
  headerAds: HeaderAdsConfig;
  leaderboardRewards: LeaderboardRewardsConfig;
  winPatterns: WinPatternsConfig;
  jackpot: JackpotSettings;
  miniAppContent: MiniAppContentConfig;
}

interface PaymentAccount {
  id: string;
  label: string;
  method: string;
  account: string;
  name: string;
  visible: boolean;
}

type HeaderAdDisplayStyle = "slide" | "marquee" | "fade" | "static" | "hidden";
type HeaderAdGradient = "cyan" | "violet" | "gold" | "emerald" | "rose";
type HeaderAdFontFamily = "plus-jakarta" | "system" | "condensed" | "serif" | "mono";
type ContentGameContext = "lobby" | "active" | "jackpot" | "completed";

interface MiniAppContentEntryOverride {
  en?: string;
  am?: string;
  icon?: string;
  contexts?: ContentGameContext[];
}

interface MiniAppContentConfig {
  updatedAt: number;
  rulesEnabled: boolean;
  overrides: Record<string, MiniAppContentEntryOverride>;
}

interface HeaderAdSlide {
  id: string;
  enabled: boolean;
  textEn: string;
  textAm: string;
  icon: string;
  gradient: HeaderAdGradient;
  sortOrder: number;
  contexts?: ContentGameContext[];
  lowBalanceOnly?: boolean;
}

interface HeaderAdsConfig {
  enabled: boolean;
  displayStyle: HeaderAdDisplayStyle;
  slideIntervalMs: number;
  fontFamily: HeaderAdFontFamily;
  fontSizePx: number;
  slides: HeaderAdSlide[];
}

type WinPatternKind =
  | "row"
  | "col"
  | "diag-main"
  | "diag-anti"
  | "four-corners"
  | "double-line"
  | "full-card"
  | "custom";

interface WinPatternDefinition {
  id: string;
  labelEn: string;
  labelAm: string;
  enabled: boolean;
  kind: WinPatternKind;
  lineIndex: number | null;
  cells: [number, number][];
  sortOrder: number;
}

interface WinPatternsConfig {
  patterns: WinPatternDefinition[];
}

const AD_CONTEXT_OPTIONS: { id: ContentGameContext; label: string }[] = [
  { id: "lobby", label: "Lobby" },
  { id: "active", label: "Live game" },
  { id: "jackpot", label: "Jackpot" },
  { id: "completed", label: "Complete" },
];

const RULE_CATEGORY_OPTIONS = [
  { id: "lobby", label: "Live game", contexts: ["active"] },
  { id: "after", label: "After round", contexts: ["completed"] },
  { id: "jackpot", label: "Jackpot", contexts: ["jackpot"] },
  { id: "leaderboard", label: "Leaderboard", contexts: ["active", "completed", "jackpot"] },
] as const satisfies readonly {
  id: string;
  label: string;
  contexts: readonly ContentGameContext[];
}[];

type RuleCategoryId = (typeof RULE_CATEGORY_OPTIONS)[number]["id"];

const CUSTOM_RULE_PREFIX = "rulesCustom_";

const RULE_EDITOR_SECTIONS = [
  {
    id: "lobby",
    title: "Live game rules",
    subtitle: "Shown while numbers are called and players can claim Bingo.",
    keys: ["rulesItem3", "rulesItem4", "rulesPattern1", "rulesPattern2", "rulesPattern3", "rulesPattern4", "rulesPatternsIntro"],
  },
  {
    id: "after",
    title: "After round rules",
    subtitle: "Shown after a round ends or when explaining claim results.",
    keys: ["rulesItem5", "rulesItem6", "rulesPattern5"],
  },
  {
    id: "jackpot",
    title: "Jackpot rules",
    subtitle: "Shown in jackpot and prize-pool explanations.",
    keys: ["jackpotHowItWorks", "rulesJackpotReset", "jackpotRuleFirst", "jackpotRuleSecond", "jackpotRuleThird"],
  },
  {
    id: "leaderboard",
    title: "Leaderboard rules",
    subtitle: "Shown around tournament points, ranking, and rewards.",
    keys: [
      "rulesTournamentIntro",
      "rulesScoreCard",
      "rulesScoreSingleLine",
      "rulesScoreFourCorners",
      "rulesScoreDoubleFull",
      "rulesTournament2",
      "rulesTournament3",
      "rulesTournament4",
      "tournamentRewardHint",
    ],
  },
] as const;

type RuleSectionId = (typeof RULE_EDITOR_SECTIONS)[number]["id"];
type RuleEditorKey = (typeof RULE_EDITOR_SECTIONS)[number]["keys"][number];

const RULE_TEXT_DEFAULTS: Record<string, { label: string; en: string; am: string }> = {
  rulesIntro: {
    label: "Rules intro",
    en: "Quick rules for Bingo Champ rounds.",
    am: "ለቢንጎ ቻምፕ ዙሮች አጭር ህጎች።",
  },
  rulesItem1: {
    label: "Pick lucky numbers",
    en: "Pick your lucky numbers in the lobby before the round starts.",
    am: "ዙሩ ከመጀመሩ በፊት በሎቢ ውስጥ የእርስዎን ቁጥሮች ይምረጡ።",
  },
  rulesItem2: {
    label: "Card stake rule",
    en: "Each number you pick becomes a bingo card — stake is deducted from your wallet.",
    am: "የምረጡት እያንዳንዱ ቁጥር የቢንጎ ካርድ ይሆናል — ዋጋው ከቦርሳዎ ይቀነሳል።",
  },
  rulesItem3: {
    label: "Auto mode",
    en: "Numbers are called live. Matching cells on your cards are marked automatically in auto mode.",
    am: "ቁጥሮች በቀጥታ ይጠራሉ። በካርድዎ ላይ የሚዛመዱ ሳጥኖች በአውቶ ሁኔታ በራስ-ሰር ይሞላሉ።",
  },
  rulesItem4: {
    label: "Bingo button",
    en: "Tap Bingo when you complete a winning pattern (line, corners, or full card).",
    am: "አሸናፊ ዓይነት (መስመር፣ አራት ማዕዘን ወይም ሙሉ ካርድ) ሲጠናቀቅ ቢንጎ ይጫኑ።",
  },
  rulesItem5: {
    label: "False bingo",
    en: "False bingo claims remove you from the round — wait for the next lobby.",
    am: "ሐሰት ቢንጎ ከዚህ ዙር ያስወጣዎታል — ለቀጣዩ ሎቢ ይጠብቁ።",
  },
  rulesItem6: {
    label: "Prize payout",
    en: "Prizes are split among winners and paid to your wallet when the round ends.",
    am: "ሽልማቶች በአሸናፊዎች መካከል ይከፋፈላሉ እና ዙሩ ሲጠናቀቅ ወደ ቦርሳዎ ይከፈላሉ።",
  },
  rulesPatternsIntro: {
    label: "FREE space",
    en: "Tap Bingo when any of these patterns is complete on one of your cards. The center FREE space always counts as marked.",
    am: "ከካርዶችዎ አንድ ላይ እነዚህ ዓይነቶች ከተሞሉ ቢንጎ ይጫኑ። መሀል ያለው FREE ሳጥን ሁልጊዜ እንደተሞላ ይቆጠራል።",
  },
  rulesPattern1: {
    label: "Single line",
    en: "Single line — any full row, column, or diagonal (↘ or ↙).",
    am: "አንድ መስመር — ሙሉ ረድፍ፣ ኮላም ወይም አልምኮር (↘ ወይም ↙)።",
  },
  rulesPattern2: {
    label: "Four corners",
    en: "Four corners — all four corner cells on the card.",
    am: "አራት ማዕዘን — በካርዱ ላይ አራቱ የማዕዘን ሳጥኖች።",
  },
  rulesPattern3: {
    label: "Double line",
    en: "Double line — two complete lines on the same card (any mix of rows, columns, or diagonals).",
    am: "ሁለት መስመር — በአንድ ካርድ ላይ ሁለት ሙሉ መስመሮች (ረድፍ፣ ኮላም ወይም አልምኮር)።",
  },
  rulesPattern4: {
    label: "Full card",
    en: "Full card — every cell on the card is marked.",
    am: "ሙሉ ካርድ — በካርዱ ላይ ያለው እያንዳንዱ ሳጥን ተሞልቷል።",
  },
  rulesPattern5: {
    label: "Same-call split",
    en: "If several players bingo on the same call, the prize pool is split equally.",
    am: "በአንድ ጥሪ ላይ ብዙ ተጫዋቾች ቢንጎ ካደረጉ ሽልማት እኩል ይከፋፈላል።",
  },
  jackpotHowItWorks: {
    label: "How jackpot works",
    en: "Play any lobby room to earn performance points. After every 10 platform games, the top 3 players on the rolling 10-game leaderboard win the pool.",
    am: "በማንኛውም ሎቢ ክፍል ተጫውተው ነጥብ ያግኙ። በእያንዳንዱ 10 የመድረክ ጨዋታ በመጨረሻ 10-ጨዋታ ደረጃ ላይ ከፍተኛ 3 ተጫዋቾች ክምችቱን ያገኛሉ።",
  },
  rulesJackpotReset: {
    label: "Jackpot reset",
    en: "Jackpot resets every 10 games after the pool is awarded.",
    am: "ጃክፖት ክምችቱ ከተከፈለ በኋላ በየ10 ጨዋታዎች ይጀምራል።",
  },
  jackpotRuleFirst: {
    label: "Jackpot first place",
    en: "1st place — 50% of pool",
    am: "1ኛ — ክምችት 50%",
  },
  jackpotRuleSecond: {
    label: "Jackpot second place",
    en: "2nd place — 65% of remainder",
    am: "2ኛ — ከቀረው 65%",
  },
  jackpotRuleThird: {
    label: "Jackpot third place",
    en: "3rd place — remaining balance",
    am: "3ኛ — ቀሪው ሙሉ",
  },
  rulesTournamentIntro: {
    label: "Tournament intro",
    en: "Win rounds to earn tournament points. Rankings and prizes are on the Trends tab.",
    am: "ዙሮችን በማሸነፍ የቶርናሜንት ነጥብ ያገኛሉ። ደረጃ እና ሽልማቶች በአዝማሚያ ትር ይታያሉ።",
  },
  rulesTournament1: {
    label: "Points formula",
    en: "Points per win: 1 per card played + 10 (single line), 15 (four corners), or 20 (double line / full card).",
    am: "በድል ነጥብ፡ በተጫወተ ካርድ 1 + 10 (አንድ መስመር)፣ 15 (አራት ማዕዘን) ወይም 20 (ሁለት መስመር / ሙሉ ካርድ)።",
  },
  rulesScoreCard: {
    label: "Card points",
    en: "1 point per card played.",
    am: "በተጫወተ ካርድ 1 ነጥብ።",
  },
  rulesScoreSingleLine: {
    label: "Single line points",
    en: "+10 for single line.",
    am: "ለአንድ መስመር +10።",
  },
  rulesScoreFourCorners: {
    label: "Four corners points",
    en: "+15 for four corners.",
    am: "ለአራት ማዕዘን +15።",
  },
  rulesScoreDoubleFull: {
    label: "Double/full card points",
    en: "+20 for double line or full card.",
    am: "ለሁለት መስመር ወይም ሙሉ ካርድ +20።",
  },
  rulesTournament2: {
    label: "Leaderboard prizes",
    en: "Daily and weekly leaderboards award bonus prizes to top-ranked players.",
    am: "የዕለት እና የሳምንት ደረጃ ዝርዝር ለከፍተኛ ተጫዋቾች ተጨማሪ ሽልማት ይሰጣል።",
  },
  rulesTournament3: {
    label: "Tie breaker",
    en: "Equal points? The player with more cards played in that period ranks higher.",
    am: "እኩል ነጥብ ካለ በዚያ ጊዜ በበለጠ ካርድ የተጫወተ ተጫዋች ይቀድማል።",
  },
  rulesTournament4: {
    label: "Leaderboard filters",
    en: "Filter Trends by Today or This week to see who is leading the current tournament.",
    am: "የአሁኑን ቶርናሜንት ለማየት አዝማሚያን በዛሬ ወይም በዚህ ሳምንት ያጣሩ።",
  },
  tournamentRewardHint: {
    label: "Reward hint",
    en: "Daily top 5 on the main leaderboard earn prizes — see standings above when Today is selected",
    am: "የዕለት ከፍተኛ 5 በዋናው ደረጃ ሽልማት ያገኛሉ — ዛሬን ሲመርጡ ከላይ ይመልከቱ",
  },
};

const DEFAULT_HEADER_ADS: HeaderAdsConfig = {
  enabled: true,
  displayStyle: "slide",
  slideIntervalMs: 4500,
  fontFamily: "plus-jakarta",
  fontSizePx: 13,
  slides: [
    {
      id: "slide_deposit",
      enabled: true,
      textEn: "Deposit & play — 10 ETB per card",
      textAm: "ያ deposited ይጫወቱ — ካርድ 10 ETB",
      icon: "💎",
      gradient: "cyan",
      sortOrder: 0,
      contexts: ["lobby"],
      lowBalanceOnly: true,
    },
    {
      id: "slide_referral",
      enabled: true,
      textEn: "Invite friends — earn 50 ETB bonus",
      textAm: "ጓደኞችን ይጋብዙ — 50 ETB ቦነስ",
      icon: "🎁",
      gradient: "violet",
      sortOrder: 1,
      contexts: ["lobby", "jackpot", "completed"],
    },
    {
      id: "slide_win",
      enabled: true,
      textEn: "Win big every round — live prizes",
      textAm: "በእያንዳንዱ ዙር ትልቅ ያሸንፉ",
      icon: "🏆",
      gradient: "gold",
      sortOrder: 2,
      contexts: ["completed"],
    },
    {
      id: "slide_live",
      enabled: true,
      textEn: "Live rounds 24/7 — join now",
      textAm: "ቀጥታ ዙሮች — አሁን ይቀላቀሉ",
      icon: "⚡",
      gradient: "emerald",
      sortOrder: 3,
      contexts: ["lobby"],
    },
  ],
};

const DEFAULT_WIN_PATTERNS: WinPatternsConfig = {
  patterns: [
    { id: "row-0", labelEn: "Row 1", labelAm: "ረድፍ 1", enabled: true, kind: "row", lineIndex: 0, cells: [], sortOrder: 0 },
    { id: "row-1", labelEn: "Row 2", labelAm: "ረድፍ 2", enabled: true, kind: "row", lineIndex: 1, cells: [], sortOrder: 1 },
    { id: "row-2", labelEn: "Row 3", labelAm: "ረድፍ 3", enabled: true, kind: "row", lineIndex: 2, cells: [], sortOrder: 2 },
    { id: "row-3", labelEn: "Row 4", labelAm: "ረድፍ 4", enabled: true, kind: "row", lineIndex: 3, cells: [], sortOrder: 3 },
    { id: "row-4", labelEn: "Row 5", labelAm: "ረድፍ 5", enabled: true, kind: "row", lineIndex: 4, cells: [], sortOrder: 4 },
    { id: "col-0", labelEn: "Column B", labelAm: "ኮላም B", enabled: true, kind: "col", lineIndex: 0, cells: [], sortOrder: 10 },
    { id: "col-1", labelEn: "Column I", labelAm: "ኮላም I", enabled: true, kind: "col", lineIndex: 1, cells: [], sortOrder: 11 },
    { id: "col-2", labelEn: "Column N", labelAm: "ኮላም N", enabled: true, kind: "col", lineIndex: 2, cells: [], sortOrder: 12 },
    { id: "col-3", labelEn: "Column G", labelAm: "ኮላም G", enabled: true, kind: "col", lineIndex: 3, cells: [], sortOrder: 13 },
    { id: "col-4", labelEn: "Column O", labelAm: "ኮላም O", enabled: true, kind: "col", lineIndex: 4, cells: [], sortOrder: 14 },
    { id: "diag-main", labelEn: "Diagonal ↘", labelAm: "ዋና አልምኮር", enabled: true, kind: "diag-main", lineIndex: null, cells: [], sortOrder: 20 },
    { id: "diag-anti", labelEn: "Diagonal ↙", labelAm: "ተቃራኒ አልምኮር", enabled: true, kind: "diag-anti", lineIndex: null, cells: [], sortOrder: 21 },
    {
      id: "four-corners",
      labelEn: "Four corners",
      labelAm: "አራት ማዕዘን",
      enabled: false,
      kind: "four-corners",
      lineIndex: null,
      cells: [[0, 0], [0, 4], [4, 0], [4, 4]],
      sortOrder: 22,
    },
    { id: "double-line", labelEn: "Double line", labelAm: "ሁለት መስመር", enabled: false, kind: "double-line", lineIndex: null, cells: [], sortOrder: 23 },
    { id: "full-card", labelEn: "Full card", labelAm: "ሙሉ ካርድ", enabled: false, kind: "full-card", lineIndex: null, cells: [], sortOrder: 24 },
  ],
};

const DISPLAY_STYLE_LABELS: Record<HeaderAdDisplayStyle, string> = {
  slide: "Slide rotation",
  marquee: "Marquee scroll",
  fade: "Fade transition",
  static: "Static (first slide)",
  hidden: "Hidden",
};

const FONT_FAMILY_LABELS: Record<HeaderAdFontFamily, string> = {
  "plus-jakarta": "Plus Jakarta Sans (app default)",
  system: "System UI",
  condensed: "Condensed",
  serif: "Serif",
  mono: "Monospace",
};

type LeaderboardRewardMode = "fixed" | "percent_revenue";

interface LeaderboardRewardTier {
  rank: number;
  fixedEtb: number;
  percentOfRevenue: number;
}

interface LeaderboardPeriodRewardsConfig {
  enabled: boolean;
  winnerCount: number;
  mode: LeaderboardRewardMode;
  tiers: LeaderboardRewardTier[];
}

interface LeaderboardRewardsConfig {
  daily: LeaderboardPeriodRewardsConfig;
  weekly: LeaderboardPeriodRewardsConfig;
}

const DEFAULT_LEADERBOARD_REWARDS: LeaderboardRewardsConfig = {
  daily: {
    enabled: true,
    winnerCount: 5,
    mode: "fixed",
    tiers: [
      { rank: 1, fixedEtb: 500, percentOfRevenue: 0 },
      { rank: 2, fixedEtb: 300, percentOfRevenue: 0 },
      { rank: 3, fixedEtb: 200, percentOfRevenue: 0 },
      { rank: 4, fixedEtb: 150, percentOfRevenue: 0 },
      { rank: 5, fixedEtb: 100, percentOfRevenue: 0 },
    ],
  },
  weekly: {
    enabled: true,
    winnerCount: 10,
    mode: "percent_revenue",
    tiers: [
      { rank: 1, fixedEtb: 0, percentOfRevenue: 20 },
      { rank: 2, fixedEtb: 0, percentOfRevenue: 15 },
      { rank: 3, fixedEtb: 0, percentOfRevenue: 12 },
      { rank: 4, fixedEtb: 0, percentOfRevenue: 10 },
      { rank: 5, fixedEtb: 0, percentOfRevenue: 8 },
      { rank: 6, fixedEtb: 0, percentOfRevenue: 7 },
      { rank: 7, fixedEtb: 0, percentOfRevenue: 6 },
      { rank: 8, fixedEtb: 0, percentOfRevenue: 5 },
      { rank: 9, fixedEtb: 0, percentOfRevenue: 4 },
      { rank: 10, fixedEtb: 0, percentOfRevenue: 3 },
    ],
  },
};

const TAB_LABELS: Record<Tab, string> = {
  overview: "Overview",
  game: "Game parameters",
  timers: "Timers",
  payouts: "Payout rules",
  maintenance: "Maintenance",
  notifications: "Notifications",
  platform: "Platform",
  payments: "Payments",
  marketing: "Marketing",
  rewards: "Leaderboard rewards",
  jackpot: "Rolling jackpot",
  account: "Login credentials",
};

const TAB_ICONS: Record<Tab, React.ReactNode> = {
  overview: <LayoutDashboard className="h-4 w-4" />,
  game: <Gamepad2 className="h-4 w-4" />,
  timers: <Clock className="h-4 w-4" />,
  payouts: <Coins className="h-4 w-4" />,
  maintenance: <Wrench className="h-4 w-4" />,
  notifications: <Bell className="h-4 w-4" />,
  platform: <Globe className="h-4 w-4" />,
  payments: <Shield className="h-4 w-4" />,
  marketing: <Megaphone className="h-4 w-4" />,
  rewards: <Trophy className="h-4 w-4" />,
  jackpot: <Gift className="h-4 w-4" />,
  account: <KeyRound className="h-4 w-4" />,
};

const VALID_TABS = new Set<Tab>(Object.keys(TAB_LABELS) as Tab[]);

function isTab(value: string | null): value is Tab {
  return value !== null && VALID_TABS.has(value as Tab);
}

function SettingToggle({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-border bg-surface-muted/20 px-4 py-3">
      <div>
        <p className="font-medium text-heading">{label}</p>
        {description && <p className="mt-0.5 text-sm leading-relaxed text-muted">{description}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-50",
          checked ? "bg-primary" : "bg-surface-muted"
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition",
            checked ? "left-[22px]" : "left-0.5"
          )}
        />
      </button>
    </div>
  );
}

function NumberField({
  label,
  value,
  disabled,
  step,
  min,
  max,
  suffix,
  onChange,
}: {
  label: string;
  value: number;
  disabled?: boolean;
  step?: number;
  min?: number;
  max?: number;
  suffix?: string;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <Label>{label}</Label>
      <div className="relative">
        <Input
          type="number"
          step={step}
          min={min}
          max={max}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        {suffix && (
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">
            {suffix}
          </span>
        )}
      </div>
    </div>
  );
}

function serializePatternCells(cells: [number, number][]): string {
  return cells.map(([row, col]) => `${row},${col}`).join(" | ");
}

function parsePatternCells(value: string): [number, number][] {
  const seen = new Set<string>();
  return value
    .split("|")
    .map((pair) => pair.trim())
    .filter(Boolean)
    .flatMap((pair) => {
      const [rowRaw, colRaw] = pair.split(",").map((part) => part.trim());
      const row = Math.max(0, Math.min(4, Math.round(Number(rowRaw))));
      const col = Math.max(0, Math.min(4, Math.round(Number(colRaw))));
      if (!Number.isFinite(row) || !Number.isFinite(col)) return [];
      const key = `${row},${col}`;
      if (seen.has(key)) return [];
      seen.add(key);
      return [[row, col] as [number, number]];
    });
}

function winPatternKindLabel(pattern: WinPatternDefinition): string {
  if (pattern.kind === "row") return `Row ${pattern.lineIndex !== null ? pattern.lineIndex + 1 : ""}`.trim();
  if (pattern.kind === "col") {
    return `Column ${pattern.lineIndex !== null ? ["B", "I", "N", "G", "O"][pattern.lineIndex] : ""}`.trim();
  }
  if (pattern.kind === "diag-main") return "Diagonal main";
  if (pattern.kind === "diag-anti") return "Diagonal anti";
  if (pattern.kind === "four-corners") return "Four corners";
  if (pattern.kind === "double-line") return "Double line";
  if (pattern.kind === "full-card") return "Full card";
  return "Custom";
}

function normalizeSettings(s: PlatformSettings, adminEmail?: string): PlatformSettings {
  s.maintenanceMode = Boolean(s.maintenanceMode);
  s.maintenanceMessage = typeof s.maintenanceMessage === "string" ? s.maintenanceMessage : "";
  s.maintenanceAllowlist = Array.isArray(s.maintenanceAllowlist)
    ? s.maintenanceAllowlist.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    : [];
  s.featureFlags = {
    maintenanceAllowlist: s.featureFlags?.maintenanceAllowlist !== false,
    optimisticWalletDebit: s.featureFlags?.optimisticWalletDebit !== false,
    lobbyBillingStaleKeyRecovery: s.featureFlags?.lobbyBillingStaleKeyRecovery !== false,
  };
  if (!s.emailNotifications) {
    s.emailNotifications = {
      enabled: false,
      recipientEmail: adminEmail ?? "",
      smtpHost: "",
      smtpPort: 587,
      smtpSecure: false,
      smtpUser: "",
      smtpPass: "",
      fromEmail: "",
    };
  }
  if (!s.headerAds) {
    s.headerAds = DEFAULT_HEADER_ADS;
  } else {
    s.headerAds = {
      ...DEFAULT_HEADER_ADS,
      ...s.headerAds,
      slides: s.headerAds.slides?.length ? s.headerAds.slides : DEFAULT_HEADER_ADS.slides,
    };
  }
  if (!s.leaderboardRewards) {
    s.leaderboardRewards = DEFAULT_LEADERBOARD_REWARDS;
  }
  if (!s.winPatterns) {
    s.winPatterns = DEFAULT_WIN_PATTERNS;
  }
  if (!s.jackpot) {
    s.jackpot = DEFAULT_JACKPOT_SETTINGS;
  } else {
    s.jackpot = {
      enabled: Boolean(s.jackpot.enabled),
      gamesPerCycle:
        typeof s.jackpot.gamesPerCycle === "number" && s.jackpot.gamesPerCycle >= 1
          ? s.jackpot.gamesPerCycle
          : DEFAULT_JACKPOT_SETTINGS.gamesPerCycle,
      contributionPercent:
        typeof s.jackpot.contributionPercent === "number" && s.jackpot.contributionPercent >= 0
          ? s.jackpot.contributionPercent
          : DEFAULT_JACKPOT_SETTINGS.contributionPercent,
    };
  }
  if (!s.miniAppContent) {
    s.miniAppContent = { updatedAt: 0, rulesEnabled: true, overrides: {} };
  } else {
    s.miniAppContent = {
      updatedAt: typeof s.miniAppContent.updatedAt === "number" ? s.miniAppContent.updatedAt : 0,
      rulesEnabled: s.miniAppContent.rulesEnabled !== false,
      overrides: s.miniAppContent.overrides ?? {},
    };
  }
  if (s.platform) {
    s.platform = {
      ...s.platform,
      depositBonusEnabled: Boolean(s.platform.depositBonusEnabled),
      depositBonusPercent:
        typeof s.platform.depositBonusPercent === "number" ? s.platform.depositBonusPercent : 10,
      depositBonusMinAmount:
        typeof s.platform.depositBonusMinAmount === "number" ? s.platform.depositBonusMinAmount : 200,
      referralBonusEnabled: s.platform.referralBonusEnabled !== false,
      referralBonusAmount:
        typeof s.platform.referralBonusAmount === "number" ? s.platform.referralBonusAmount : 50,
      referralBonusMinDeposit:
        typeof s.platform.referralBonusMinDeposit === "number" ? s.platform.referralBonusMinDeposit : 50,
    };
  }
  if (s.payoutRules) {
    s.payoutRules = {
      ...s.payoutRules,
      depositsEnabled: s.payoutRules.depositsEnabled !== false,
      withdrawalsEnabled: s.payoutRules.withdrawalsEnabled !== false,
      minDepositToUnlock:
        typeof s.payoutRules.minDepositToUnlock === "number" &&
        Number.isFinite(s.payoutRules.minDepositToUnlock)
          ? Math.max(0, Math.round(s.payoutRules.minDepositToUnlock))
          : 100,
    };
  }
  if (s.paymentVerification) {
    const pv = s.paymentVerification as PlatformSettings["paymentVerification"] & {
      apiBaseUrl?: string;
      merchantName?: string;
      provider?: string;
    };
    s.paymentVerification = {
      enabled: Boolean(pv.enabled),
      provider: "sms_gateway",
      autoApproveEnabled: Boolean(pv.autoApproveEnabled),
      amountToleranceEtb: typeof pv.amountToleranceEtb === "number" ? pv.amountToleranceEtb : 1,
      allowedSmsSenders:
        Array.isArray(pv.allowedSmsSenders) && pv.allowedSmsSenders.length > 0
          ? pv.allowedSmsSenders
          : ["127", "Telebirr"],
      allowedCbeSenders:
        Array.isArray(pv.allowedCbeSenders) && pv.allowedCbeSenders.length > 0
          ? pv.allowedCbeSenders
          : ["CBE", "8080"],
      smsGatewayApp:
        pv.smsGatewayApp === "macrodroid" ||
        pv.smsGatewayApp === "tasker" ||
        pv.smsGatewayApp === "http_shortcuts" ||
        pv.smsGatewayApp === "custom"
          ? pv.smsGatewayApp
          : "sms_forwarder",
      smsGatewayDeviceLabel:
        typeof pv.smsGatewayDeviceLabel === "string" && pv.smsGatewayDeviceLabel.trim()
          ? pv.smsGatewayDeviceLabel.trim()
          : "Merchant SIM phone",
      claimExpiryHours: typeof pv.claimExpiryHours === "number" ? pv.claimExpiryHours : 72,
    };
  }
  return s;
}

export function SettingsPage() {
  const { push } = useToast();
  const { confirm } = useConfirm();
  const { admin, refresh } = usePermissions();
  const canEdit = admin?.role === "super_admin";
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab");
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [draft, setDraft] = useState<PlatformSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>(() => (isTab(tabParam) ? tabParam : "overview"));
  const [saving, setSaving] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);
  const requestRef = useRef(0);
  const hasLoadedRef = useRef(false);
  const [jackpotLive, setJackpotLive] = useState<JackpotLiveStatus | null>(null);
  const [jackpotLiveLoading, setJackpotLiveLoading] = useState(false);
  const [jackpotLiveError, setJackpotLiveError] = useState(false);
  const [newRuleCategory, setNewRuleCategory] = useState<RuleCategoryId>("lobby");
  const [allowlistEntry, setAllowlistEntry] = useState("");
  const [savingAllowlist, setSavingAllowlist] = useState(false);

  const setTabAndUrl = useCallback(
    (next: Tab) => {
      setTab(next);
      setSearchParams(next === "overview" ? {} : { tab: next }, { replace: true });
    },
    [setSearchParams]
  );

  useEffect(() => {
    if (isTab(tabParam) && tabParam !== tab) setTab(tabParam);
    if (!tabParam && tab !== "overview") setTab("overview");
  }, [tabParam, tab]);

  const isDirty = useMemo(
    () => Boolean(settings && draft && JSON.stringify(settings) !== JSON.stringify(draft)),
    [settings, draft]
  );

  const switchTab = async (next: Tab) => {
    if (next === tab) return;
    if (isDirty) {
      const ok = await confirm({
        title: "Discard unsaved changes?",
        message: "You have unsaved edits. Switch tabs without saving?",
        confirmLabel: "Discard & switch",
        variant: "danger",
      });
      if (!ok) return;
      if (settings) setDraft(settings);
    }
    setTabAndUrl(next);
  };

  const load = useCallback((opts?: { force?: boolean }) => {
    const requestId = ++requestRef.current;
    if (!hasLoadedRef.current) setLoading(true);
    setLoadError(null);
    void cachedFetch(
      "settings:platform",
      () => api.settings(),
      { ttlMs: 60_000, force: opts?.force }
    ).then(({ data }) => {
      const s = normalizeSettings(data as unknown as PlatformSettings, admin?.email);
      if (requestId !== requestRef.current) return;
      hasLoadedRef.current = true;
      setSettings(s);
      setDraft(s);
      setLoadError(null);
      setLastUpdated(Date.now());
    }).catch((err) => {
      if (requestId !== requestRef.current) return;
      setLoadError(err instanceof Error ? err.message : "Failed to load settings");
    }).finally(() => {
      if (requestId !== requestRef.current) return;
      setLoading(false);
    });
  }, [admin?.email]);

  const handleRefresh = async () => {
    if (isDirty) {
      const ok = await confirm({
        title: "Discard unsaved changes?",
        message: "Refreshing reloads settings from the server and loses unsaved edits.",
        confirmLabel: "Refresh anyway",
        variant: "danger",
      });
      if (!ok) return;
    }
    load({ force: true });
  };

  useEffect(() => {
    load();
  }, [load]);

  const save = async (patch: Record<string, unknown>) => {
    if (!canEdit) return;
    setSaving(true);
    try {
      const next = normalizeSettings(
        (await api.updateSettings(patch)) as unknown as PlatformSettings,
        admin?.email
      );
      setSettings(next);
      setDraft(next);
      setLastUpdated(Date.now());
      invalidateCachedQuery("settings:");
      push("success", "Settings saved");
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const sendTestEmail = async () => {
    if (!canEdit || !draft) return;
    setTestingEmail(true);
    try {
      await save({ emailNotifications: draft.emailNotifications });
      await api.testEmailNotification();
      push("success", `Test email sent to ${draft.emailNotifications.recipientEmail || admin?.email}`);
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Test email failed");
    } finally {
      setTestingEmail(false);
    }
  };

  const patchDraft = (patch: Partial<PlatformSettings>) => {
    if (!draft) return;
    setDraft({
      ...draft,
      ...patch,
      defaultRoomConfig: patch.defaultRoomConfig
        ? { ...draft.defaultRoomConfig, ...patch.defaultRoomConfig }
        : draft.defaultRoomConfig,
      gameTimers: patch.gameTimers ? { ...draft.gameTimers, ...patch.gameTimers } : draft.gameTimers,
      payoutRules: patch.payoutRules ? { ...draft.payoutRules, ...patch.payoutRules } : draft.payoutRules,
      platform: patch.platform ? { ...draft.platform, ...patch.platform } : draft.platform,
      featureFlags: patch.featureFlags
        ? { ...draft.featureFlags, ...patch.featureFlags }
        : draft.featureFlags,
      notifications: patch.notifications
        ? { ...draft.notifications, ...patch.notifications }
        : draft.notifications,
      emailNotifications: patch.emailNotifications
        ? { ...draft.emailNotifications, ...patch.emailNotifications }
        : draft.emailNotifications,
      paymentAccounts: patch.paymentAccounts ?? draft.paymentAccounts,
      paymentVerification: patch.paymentVerification
        ? { ...draft.paymentVerification, ...patch.paymentVerification }
        : draft.paymentVerification,
      headerAds: patch.headerAds ? { ...draft.headerAds, ...patch.headerAds } : draft.headerAds,
      leaderboardRewards: patch.leaderboardRewards
        ? { ...draft.leaderboardRewards, ...patch.leaderboardRewards }
        : draft.leaderboardRewards,
      winPatterns: patch.winPatterns ? { ...draft.winPatterns, ...patch.winPatterns } : draft.winPatterns,
      jackpot: patch.jackpot ? { ...draft.jackpot, ...patch.jackpot } : draft.jackpot,
      miniAppContent: patch.miniAppContent
        ? {
            ...draft.miniAppContent,
            ...patch.miniAppContent,
            overrides: {
              ...draft.miniAppContent.overrides,
              ...patch.miniAppContent.overrides,
            },
          }
        : draft.miniAppContent,
    });
  };

  const flushAllowlistEntry = useCallback((list: string[], raw: string): string[] | null => {
    const next = raw.trim().replace(/^@+/, "");
    if (!next) return null;
    const exists = list.some(
      (x) => x.trim().replace(/^@+/, "").toLowerCase() === next.toLowerCase()
    );
    if (exists) return list;
    return [...list, next];
  }, []);

  const saveAllowlist = useCallback(
    async (list: string[], successMessage = "Allowlist saved") => {
      if (!canEdit) return;
      setSavingAllowlist(true);
      try {
        const next = normalizeSettings(
          (await api.updateSettings({
            maintenanceAllowlist: list,
          })) as unknown as PlatformSettings,
          admin?.email
        );
        setSettings(next);
        setDraft(next);
        setLastUpdated(Date.now());
        push("success", successMessage);
      } catch (err) {
        push("error", err instanceof Error ? err.message : "Save failed");
      } finally {
        setSavingAllowlist(false);
      }
    },
    [admin?.email, canEdit, push]
  );

  const addAllowlistPlayer = useCallback(async () => {
    if (!draft || !canEdit) return;
    const current = draft.maintenanceAllowlist ?? [];
    const merged = flushAllowlistEntry(current, allowlistEntry);
    if (!merged) {
      push("info", "Enter a player ID (tg_…) or @username");
      return;
    }
    if (merged.length === current.length) {
      push("info", "Already on the allowlist");
      setAllowlistEntry("");
      return;
    }
    patchDraft({ maintenanceAllowlist: merged });
    setAllowlistEntry("");
    await saveAllowlist(merged, "Player allowed — access updates immediately");
  }, [allowlistEntry, canEdit, draft, flushAllowlistEntry, push, saveAllowlist]);

  const removeAllowlistPlayer = useCallback(
    async (entry: string) => {
      if (!draft || !canEdit) return;
      const merged = (draft.maintenanceAllowlist ?? []).filter((x) => x !== entry);
      patchDraft({ maintenanceAllowlist: merged });
      await saveAllowlist(merged, "Player removed from allowlist");
    },
    [canEdit, draft, saveAllowlist]
  );

  const loadJackpotLive = useCallback(async () => {
    setJackpotLiveLoading(true);
    setJackpotLiveError(false);
    try {
      const res = await fetch("/api/jackpot/status");
      if (!res.ok) throw new Error("unavailable");
      const data = (await res.json()) as JackpotLiveStatus;
      if (typeof data.poolEtb !== "number") throw new Error("invalid");
      setJackpotLive(data);
    } catch {
      setJackpotLive(null);
      setJackpotLiveError(true);
    } finally {
      setJackpotLiveLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab !== "jackpot") return;
    void loadJackpotLive();
    const interval = window.setInterval(() => void loadJackpotLive(), 10_000);
    return () => window.clearInterval(interval);
  }, [tab, loadJackpotLive]);

  const updatePaymentAccount = (id: string, patch: Partial<PaymentAccount>) => {
    if (!draft) return;
    patchDraft({
      paymentAccounts: draft.paymentAccounts.map((a) => (a.id === id ? { ...a, ...patch } : a)),
    });
  };

  const addPaymentAccount = () => {
    if (!draft) return;
    patchDraft({
      paymentAccounts: [
        ...draft.paymentAccounts,
        {
          id: `pay_${Date.now()}`,
          label: "New account",
          method: "TeleBirr",
          account: "",
          name: "",
          visible: false,
        },
      ],
    });
  };

  const removePaymentAccount = async (id: string, label: string) => {
    if (!draft || draft.paymentAccounts.length <= 1) return;
    const ok = await confirm({
      title: "Remove payment account",
      message: `Remove "${label || "this account"}" from player deposit instructions?`,
      confirmLabel: "Remove",
      variant: "danger",
    });
    if (!ok) return;
    patchDraft({ paymentAccounts: draft.paymentAccounts.filter((a) => a.id !== id) });
  };

  const updateHeaderAdSlide = (id: string, patch: Partial<HeaderAdSlide>) => {
    if (!draft) return;
    patchDraft({
      headerAds: {
        ...draft.headerAds,
        slides: draft.headerAds.slides.map((s) => (s.id === id ? { ...s, ...patch } : s)),
      },
    });
  };

  const addHeaderAdSlide = () => {
    if (!draft) return;
    const nextOrder = draft.headerAds.slides.length;
    patchDraft({
      headerAds: {
        ...draft.headerAds,
        slides: [
          ...draft.headerAds.slides,
          {
            id: `slide_${Date.now()}`,
            enabled: true,
            textEn: "",
            textAm: "",
            icon: "✨",
            gradient: "cyan",
            sortOrder: nextOrder,
          },
        ],
      },
    });
  };

  const removeHeaderAdSlide = async (id: string, index: number) => {
    if (!draft || draft.headerAds.slides.length <= 1) return;
    const ok = await confirm({
      title: "Remove header slide",
      message: `Remove slide ${index + 1} from the lobby carousel?`,
      confirmLabel: "Remove",
      variant: "danger",
    });
    if (!ok) return;
    patchDraft({
      headerAds: {
        ...draft.headerAds,
        slides: draft.headerAds.slides.filter((s) => s.id !== id),
      },
    });
  };

  const updateWinPattern = (id: string, patch: Partial<WinPatternDefinition>) => {
    if (!draft) return;
    patchDraft({
      winPatterns: {
        patterns: draft.winPatterns.patterns.map((pattern) =>
          pattern.id === id ? { ...pattern, ...patch } : pattern
        ),
      },
    });
  };

  const addCustomWinPattern = () => {
    if (!draft) return;
    const nextOrder =
      draft.winPatterns.patterns.reduce((max, pattern) => Math.max(max, pattern.sortOrder), 0) + 1;
    patchDraft({
      winPatterns: {
        patterns: [
          ...draft.winPatterns.patterns,
          {
            id: `custom_${Date.now()}`,
            labelEn: "New custom pattern",
            labelAm: "አዲስ ልዩ ንድፍ",
            enabled: false,
            kind: "custom",
            lineIndex: null,
            cells: [],
            sortOrder: nextOrder,
          },
        ],
      },
    });
  };

  const removeWinPattern = async (id: string, label: string) => {
    if (!draft) return;
    const ok = await confirm({
      title: "Remove win pattern",
      message: `Remove custom pattern "${label || "this pattern"}"?`,
      confirmLabel: "Remove",
      variant: "danger",
    });
    if (!ok) return;
    patchDraft({
      winPatterns: {
        patterns: draft.winPatterns.patterns.filter((pattern) => pattern.id !== id),
      },
    });
  };

  if (loading && !hasLoadedRef.current) return <LoadingPage />;
  if (loadError && !settings) {
    return (
      <RequirePermission permission="*.read">
        <PageHeader
          title="System Settings"
          description="Game parameters, timers, payout rules, maintenance, notifications, and platform configuration"
        />
        <ErrorState message={loadError} onRetry={() => void handleRefresh()} />
      </RequirePermission>
    );
  }
  if (!settings || !draft) return <LoadingPage />;

  const prizePreview = (stake: number, players: number, rake: number) => {
    const totalStakes = Math.round(stake * players * 100) / 100;
    const totalRake = Math.round(totalStakes * rake * 100) / 100;
    return Math.round((totalStakes - totalRake) * 100) / 100;
  };

  const saveTimers = () => {
    if (!draft) return;
    void save({
      defaultRoomConfig: {
        lobbySeconds: draft.defaultRoomConfig.lobbySeconds,
        lockSeconds: draft.defaultRoomConfig.lockSeconds,
        endedResetSeconds: draft.defaultRoomConfig.endedResetSeconds,
      },
      gameTimers: draft.gameTimers,
    });
  };

  const savePaymentAccounts = () => {
    if (!draft) return;
    const invalid = draft.paymentAccounts.find((acct) => acct.visible && !acct.account.trim());
    if (invalid) {
      push("error", `Visible account "${invalid.label || invalid.method}" needs an account number`);
      return;
    }
    void save({ paymentAccounts: draft.paymentAccounts });
  };

  const visiblePaymentAccounts = settings.paymentAccounts.filter((acct) => acct.visible).length;
  const draftVisiblePaymentAccounts = draft.paymentAccounts.filter((acct) => acct.visible).length;
  const visibleHeaderSlides = settings.headerAds.slides.filter((slide) => slide.enabled).length;
  const activeHeaderSlides = draft.headerAds.slides.filter((slide) => slide.enabled);

  const saveHeaderAds = () => {
    if (!draft) return;
    if (draft.headerAds.enabled && activeHeaderSlides.length === 0) {
      push("error", "Enable at least one marketing slide or turn off header ads");
      return;
    }
    const emptySlide = activeHeaderSlides.find(
      (slide) => !slide.textEn.trim() && !slide.textAm.trim()
    );
    if (emptySlide) {
      const index = draft.headerAds.slides.findIndex((slide) => slide.id === emptySlide.id);
      push("error", `Enabled slide ${index + 1} needs English or Amharic text`);
      return;
    }
    void save({ headerAds: draft.headerAds });
  };

  const saveWelcomeBonus = () => {
    if (!draft) return;
    if (draft.platform.defaultPlayerBalance < 0) {
      push("error", "Welcome bonus cannot be negative");
      return;
    }
    void save({ platform: { defaultPlayerBalance: draft.platform.defaultPlayerBalance } });
  };

  const saveDepositBonus = () => {
    if (!draft) return;
    if (draft.platform.depositBonusEnabled && draft.platform.depositBonusPercent <= 0) {
      push("error", "Deposit bonus percent must be greater than 0 when enabled");
      return;
    }
    void save({
      platform: {
        depositBonusEnabled: draft.platform.depositBonusEnabled,
        depositBonusPercent: draft.platform.depositBonusPercent,
        depositBonusMinAmount: draft.platform.depositBonusMinAmount,
      },
    });
  };

  const saveReferralBonus = () => {
    if (!draft) return;
    if (draft.platform.referralBonusEnabled && draft.platform.referralBonusAmount <= 0) {
      push("error", "Referral bonus amount must be greater than 0 when enabled");
      return;
    }
    if (draft.platform.referralBonusEnabled && draft.platform.referralBonusMinDeposit <= 0) {
      push("error", "Invitee minimum deposit must be greater than 0 when enabled");
      return;
    }
    void save({
      platform: {
        referralBonusEnabled: draft.platform.referralBonusEnabled,
        referralBonusAmount: draft.platform.referralBonusAmount,
        referralBonusMinDeposit: draft.platform.referralBonusMinDeposit,
      },
    });
  };

  const customRulePrefix = (category: RuleSectionId) => `${CUSTOM_RULE_PREFIX}${category}_`;

  const getRuleDefault = (key: string) =>
    RULE_TEXT_DEFAULTS[key as RuleEditorKey] as
      | { label: string; en: string; am: string }
      | undefined;

  const customRuleKeysForSection = (sectionId: RuleSectionId, includeDeleted = false): string[] => {
    if (!draft) return [];
    return Object.keys(draft.miniAppContent.overrides)
      .filter((key) => {
        if (!key.startsWith(customRulePrefix(sectionId))) return false;
        if (includeDeleted) return true;
        const entry = draft.miniAppContent.overrides[key];
        return Boolean(entry?.en?.trim() || entry?.am?.trim() || entry?.contexts?.length);
      })
      .sort();
  };

  const effectiveRuleText = (key: string, lang: "en" | "am"): string => {
    const fallback = getRuleDefault(key)?.[lang] ?? "";
    if (!draft) return fallback;
    return draft.miniAppContent.overrides[key]?.[lang] ?? fallback;
  };

  const updateRulesEnabled = (rulesEnabled: boolean) => {
    if (!draft) return;
    patchDraft({
      miniAppContent: {
        ...draft.miniAppContent,
        rulesEnabled,
      },
    });
  };

  const updateRuleText = (key: string, lang: "en" | "am", value: string) => {
    if (!draft) return;
    patchDraft({
      miniAppContent: {
        ...draft.miniAppContent,
        overrides: {
          ...draft.miniAppContent.overrides,
          [key]: {
            ...draft.miniAppContent.overrides[key],
            [lang]: value,
          },
        },
      },
    });
  };

  const addCustomRule = () => {
    if (!draft) return;
    const category = RULE_CATEGORY_OPTIONS.find((option) => option.id === newRuleCategory);
    if (!category) return;
    const key = `${CUSTOM_RULE_PREFIX}${category.id}_${Date.now()}`;
    patchDraft({
      miniAppContent: {
        ...draft.miniAppContent,
        overrides: {
          ...draft.miniAppContent.overrides,
          [key]: {
            en: "New rule",
            am: "አዲስ ህግ",
            contexts: [...category.contexts],
          },
        },
      },
    });
  };

  const removeCustomRule = (key: string) => {
    if (!draft) return;
    patchDraft({
      miniAppContent: {
        ...draft.miniAppContent,
        overrides: {
          ...draft.miniAppContent.overrides,
          [key]: {},
        },
      },
    });
  };

  const saveRulesEditor = () => {
    if (!draft) return;
    const overrides: Record<string, MiniAppContentEntryOverride> = {};
    for (const section of RULE_EDITOR_SECTIONS) {
      for (const key of [...section.keys, ...customRuleKeysForSection(section.id, true)]) {
        const override = draft.miniAppContent.overrides[key];
        if (override) overrides[key] = override;
      }
    }
    void save({
      miniAppContent: {
        rulesEnabled: draft.miniAppContent.rulesEnabled,
        overrides,
      },
    });
  };

  const saveJackpotSettings = async () => {
    if (!draft) return;
    if (draft.jackpot.gamesPerCycle < 1) {
      push("error", "Games per cycle must be at least 1");
      return;
    }
    if (draft.jackpot.contributionPercent > 1) {
      push("error", "Contribution cannot exceed 100% of entry fees");
      return;
    }
    if (draft.jackpot.enabled && draft.jackpot.contributionPercent <= 0) {
      push("error", "Contribution must be greater than 0% when jackpot is enabled");
      return;
    }
    await save({ jackpot: draft.jackpot });
    await loadJackpotLive();
  };

  const projectedJackpotPrizes = jackpotLive ? computeJackpotPrizes(jackpotLive.poolEtb) : null;

  return (
    <RequirePermission permission="*.read">
    <div>
      <PageHeader
        title="System Settings"
        description="Game parameters, timers, payout rules, maintenance, notifications, and platform configuration"
        action={
          <div className="flex flex-wrap items-center gap-2">
            {lastUpdated && (
              <span className="hidden text-xs text-muted sm:inline">
                Updated {formatRelative(lastUpdated)}
              </span>
            )}
            {!canEdit ? (
              <Badge variant="warning">Read-only — super admin required to edit</Badge>
            ) : isDirty ? (
              <Badge variant="warning">Unsaved changes</Badge>
            ) : (
              <Badge variant="success">Editable</Badge>
            )}
            <Button variant="secondary" size="sm" onClick={() => void handleRefresh()} disabled={loading}>
              <RefreshCw className="h-4 w-4" />
              Refresh
            </Button>
          </div>
        }
      />

      {loadError && (
        <p className="mb-4 rounded-xl border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-fg">
          Refresh error: {loadError}
        </p>
      )}

      <div className="mb-6 flex flex-wrap gap-2" role="tablist" aria-label="Settings sections">
        {(Object.keys(TAB_LABELS) as Tab[]).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`settings-tab-${key}`}
            aria-selected={tab === key}
            aria-controls={`settings-panel-${key}`}
            onClick={() => void switchTab(key)}
            className={cn(
              "admin-pill gap-1.5 px-4 py-2",
              tab === key ? "admin-pill-active" : "hover:bg-surface-muted hover:text-fg"
            )}
          >
            {TAB_ICONS[key]}
            {TAB_LABELS[key]}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="space-y-6" role="tabpanel" id="settings-panel-overview" aria-labelledby="settings-tab-overview">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Maintenance"
              value={settings.maintenanceMode ? "ON" : "OFF"}
              tone={settings.maintenanceMode ? "warning" : "success"}
              icon={<Wrench className="h-4 w-4" />}
              onClick={() => void switchTab("maintenance")}
            />
            <StatCard
              label="Default stake"
              value={`${settings.defaultRoomConfig.stake} ${settings.platform.currency}`}
              icon={<Gamepad2 className="h-4 w-4" />}
              onClick={() => void switchTab("game")}
            />
            <StatCard
              label="Platform rake"
              value={`${Math.round(settings.defaultRoomConfig.rakePercent * 100)}%`}
              icon={<Coins className="h-4 w-4" />}
              onClick={() => void switchTab("game")}
            />
            <StatCard
              label="Welcome bonus"
              value={`${settings.platform.defaultPlayerBalance} ${settings.platform.currency}`}
              delta="New players on first join"
              icon={<Gift className="h-4 w-4" />}
              tone={settings.platform.defaultPlayerBalance > 0 ? "success" : "default"}
              onClick={() => void switchTab("rewards")}
            />
            <StatCard
              label="Deposit bonus"
              value={
                settings.platform.depositBonusEnabled
                  ? settings.platform.depositBonusMinAmount > 0
                    ? `${settings.platform.depositBonusPercent}% ≥ ${settings.platform.depositBonusMinAmount} ETB`
                    : `${settings.platform.depositBonusPercent}%`
                  : "Off"
              }
              delta={
                settings.platform.depositBonusMinAmount > 0
                  ? `Bonus on deposits of ${settings.platform.depositBonusMinAmount} ETB+`
                  : "Extra credit on approved deposits"
              }
              icon={<Coins className="h-4 w-4" />}
              tone={settings.platform.depositBonusEnabled ? "success" : "default"}
              onClick={() => void switchTab("rewards")}
            />
            <StatCard
              label="Ball call interval"
              value={`${settings.gameTimers.callIntervalMs / 1000}s`}
              icon={<Clock className="h-4 w-4" />}
              onClick={() => void switchTab("timers")}
            />
            <StatCard
              label="Deposit accounts"
              value={String(visiblePaymentAccounts)}
              delta={`${settings.paymentAccounts.length} configured · ${
                settings.paymentVerification.enabled ? "SMS verify on" : "SMS verify off"
              }`}
              icon={<Shield className="h-4 w-4" />}
              tone={visiblePaymentAccounts > 0 ? "success" : "warning"}
              onClick={() => void switchTab("payments")}
            />
            <StatCard
              label="Marketing slides"
              value={settings.headerAds.enabled ? String(visibleHeaderSlides) : "Off"}
              delta={`${settings.headerAds.slides.length} configured · ${(settings.headerAds.slideIntervalMs / 1000).toFixed(1)}s rotation`}
              icon={<Megaphone className="h-4 w-4" />}
              tone={settings.headerAds.enabled && visibleHeaderSlides > 0 ? "success" : "default"}
              onClick={() => void switchTab("marketing")}
            />
            <StatCard
              label="Leaderboard rewards"
              value={
                settings.leaderboardRewards.daily.enabled || settings.leaderboardRewards.weekly.enabled
                  ? "On"
                  : "Off"
              }
              delta={`Daily top ${settings.leaderboardRewards.daily.winnerCount} · Weekly top ${settings.leaderboardRewards.weekly.winnerCount}`}
              icon={<Trophy className="h-4 w-4" />}
              tone={
                settings.leaderboardRewards.daily.enabled || settings.leaderboardRewards.weekly.enabled
                  ? "success"
                  : "default"
              }
              onClick={() => void switchTab("rewards")}
            />
            <StatCard
              label="Rolling jackpot"
              value={settings.jackpot.enabled ? "On" : "Off"}
              delta={`Every ${settings.jackpot.gamesPerCycle} games · ${Math.round(settings.jackpot.contributionPercent * 100)}% of entry fees`}
              icon={<Gift className="h-4 w-4" />}
              tone={settings.jackpot.enabled ? "success" : "default"}
              onClick={() => void switchTab("jackpot")}
            />
          </div>
          <Card title="Configuration summary">
            <dl className="grid gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted">Platform</dt>
                <dd className="mt-1 font-medium text-fg">{settings.platform.platformName}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted">Support</dt>
                <dd className="mt-1 font-medium text-fg">{settings.platform.supportEmail}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted">Deposit limits</dt>
                <dd className="mt-1 font-medium text-fg">
                  {settings.payoutRules.minDeposit} – {settings.payoutRules.maxDeposit} {settings.platform.currency}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted">Withdrawal limits</dt>
                <dd className="mt-1 font-medium text-fg">
                  {settings.payoutRules.minWithdrawal} – {settings.payoutRules.maxWithdrawal} {settings.platform.currency}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted">Lobby countdown</dt>
                <dd className="mt-1 font-medium text-fg">{settings.defaultRoomConfig.lobbySeconds}s</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted">Welcome bonus</dt>
                <dd className="mt-1 font-medium text-fg">
                  {settings.platform.defaultPlayerBalance} {settings.platform.currency} per new player
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted">Deposit bonus</dt>
                <dd className="mt-1 font-medium text-fg">
                  {settings.platform.depositBonusEnabled
                    ? settings.platform.depositBonusMinAmount > 0
                      ? `${settings.platform.depositBonusPercent}% on deposits of ${settings.platform.depositBonusMinAmount} ${settings.platform.currency} or more`
                      : `${settings.platform.depositBonusPercent}% on approved deposits`
                    : "Off"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted">Referral bonus</dt>
                <dd className="mt-1 font-medium text-fg">
                  {settings.platform.referralBonusEnabled
                    ? `${settings.platform.referralBonusAmount} ${settings.platform.currency} when invitee deposits ${settings.platform.referralBonusMinDeposit}+ ${settings.platform.currency}`
                    : "Off"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted">Max cards / player</dt>
                <dd className="mt-1 font-medium text-fg">{settings.platform.maxCardsPerPlayer}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted">Deposit accounts</dt>
                <dd className="mt-1 font-medium text-fg">
                  {visiblePaymentAccounts} visible of {settings.paymentAccounts.length}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted">Marketing slides</dt>
                <dd className="mt-1 font-medium text-fg">
                  {settings.headerAds.enabled ? `${visibleHeaderSlides} active` : "Header ads off"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted">Leaderboard rewards</dt>
                <dd className="mt-1 font-medium text-fg">
                  {settings.leaderboardRewards.daily.enabled || settings.leaderboardRewards.weekly.enabled
                    ? `Daily ${settings.leaderboardRewards.daily.enabled ? "on" : "off"} · Weekly ${settings.leaderboardRewards.weekly.enabled ? "on" : "off"}`
                    : "All reward periods off"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted">Rolling jackpot</dt>
                <dd className="mt-1 font-medium text-fg">
                  {settings.jackpot.enabled
                    ? `${Math.round(settings.jackpot.contributionPercent * 100)}% contribution every ${settings.jackpot.gamesPerCycle} games`
                    : "Disabled"}
                </dd>
              </div>
            </dl>
          </Card>
        </div>
      )}

      {tab === "game" && (
        <div className="space-y-6">
          <Card
            title="Default game parameters"
            subtitle="Applied when creating new rooms. Existing rooms keep their own config."
            action={
              canEdit && (
                <Button
                  loading={saving}
                  onClick={() =>
                    void save({
                      defaultRoomConfig: draft.defaultRoomConfig,
                      platform: { maxCardsPerPlayer: draft.platform.maxCardsPerPlayer },
                    })
                  }
                >
                  Save game settings
                </Button>
              )
            }
          >
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <NumberField
                label="Default stake"
                suffix={draft.platform.currency}
                value={draft.defaultRoomConfig.stake}
                disabled={!canEdit}
                min={1}
                onChange={(stake) => patchDraft({ defaultRoomConfig: { ...draft.defaultRoomConfig, stake } })}
              />
              <NumberField
                label="Min players"
                value={draft.defaultRoomConfig.minPlayers}
                disabled={!canEdit}
                min={1}
                onChange={(minPlayers) => patchDraft({ defaultRoomConfig: { ...draft.defaultRoomConfig, minPlayers } })}
              />
              <NumberField
                label="Max players"
                value={draft.defaultRoomConfig.maxPlayers}
                disabled={!canEdit}
                min={1}
                onChange={(maxPlayers) => patchDraft({ defaultRoomConfig: { ...draft.defaultRoomConfig, maxPlayers } })}
              />
              <NumberField
                label="Platform rake"
                step={0.01}
                min={0}
                max={1}
                value={draft.defaultRoomConfig.rakePercent}
                disabled={!canEdit}
                onChange={(rakePercent) => patchDraft({ defaultRoomConfig: { ...draft.defaultRoomConfig, rakePercent } })}
              />
              <NumberField
                label="Max cards per player"
                value={draft.platform.maxCardsPerPlayer}
                disabled={!canEdit}
                min={1}
                max={4}
                onChange={(maxCardsPerPlayer) => patchDraft({ platform: { ...draft.platform, maxCardsPerPlayer } })}
              />
            </div>
            <p className="mt-4 rounded-xl border border-border bg-surface-muted/30 px-4 py-3 text-sm text-muted">
              Prize pool preview (10 players, full cards):{" "}
              <span className="font-semibold text-fg">
                {prizePreview(draft.defaultRoomConfig.stake, 10, draft.defaultRoomConfig.rakePercent)}{" "}
                {draft.platform.currency}
              </span>{" "}
              after {Math.round(draft.defaultRoomConfig.rakePercent * 100)}% rake
            </p>
          </Card>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted">
                Choose which winner patterns are allowed in Bingo, rename them, and add custom shapes.
              </p>
              <div className="flex flex-wrap gap-2">
                {canEdit && (
                  <Button size="sm" variant="secondary" onClick={addCustomWinPattern}>
                    <Plus className="h-4 w-4" />
                    Add custom pattern
                  </Button>
                )}
                {canEdit && (
                  <Button
                    size="sm"
                    variant="highlight"
                    loading={saving}
                    onClick={() => void save({ winPatterns: draft.winPatterns })}
                  >
                    Save winner patterns
                  </Button>
                )}
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              {draft.winPatterns.patterns
                .slice()
                .sort((a, b) => a.sortOrder - b.sortOrder)
                .map((pattern) => (
                  <Card
                    key={pattern.id}
                    title={pattern.labelEn || pattern.id}
                    subtitle={winPatternKindLabel(pattern)}
                    action={
                      <div className="flex items-center gap-2">
                        <Badge variant={pattern.enabled ? "success" : "default"}>
                          {pattern.enabled ? "Enabled" : "Disabled"}
                        </Badge>
                        {canEdit && pattern.kind === "custom" && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void removeWinPattern(pattern.id, pattern.labelEn)}
                            aria-label="Remove pattern"
                          >
                            <Trash2 className="h-3.5 w-3.5 text-error" />
                          </Button>
                        )}
                      </div>
                    }
                  >
                    <div className="space-y-3">
                      <SettingToggle
                        label="Enabled"
                        description="Disabled patterns can no longer win new rounds"
                        checked={pattern.enabled}
                        disabled={!canEdit}
                        onChange={(enabled) => updateWinPattern(pattern.id, { enabled })}
                      />

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <Label>Name (English)</Label>
                          <Input
                            value={pattern.labelEn}
                            disabled={!canEdit}
                            onChange={(e) => updateWinPattern(pattern.id, { labelEn: e.target.value })}
                          />
                        </div>
                        <div>
                          <Label>Name (Amharic)</Label>
                          <Input
                            value={pattern.labelAm}
                            disabled={!canEdit}
                            onChange={(e) => updateWinPattern(pattern.id, { labelAm: e.target.value })}
                          />
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <Label>Pattern ID</Label>
                          <Input value={pattern.id} disabled />
                        </div>
                        <NumberField
                          label="Display order"
                          value={pattern.sortOrder}
                          disabled={!canEdit}
                          min={0}
                          onChange={(sortOrder) => updateWinPattern(pattern.id, { sortOrder })}
                        />
                      </div>

                      {pattern.kind === "custom" && (
                        <div>
                          <Label>Cells (row,col)</Label>
                          <Textarea
                            rows={2}
                            disabled={!canEdit}
                            placeholder="0,0 | 0,4 | 2,2"
                            value={serializePatternCells(pattern.cells)}
                            onChange={(e) =>
                              updateWinPattern(pattern.id, {
                                cells: parsePatternCells(e.target.value),
                              })
                            }
                          />
                          <p className="mt-1 text-[10px] text-muted">
                            Use 0-4 grid positions separated by <code>|</code>. Example: <code>0,0 | 2,2 | 4,4</code>
                          </p>
                        </div>
                      )}

                      {pattern.kind !== "custom" && pattern.cells.length > 0 && (
                        <p className="rounded-xl border border-border bg-surface-muted/20 px-3 py-2 text-xs text-muted">
                          Fixed cells: {serializePatternCells(pattern.cells)}
                        </p>
                      )}
                    </div>
                  </Card>
                ))}
            </div>
          </div>
        </div>
      )}

      {tab === "timers" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card
            title="Round phase timers"
            subtitle="Countdown durations for each game phase (new rooms)"
            action={
              canEdit && (
                <Button loading={saving} onClick={saveTimers}>
                  Save timers
                </Button>
              )
            }
          >
            <div className="grid gap-4">
              <NumberField
                label="Lobby countdown"
                suffix="sec"
                value={draft.defaultRoomConfig.lobbySeconds}
                disabled={!canEdit}
                min={5}
                onChange={(lobbySeconds) => patchDraft({ defaultRoomConfig: { ...draft.defaultRoomConfig, lobbySeconds } })}
              />
              <NumberField
                label="Lock phase"
                suffix="sec"
                value={draft.defaultRoomConfig.lockSeconds}
                disabled={!canEdit}
                min={1}
                onChange={(lockSeconds) => patchDraft({ defaultRoomConfig: { ...draft.defaultRoomConfig, lockSeconds } })}
              />
              <NumberField
                label="Post-game reset"
                suffix="sec"
                value={draft.defaultRoomConfig.endedResetSeconds}
                disabled={!canEdit}
                min={5}
                onChange={(endedResetSeconds) =>
                  patchDraft({ defaultRoomConfig: { ...draft.defaultRoomConfig, endedResetSeconds } })
                }
              />
              <NumberField
                label="Ball call interval"
                suffix="sec"
                value={draft.gameTimers.callIntervalMs / 1000}
                disabled={!canEdit}
                min={1}
                step={0.5}
                onChange={(sec) =>
                  patchDraft({
                    gameTimers: { ...draft.gameTimers, callIntervalMs: Math.round(sec * 1000) },
                  })
                }
              />
            </div>
          </Card>

          <Card
            title="Live draw timers"
            subtitle="Engine tick rates during active rounds"
            action={
              canEdit && (
                <Button loading={saving} onClick={saveTimers}>
                  Save draw timers
                </Button>
              )
            }
          >
            <div className="grid gap-4">
              <NumberField
                label="Phase tick interval"
                suffix="ms"
                value={draft.gameTimers.tickIntervalMs}
                disabled={!canEdit}
                min={250}
                step={250}
                onChange={(tickIntervalMs) => patchDraft({ gameTimers: { ...draft.gameTimers, tickIntervalMs } })}
              />
              <p className="text-sm text-muted">
                Current call changes every {(draft.gameTimers.callIntervalMs / 1000).toFixed(1)}s. Tick interval controls
                the engine update frequency during countdowns and claim settlement.
              </p>
            </div>
          </Card>
        </div>
      )}

      {tab === "payouts" && (
        <Card
          title="Payout & wallet rules"
          subtitle="Deposit/withdrawal limits and fees enforced on player wallet API"
          action={
            canEdit && (
              <Button loading={saving} onClick={() => void save({ payoutRules: draft.payoutRules })}>
                Save payout rules
              </Button>
            )
          }
        >
          <div className="mb-6 grid gap-3 sm:grid-cols-2">
            <SettingToggle
              label="Enable Deposits"
              description="When off, players cannot deposit via app or chat."
              checked={draft.payoutRules.depositsEnabled !== false}
              disabled={!canEdit}
              onChange={(depositsEnabled) =>
                patchDraft({ payoutRules: { ...draft.payoutRules, depositsEnabled } })
              }
            />
            <SettingToggle
              label="Enable Withdrawals"
              description="When off, players cannot withdraw via app or chat."
              checked={draft.payoutRules.withdrawalsEnabled !== false}
              disabled={!canEdit}
              onChange={(withdrawalsEnabled) =>
                patchDraft({ payoutRules: { ...draft.payoutRules, withdrawalsEnabled } })
              }
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <NumberField
              label="Min deposit"
              suffix={draft.platform.currency}
              value={draft.payoutRules.minDeposit}
              disabled={!canEdit}
              min={1}
              onChange={(minDeposit) => patchDraft({ payoutRules: { ...draft.payoutRules, minDeposit } })}
            />
            <NumberField
              label="Max deposit"
              suffix={draft.platform.currency}
              value={draft.payoutRules.maxDeposit}
              disabled={!canEdit}
              min={1}
              onChange={(maxDeposit) => patchDraft({ payoutRules: { ...draft.payoutRules, maxDeposit } })}
            />
            <NumberField
              label="Min withdrawal"
              suffix={draft.platform.currency}
              value={draft.payoutRules.minWithdrawal}
              disabled={!canEdit}
              min={1}
              onChange={(minWithdrawal) => patchDraft({ payoutRules: { ...draft.payoutRules, minWithdrawal } })}
            />
            <NumberField
              label="Max withdrawal"
              suffix={draft.platform.currency}
              value={draft.payoutRules.maxWithdrawal}
              disabled={!canEdit}
              min={1}
              onChange={(maxWithdrawal) => patchDraft({ payoutRules: { ...draft.payoutRules, maxWithdrawal } })}
            />
            <NumberField
              label="Min deposit to unlock (claim amount)"
              suffix={draft.platform.currency}
              value={draft.payoutRules.minDepositToUnlock ?? 100}
              disabled={!canEdit}
              min={0}
              onChange={(minDepositToUnlock) =>
                patchDraft({ payoutRules: { ...draft.payoutRules, minDepositToUnlock } })
              }
            />
            <NumberField
              label="Withdrawal fee"
              step={0.01}
              min={0}
              max={1}
              value={draft.payoutRules.withdrawalFeePercent}
              disabled={!canEdit}
              onChange={(withdrawalFeePercent) =>
                patchDraft({ payoutRules: { ...draft.payoutRules, withdrawalFeePercent } })
              }
            />
            <NumberField
              label="Auto-approve deposits under"
              suffix={draft.platform.currency}
              value={draft.payoutRules.autoApproveDepositLimit}
              disabled={!canEdit}
              min={0}
              onChange={(autoApproveDepositLimit) =>
                patchDraft({ payoutRules: { ...draft.payoutRules, autoApproveDepositLimit } })
              }
            />
          </div>
          <p className="mt-4 text-sm text-muted">
            Withdrawal fee: {Math.round(draft.payoutRules.withdrawalFeePercent * 100)}%. First-deposit unlock:
            players without an approved deposit see a lock screen; the claim button opens deposit at{" "}
            {draft.payoutRules.minDepositToUnlock ?? 100} {draft.platform.currency} (set to 0 to disable). Any
            approved deposit unlocks withdrawals. Withdrawals are approved manually in Finance after you send
            TeleBirr/CBE from your merchant account.
          </p>

          <div className="mt-8 border-t border-border pt-6">
            <h3 className="text-sm font-semibold text-heading">Payment verification (SMS gateway)</h3>
            <p className="mt-1 text-sm text-muted">
              TeleBirr and CBE deposits are verified via the Android SMS gateway. Configure the merchant phone,
              webhook, and monitor incoming transfers on the{" "}
              <Link to="/sms-gateway" className="font-medium text-primary underline">
                SMS Gateway
              </Link>{" "}
              page.
            </p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <SettingToggle
                label="Enable automatic verification"
                description="Match player Txn IDs against SMS captures from the merchant phone"
                checked={draft.paymentVerification.enabled}
                disabled={!canEdit}
                onChange={(enabled) =>
                  patchDraft({ paymentVerification: { ...draft.paymentVerification, enabled } })
                }
              />
              <SettingToggle
                label="Auto-approve verified deposits"
                description="Credit wallet when SMS amount matches and is within the auto-approve limit"
                checked={draft.paymentVerification.autoApproveEnabled}
                disabled={!canEdit}
                onChange={(autoApproveEnabled) =>
                  patchDraft({ paymentVerification: { ...draft.paymentVerification, autoApproveEnabled } })
                }
              />
              <NumberField
                label="Amount tolerance"
                suffix={draft.platform.currency}
                value={draft.paymentVerification.amountToleranceEtb}
                disabled={!canEdit}
                min={0}
                step={0.5}
                onChange={(amountToleranceEtb) =>
                  patchDraft({ paymentVerification: { ...draft.paymentVerification, amountToleranceEtb } })
                }
              />
            </div>
            {canEdit && (
              <div className="mt-4">
                <Button
                  loading={saving}
                  variant="secondary"
                  onClick={() => void save({ paymentVerification: draft.paymentVerification })}
                >
                  Save verification settings
                </Button>
              </div>
            )}
          </div>
        </Card>
      )}

      {tab === "maintenance" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Maintenance mode">
            <p className="mb-4 text-sm text-muted">
              When enabled, only Allowed Players can join. Everyone else sees your maintenance
              message. Admins can still access this dashboard.
            </p>
            <div className="mb-4 flex items-center gap-3">
              <Badge variant={draft.maintenanceMode ? "warning" : "success"}>
                {draft.maintenanceMode ? "Maintenance active" : "Platform live"}
              </Badge>
              {draft.maintenanceMode && (
                <Badge variant="info">
                  {(draft.maintenanceAllowlist ?? []).length} tester
                  {(draft.maintenanceAllowlist ?? []).length === 1 ? "" : "s"} allowed
                </Badge>
              )}
            </div>
            {canEdit && (
              <Button
                variant={draft.maintenanceMode ? "danger" : "primary"}
                loading={saving}
                onClick={() => {
                  const next = !draft.maintenanceMode;
                  const allowlist = draft.maintenanceAllowlist ?? [];
                  if (next && allowlist.length === 0) {
                    push(
                      "info",
                      "Add at least one Allowed Player before enabling maintenance (use their tg_… ID)."
                    );
                  }
                  patchDraft({ maintenanceMode: next });
                  // Always send allowlist with the toggle so unsaved tester entries are not dropped.
                  void save({
                    maintenanceMode: next,
                    maintenanceAllowlist: allowlist,
                  });
                }}
              >
                {draft.maintenanceMode ? "Disable maintenance" : "Enable maintenance"}
              </Button>
            )}
          </Card>

          <Card
            title="Maintenance message"
            action={
              canEdit && (
                <Button
                  loading={saving}
                  onClick={() => void save({ maintenanceMessage: draft.maintenanceMessage })}
                >
                  Save message
                </Button>
              )
            }
          >
            <Label>Player-facing message</Label>
            <Textarea
              value={draft.maintenanceMessage}
              disabled={!canEdit}
              rows={4}
              onChange={(e) => patchDraft({ maintenanceMessage: e.target.value })}
            />
          </Card>

          <Card
            title="Allowed Players"
            className="lg:col-span-2"
            subtitle="Use the exact Telegram player ID (tg_123…). Username works only if the player shared one with Telegram. Add saves immediately — no extra Save click required."
            action={
              canEdit && (
                <Button
                  loading={savingAllowlist}
                  onClick={() => {
                    const current = draft.maintenanceAllowlist ?? [];
                    const merged = flushAllowlistEntry(current, allowlistEntry) ?? current;
                    setAllowlistEntry("");
                    void saveAllowlist(merged);
                  }}
                >
                  Save allowlist
                </Button>
              )
            }
          >
            {canEdit && (
              <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="min-w-0 flex-1">
                  <Label>Add player ID or username</Label>
                  <Input
                    value={allowlistEntry}
                    placeholder="tg_123456789 or @username"
                    disabled={savingAllowlist}
                    onChange={(e) => setAllowlistEntry(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter") return;
                      e.preventDefault();
                      void addAllowlistPlayer();
                    }}
                  />
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  loading={savingAllowlist}
                  onClick={() => void addAllowlistPlayer()}
                >
                  <Plus className="mr-1.5 h-4 w-4" />
                  Add
                </Button>
              </div>
            )}

            {(draft.maintenanceAllowlist ?? []).length === 0 ? (
              <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-muted">
                No allowed players yet. Add a tester with their full ID like{" "}
                <span className="font-mono text-fg">tg_8921832268</span>, then enable maintenance.
              </p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {(draft.maintenanceAllowlist ?? []).map((entry) => (
                  <li
                    key={entry}
                    className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm"
                  >
                    <span className="truncate font-mono font-medium text-fg">{entry}</span>
                    {canEdit && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        loading={savingAllowlist}
                        onClick={() => void removeAllowlistPlayer(entry)}
                      >
                        <Trash2 className="h-4 w-4" />
                        Remove
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {tab === "notifications" && (
        <>
        <Card
          title="Email notifications"
          subtitle="Send dashboard alerts to your inbox when deposits, withdrawals, or security events occur"
          action={
            canEdit && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  loading={testingEmail}
                  onClick={() => void sendTestEmail()}
                >
                  Send test email
                </Button>
                <Button
                  loading={saving}
                  onClick={() => void save({ emailNotifications: draft.emailNotifications })}
                >
                  Save email settings
                </Button>
              </div>
            )
          }
          className="mb-6"
        >
          <div className="space-y-4">
            <SettingToggle
              label="Enable email alerts"
              description="When on, matching alerts below are also emailed to the address below"
              checked={draft.emailNotifications.enabled}
              disabled={!canEdit}
              onChange={(enabled) =>
                patchDraft({ emailNotifications: { ...draft.emailNotifications, enabled } })
              }
            />
            <div>
              <Label>Notification email</Label>
              <Input
                type="email"
                value={draft.emailNotifications.recipientEmail}
                disabled={!canEdit}
                placeholder={admin?.email ?? "you@example.com"}
                onChange={(e) =>
                  patchDraft({
                    emailNotifications: { ...draft.emailNotifications, recipientEmail: e.target.value },
                  })
                }
              />
              <p className="mt-1 text-xs text-muted">
                Leave blank to use your super admin login email. Change login email under Profile → Login credentials.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>SMTP host</Label>
                <Input
                  value={draft.emailNotifications.smtpHost}
                  disabled={!canEdit}
                  placeholder="smtp.gmail.com"
                  onChange={(e) =>
                    patchDraft({
                      emailNotifications: { ...draft.emailNotifications, smtpHost: e.target.value },
                    })
                  }
                />
              </div>
              <div>
                <Label>SMTP port</Label>
                <Input
                  type="number"
                  value={draft.emailNotifications.smtpPort}
                  disabled={!canEdit}
                  onChange={(e) =>
                    patchDraft({
                      emailNotifications: {
                        ...draft.emailNotifications,
                        smtpPort: Number(e.target.value) || 587,
                      },
                    })
                  }
                />
              </div>
              <div>
                <Label>SMTP username</Label>
                <Input
                  value={draft.emailNotifications.smtpUser}
                  disabled={!canEdit}
                  onChange={(e) =>
                    patchDraft({
                      emailNotifications: { ...draft.emailNotifications, smtpUser: e.target.value },
                    })
                  }
                />
              </div>
              <div>
                <Label>SMTP password</Label>
                <Input
                  type="password"
                  value={draft.emailNotifications.smtpPass}
                  disabled={!canEdit}
                  placeholder="App password or SMTP secret"
                  onChange={(e) =>
                    patchDraft({
                      emailNotifications: { ...draft.emailNotifications, smtpPass: e.target.value },
                    })
                  }
                />
              </div>
              <div className="sm:col-span-2">
                <Label>From address</Label>
                <Input
                  type="email"
                  value={draft.emailNotifications.fromEmail}
                  disabled={!canEdit}
                  placeholder="Bingo Champ <alerts@yourdomain.com>"
                  onChange={(e) =>
                    patchDraft({
                      emailNotifications: { ...draft.emailNotifications, fromEmail: e.target.value },
                    })
                  }
                />
              </div>
            </div>
            <SettingToggle
              label="Use TLS/SSL"
              description="Enable for port 465 (SSL). Leave off for STARTTLS on port 587 (Gmail)."
              checked={draft.emailNotifications.smtpSecure}
              disabled={!canEdit}
              onChange={(smtpSecure) =>
                patchDraft({ emailNotifications: { ...draft.emailNotifications, smtpSecure } })
              }
            />
            <div className="rounded-xl border border-border bg-surface-muted/30 px-4 py-3 text-sm text-muted">
              <p className="font-medium text-heading">Gmail setup</p>
              <ul className="mt-2 list-inside list-disc space-y-1">
                <li>Enable 2-Step Verification on your Google account</li>
                <li>Create an App Password at myaccount.google.com/apppasswords</li>
                <li>SMTP user = full Gmail address (e.g. you@gmail.com)</li>
                <li>SMTP password = the 16-character App Password (not your login password)</li>
                <li>Host smtp.gmail.com, port 587, TLS/SSL off</li>
              </ul>
            </div>
          </div>
        </Card>
        <Card
          title="Admin notification settings"
          subtitle="Controls which alerts appear in Notifications and the overview dashboard"
          action={
            canEdit && (
              <Button loading={saving} onClick={() => void save({ notifications: draft.notifications })}>
                Save notification settings
              </Button>
            )
          }
        >
          <div className="space-y-3">
            <SettingToggle
              label="Deposit alerts"
              description="Pending deposit requests and large deposits"
              checked={draft.notifications.depositAlerts}
              disabled={!canEdit}
              onChange={(depositAlerts) =>
                patchDraft({ notifications: { ...draft.notifications, depositAlerts } })
              }
            />
            <SettingToggle
              label="Withdrawal alerts"
              description="Pending payout queue and large withdrawals"
              checked={draft.notifications.withdrawalAlerts}
              disabled={!canEdit}
              onChange={(withdrawalAlerts) =>
                patchDraft({ notifications: { ...draft.notifications, withdrawalAlerts } })
              }
            />
            <SettingToggle
              label="Fraud alerts"
              description="Suspicious balance adjustments and fraud events"
              checked={draft.notifications.fraudAlerts}
              disabled={!canEdit}
              onChange={(fraudAlerts) =>
                patchDraft({ notifications: { ...draft.notifications, fraudAlerts } })
              }
            />
            <SettingToggle
              label="Security alerts"
              description="Failed logins, rate limits, and high-severity events"
              checked={draft.notifications.securityAlerts}
              disabled={!canEdit}
              onChange={(securityAlerts) =>
                patchDraft({ notifications: { ...draft.notifications, securityAlerts } })
              }
            />
            <SettingToggle
              label="Game alerts"
              description="Live games in progress"
              checked={draft.notifications.gameAlerts}
              disabled={!canEdit}
              onChange={(gameAlerts) =>
                patchDraft({ notifications: { ...draft.notifications, gameAlerts } })
              }
            />
            <SettingToggle
              label="Maintenance alerts"
              description="Show maintenance mode status on overview"
              checked={draft.notifications.maintenanceAlerts}
              disabled={!canEdit}
              onChange={(maintenanceAlerts) =>
                patchDraft({ notifications: { ...draft.notifications, maintenanceAlerts } })
              }
            />
          </div>
          <div className="mt-6 max-w-xs">
            <NumberField
              label="Large transaction threshold"
              suffix={draft.platform.currency}
              value={draft.notifications.largeTransactionThreshold}
              disabled={!canEdit}
              min={100}
              onChange={(largeTransactionThreshold) =>
                patchDraft({ notifications: { ...draft.notifications, largeTransactionThreshold } })
              }
            />
          </div>
        </Card>
        </>
      )}

      {tab === "platform" && (
        <div className="space-y-6" role="tabpanel" id="settings-panel-platform" aria-labelledby="settings-tab-platform">
        <Card
          title="Platform configuration"
          action={
            canEdit && (
              <Button loading={saving} onClick={() => void save({ platform: draft.platform })}>
                Save platform config
              </Button>
            )
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label>Platform name</Label>
              <Input
                value={draft.platform.platformName}
                disabled={!canEdit}
                onChange={(e) => patchDraft({ platform: { ...draft.platform, platformName: e.target.value } })}
              />
            </div>
            <div>
              <Label>Support email</Label>
              <Input
                type="email"
                value={draft.platform.supportEmail}
                disabled={!canEdit}
                onChange={(e) => patchDraft({ platform: { ...draft.platform, supportEmail: e.target.value } })}
              />
            </div>
            <div>
              <Label>Currency code</Label>
              <Input
                value={draft.platform.currency}
                disabled={!canEdit}
                onChange={(e) => patchDraft({ platform: { ...draft.platform, currency: e.target.value } })}
              />
            </div>
            <NumberField
              label="Welcome bonus amount"
              suffix={draft.platform.currency}
              value={draft.platform.defaultPlayerBalance}
              disabled={!canEdit}
              min={0}
              onChange={(defaultPlayerBalance) =>
                patchDraft({ platform: { ...draft.platform, defaultPlayerBalance } })
              }
            />
          </div>
          <p className="mt-4 text-sm text-muted">
            Welcome bonus is credited when a new player first opens their wallet (Telegram sign-in). Set to{" "}
            <strong className="text-fg">0</strong> to disable. Also editable under{" "}
            <button type="button" className="font-semibold text-secondary hover:underline" onClick={() => void switchTab("rewards")}>
              Rewards
            </button>
            . Platform name and currency are exposed via{" "}
            <code className="text-fg">GET /api/platform/status</code> for the player app.
          </p>
        </Card>

        <Card
          title="Feature flags"
          subtitle="Kill-switches for optional behaviors — turn off to isolate regressions without a code rollback"
          action={
            canEdit && (
              <Button
                loading={saving}
                onClick={() => void save({ featureFlags: draft.featureFlags })}
              >
                Save feature flags
              </Button>
            )
          }
        >
          <div className="mb-3 flex items-center gap-2 text-sm text-muted">
            <ToggleLeft className="h-4 w-4" />
            Defaults are ON. Disable only to contain an incident.
          </div>
          <div className="space-y-3">
            <SettingToggle
              label="Maintenance allowlist"
              description="Let listed players join while maintenance mode is on."
              checked={draft.featureFlags.maintenanceAllowlist}
              disabled={!canEdit}
              onChange={(maintenanceAllowlist) =>
                patchDraft({ featureFlags: { ...draft.featureFlags, maintenanceAllowlist } })
              }
            />
            <SettingToggle
              label="Optimistic wallet debit"
              description="Instant local balance change when selecting lobby cards (player app)."
              checked={draft.featureFlags.optimisticWalletDebit}
              disabled={!canEdit}
              onChange={(optimisticWalletDebit) =>
                patchDraft({ featureFlags: { ...draft.featureFlags, optimisticWalletDebit } })
              }
            />
            <SettingToggle
              label="Lobby billing stale-key recovery"
              description="Re-charge after select→deselect→select (prevents free cards). Keep ON in production."
              checked={draft.featureFlags.lobbyBillingStaleKeyRecovery}
              disabled={!canEdit}
              onChange={(lobbyBillingStaleKeyRecovery) =>
                patchDraft({
                  featureFlags: { ...draft.featureFlags, lobbyBillingStaleKeyRecovery },
                })
              }
            />
          </div>
        </Card>
        </div>
      )}

      {tab === "payments" && (
        <div className="space-y-4" role="tabpanel" id="settings-panel-payments" aria-labelledby="settings-tab-payments">
          <Card
            title="Player deposit instructions"
            subtitle="Accounts shown in the player wallet when they submit a deposit"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={draftVisiblePaymentAccounts > 0 ? "success" : "warning"}>
                {draftVisiblePaymentAccounts} visible
              </Badge>
              <Badge variant="default">
                {draft.paymentAccounts.length - draftVisiblePaymentAccounts} hidden
              </Badge>
              <Badge variant={draft.paymentVerification.enabled ? "success" : "default"}>
                {draft.paymentVerification.enabled ? "SMS verification on" : "SMS verification off"}
              </Badge>
            </div>
            <p className="mt-3 text-sm text-muted">
              Deposit limits and auto-approve rules live under{" "}
              <button
                type="button"
                className="font-semibold text-secondary hover:underline"
                onClick={() => void switchTab("payouts")}
              >
                Payout rules
              </button>
              . Configure the merchant phone and incoming SMS on the{" "}
              <Link to="/sms-gateway" className="font-semibold text-secondary hover:underline">
                SMS Gateway
              </Link>{" "}
              page.
            </p>
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">
              Manage deposit accounts shown to players. Hidden accounts stay in admin only.
            </p>
            <div className="flex flex-wrap gap-2">
              {canEdit && (
                <Button size="sm" variant="secondary" onClick={addPaymentAccount}>
                  <Plus className="h-4 w-4" />
                  Add account
                </Button>
              )}
              {canEdit && (
                <Button size="sm" variant="highlight" loading={saving} onClick={savePaymentAccounts}>
                  Save changes
                </Button>
              )}
            </div>
          </div>

          {draft.paymentAccounts.length === 0 ? (
            <Card title="No payment accounts">
              <p className="text-sm text-muted">
                Players need at least one visible deposit account in their wallet. Add TeleBirr, CBE, or another
                provider to get started.
              </p>
              {canEdit && (
                <Button className="mt-4" size="sm" variant="highlight" onClick={addPaymentAccount}>
                  <Plus className="h-4 w-4" />
                  Add first account
                </Button>
              )}
            </Card>
          ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {draft.paymentAccounts.map((acct) => (
              <Card
                key={acct.id}
                title={acct.label || "Payment account"}
                action={
                  <div className="flex items-center gap-2">
                    <Badge variant={acct.visible ? "success" : "default"}>
                      {acct.visible ? "Visible" : "Hidden"}
                    </Badge>
                    {canEdit && draft.paymentAccounts.length > 1 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void removePaymentAccount(acct.id, acct.label)}
                        aria-label="Remove account"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-error" />
                      </Button>
                    )}
                  </div>
                }
              >
                <div className="space-y-3">
                  <SettingToggle
                    label="Visible to players"
                    description="When off, this account is hidden from the player wallet"
                    checked={acct.visible}
                    disabled={!canEdit}
                    onChange={(visible) => updatePaymentAccount(acct.id, { visible })}
                  />
                  <div>
                    <Label>Provider label</Label>
                    <Input
                      value={acct.label}
                      disabled={!canEdit}
                      placeholder="e.g. TeleBirr, CBE"
                      onChange={(e) => updatePaymentAccount(acct.id, { label: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label>Method ID</Label>
                    <Select
                      value={acct.method}
                      disabled={!canEdit}
                      onChange={(e) => updatePaymentAccount(acct.id, { method: e.target.value })}
                    >
                      <option value="TeleBirr">TeleBirr</option>
                      <option value="CBE">CBE</option>
                      <option value="Other">Other</option>
                    </Select>
                    <p className="mt-1 text-[10px] text-muted">Used when players submit deposits</p>
                  </div>
                  <div>
                    <Label>Account number</Label>
                    <Input
                      value={acct.account}
                      disabled={!canEdit}
                      onChange={(e) => updatePaymentAccount(acct.id, { account: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label>Account name</Label>
                    <Input
                      value={acct.name}
                      disabled={!canEdit}
                      onChange={(e) => updatePaymentAccount(acct.id, { name: e.target.value })}
                    />
                  </div>
                </div>
              </Card>
            ))}
          </div>
          )}
        </div>
      )}

      {tab === "marketing" && (
        <div className="space-y-6" role="tabpanel" id="settings-panel-marketing" aria-labelledby="settings-tab-marketing">
          <Card
            title="Header ad banner"
            subtitle="Controls the promotional slider in the player app header"
            action={
              canEdit && (
                <Button
                  loading={saving}
                  onClick={saveHeaderAds}
                >
                  Save marketing settings
                </Button>
              )
            }
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <SettingToggle
                label="Enable header ads"
                description="Show promotional messages in the player app header"
                checked={draft.headerAds.enabled}
                disabled={!canEdit}
                onChange={(enabled) =>
                  patchDraft({ headerAds: { ...draft.headerAds, enabled } })
                }
              />
              <div>
                <Label>Display style</Label>
                <Select
                  value={draft.headerAds.displayStyle}
                  disabled={!canEdit}
                  onChange={(e) =>
                    patchDraft({
                      headerAds: {
                        ...draft.headerAds,
                        displayStyle: e.target.value as HeaderAdDisplayStyle,
                      },
                    })
                  }
                >
                  {(Object.keys(DISPLAY_STYLE_LABELS) as HeaderAdDisplayStyle[]).map((style) => (
                    <option key={style} value={style}>
                      {DISPLAY_STYLE_LABELS[style]}
                    </option>
                  ))}
                </Select>
              </div>
              <NumberField
                label="Slide interval"
                suffix="sec"
                value={draft.headerAds.slideIntervalMs / 1000}
                disabled={!canEdit}
                min={2}
                max={60}
                step={0.5}
                onChange={(seconds) =>
                  patchDraft({
                    headerAds: { ...draft.headerAds, slideIntervalMs: Math.round(seconds * 1000) },
                  })
                }
              />
              <div>
                <Label>Font family</Label>
                <Select
                  value={draft.headerAds.fontFamily}
                  disabled={!canEdit}
                  onChange={(e) =>
                    patchDraft({
                      headerAds: {
                        ...draft.headerAds,
                        fontFamily: e.target.value as HeaderAdFontFamily,
                      },
                    })
                  }
                >
                  {(Object.keys(FONT_FAMILY_LABELS) as HeaderAdFontFamily[]).map((family) => (
                    <option key={family} value={family}>
                      {FONT_FAMILY_LABELS[family]}
                    </option>
                  ))}
                </Select>
              </div>
              <NumberField
                label="Font size"
                suffix="px"
                value={draft.headerAds.fontSizePx}
                disabled={!canEdit}
                min={10}
                max={24}
                step={1}
                onChange={(fontSizePx) =>
                  patchDraft({ headerAds: { ...draft.headerAds, fontSizePx } })
                }
              />
            </div>
            <p className="mt-4 text-sm text-muted">
              Changes are exposed via <code className="text-fg">GET /api/platform/status</code> and
              picked up by the player app within about a minute.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="admin-inset-panel p-3">
                <p className="text-xs text-muted">Active slides</p>
                <p className="mt-1 text-lg font-bold text-fg">
                  {activeHeaderSlides.length}/{draft.headerAds.slides.length}
                </p>
              </div>
              <div className="admin-inset-panel p-3">
                <p className="text-xs text-muted">Rotation interval</p>
                <p className="mt-1 text-lg font-bold text-fg">
                  {(draft.headerAds.slideIntervalMs / 1000).toFixed(1)}s
                </p>
              </div>
              <div className="admin-inset-panel p-3">
                <p className="text-xs text-muted">Display style</p>
                <p className="mt-1 text-lg font-bold text-fg">
                  {DISPLAY_STYLE_LABELS[draft.headerAds.displayStyle]}
                </p>
              </div>
            </div>
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">
              Manage individual ad slides. Disabled slides are skipped in rotation.
            </p>
            <div className="flex flex-wrap gap-2">
              {canEdit && (
                <Button size="sm" variant="secondary" onClick={addHeaderAdSlide}>
                  <Plus className="h-4 w-4" />
                  Add slide
                </Button>
              )}
              {canEdit && (
                <Button
                  size="sm"
                  variant="highlight"
                  loading={saving}
                  onClick={saveHeaderAds}
                >
                  Save slides
                </Button>
              )}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {draft.headerAds.slides.map((slide, index) => (
              <Card
                key={slide.id}
                title={`Slide ${index + 1}`}
                action={
                  <div className="flex items-center gap-2">
                    <Badge variant={slide.enabled ? "success" : "default"}>
                      {slide.enabled ? "Enabled" : "Disabled"}
                    </Badge>
                    {canEdit && draft.headerAds.slides.length > 1 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void removeHeaderAdSlide(slide.id, index)}
                        aria-label="Remove slide"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-error" />
                      </Button>
                    )}
                  </div>
                }
              >
                <div className="space-y-3">
                  <SettingToggle
                    label="Enabled"
                    checked={slide.enabled}
                    disabled={!canEdit}
                    onChange={(enabled) => updateHeaderAdSlide(slide.id, { enabled })}
                  />
                  <div>
                    <Label>Text (English)</Label>
                    <Input
                      value={slide.textEn}
                      disabled={!canEdit}
                      onChange={(e) => updateHeaderAdSlide(slide.id, { textEn: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label>Text (Amharic)</Label>
                    <Input
                      value={slide.textAm}
                      disabled={!canEdit}
                      onChange={(e) => updateHeaderAdSlide(slide.id, { textAm: e.target.value })}
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <Label>Icon (emoji)</Label>
                      <Input
                        value={slide.icon}
                        disabled={!canEdit}
                        maxLength={4}
                        onChange={(e) => updateHeaderAdSlide(slide.id, { icon: e.target.value })}
                      />
                    </div>
                    <div>
                      <Label>Gradient</Label>
                      <Select
                        value={slide.gradient}
                        disabled={!canEdit}
                        onChange={(e) =>
                          updateHeaderAdSlide(slide.id, {
                            gradient: e.target.value as HeaderAdGradient,
                          })
                        }
                      >
                        <option value="cyan">Cyan</option>
                        <option value="violet">Violet</option>
                        <option value="gold">Gold</option>
                        <option value="emerald">Emerald</option>
                        <option value="rose">Rose</option>
                      </Select>
                    </div>
                  </div>
                  <div>
                    <Label>Show during (empty = all phases)</Label>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {AD_CONTEXT_OPTIONS.map((opt) => {
                        const active = slide.contexts?.includes(opt.id) ?? false;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={!canEdit}
                            className={cn(
                              "rounded-full border px-3 py-1 text-xs font-semibold transition",
                              active
                                ? "border-primary/40 bg-primary/10 text-primary"
                                : "border-border text-muted hover:text-fg"
                            )}
                            onClick={() => {
                              const prev = slide.contexts ?? [];
                              const next = active
                                ? prev.filter((c) => c !== opt.id)
                                : [...prev, opt.id];
                              updateHeaderAdSlide(slide.id, {
                                contexts: next.length ? next : undefined,
                              });
                            }}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <SettingToggle
                    label="Low balance only"
                    description="Show only when player cannot afford a card"
                    checked={Boolean(slide.lowBalanceOnly)}
                    disabled={!canEdit}
                    onChange={(lowBalanceOnly) =>
                      updateHeaderAdSlide(slide.id, { lowBalanceOnly: lowBalanceOnly || undefined })
                    }
                  />
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {tab === "jackpot" && draft && (
        <div className="space-y-6" role="tabpanel" id="settings-panel-jackpot" aria-labelledby="settings-tab-jackpot">
          <Card
            title="Rolling jackpot"
            subtitle="Platform-wide prize pool funded by lobby game entry fees"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={draft.jackpot.enabled ? "success" : "default"}>
                {draft.jackpot.enabled ? "Enabled" : "Disabled"}
              </Badge>
              <Badge variant="info">
                {draft.jackpot.gamesPerCycle} games per cycle
              </Badge>
              <Badge variant="info">
                {Math.round(draft.jackpot.contributionPercent * 100)}% contribution
              </Badge>
              {jackpotLive && (
                <Badge variant={jackpotLive.poolEtb > 0 ? "success" : "default"}>
                  Pool {formatEtb(jackpotLive.poolEtb)}
                </Badge>
              )}
            </div>
            <p className="mt-3 text-sm text-muted">
              Leaderboard daily/weekly rewards are configured under{" "}
              <button
                type="button"
                className="font-semibold text-secondary hover:underline"
                onClick={() => void switchTab("rewards")}
              >
                Leaderboard rewards
              </button>
              . You can also manage jackpot settings from{" "}
              <Link to="/games" className="font-semibold text-secondary hover:underline">
                Game Management
              </Link>
              .
            </p>
          </Card>

          <Card
            title="Live pool status"
            subtitle="Refreshes every 10 seconds while this tab is open"
            action={
              <Button
                variant="secondary"
                size="sm"
                loading={jackpotLiveLoading}
                onClick={() => void loadJackpotLive()}
              >
                <RefreshCw className="h-4 w-4" />
                Refresh
              </Button>
            }
          >
            {jackpotLiveError && !jackpotLiveLoading && (
              <p className="text-sm text-warning">Jackpot status unavailable — try refreshing.</p>
            )}
            {jackpotLive ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-border bg-surface-muted/30 px-4 py-3 text-sm text-muted">
                  Pool{" "}
                  <strong className="text-accent">{formatEtb(jackpotLive.poolEtb)}</strong>
                  {" · "}
                  Game {jackpotLive.cycleGame}/{jackpotLive.gamesPerCycle}
                  {" · "}
                  {Math.round(jackpotLive.contributionPercent * 100)}% contribution
                  {!jackpotLive.enabled && (
                    <span className="mt-1 block text-xs text-warning">Jackpot is disabled — pool will not grow.</span>
                  )}
                  {jackpotLive.poolEtb <= 0 && jackpotLive.enabled && (
                    <span className="mt-1 block text-xs text-warning">
                      Pool grows when paid lobby games complete.
                    </span>
                  )}
                </div>
                {projectedJackpotPrizes && jackpotLive.poolEtb > 0 && (
                  <div className="grid gap-3 sm:grid-cols-3">
                    {(["1st", "2nd", "3rd"] as const).map((label, index) => (
                      <div
                        key={label}
                        className="rounded-xl border border-border bg-surface-elevated px-3 py-2 text-center"
                      >
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label} place</p>
                        <p className="mt-1 text-sm font-bold text-accent">
                          {formatEtb(projectedJackpotPrizes[index])}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
                {jackpotLive.topPlayers && jackpotLive.topPlayers.length > 0 && (
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
                      Current top 3 (last 10 games)
                    </p>
                    <div className="overflow-x-auto rounded-xl border border-border">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-border bg-surface-muted/40 text-xs uppercase tracking-wide text-muted">
                          <tr>
                            <th className="px-3 py-2">Rank</th>
                            <th className="px-3 py-2">Player</th>
                            <th className="px-3 py-2">Points</th>
                            <th className="px-3 py-2">Projected prize</th>
                          </tr>
                        </thead>
                        <tbody>
                          {jackpotLive.topPlayers.map((player) => (
                            <tr key={player.rank} className="border-b border-border/60 last:border-0">
                              <td className="px-3 py-2 font-semibold">#{player.rank}</td>
                              <td className="px-3 py-2">{player.playerName}</td>
                              <td className="px-3 py-2 tabular-nums">{player.totalPoints}</td>
                              <td className="px-3 py-2 tabular-nums text-accent">
                                {formatEtb(player.projectedPrizeEtb)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
                {jackpotLive.recentPayouts && jackpotLive.recentPayouts.length > 0 && (
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Recent payouts</p>
                    <ul className="space-y-2 text-sm text-muted">
                      {jackpotLive.recentPayouts.slice(0, 3).map((payout) => (
                        <li key={payout.id} className="rounded-lg border border-border px-3 py-2">
                          Cycle #{payout.cycleNumber} · {formatEtb(payout.poolEtb)} · {formatDate(payout.paidAt)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              !jackpotLiveLoading &&
              !jackpotLiveError && <p className="text-sm text-muted">Loading jackpot status…</p>
            )}
          </Card>

          <Card
            title="Jackpot configuration"
            subtitle="Controls pool growth and payout timing"
            action={
              canEdit && (
                <Button loading={saving} onClick={() => void saveJackpotSettings()}>
                  Save jackpot settings
                </Button>
              )
            }
          >
            <p className="mb-4 text-sm leading-relaxed text-muted">
              After every <strong>{draft.jackpot.gamesPerCycle}</strong> platform games, the top 3 players on the
              last-10-game leaderboard split the pool: <strong>50%</strong> to 1st, <strong>65% of the remainder</strong>{" "}
              to 2nd, and the rest to 3rd.
            </p>
            <div className="space-y-4">
              <SettingToggle
                label="Jackpot enabled for players"
                description="When off, the pool stops growing and payouts are skipped."
                checked={draft.jackpot.enabled}
                disabled={!canEdit}
                onChange={(enabled) => patchDraft({ jackpot: { ...draft.jackpot, enabled } })}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <NumberField
                  label="Games per cycle"
                  value={draft.jackpot.gamesPerCycle}
                  disabled={!canEdit}
                  min={1}
                  max={50}
                  onChange={(gamesPerCycle) => patchDraft({ jackpot: { ...draft.jackpot, gamesPerCycle } })}
                />
                <NumberField
                  label="Contribution (% of entry fees)"
                  value={Math.round(draft.jackpot.contributionPercent * 100)}
                  disabled={!canEdit}
                  min={0}
                  max={100}
                  onChange={(pct) =>
                    patchDraft({
                      jackpot: { ...draft.jackpot, contributionPercent: pct / 100 },
                    })
                  }
                />
              </div>
              {draft.jackpot.enabled && draft.jackpot.contributionPercent <= 0 && (
                <p className="text-xs text-warning">
                  Contribution is 0% — the pool will not grow until you set a positive rate.
                </p>
              )}
            </div>
          </Card>
        </div>
      )}

      {tab === "rewards" && draft && (
        <div className="space-y-6" role="tabpanel" id="settings-panel-rewards" aria-labelledby="settings-tab-rewards">
          <Card
            title="Reward programs"
            subtitle="Welcome bonus, deposit bonus, referral bonus, and leaderboard prize pools"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={draft.platform.defaultPlayerBalance > 0 ? "success" : "default"}>
                Welcome {draft.platform.defaultPlayerBalance > 0 ? `${draft.platform.defaultPlayerBalance} ${draft.platform.currency}` : "off"}
              </Badge>
              <Badge variant={draft.platform.depositBonusEnabled ? "success" : "default"}>
                Deposit bonus {draft.platform.depositBonusEnabled ? `${draft.platform.depositBonusPercent}%` : "off"}
              </Badge>
              <Badge variant={draft.platform.referralBonusEnabled ? "success" : "default"}>
                Referral {draft.platform.referralBonusEnabled ? `${draft.platform.referralBonusAmount} ${draft.platform.currency}` : "off"}
              </Badge>
              <Badge variant={draft.leaderboardRewards.daily.enabled ? "success" : "default"}>
                Daily {draft.leaderboardRewards.daily.enabled ? "on" : "off"}
              </Badge>
              <Badge variant={draft.leaderboardRewards.weekly.enabled ? "success" : "default"}>
                Weekly {draft.leaderboardRewards.weekly.enabled ? "on" : "off"}
              </Badge>
            </div>
            <p className="mt-3 text-sm text-muted">
              Daily and weekly standings are shown to players in the game app. Jackpot payouts are configured under{" "}
              <button
                type="button"
                className="font-semibold text-secondary hover:underline"
                onClick={() => void switchTab("jackpot")}
              >
                Rolling jackpot
              </button>
              .
            </p>
          </Card>

          <Card
            title="Welcome bonus"
            subtitle="Free balance credited to every new player on their first wallet session"
            action={
              canEdit && (
                <Button
                  size="sm"
                  variant="highlight"
                  loading={saving}
                  onClick={saveWelcomeBonus}
                >
                  Save welcome bonus
                </Button>
              )
            }
          >
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <NumberField
                label="Bonus amount"
                suffix={draft.platform.currency}
                value={draft.platform.defaultPlayerBalance}
                disabled={!canEdit}
                min={0}
                step={1}
                onChange={(defaultPlayerBalance) =>
                  patchDraft({ platform: { ...draft.platform, defaultPlayerBalance } })
                }
              />
              <div className="admin-inset-panel flex flex-col justify-center p-4 sm:col-span-2">
                <p className="text-sm font-medium text-fg">
                  {draft.platform.defaultPlayerBalance > 0
                    ? `New players start with ${draft.platform.defaultPlayerBalance} ${draft.platform.currency}`
                    : "Welcome bonus is off (0 ETB)"}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  Applies once per Telegram account when they first load the game wallet. Existing players keep their
                  current balance — changing this does not reset balances already on the platform.
                </p>
              </div>
            </div>
          </Card>

          <Card
            title="Deposit bonus"
            subtitle="Extra balance credited when a deposit is approved (manual or auto)"
            action={
              canEdit && (
                <Button
                  size="sm"
                  variant="highlight"
                  loading={saving}
                  onClick={saveDepositBonus}
                >
                  Save deposit bonus
                </Button>
              )
            }
          >
            <div className="space-y-4">
              <SettingToggle
                label="Enable deposit bonus"
                description="When on, players receive extra credit on top of each approved deposit."
                checked={draft.platform.depositBonusEnabled}
                disabled={!canEdit}
                onChange={(depositBonusEnabled) =>
                  patchDraft({ platform: { ...draft.platform, depositBonusEnabled } })
                }
              />
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <NumberField
                  label="Bonus percentage"
                  suffix="%"
                  value={draft.platform.depositBonusPercent}
                  disabled={!canEdit || !draft.platform.depositBonusEnabled}
                  min={0}
                  max={100}
                  step={1}
                  onChange={(depositBonusPercent) =>
                    patchDraft({ platform: { ...draft.platform, depositBonusPercent } })
                  }
                />
                <NumberField
                  label="Minimum deposit"
                  suffix={draft.platform.currency}
                  value={draft.platform.depositBonusMinAmount}
                  disabled={!canEdit || !draft.platform.depositBonusEnabled}
                  min={0}
                  step={50}
                  onChange={(depositBonusMinAmount) =>
                    patchDraft({ platform: { ...draft.platform, depositBonusMinAmount } })
                  }
                />
                <div className="admin-inset-panel flex flex-col justify-center p-4 sm:col-span-1 lg:col-span-1">
                  <p className="text-sm font-medium text-fg">
                    {draft.platform.depositBonusEnabled && draft.platform.depositBonusPercent > 0
                      ? draft.platform.depositBonusMinAmount > 0
                        ? `Players get +${draft.platform.depositBonusPercent}% when they deposit ${draft.platform.depositBonusMinAmount} ${draft.platform.currency} or more`
                        : `Players get +${draft.platform.depositBonusPercent}% on every approved deposit`
                      : "Deposit bonus is off"}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    {draft.platform.depositBonusMinAmount > 0 ? (
                      <>
                        Example: a {draft.platform.depositBonusPercent || 10}% bonus on a{" "}
                        {draft.platform.depositBonusMinAmount} {draft.platform.currency} deposit adds{" "}
                        {Math.round(
                          draft.platform.depositBonusMinAmount *
                            (draft.platform.depositBonusPercent || 10)
                        ) / 100}{" "}
                        {draft.platform.currency} extra. Deposits below{" "}
                        {draft.platform.depositBonusMinAmount} {draft.platform.currency} get no bonus.
                      </>
                    ) : (
                      <>
                        Example: a {draft.platform.depositBonusPercent || 10}% bonus on a 100{" "}
                        {draft.platform.currency} deposit adds{" "}
                        {Math.round(100 * (draft.platform.depositBonusPercent || 10)) / 100}{" "}
                        {draft.platform.currency} extra. Set minimum to 0 for no threshold.
                      </>
                    )}{" "}
                    Applies to admin-approved and SMS auto-approved deposits.
                  </p>
                </div>
              </div>
            </div>
          </Card>

          <Card
            title="Referral bonus"
            subtitle="Fixed reward credited to referrers when an invited friend makes a qualifying deposit"
            action={
              canEdit && (
                <Button
                  size="sm"
                  variant="highlight"
                  loading={saving}
                  onClick={saveReferralBonus}
                >
                  Save referral bonus
                </Button>
              )
            }
          >
            <div className="space-y-4">
              <SettingToggle
                label="Enable referral bonus"
                description={`When on, players earn a fixed bonus when someone they invited deposits ${draft.platform.referralBonusMinDeposit} ${draft.platform.currency} or more.`}
                checked={draft.platform.referralBonusEnabled}
                disabled={!canEdit}
                onChange={(referralBonusEnabled) =>
                  patchDraft({ platform: { ...draft.platform, referralBonusEnabled } })
                }
              />
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <NumberField
                  label="Bonus amount"
                  suffix={draft.platform.currency}
                  value={draft.platform.referralBonusAmount}
                  disabled={!canEdit || !draft.platform.referralBonusEnabled}
                  min={0}
                  step={5}
                  onChange={(referralBonusAmount) =>
                    patchDraft({ platform: { ...draft.platform, referralBonusAmount } })
                  }
                />
                <NumberField
                  label="Invitee minimum deposit"
                  suffix={draft.platform.currency}
                  value={draft.platform.referralBonusMinDeposit}
                  disabled={!canEdit || !draft.platform.referralBonusEnabled}
                  min={0}
                  step={5}
                  onChange={(referralBonusMinDeposit) =>
                    patchDraft({ platform: { ...draft.platform, referralBonusMinDeposit } })
                  }
                />
                <div className="admin-inset-panel flex flex-col justify-center p-4 sm:col-span-1 lg:col-span-1">
                  <p className="text-sm font-medium text-fg">
                    {draft.platform.referralBonusEnabled && draft.platform.referralBonusAmount > 0
                      ? `Referrers earn ${draft.platform.referralBonusAmount} ${draft.platform.currency} when an invitee deposits ${draft.platform.referralBonusMinDeposit} ${draft.platform.currency} or more`
                      : "Referral bonus is off"}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    Applies once per invited player on their first qualifying deposit. Existing pending invites
                    will not pay out while the program is off. Amount changes apply to future payouts only.
                  </p>
                </div>
              </div>
            </div>
          </Card>

          <Card
            title="Rules editing"
            subtitle="Edit player-facing lobby, jackpot, and leaderboard rules"
            action={
              canEdit && (
                <Button
                  size="sm"
                  variant="highlight"
                  loading={saving}
                  onClick={saveRulesEditor}
                >
                  Save rules
                </Button>
              )
            }
          >
            <div className="space-y-5">
              <SettingToggle
                label="Show rules tab"
                description="When off, the mini app hides the Profile → Rules entry and rules content."
                checked={draft.miniAppContent.rulesEnabled}
                disabled={!canEdit}
                onChange={updateRulesEnabled}
              />

              <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface-muted/20 px-4 py-3 sm:flex-row sm:items-end">
                <div className="min-w-[12rem] flex-1">
                  <Label>New rule category</Label>
                  <Select
                    value={newRuleCategory}
                    disabled={!canEdit}
                    onChange={(e) => setNewRuleCategory(e.target.value as RuleCategoryId)}
                  >
                    {RULE_CATEGORY_OPTIONS.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.label}
                      </option>
                    ))}
                  </Select>
                </div>
                <Button size="sm" variant="secondary" disabled={!canEdit} onClick={addCustomRule}>
                  <Plus className="h-4 w-4" />
                  Add rule
                </Button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-muted/20 px-4 py-3">
                <div>
                  <p className="text-sm font-semibold text-heading">Full mini-app content editor</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    Use the editor page for icons, other copy, and all content groups.
                  </p>
                </div>
                <Link
                  to="/editor"
                  className="inline-flex min-h-touch items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2.5 text-sm font-semibold text-fg shadow-soft transition-all duration-200 hover:border-secondary/40 hover:bg-secondary/5 active:scale-[0.98]"
                >
                  Open editor
                </Link>
              </div>

              {RULE_EDITOR_SECTIONS.map((section) => (
                <div key={section.id} className="rounded-xl border border-border bg-surface-elevated/40 p-4">
                  <div className="mb-4">
                    <p className="text-sm font-bold text-heading">{section.title}</p>
                    <p className="mt-1 text-xs leading-relaxed text-muted">{section.subtitle}</p>
                  </div>

                  <div className="space-y-4">
                    {[...section.keys, ...customRuleKeysForSection(section.id)].map((key) => {
                      const label = getRuleDefault(key)?.label ?? "Custom rule";
                      const custom = key.startsWith(CUSTOM_RULE_PREFIX);
                      return (
                        <div key={key} className="rounded-xl border border-border-faint bg-surface-muted/20 p-3">
                          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-sm font-semibold text-heading">{label}</p>
                              {custom && <p className="font-mono text-[10px] text-subtle">{key}</p>}
                            </div>
                            {custom && canEdit && (
                              <Button size="sm" variant="ghost" onClick={() => removeCustomRule(key)}>
                                <Trash2 className="h-3.5 w-3.5 text-error" />
                                Remove
                              </Button>
                            )}
                          </div>
                          <div className="grid gap-3 lg:grid-cols-2">
                            <div>
                              <Label>{label} — English</Label>
                              <Textarea
                                className="mt-1 min-h-[76px] text-sm"
                                value={effectiveRuleText(key, "en")}
                                readOnly={!canEdit}
                                onChange={(e) => updateRuleText(key, "en", e.target.value)}
                              />
                            </div>
                            <div>
                              <Label>{label} — Amharic</Label>
                              <Textarea
                                className="mt-1 min-h-[76px] font-ethiopic text-sm"
                                value={effectiveRuleText(key, "am")}
                                readOnly={!canEdit}
                                onChange={(e) => updateRuleText(key, "am", e.target.value)}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {tab === "account" && admin && (
        <Card
          title="Default login"
          subtitle="Update the email and password used to sign in to this dashboard"
        >
          <ChangeCredentialsForm admin={admin} onUpdated={() => void refresh()} />
        </Card>
      )}
    </div>
    </RequirePermission>
  );
}

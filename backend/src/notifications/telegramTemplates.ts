export type TelegramTemplateCategory =
  | "jackpot"
  | "bot_menu"
  | "bot_player"
  | "support"
  | "support_group"
  | "referral"
  | "system"
  | "campaign"
  | "custom";

export type TelegramButtonKind = "web_app" | "callback" | "url";

export interface TelegramButtonTemplate {
  textEn: string;
  textAm: string;
  kind: TelegramButtonKind;
  /** web_app targets: playUrl, depositUrl, withdrawUrl, jackpotUrl, trendsUrl, profileUrl, walletUrl */
  /** callback targets: balance, menu, support */
  target: string;
  requiresSupport?: boolean;
}

export interface TelegramMessageTemplateDef {
  id: string;
  title: string;
  category: TelegramTemplateCategory;
  description: string;
  placeholders: string[];
  titleEn?: string;
  titleAm?: string;
  bodyEn: string;
  bodyAm: string;
  buttons?: TelegramButtonTemplate[][];
  builtin: boolean;
  /** contact_request shows share-phone keyboard instead of inline buttons */
  keyboardType?: "inline" | "contact_request" | "remove";
}

export interface TelegramTemplateOverride {
  title?: string;
  titleEn?: string;
  titleAm?: string;
  bodyEn?: string;
  bodyAm?: string;
  placeholders?: string[];
  buttons?: TelegramButtonTemplate[][];
  updatedAt: number;
  /** legacy single-body override */
  body?: string;
}

export type TelegramTemplateOverrides = Record<string, TelegramTemplateOverride>;

export type TelegramLocale = "en" | "am";

export const STANDARD_PLACEHOLDERS = [
  "username",
  "phone",
  "balance",
  "player_name",
  "amount",
  "jackpot",
  "game_status",
  "firstName",
  "playerName",
  "pendingDeposits",
  "ticketId",
  "agentLabel",
  "agentReply",
  "playerMessage",
  "channel",
  "registered",
  "cycleNumber",
  "poolEtb",
  "winnersList",
  "rank",
  "points",
  "prizeEtb",
  "referralMention",
  "referralDeepLink",
  "referralCode",
  "errorMessage",
] as const;

export const TEMPLATE_CATEGORIES: { id: TelegramTemplateCategory; label: string }[] = [
  { id: "bot_menu", label: "Bot menu" },
  { id: "bot_player", label: "Bot player messages" },
  { id: "support", label: "Support (player)" },
  { id: "support_group", label: "Support (agent group)" },
  { id: "jackpot", label: "Jackpot" },
  { id: "referral", label: "Referral" },
  { id: "system", label: "System" },
  { id: "campaign", label: "Campaign" },
  { id: "custom", label: "Custom" },
];

const MENU_REGISTERED_BUTTONS: TelegramButtonTemplate[][] = [
  [
    { textEn: "🇬🇧 English", textAm: "🇬🇧 English", kind: "callback", target: "lang:en" },
    { textEn: "🇪🇹 አማርኛ", textAm: "🇪🇹 አማርኛ", kind: "callback", target: "lang:am" },
  ],
  [{ textEn: "🎮 Play Bingo", textAm: "🎮 ቢንጎ ይጫወቱ", kind: "web_app", target: "playUrl" }],
    [
      { textEn: "💰 Deposit", textAm: "💰 ተቀማጭ", kind: "callback", target: "deposit" },
      { textEn: "💸 Withdraw", textAm: "💸 ማውጣት", kind: "callback", target: "withdraw" },
    ],
  [
    { textEn: "🏆 Jackpot", textAm: "🏆 ጃክፖት", kind: "web_app", target: "jackpotUrl" },
    { textEn: "📊 Trends", textAm: "📊 አዝማሚያ", kind: "web_app", target: "trendsUrl" },
  ],
  [
    { textEn: "👤 Profile", textAm: "👤 መገለጫ", kind: "web_app", target: "profileUrl" },
    { textEn: "💳 Wallet", textAm: "💳 ዋሌት", kind: "callback", target: "balance" },
  ],
  [{ textEn: "💬 Support", textAm: "💬 ድጋፍ", kind: "callback", target: "support", requiresSupport: true }],
  [{ textEn: "📋 Main menu", textAm: "📋 ዋና ሜኑ", kind: "callback", target: "menu" }],
];

const MENU_UNREGISTERED_BUTTONS: TelegramButtonTemplate[][] = [
  [
    { textEn: "🇬🇧 English", textAm: "🇬🇧 English", kind: "callback", target: "lang:en" },
    { textEn: "🇪🇹 አማርኛ", textAm: "🇪🇹 አማርኛ", kind: "callback", target: "lang:am" },
  ],
  [{ textEn: "📱 Share phone", textAm: "📱 ስልክ ያጋሩ", kind: "callback", target: "share_phone" }],
  [{ textEn: "💬 Support", textAm: "💬 ድጋፍ", kind: "callback", target: "support", requiresSupport: true }],
];

export const TELEGRAM_MESSAGE_CATALOG: TelegramMessageTemplateDef[] = [
  {
    id: "bot_menu_registered",
    title: "Main menu (registered)",
    category: "bot_menu",
    description: "Shown when a registered player opens /start or /menu.",
    placeholders: ["firstName", "username", "phone", "balance", "game_status"],
    bodyEn:
      "🎱 <b>Bingo Champ</b>\n\nHi {firstName}! Balance: <b>{balance} ETB</b>\n\nChoose an option:",
    bodyAm:
      "🎱 <b>ቢንጎ ቻምፕ</b>\n\nሰላም {firstName}! ቀሪ ሂሳብ፡ <b>{balance} ETB</b>\n\nአንድ አማራጭ ይምረጡ፡",
    buttons: MENU_REGISTERED_BUTTONS,
    builtin: true,
  },
  {
    id: "bot_menu_unregistered",
    title: "Main menu (unregistered)",
    category: "bot_menu",
    description: "Shown when a new player opens /start before sharing their phone.",
    placeholders: ["firstName", "username"],
    bodyEn:
      "👋 <b>Welcome to Bingo Champ, {firstName}!</b>\n\nYou must register to play.\n\n1) Tap <b>Share phone</b> below (or the keyboard button)\n2) Then open <b>Play Bingo</b>",
    bodyAm:
      "👋 <b>ወደ ቢንጎ ቻምፕ እንኳን ደህና መጡ {firstName}!</b>\n\nለመጫወት መመዝገብ አለብዎት።\n\n1) ከታች <b>ስልክ ያጋሩ</b> ን ይጫኑ\n2) ከዚያ <b>ቢንጎ ይጫወቱ</b>",
    buttons: MENU_UNREGISTERED_BUTTONS,
    builtin: true,
  },
  {
    id: "bot_welcome_registered",
    title: "Welcome after registration",
    category: "bot_player",
    description: "Sent after a player shares their contact to complete registration.",
    placeholders: ["firstName", "phone", "username", "balance"],
    bodyEn:
      "✅ <b>Welcome, {firstName}!</b>\n\nYou're registered with <code>{phone}</code>.\nYour welcome bonus is ready — tap <b>Play Bingo</b> below.",
    bodyAm:
      "✅ <b>እንኳን ደህና መጡ {firstName}!</b>\n\nበ <code>{phone}</code> ተመዝግበዋል።\nየእንኳን ደህና መጡ ቦነስዎ ዝግጁ ነው — ከታች <b>ቢንጎ ይጫወቱ</b> ን ይጫኑ።",
    keyboardType: "remove",
    builtin: true,
  },
  {
    id: "bot_balance",
    title: "Wallet balance",
    category: "bot_player",
    description: "Reply when a registered player checks their balance.",
    placeholders: ["balance", "pendingDeposits", "username", "phone"],
    bodyEn:
      "💳 <b>Your wallet</b>\n\nBalance: <b>{balance} ETB</b>{pendingDeposits}\n\nTap <b>Deposit</b> in the menu to add funds.",
    bodyAm:
      "💳 <b>የእርስዎ ዋሌት</b>\n\nቀሪ ሂሳብ፡ <b>{balance} ETB</b>{pendingDeposits}\n\nገንዘብ ለመጨመር በሜኑ ውስጥ <b>ተቀማጭ</b> ን ይጫኑ።",
    builtin: true,
  },
  {
    id: "bot_share_phone_prompt",
    title: "Share phone prompt",
    category: "bot_player",
    description: "Keyboard prompt asking unregistered players to share their phone number.",
    placeholders: [],
    bodyEn:
      "📱 <b>Register with your phone</b>\n\nTap the <b>Share phone</b> button on the keyboard (bottom of the chat).\n\nOr type your number like <code>0912345678</code> or <code>+251912345678</code>.",
    bodyAm:
      "📱 <b>በስልክዎ ይመዝገቡ</b>\n\nከቻቱ ግርጌ ባለው ኪቦርድ ላይ <b>ስልክ ያጋሩ</b> ን ይጫኑ።\n\nወይም ቁጥርዎን ይጻፉ ለምሳሌ <code>0912345678</code> ወይም <code>+251912345678</code>።",
    keyboardType: "contact_request",
    builtin: true,
  },
  {
    id: "bot_contact_wrong_user",
    title: "Wrong contact shared",
    category: "bot_player",
    description: "When a player shares someone else's contact.",
    placeholders: [],
    bodyEn: "Please share <b>your own</b> contact using the button below.",
    bodyAm: "እባክዎ ከታች ያለውን ቁልፍ በመጠቀም <b>የራስዎን</b> አድራሻ ያጋሩ።",
    keyboardType: "contact_request",
    builtin: true,
  },
  {
    id: "bot_contact_no_phone",
    title: "Contact read failed",
    category: "bot_player",
    description: "When Telegram contact payload has no phone number.",
    placeholders: [],
    bodyEn:
      "Could not read phone number. Tap <b>Share phone</b> again, or type your number like <code>0912345678</code> / <code>+251912345678</code>.",
    bodyAm:
      "ስልክ ቁጥር ማንበብ አልተቻለም። <b>ስልክ ያጋሩ</b> ን እንደገና ይጫኑ፣ ወይም ቁጥርዎን ይጻፉ ለምሳሌ <code>0912345678</code> / <code>+251912345678</code>።",
    keyboardType: "contact_request",
    builtin: true,
  },
  {
    id: "bot_support_enter",
    title: "Enter support mode",
    category: "support",
    description: "When a player starts a support conversation via /support.",
    placeholders: ["firstName", "username", "phone"],
    bodyEn:
      "💬 <b>Bingo Champ Support</b>\n\nHi {firstName}! Describe your issue in one message (deposit, withdrawal, game, account).\n\nOur team will reply here. Send /menu when you're done.",
    bodyAm:
      "💬 <b>ቢንጎ ቻምፕ ድጋፍ</b>\n\nሰላም {firstName}! ችግርዎን በአንድ መልእክት ይግለጹ (ተቀማጭ፣ ማውጣት፣ ጨዋታ፣ መለያ)።\n\nቡድናችን እዚህ ይመልሳል። ሲጨርሱ /menu ይላኩ።",
    builtin: true,
  },
  {
    id: "bot_support_unavailable",
    title: "Support unavailable",
    category: "support",
    description: "When support relay is not configured.",
    placeholders: [],
    bodyEn: "Support is not configured yet. Please try again later or use the in-app Help button.",
    bodyAm: "ድጋፍ ገና አልተዋቀረም። እባክዎ ቆይተው እንደገና ይሞክሩ ወይም በመተግበሪያው ውስጥ ያለውን Help ቁልፍ ይጠቀሙ።",
    builtin: true,
  },
  {
    id: "bot_support_sent_ack",
    title: "Support message sent",
    category: "support",
    description: "Acknowledgement after a player message is relayed to support.",
    placeholders: [],
    bodyEn:
      "✅ Message sent to support. We'll reply here shortly.\n\nSend another message if you need to add details, or /menu to return to the game.",
    bodyAm:
      "✅ መልእክት ወደ ድጋፍ ተልኳል። በቅርቡ እዚህ እንመልሳለን።\n\nተጨማሪ ዝርዝር ካስፈለገ መልእክት ይላኩ፣ ወይም ወደ ጨዋታ /menu ይላኩ።",
    builtin: true,
  },
  {
    id: "bot_support_relay_failed",
    title: "Support relay failed",
    category: "support",
    description: "When the bot cannot reach the support group.",
    placeholders: [],
    bodyEn: "Could not reach support right now. Please try again in a minute.",
    bodyAm: "አሁን ድጋፍ ማግኘት አልተቻለም። እባክዎ በአንድ ደቂቃ እንደገና ይሞክሩ።",
    builtin: true,
  },
  {
    id: "bot_unknown_command",
    title: "Unknown command",
    category: "bot_player",
    description: "Fallback when a player sends an unrecognized command.",
    placeholders: [],
    bodyEn: "Tap /start to open the menu or /support for help.",
    bodyAm: "ሜኑ ለመክፈት /start ወይም ለእገዛ /support ይጫኑ።",
    builtin: true,
  },
  {
    id: "bot_admin_only",
    title: "Admin only command",
    category: "system",
    description: "When a non-admin tries admin bot commands.",
    placeholders: [],
    bodyEn: "Admin only.",
    bodyAm: "ለአስተዳዳሪ ብቻ።",
    builtin: true,
  },
  {
    id: "support_agent_reply_to_player",
    title: "Agent reply to player",
    category: "support",
    description: "Wraps support agent replies delivered to the player in Telegram.",
    placeholders: ["agentReply"],
    bodyEn: "💬 <b>Support</b>:\n\n{agentReply}",
    bodyAm: "💬 <b>ድጋፍ</b>፡\n\n{agentReply}",
    builtin: true,
  },
  {
    id: "support_ticket_closed_player",
    title: "Ticket closed (player)",
    category: "support",
    description: "Notifies the player when a support ticket is closed.",
    placeholders: ["ticketId"],
    bodyEn: "✅ Support ticket #{ticketId} is closed.\n\nIf you need more help, send /support anytime.",
    bodyAm: "✅ የድጋፍ ትኬት #{ticketId} ተዘግቷል።\n\nተጨማሪ እገዛ ከፈለጉ በማንኛውም ጊዜ /support ይላኩ።",
    builtin: true,
  },
  {
    id: "support_ticket_header",
    title: "Support ticket header",
    category: "support_group",
    description: "Header posted in the support group when a new ticket starts.",
    placeholders: [
      "ticketId",
      "playerName",
      "username",
      "phone",
      "balance",
      "registered",
      "pendingDeposits",
      "channel",
    ],
    bodyEn:
      "🎫 <b>Support #{ticketId}</b>\n" +
      "Player: {playerName}{username}\n" +
      "ID: <code>{phone}</code>\n" +
      "Registered: {registered}\n" +
      "Balance: <b>{balance} ETB</b>{pendingDeposits}\n" +
      "Channel: {channel}\n\n" +
      "<i>Reply to this thread to answer the player. Send /close when resolved.</i>",
    bodyAm:
      "🎫 <b>ድጋፍ #{ticketId}</b>\n" +
      "ተጫዋች፡ {playerName}{username}\n" +
      "መለያ፡ <code>{phone}</code>\n" +
      "ተመዝግቧል፡ {registered}\n" +
      "ቀሪ ሂሳብ፡ <b>{balance} ETB</b>{pendingDeposits}\n" +
      "ሰርጥ፡ {channel}\n\n" +
      "<i>ለተጫዋቹ መልስ ለመስጠት ይህን መልእክት ይመልሱ። ሲጨርሱ /close ይላኩ።</i>",
    builtin: true,
  },
  {
    id: "support_player_relay",
    title: "Player message relay",
    category: "support_group",
    description: "Relays a player message to the support group.",
    placeholders: ["playerName", "playerMessage"],
    bodyEn: "👤 <b>{playerName}</b>:\n{playerMessage}",
    bodyAm: "👤 <b>{playerName}</b>፡\n{playerMessage}",
    builtin: true,
  },
  {
    id: "support_group_reply_hint",
    title: "Group reply hint",
    category: "support_group",
    description: "Reminder in the support group to reply to ticket messages.",
    placeholders: [],
    bodyEn: "ℹ️ To answer a player, <b>reply</b> to their ticket message (not a new message).",
    bodyAm: "ℹ️ ተጫዋቹን ለመመለስ፣ ወደ ትኬቱ መልእክት <b>መልስ</b> ይስጡ (አዲስ መልእክት አይደለም)።",
    builtin: true,
  },
  {
    id: "support_group_ticket_not_found",
    title: "Ticket not found",
    category: "support_group",
    description: "When an agent replies to a message that is not linked to a ticket.",
    placeholders: [],
    bodyEn: "⚠️ Could not find that ticket. Reply to the 🎫 header or the player's relayed message.",
    bodyAm: "⚠️ ትኬቱ አልተገኘም። ወደ 🎫 ርዕስ ወይም ወደ ተጫዋቹ መልእክት መልስ ይስጡ።",
    builtin: true,
  },
  {
    id: "support_group_text_only",
    title: "Text replies only",
    category: "support_group",
    description: "When an agent sends an empty reply in the support group.",
    placeholders: [],
    bodyEn: "⚠️ Text replies only for now.",
    bodyAm: "⚠️ ለአሁን የጽሁፍ መልሶች ብቻ።",
    builtin: true,
  },
  {
    id: "support_group_sent_ack",
    title: "Sent to player ack",
    category: "support_group",
    description: "Confirmation in the support group after an agent reply is delivered.",
    placeholders: [],
    bodyEn: "✅ Sent to player.",
    bodyAm: "✅ ወደ ተጫዋቹ ተልኳል።",
    builtin: true,
  },
  {
    id: "support_ticket_closed_group",
    title: "Ticket closed (group)",
    category: "support_group",
    description: "Notifies the support group when a ticket is closed.",
    placeholders: ["ticketId", "agentLabel"],
    bodyEn: "✅ Ticket #{ticketId} closed by {agentLabel}.",
    bodyAm: "✅ ትኬት #{ticketId} በ {agentLabel} ተዘግቷል።",
    builtin: true,
  },
  {
    id: "jackpot_payout_broadcast",
    title: "Jackpot payout (all players)",
    category: "jackpot",
    description: "Broadcast to every registered player when a 10-game jackpot cycle pays out.",
    placeholders: ["cycleNumber", "poolEtb", "winnersList"],
    bodyEn:
      "🎰 <b>Jackpot paid out!</b> (Cycle #{cycleNumber})\n\n" +
      "Pool: <b>{poolEtb} ETB</b>\n\n" +
      "{winnersList}\n\n" +
      "Play more games to climb the next 10-game leaderboard!",
    bodyAm:
      "🎰 <b>ጃክፖት ተከፍሏል!</b> (ዑደት #{cycleNumber})\n\n" +
      "ገንዘብ፡ <b>{poolEtb} ETB</b>\n\n" +
      "{winnersList}\n\n" +
      "በሚቀጥለው 10-ጨዋታ ዝርዝር ለመሻገር ተጨማሪ ጨዋታዎች ይጫወቱ!",
    builtin: true,
  },
  {
    id: "jackpot_winner_dm",
    title: "Jackpot winner (personal)",
    category: "jackpot",
    description: "Private message sent to each top-3 winner with their prize.",
    placeholders: ["rank", "points", "prizeEtb", "playerName"],
    bodyEn:
      "🎉 <b>Jackpot winner!</b>\n\n" +
      "You placed <b>#{rank}</b> with <b>{points} points</b> across the last 10 rounds.\n\n" +
      "Prize credited: <b>{prizeEtb} ETB</b>",
    bodyAm:
      "🎉 <b>ጃክፖት አሸናፊ!</b>\n\n" +
      "በመጨረሻዎቹ 10 ጨዋታዎች <b>#{rank}</b> ን በ <b>{points} ነጥቦች</b> ይዘው አጠናቀዋል።\n\n" +
      "ሽልማት ተጨመረ፡ <b>{prizeEtb} ETB</b>",
    builtin: true,
  },
  {
    id: "settings_error_admin",
    title: "Settings error (admin)",
    category: "system",
    description: "Alert sent to admin Telegram chats when settings operations fail.",
    placeholders: ["errorMessage"],
    bodyEn: "⚠️ <b>Settings error</b>\n{errorMessage}",
    bodyAm: "⚠️ <b>የቅንብር ስህተት</b>\n{errorMessage}",
    builtin: true,
  },
];

/** @deprecated use TELEGRAM_MESSAGE_CATALOG */
export const TELEGRAM_TEMPLATE_CATALOG = TELEGRAM_MESSAGE_CATALOG;

export function defaultTelegramTemplateOverrides(): TelegramTemplateOverrides {
  return {};
}

export function resolveTemplateDef(
  id: string,
  overrides: TelegramTemplateOverrides,
  customTemplates: TelegramMessageTemplateDef[] = []
): TelegramMessageTemplateDef | undefined {
  const custom = customTemplates.find((t) => t.id === id);
  if (custom) return mergeTemplateDef(custom, overrides[id]);
  const builtin = TELEGRAM_MESSAGE_CATALOG.find((t) => t.id === id);
  if (!builtin) return custom;
  return mergeTemplateDef(builtin, overrides[id]);
}

function mergeTemplateDef(
  base: TelegramMessageTemplateDef,
  override?: TelegramTemplateOverride
): TelegramMessageTemplateDef {
  if (!override) {
    return {
      ...base,
      buttons: normalizeMenuWalletButtons(base.buttons?.map((row) => row.map((b) => ({ ...b })))),
    };
  }
  const legacyBody = override.body?.trim();
  return {
    ...base,
    title: override.title?.trim() || base.title,
    titleEn: override.titleEn?.trim() || base.titleEn,
    titleAm: override.titleAm?.trim() || base.titleAm,
    bodyEn: override.bodyEn?.trim() || legacyBody || base.bodyEn,
    bodyAm: override.bodyAm?.trim() || legacyBody || base.bodyAm,
    placeholders: override.placeholders?.length ? override.placeholders : base.placeholders,
    buttons: normalizeMenuWalletButtons(
      override.buttons ?? base.buttons?.map((row) => row.map((b) => ({ ...b })))
    ),
  };
}

/** Force Deposit/Withdraw menu buttons into chatbox callbacks (not mini-app web_app). */
function normalizeMenuWalletButtons(
  buttons: TelegramButtonTemplate[][] | undefined
): TelegramButtonTemplate[][] | undefined {
  if (!buttons?.length) return buttons;
  return buttons.map((row) =>
    row.map((btn) => {
      if (btn.kind === "web_app" && (btn.target === "depositUrl" || btn.target === "deposit")) {
        return { ...btn, kind: "callback" as const, target: "deposit" };
      }
      if (btn.kind === "web_app" && (btn.target === "withdrawUrl" || btn.target === "withdraw")) {
        return { ...btn, kind: "callback" as const, target: "withdraw" };
      }
      return btn;
    })
  );
}

export function pickLocaleText(
  def: Pick<TelegramMessageTemplateDef, "titleEn" | "titleAm" | "bodyEn" | "bodyAm">,
  locale: TelegramLocale
): { title: string; body: string } {
  const title = locale === "am" ? def.titleAm?.trim() || def.titleEn?.trim() || "" : def.titleEn?.trim() || def.titleAm?.trim() || "";
  const body = locale === "am" ? def.bodyAm?.trim() || def.bodyEn : def.bodyEn?.trim() || def.bodyAm;
  return { title, body: body ?? "" };
}

export function applyTemplateVars(text: string, vars: Record<string, string | number>): string {
  let out = text;
  for (const [key, value] of Object.entries(vars)) {
    out = out.split(`{${key}}`).join(String(value));
  }
  return out;
}

export interface TelegramUrlContext {
  playUrl: string;
  depositUrl: string;
  withdrawUrl: string;
  jackpotUrl: string;
  trendsUrl: string;
  profileUrl: string;
  walletUrl: string;
}

export interface RenderedTelegramMessage {
  text: string;
  replyMarkup?: Record<string, unknown>;
}

export function renderTelegramMessageTemplate(
  templateId: string,
  vars: Record<string, string | number>,
  overrides: TelegramTemplateOverrides,
  options: {
    locale?: TelegramLocale;
    customTemplates?: TelegramMessageTemplateDef[];
    urlContext?: TelegramUrlContext;
    supportEnabled?: boolean;
  } = {}
): RenderedTelegramMessage {
  const def = resolveTemplateDef(templateId, overrides, options.customTemplates);
  if (!def) return { text: "" };

  const locale = options.locale ?? "am";
  const { title, body } = pickLocaleText(def, locale);
  const titleRendered = title ? applyTemplateVars(title, vars) : "";
  const bodyRendered = applyTemplateVars(body, vars);
  const text = titleRendered ? `${titleRendered}\n\n${bodyRendered}` : bodyRendered;

  if (def.keyboardType === "contact_request") {
    const shareLabel = locale === "am" ? "📱 ስልክ ያጋሩ" : "📱 Share phone";
    return {
      text,
      replyMarkup: {
        keyboard: [[{ text: shareLabel, request_contact: true }]],
        resize_keyboard: true,
        one_time_keyboard: false,
        is_persistent: true,
        input_field_placeholder:
          locale === "am" ? "ስልክ ያጋሩ ወይም ቁጥር ይጻፉ" : "Share phone or type your number",
      },
    };
  }

  if (def.keyboardType === "remove") {
    return { text, replyMarkup: { remove_keyboard: true } };
  }

  if (!def.buttons?.length) {
    return { text };
  }

  const rows = def.buttons
    .map((row) =>
      row
        .filter((btn) => !btn.requiresSupport || options.supportEnabled)
        .map((btn) => {
          const label = locale === "am" ? btn.textAm || btn.textEn : btn.textEn || btn.textAm;
          if (btn.kind === "callback") {
            return { text: label, callback_data: btn.target };
          }
          if (btn.kind === "url") {
            const url = options.urlContext
              ? resolveUrlTarget(btn.target, options.urlContext)
              : btn.target;
            return { text: label, url };
          }
          const url = options.urlContext ? resolveUrlTarget(btn.target, options.urlContext) : btn.target;
          return { text: label, web_app: { url } };
        })
    )
    .filter((row) => row.length > 0);

  if (rows.length === 0) return { text };
  return { text, replyMarkup: { inline_keyboard: rows } };
}

function resolveUrlTarget(target: string, ctx: TelegramUrlContext): string {
  const map: Record<string, string> = {
    playUrl: ctx.playUrl,
    depositUrl: ctx.depositUrl,
    withdrawUrl: ctx.withdrawUrl,
    jackpotUrl: ctx.jackpotUrl,
    trendsUrl: ctx.trendsUrl,
    profileUrl: ctx.profileUrl,
    walletUrl: ctx.walletUrl,
  };
  return map[target] ?? target;
}

/** Legacy single-body renderer for jackpot (uses Amharic-first bilingual merge). */
export function renderTelegramTemplate(
  templateId: string,
  vars: Record<string, string | number>,
  overrides: TelegramTemplateOverrides,
  customTemplates: TelegramMessageTemplateDef[] = []
): string {
  const am = renderTelegramMessageTemplate(templateId, vars, overrides, {
    locale: "am",
    customTemplates,
  }).text;
  const en = renderTelegramMessageTemplate(templateId, vars, overrides, {
    locale: "en",
    customTemplates,
  }).text;
  if (am === en) return am;
  return `${am}\n\n———\n\n${en}`;
}

export interface AdminTelegramTemplateItem {
  id: string;
  title: string;
  category: TelegramTemplateCategory;
  description: string;
  placeholders: string[];
  titleEn: string;
  titleAm: string;
  bodyEn: string;
  bodyAm: string;
  defaultTitleEn: string;
  defaultTitleAm: string;
  defaultBodyEn: string;
  defaultBodyAm: string;
  buttons: TelegramButtonTemplate[][] | null;
  defaultButtons: TelegramButtonTemplate[][] | null;
  builtin: boolean;
  updatedAt: number | null;
  isCustomized: boolean;
  previewEn: string;
  previewAm: string;
}

const PREVIEW_SAMPLE_VARS: Record<string, string> = {
  username: "@player1",
  phone: "+251911000000",
  balance: "250",
  player_name: "Abebe",
  amount: "100",
  jackpot: "5000",
  game_status: "Waiting in Room A",
  firstName: "Abebe",
  playerName: "Abebe",
  pendingDeposits: "\nPending deposits: 1",
  ticketId: "42",
  agentLabel: "@support_agent",
  agentReply: "Your deposit is being reviewed.",
  playerMessage: "I deposited 100 ETB but balance did not update.",
  channel: "Telegram bot",
  registered: "yes",
  cycleNumber: "12",
  poolEtb: "5000",
  winnersList: "🥇 <b>Abebe</b> — 120 pts → <b>2500 ETB</b>",
  rank: "1",
  points: "120",
  prizeEtb: "2500",
  referralMention: "@BingoChamp_bot",
  referralDeepLink: "https://t.me/BingoChamp_bot?start=ref_abc",
  referralCode: "ref_abc",
  errorMessage: "Invalid path: platform.foo",
};

function templateIsCustomized(
  base: TelegramMessageTemplateDef,
  override?: TelegramTemplateOverride
): boolean {
  if (!override) return false;
  if (override.body?.trim()) return true;
  if (override.title?.trim() && override.title.trim() !== base.title) return true;
  if (override.titleEn?.trim() && override.titleEn.trim() !== (base.titleEn ?? "")) return true;
  if (override.titleAm?.trim() && override.titleAm.trim() !== (base.titleAm ?? "")) return true;
  if (override.bodyEn?.trim() && override.bodyEn.trim() !== base.bodyEn) return true;
  if (override.bodyAm?.trim() && override.bodyAm.trim() !== base.bodyAm) return true;
  if (
    override.placeholders?.length &&
    override.placeholders.join(",") !== base.placeholders.join(",")
  ) {
    return true;
  }
  if (override.buttons) return true;
  return false;
}

export function listTelegramTemplatesForAdmin(
  overrides: TelegramTemplateOverrides,
  customTemplates: TelegramMessageTemplateDef[] = []
): AdminTelegramTemplateItem[] {
  const all = [...TELEGRAM_MESSAGE_CATALOG, ...customTemplates];
  return all.map((base) => {
    const merged = mergeTemplateDef(base, overrides[base.id]);
    const override = overrides[base.id];
    const previewEn = renderTelegramMessageTemplate(base.id, PREVIEW_SAMPLE_VARS, overrides, {
      locale: "en",
      customTemplates,
    }).text;
    const previewAm = renderTelegramMessageTemplate(base.id, PREVIEW_SAMPLE_VARS, overrides, {
      locale: "am",
      customTemplates,
    }).text;
    return {
      id: base.id,
      title: merged.title,
      category: merged.category,
      description: base.description,
      placeholders: merged.placeholders,
      titleEn: merged.titleEn ?? "",
      titleAm: merged.titleAm ?? "",
      bodyEn: merged.bodyEn,
      bodyAm: merged.bodyAm,
      defaultTitleEn: base.titleEn ?? "",
      defaultTitleAm: base.titleAm ?? "",
      defaultBodyEn: base.bodyEn,
      defaultBodyAm: base.bodyAm,
      buttons: merged.buttons ?? null,
      defaultButtons: base.buttons ?? null,
      builtin: base.builtin,
      updatedAt: override?.updatedAt ?? (base.builtin ? null : base.id ? Date.now() : null),
      isCustomized: templateIsCustomized(base, override),
      previewEn,
      previewAm,
    };
  });
}

export function slugifyTemplateId(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return `custom_${slug || "message"}_${Date.now().toString(36)}`;
}

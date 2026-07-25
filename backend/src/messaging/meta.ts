import type { MessageTrigger } from "./types.js";

/** Canonical template categories for the unified messaging catalog. */
export const MESSAGE_CATEGORIES = [
  { id: "bot_menu", label: "Bot menu" },
  { id: "bot_player", label: "Bot player messages" },
  { id: "support", label: "Support (player)" },
  { id: "support_group", label: "Support (agent group)" },
  { id: "jackpot", label: "Jackpot" },
  { id: "referral", label: "Referral" },
  { id: "system", label: "System" },
  { id: "campaign", label: "Campaign" },
  { id: "custom", label: "Custom" },
] as const;

/** Standard placeholders available across templates. */
export const MESSAGE_PLACEHOLDERS = [
  "username",
  "phone",
  "player_name",
  "amount",
  "balance",
  "jackpot",
  "rank",
  "game_status",
  "firstName",
  "playerName",
  "pendingDeposits",
  "ticketId",
  "agentLabel",
  "agentReply",
  "playerMessage",
] as const;

/** How a message was triggered — kept separate per unified platform design. */
export const MESSAGE_TRIGGERS = [
  { id: "manual", label: "Manual send", description: "Admin-initiated campaign send" },
  { id: "scheduled", label: "Scheduled", description: "Recurring or one-time scheduled campaign" },
  { id: "event", label: "System event", description: "Jackpot, support, and other automated events" },
  { id: "bot", label: "Bot interaction", description: "Player command or inline button in Telegram bot" },
] as const;

/** Delivery log source labels. */
export const MESSAGE_SOURCES = [
  { id: "broadcast", label: "Campaigns" },
  { id: "bot", label: "Bot" },
  { id: "support", label: "Support" },
  { id: "jackpot", label: "Jackpot" },
  { id: "system", label: "System" },
  { id: "event", label: "Events" },
] as const;

/** Infer the primary trigger type for a template category. */
export function triggerForCategory(category: string): MessageTrigger {
  switch (category) {
    case "bot_menu":
    case "bot_player":
      return "bot";
    case "campaign":
    case "custom":
      return "manual";
    default:
      return "event";
  }
}

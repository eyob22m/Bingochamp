export const PLACEHOLDER_GROUPS = [
  {
    category: "Player",
    items: [
      { key: "firstName", description: "Player first name" },
      { key: "playerName", description: "Full display name" },
      { key: "player_name", description: "Alias for display name" },
      { key: "username", description: "Telegram @username" },
      { key: "phone", description: "Phone number" },
    ],
  },
  {
    category: "Wallet",
    items: [
      { key: "balance", description: "Current wallet balance" },
      { key: "amount", description: "Transaction amount" },
      { key: "pendingDeposits", description: "Pending deposit summary" },
    ],
  },
  {
    category: "Game",
    items: [
      { key: "game_status", description: "Current game room status" },
      { key: "jackpot", description: "Jackpot pool amount" },
      { key: "rank", description: "Leaderboard rank" },
      { key: "points", description: "Tournament points" },
      { key: "prizeEtb", description: "Prize in ETB" },
    ],
  },
  {
    category: "Support",
    items: [
      { key: "ticketId", description: "Support ticket ID" },
      { key: "agentReply", description: "Agent response text" },
      { key: "agentLabel", description: "Support agent label" },
      { key: "playerMessage", description: "Player's message" },
    ],
  },
  {
    category: "Referral",
    items: [
      { key: "referralCode", description: "Referral code" },
      { key: "referralDeepLink", description: "Invite deep link" },
      { key: "referralMention", description: "Bot mention for sharing" },
    ],
  },
  {
    category: "System",
    items: [
      { key: "channel", description: "Delivery channel" },
      { key: "registered", description: "Registration status" },
      { key: "errorMessage", description: "Error detail" },
    ],
  },
] as const;

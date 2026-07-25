import type { JourneyStage } from "./types";

export function getJourneyStages(): JourneyStage[] {
  return [
    {
      id: "registration",
      label: "Registration",
      players: 12480,
      conversionFromPrev: null,
      touchpoints: [
        { id: "tp_reg_welcome", label: "Welcome bot message", channel: "Telegram", sent: 12480 },
        { id: "tp_reg_verify", label: "Phone verification prompt", channel: "Telegram", sent: 11820 },
      ],
    },
    {
      id: "first_deposit",
      label: "First Deposit",
      players: 4320,
      conversionFromPrev: 34.6,
      touchpoints: [
        { id: "tp_dep_bonus", label: "First deposit bonus", channel: "Campaign", sent: 4320 },
        { id: "tp_dep_reminder", label: "Deposit reminder (24h)", channel: "Automation", sent: 2890 },
      ],
    },
    {
      id: "first_game",
      label: "First Game",
      players: 3890,
      conversionFromPrev: 90.0,
      touchpoints: [
        { id: "tp_game_invite", label: "Join a room CTA", channel: "Telegram", sent: 3890 },
      ],
    },
    {
      id: "win",
      label: "Win",
      players: 1420,
      conversionFromPrev: 36.5,
      touchpoints: [
        { id: "tp_win_celebrate", label: "Win celebration", channel: "Bot", sent: 1420 },
      ],
    },
    {
      id: "loss",
      label: "Loss",
      players: 2470,
      conversionFromPrev: 63.5,
      touchpoints: [
        { id: "tp_loss_encourage", label: "Comeback offer", channel: "Campaign", sent: 2470 },
      ],
    },
    {
      id: "vip_upgrade",
      label: "VIP Upgrade",
      players: 680,
      conversionFromPrev: 15.2,
      touchpoints: [
        { id: "tp_vip_welcome", label: "VIP welcome pack", channel: "Automation", sent: 680 },
      ],
    },
    {
      id: "referral",
      label: "Referral",
      players: 920,
      conversionFromPrev: 7.4,
      touchpoints: [
        { id: "tp_ref_invite", label: "Invite friends bonus", channel: "Campaign", sent: 920 },
      ],
    },
    {
      id: "retention",
      label: "Retention",
      players: 3150,
      conversionFromPrev: 80.9,
      touchpoints: [
        { id: "tp_ret_weekly", label: "Weekly recap", channel: "Automation", sent: 3150 },
        { id: "tp_ret_inactive", label: "Inactive 7d nudge", channel: "Automation", sent: 1840 },
      ],
    },
  ];
}

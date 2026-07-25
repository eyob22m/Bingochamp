export const SAMPLE_PLAYER_DATA: Record<string, string> = {
  player_name: "Abebe Kebede",
  playerName: "Abebe Kebede",
  firstName: "Abebe",
  amount: "500 ETB",
  username: "abebe_k",
  phone: "+251 911 234 567",
  balance: "1,250 ETB",
  jackpot: "50,000 ETB",
  rank: "Gold",
  game_status: "Waiting for players",
  ticketId: "TK-2024-001234",
  agentReply: "We've resolved your issue. Your deposit has been credited.",
};

export function interpolatePlaceholders(template: string, vars: Record<string, string>): string {
  return template.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, key) => vars[key] ?? `{${key}}`);
}

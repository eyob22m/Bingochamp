import type { BuilderBlockType, LibraryItem } from "./types";

export const LIBRARY_ITEMS: LibraryItem[] = [
  {
    type: "heading",
    label: "Heading",
    description: "Bold title line",
    icon: "heading",
    defaultProps: { text: "Your headline" },
  },
  {
    type: "paragraph",
    label: "Paragraph",
    description: "Body text with placeholders",
    icon: "paragraph",
    defaultProps: { text: "Hello {firstName}, your balance is {balance}." },
  },
  {
    type: "image",
    label: "Image",
    description: "Upload photo or paste URL",
    icon: "image",
    defaultProps: { url: "", alt: "Promo image" },
  },
  {
    type: "video",
    label: "Video",
    description: "Upload MP4 or paste URL",
    icon: "video",
    defaultProps: { url: "", caption: "Watch now" },
  },
  {
    type: "gif",
    label: "GIF",
    description: "Upload GIF or paste URL",
    icon: "gif",
    defaultProps: { url: "", alt: "GIF" },
  },
  {
    type: "divider",
    label: "Divider",
    description: "Visual separator",
    icon: "divider",
    defaultProps: {},
  },
  {
    type: "button",
    label: "Button",
    description: "Inline text link",
    icon: "button",
    defaultProps: { label: "Play now", url: "https://bingochampgame.lat" },
  },
  {
    type: "reward_card",
    label: "Reward Card",
    description: "Bonus / reward highlight",
    icon: "reward",
    defaultProps: { title: "Welcome bonus", description: "Claim your reward today", amount: "100 ETB" },
  },
  {
    type: "countdown",
    label: "Countdown",
    description: "Event deadline",
    icon: "countdown",
    defaultProps: { label: "Tournament starts in", targetDate: "2026-07-25T18:00" },
  },
  {
    type: "jackpot_banner",
    label: "Jackpot Banner",
    description: "Jackpot callout",
    icon: "jackpot",
    defaultProps: { amount: "{jackpot}", subtitle: "Play now to win big!" },
  },
  {
    type: "progress_bar",
    label: "Progress Bar",
    description: "Goal progress",
    icon: "progress",
    defaultProps: { label: "Seats filled", current: 7, max: 10 },
  },
  {
    type: "emoji_block",
    label: "Emoji Block",
    description: "Emoji accent row",
    icon: "emoji",
    defaultProps: { emojis: "🎉 🎰 🏆 💰" },
  },
];

export function defaultPropsForType(type: BuilderBlockType): Record<string, string | number | boolean> {
  return { ...(LIBRARY_ITEMS.find((i) => i.type === type)?.defaultProps ?? {}) };
}

export function newBlockId(): string {
  return `blk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function newButtonId(): string {
  return `btn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

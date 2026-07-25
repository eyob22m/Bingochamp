export type BuilderBlockType =
  | "heading"
  | "paragraph"
  | "image"
  | "video"
  | "gif"
  | "divider"
  | "button"
  | "reward_card"
  | "countdown"
  | "jackpot_banner"
  | "progress_bar"
  | "emoji_block";

export interface BuilderBlock {
  id: string;
  type: BuilderBlockType;
  props: Record<string, string | number | boolean>;
}

export type KeyboardButtonKind = "url" | "callback" | "web_app";

export interface KeyboardButton {
  id: string;
  text: string;
  textAm: string;
  kind: KeyboardButtonKind;
  target: string;
}

export type EditorMode = "visual" | "html";

export type BuilderLang = "am" | "en";

export interface LibraryItem {
  type: BuilderBlockType;
  label: string;
  description: string;
  icon: string;
  defaultProps: Record<string, string | number | boolean>;
}

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import {
  defaultTelegramTemplateOverrides,
  listTelegramTemplatesForAdmin,
  renderTelegramMessageTemplate,
  slugifyTemplateId,
  STANDARD_PLACEHOLDERS,
  TELEGRAM_MESSAGE_CATALOG,
  type AdminTelegramTemplateItem,
  type TelegramButtonTemplate,
  type TelegramMessageTemplateDef,
  type TelegramTemplateCategory,
  type TelegramTemplateOverride,
  type TelegramTemplateOverrides,
} from "./telegramTemplates.js";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../data");
const STORE_FILE = join(DATA_DIR, "telegram-message-templates.json");

interface Persisted {
  overrides: TelegramTemplateOverrides;
  customTemplates: TelegramMessageTemplateDef[];
}

function migrateOverride(raw: unknown): TelegramTemplateOverride | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  const updatedAt = typeof o.updatedAt === "number" ? o.updatedAt : Date.now();
  const placeholders = Array.isArray(o.placeholders)
    ? sanitizePlaceholders(o.placeholders)
    : undefined;
  return {
    title: typeof o.title === "string" ? o.title : undefined,
    titleEn: typeof o.titleEn === "string" ? o.titleEn : undefined,
    titleAm: typeof o.titleAm === "string" ? o.titleAm : undefined,
    bodyEn: typeof o.bodyEn === "string" ? o.bodyEn : undefined,
    bodyAm: typeof o.bodyAm === "string" ? o.bodyAm : undefined,
    body: typeof o.body === "string" ? o.body : undefined,
    placeholders,
    buttons: Array.isArray(o.buttons) ? (o.buttons as TelegramButtonTemplate[][]) : undefined,
    updatedAt,
  };
}

function sanitizePlaceholders(raw: unknown[]): string[] {
  return [
    ...new Set(
      raw
        .map((p) => String(p).trim().replace(/^\{|\}$/g, ""))
        .filter((p) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(p))
    ),
  ].slice(0, 40);
}

function load(): Persisted {
  mkdirSync(DATA_DIR, { recursive: true });
  if (!existsSync(STORE_FILE)) {
    return { overrides: defaultTelegramTemplateOverrides(), customTemplates: [] };
  }
  try {
    const raw = JSON.parse(readFileSync(STORE_FILE, "utf8")) as Partial<Persisted>;
    const overrides: TelegramTemplateOverrides = {};
    if (raw.overrides && typeof raw.overrides === "object") {
      for (const [id, value] of Object.entries(raw.overrides)) {
        const migrated = migrateOverride(value);
        if (migrated) overrides[id] = migrated;
      }
    }
    const customTemplates = Array.isArray(raw.customTemplates)
      ? raw.customTemplates.filter((t) => t && typeof t.id === "string")
      : [];
    return { overrides, customTemplates };
  } catch {
    return { overrides: defaultTelegramTemplateOverrides(), customTemplates: [] };
  }
}

export interface TelegramTemplateUpdateInput {
  title?: string;
  titleEn?: string;
  titleAm?: string;
  bodyEn?: string;
  bodyAm?: string;
  placeholders?: string[];
  buttons?: TelegramButtonTemplate[][] | null;
}

export interface TelegramTemplateCreateInput {
  title: string;
  category?: TelegramTemplateCategory;
  description?: string;
  titleEn?: string;
  titleAm?: string;
  bodyEn: string;
  bodyAm?: string;
  buttons?: TelegramButtonTemplate[][];
  placeholders?: string[];
}

export class TelegramTemplateStore {
  private store: Persisted;

  constructor() {
    this.store = load();
  }

  private persist(): void {
    writeFileSync(STORE_FILE, JSON.stringify(this.store, null, 2), "utf8");
  }

  getOverrides(): TelegramTemplateOverrides {
    return { ...this.store.overrides };
  }

  getCustomTemplates(): TelegramMessageTemplateDef[] {
    return this.store.customTemplates.map((t) => ({ ...t }));
  }

  listForAdmin(): AdminTelegramTemplateItem[] {
    return listTelegramTemplatesForAdmin(this.store.overrides, this.store.customTemplates);
  }

  render(
    templateId: string,
    vars: Record<string, string | number>,
    options: Parameters<typeof renderTelegramMessageTemplate>[3] = {}
  ) {
    return renderTelegramMessageTemplate(templateId, vars, this.store.overrides, {
      ...options,
      customTemplates: this.store.customTemplates,
    });
  }

  updateTemplate(id: string, input: TelegramTemplateUpdateInput): AdminTelegramTemplateItem[] | null {
    const exists =
      TELEGRAM_MESSAGE_CATALOG.some((t) => t.id === id) ||
      this.store.customTemplates.some((t) => t.id === id);
    if (!exists) return null;

    const hasContent =
      input.title?.trim() ||
      input.titleEn?.trim() ||
      input.titleAm?.trim() ||
      input.bodyEn?.trim() ||
      input.bodyAm?.trim() ||
      input.placeholders?.length ||
      input.buttons;

    if (!hasContent) {
      delete this.store.overrides[id];
      this.persist();
      return this.listForAdmin();
    }

    const prev = this.store.overrides[id] ?? { updatedAt: Date.now() };
    const updatedAt = Date.now();
    this.store.overrides[id] = {
      ...prev,
      ...(input.title !== undefined ? { title: input.title.trim() } : {}),
      ...(input.titleEn !== undefined ? { titleEn: input.titleEn } : {}),
      ...(input.titleAm !== undefined ? { titleAm: input.titleAm } : {}),
      ...(input.bodyEn !== undefined ? { bodyEn: input.bodyEn } : {}),
      ...(input.bodyAm !== undefined ? { bodyAm: input.bodyAm } : {}),
      ...(input.placeholders !== undefined ? { placeholders: sanitizePlaceholders(input.placeholders) } : {}),
      ...(input.buttons !== undefined ? { buttons: input.buttons ?? undefined } : {}),
      updatedAt,
    };

    if (this.store.customTemplates.some((t) => t.id === id)) {
      const idx = this.store.customTemplates.findIndex((t) => t.id === id);
      const custom = this.store.customTemplates[idx];
      this.store.customTemplates[idx] = {
        ...custom,
        title: input.title?.trim() || custom.title,
        titleEn: input.titleEn ?? custom.titleEn,
        titleAm: input.titleAm ?? custom.titleAm,
        bodyEn: input.bodyEn?.trim() || custom.bodyEn,
        bodyAm: input.bodyAm?.trim() || custom.bodyAm,
        placeholders: input.placeholders !== undefined ? sanitizePlaceholders(input.placeholders) : custom.placeholders,
        buttons: input.buttons ?? custom.buttons,
      };
    }

    this.persist();
    return this.listForAdmin();
  }

  /** @deprecated use updateTemplate with bodyEn */
  updateTemplateBody(id: string, body: string): { id: string; body: string; updatedAt: number } | null {
    const result = this.updateTemplate(id, { bodyEn: body, bodyAm: body });
    if (!result) return null;
    const item = result.find((t) => t.id === id);
    return item
      ? { id, body: item.bodyEn, updatedAt: item.updatedAt ?? Date.now() }
      : null;
  }

  createTemplate(input: TelegramTemplateCreateInput): AdminTelegramTemplateItem[] | null {
    const bodyEn = input.bodyEn.trim();
    if (!bodyEn || !input.title.trim()) return null;

    const id = slugifyTemplateId(input.title);
    const template: TelegramMessageTemplateDef = {
      id,
      title: input.title.trim(),
      category: input.category ?? "custom",
      description: input.description?.trim() || "Custom bot message template.",
      titleEn: input.titleEn?.trim(),
      titleAm: input.titleAm?.trim(),
      bodyEn,
      bodyAm: input.bodyAm?.trim() || bodyEn,
      buttons: input.buttons,
      placeholders: sanitizePlaceholders(input.placeholders ?? [...STANDARD_PLACEHOLDERS]),
      builtin: false,
    };

    this.store.customTemplates.push(template);
    this.persist();
    return this.listForAdmin();
  }

  deleteTemplate(id: string): AdminTelegramTemplateItem[] | null {
    const idx = this.store.customTemplates.findIndex((t) => t.id === id);
    if (idx < 0) return null;
    this.store.customTemplates.splice(idx, 1);
    delete this.store.overrides[id];
    this.persist();
    return this.listForAdmin();
  }

  resetTemplate(id: string): AdminTelegramTemplateItem[] | null {
    if (!TELEGRAM_MESSAGE_CATALOG.some((t) => t.id === id)) return null;
    delete this.store.overrides[id];
    this.persist();
    return this.listForAdmin();
  }
}

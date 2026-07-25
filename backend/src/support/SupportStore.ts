import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../data");
const STORE_FILE = join(DATA_DIR, "support-store.json");

export interface SupportTicket {
  id: number;
  playerChatId: string;
  telegramUserId: number;
  playerId: string;
  playerName: string;
  status: "open" | "closed";
  anchorMessageId: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface SupportMessage {
  id: string;
  ticketId: number;
  playerId: string;
  from: "player" | "support" | "system";
  text: string;
  createdAt: number;
  attachmentId?: string;
  attachmentMime?: string;
  attachmentName?: string;
  attachmentKind?: "image" | "document";
}

interface PersistedSupportStore {
  nextTicketId: number;
  nextMessageId: number;
  routeByGroupMessage: Record<string, string>;
  openTicketByPlayer: Record<string, number>;
  tickets: Record<string, SupportTicket>;
  supportMode: Record<string, true>;
  messagesByPlayer: Record<string, SupportMessage[]>;
}

function loadStore(): PersistedSupportStore {
  mkdirSync(DATA_DIR, { recursive: true });
  if (!existsSync(STORE_FILE)) {
    return {
      nextTicketId: 1,
      nextMessageId: 1,
      routeByGroupMessage: {},
      openTicketByPlayer: {},
      tickets: {},
      supportMode: {},
      messagesByPlayer: {},
    };
  }
  try {
    const raw = JSON.parse(readFileSync(STORE_FILE, "utf8")) as PersistedSupportStore;
    return {
      nextTicketId: raw.nextTicketId ?? 1,
      nextMessageId: raw.nextMessageId ?? 1,
      routeByGroupMessage: raw.routeByGroupMessage ?? {},
      openTicketByPlayer: raw.openTicketByPlayer ?? {},
      tickets: raw.tickets ?? {},
      supportMode: raw.supportMode ?? {},
      messagesByPlayer: raw.messagesByPlayer ?? {},
    };
  } catch {
    return {
      nextTicketId: 1,
      nextMessageId: 1,
      routeByGroupMessage: {},
      openTicketByPlayer: {},
      tickets: {},
      supportMode: {},
      messagesByPlayer: {},
    };
  }
}

export class SupportStore {
  private store: PersistedSupportStore;

  constructor() {
    this.store = loadStore();
  }

  private persist(): void {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(STORE_FILE, JSON.stringify(this.store, null, 2), "utf8");
  }

  enterSupportMode(playerChatId: string): void {
    this.store.supportMode[playerChatId] = true;
    this.persist();
  }

  exitSupportMode(playerChatId: string): void {
    delete this.store.supportMode[playerChatId];
    this.persist();
  }

  isInSupportMode(playerChatId: string): boolean {
    return Boolean(this.store.supportMode[playerChatId]);
  }

  registerRoute(groupMessageId: number, playerChatId: string): void {
    this.store.routeByGroupMessage[String(groupMessageId)] = playerChatId;
    this.persist();
  }

  resolvePlayerChat(groupMessageId: number): string | null {
    return this.store.routeByGroupMessage[String(groupMessageId)] ?? null;
  }

  getOpenTicket(playerChatId: string): SupportTicket | null {
    const ticketId = this.store.openTicketByPlayer[playerChatId];
    if (!ticketId) return null;
    const ticket = this.store.tickets[String(ticketId)];
    if (!ticket || ticket.status !== "open") return null;
    return ticket;
  }

  getOpenTicketByPlayerId(playerId: string): SupportTicket | null {
    for (const ticketId of Object.values(this.store.openTicketByPlayer)) {
      const ticket = this.store.tickets[String(ticketId)];
      if (ticket?.playerId === playerId && ticket.status === "open") return ticket;
    }
    return null;
  }

  getOrCreateOpenTicket(input: {
    playerChatId: string;
    telegramUserId: number;
    playerId: string;
    playerName: string;
  }): SupportTicket {
    const existing = this.getOpenTicket(input.playerChatId);
    if (existing) return existing;

    const id = this.store.nextTicketId++;
    const ticket: SupportTicket = {
      id,
      playerChatId: input.playerChatId,
      telegramUserId: input.telegramUserId,
      playerId: input.playerId,
      playerName: input.playerName,
      status: "open",
      anchorMessageId: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.store.tickets[String(id)] = ticket;
    this.store.openTicketByPlayer[input.playerChatId] = id;
    this.persist();
    return ticket;
  }

  setTicketAnchor(ticketId: number, anchorMessageId: number): void {
    const ticket = this.store.tickets[String(ticketId)];
    if (!ticket) return;
    ticket.anchorMessageId = anchorMessageId;
    ticket.updatedAt = Date.now();
    this.registerRoute(anchorMessageId, ticket.playerChatId);
    this.persist();
  }

  closeTicket(playerChatId: string): SupportTicket | null {
    const ticket = this.getOpenTicket(playerChatId);
    if (!ticket) return null;
    ticket.status = "closed";
    ticket.updatedAt = Date.now();
    delete this.store.openTicketByPlayer[playerChatId];
    delete this.store.supportMode[playerChatId];
    this.persist();
    return ticket;
  }

  addMessage(input: {
    ticketId: number;
    playerId: string;
    from: SupportMessage["from"];
    text: string;
    attachmentId?: string;
    attachmentMime?: string;
    attachmentName?: string;
    attachmentKind?: "image" | "document";
  }): SupportMessage {
    const entry: SupportMessage = {
      id: `sm_${this.store.nextMessageId++}`,
      ticketId: input.ticketId,
      playerId: input.playerId,
      from: input.from,
      text: input.text.trim(),
      createdAt: Date.now(),
      attachmentId: input.attachmentId,
      attachmentMime: input.attachmentMime,
      attachmentName: input.attachmentName,
      attachmentKind: input.attachmentKind,
    };
    const list = this.store.messagesByPlayer[input.playerId] ?? [];
    this.store.messagesByPlayer[input.playerId] = [...list, entry].slice(-200);
    this.persist();
    return entry;
  }

  listMessages(playerId: string, since = 0): SupportMessage[] {
    return (this.store.messagesByPlayer[playerId] ?? []).filter((m) => m.createdAt > since);
  }

  getAllMessages(playerId: string): SupportMessage[] {
    return this.store.messagesByPlayer[playerId] ?? [];
  }
}

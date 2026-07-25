import { Router } from "express";
import type { SupportService } from "../support/SupportService.js";
import { attachmentBelongsToPlayer, readSupportAttachmentFile } from "./attachments.js";
import { resolveTelegramSessionUser } from "../players/telegramSession.js";

export function createSupportRouter(
  support: SupportService,
  botToken: string | undefined,
  devMode: boolean
): Router {
  const router = Router();

  router.get("/messages", (req, res) => {
    const initData = String(req.query.initData ?? req.header("x-telegram-init-data") ?? "");
    const since = Number(req.query.since ?? 0) || 0;
    const session = resolveTelegramSessionUser(initData, botToken, devMode);
    if (!session) {
      res.status(401).json({ error: "Invalid Telegram session" });
      return;
    }

    const messages =
      since > 0 ? support.listMessages(session.playerId, since) : support.getAllMessages(session.playerId);

    res.json({
      messages,
      ticketStatus: support.getTicketStatus(session.playerId),
      enabled: support.enabled,
    });
  });

  router.post("/messages", async (req, res) => {
    const initData = String(req.body?.initData ?? req.header("x-telegram-init-data") ?? "");
    const text = String(req.body?.text ?? "");
    const session = resolveTelegramSessionUser(initData, botToken, devMode);
    if (!session) {
      res.status(401).json({ error: "Invalid Telegram session" });
      return;
    }

    const result = await support.sendPlayerMessage({
      playerId: session.playerId,
      telegramUserId: session.id,
      playerName: session.playerName,
      username: session.username,
      text,
      channel: "app",
    });

    if (!result.ok) {
      res.status(result.error?.includes("empty") ? 400 : 503).json({ error: result.error ?? "Failed to send" });
      return;
    }

    res.json({
      message: result.message,
      ticketStatus: support.getTicketStatus(session.playerId),
    });
  });

  router.post("/attachments", async (req, res) => {
    const initData = String(req.body?.initData ?? req.header("x-telegram-init-data") ?? "");
    const fileBase64 = String(req.body?.fileBase64 ?? "");
    const fileMime = String(req.body?.fileMime ?? "");
    const fileName = String(req.body?.fileName ?? "");
    const caption = String(req.body?.caption ?? "");
    const session = resolveTelegramSessionUser(initData, botToken, devMode);
    if (!session) {
      res.status(401).json({ error: "Invalid Telegram session" });
      return;
    }

    const result = await support.sendPlayerAttachment({
      playerId: session.playerId,
      telegramUserId: session.id,
      playerName: session.playerName,
      username: session.username,
      fileBase64,
      fileMime,
      fileName: fileName || undefined,
      caption: caption || undefined,
      channel: "app",
    });

    if (!result.ok) {
      res.status(400).json({ error: result.error ?? "Failed to upload" });
      return;
    }

    res.json({
      message: result.message,
      ticketStatus: support.getTicketStatus(session.playerId),
    });
  });

  router.get("/attachments/:attachmentId", (req, res) => {
    const initData = String(req.query.initData ?? req.header("x-telegram-init-data") ?? "");
    const session = resolveTelegramSessionUser(initData, botToken, devMode);
    if (!session) {
      res.status(401).json({ error: "Invalid Telegram session" });
      return;
    }

    const attachmentId = String(req.params.attachmentId ?? "");
    const messages = support.getAllMessages(session.playerId);
    if (!attachmentBelongsToPlayer(attachmentId, session.playerId, messages)) {
      res.status(404).json({ error: "Attachment not found" });
      return;
    }

    const file = readSupportAttachmentFile(attachmentId);
    if (!file) {
      res.status(404).json({ error: "Attachment not found" });
      return;
    }

    res.setHeader("Content-Type", file.mime);
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.send(file.buffer);
  });

  return router;
}

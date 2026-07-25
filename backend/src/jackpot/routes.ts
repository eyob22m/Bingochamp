import { Router } from "express";
import type { JackpotService } from "./JackpotService.js";

export function createJackpotRouter(jackpot: JackpotService): Router {
  const router = Router();

  router.get("/status", (req, res) => {
    const playerId = typeof req.query.playerId === "string" ? req.query.playerId : undefined;
    res.json(jackpot.getPublicStatus(playerId));
  });

  return router;
}

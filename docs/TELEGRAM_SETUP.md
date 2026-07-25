# Telegram Mini App Setup — Step by Step

Follow these steps to wire **Bingo Champ** into Telegram.

---

## Step 1 — Create your bot

1. Open Telegram and message [@BotFather](https://t.me/BotFather).
2. Send `/newbot` and follow the prompts.
3. Save the **bot token** (looks like `123456789:ABCdef...`).

---

## Step 2 — Configure the backend

1. Copy the example env file:

   ```powershell
   cd backend
   copy .env.example .env
   ```

2. Edit `backend/.env`:

   ```env
   TELEGRAM_BOT_TOKEN=YOUR_BOT_TOKEN_HERE
   DEV_MODE=true          # false in production
   PORT=3001
   ```

3. Start the backend:

   ```powershell
   npm run dev
   ```

   `DEV_MODE=true` lets you test in a normal browser with `?name=Alice`.
   Set `DEV_MODE=false` before going live so only verified Telegram users can connect.

---

## Step 3 — Expose the frontend (HTTPS required)

Telegram Mini Apps **must** be served over HTTPS. For local development, use a tunnel:

```powershell
# Terminal 1 — frontend
cd frontend
npm run dev

# Terminal 2 — tunnel (install ngrok once: https://ngrok.com)
ngrok http 5173
```

Copy the `https://` URL ngrok gives you (e.g. `https://abc123.ngrok-free.app`).

---

## Step 4 — Register the Mini App URL

1. Message @BotFather: `/mybots`
2. Select your bot → **Bot Settings** → **Menu Button** → **Configure menu button**
3. Set the URL to your HTTPS frontend URL.

   Or use `/newapp` to create a dedicated Mini App and set its URL.

4. Optional: set a **short name** so users can open via `t.me/YourBot/app`

---

## Step 5 — Test inside Telegram

1. Open your bot in Telegram.
2. Tap the **menu button** (or app link).
3. The Mini App should:
   - Expand to full height
   - Show your Telegram name / avatar
   - Connect to the socket server with signed `initData`

---

## Step 6 — Deep-link into rooms (optional)

Use Telegram **start parameters** to join a specific room:

```
https://t.me/YourBot?startapp=tournament-1
```

The frontend reads `WebApp.initDataUnsafe.start_param` and uses it as the room ID.

---

## How auth works

```
Telegram client
    │  initData (signed by Telegram)
    ▼
Frontend (@twa-dev/sdk)
    │  socket.io auth: { initData }
    ▼
Backend (telegramAuth.ts)
    │  HMAC-SHA256 verify with bot token
    ▼
Player ID = tg_<telegram_user_id>
```

Invalid or missing `initData` is rejected unless `DEV_MODE=true`.

---

## Production checklist

- [ ] Set `DEV_MODE=false`
- [ ] Set `TELEGRAM_BOT_TOKEN` on your server (never commit it)
- [ ] Deploy frontend to HTTPS (Vercel, Cloudflare Pages, etc.)
- [ ] Deploy backend with public WebSocket support
- [ ] Set `VITE_SOCKET_URL` to your production API URL at build time
- [ ] Update BotFather Mini App URL to production frontend

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| "Telegram authentication required" | Open from bot, not browser; or enable `DEV_MODE` |
| Blank screen in Telegram | Ensure frontend URL is HTTPS |
| Socket won't connect | Tunnel frontend (ngrok) to port 5173 — Vite proxies `/socket.io` and `/api` to backend |
| Wallet/API fails in Telegram | Same as above; do not set `VITE_SOCKET_URL` to `localhost` when using a tunnel |
| Auth always fails | Verify bot token matches the bot that opened the Mini App |

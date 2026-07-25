# Fix: ngrok / tunnel not working with Telegram

## Common mistakes

### 1. You used the placeholder URL
`https://....ngrok-free.app/` is an **example**, not a real URL.

Your real URL comes from the ngrok terminal, e.g.:
```
Forwarding  https://a1b2c3d4.ngrok-free.app -> http://localhost:5173
```
Use **that exact** `https://a1b2c3d4.ngrok-free.app` in BotFather (no trailing path needed).

### 2. Wrong port
Check which port Vite prints when you run `npm run dev`:

```
➜  Local:   http://localhost:5173/
```

Tunnel **that** port:
```powershell
ngrok http 5173
```

If Vite says `5174` (because 5173 is busy), use:
```powershell
ngrok http 5174
```

### 3. ngrok free "Visit Site" page (Telegram can't pass it)
Free ngrok shows a browser warning page. **Telegram's in-app browser cannot click through it**, so the Mini App looks broken.

**Fix — use Cloudflare Tunnel instead (free, no warning page):**

```powershell
# Install once: winget install Cloudflare.cloudflared
# Or download: https://developers.cloudflare.com/cloudflare-one/connections/connect-apps/install-and-setup/installation/

# With frontend running on 5173:
cloudflared tunnel --url http://localhost:5173
```

Copy the `https://....trycloudflare.com` URL into BotFather.

---

## Correct startup order

Open **3 terminals**:

```powershell
# Terminal 1 — backend
cd C:\Users\WANOS\Bingochamp\backend
npm run dev

# Terminal 2 — frontend (note the port number!)
cd C:\Users\WANOS\Bingochamp\frontend
npm run dev

# Terminal 3 — tunnel (match frontend port!)
cloudflared tunnel --url http://localhost:5173
# OR: ngrok http 5173
```

---

## Verify before BotFather

1. Open the tunnel URL in **Chrome on your phone** (not Telegram first).
2. You should see the Bingo Champ UI load.
3. If Chrome works but Telegram doesn't → ngrok warning page issue → switch to cloudflared.

---

## BotFather settings

1. `/mybots` → your bot → **Bot Settings** → **Menu Button**
2. Button text: `Play Bingo`
3. URL: your **real** `https://....trycloudflare.com` or ngrok URL

---

## Still broken?

Check backend is running:
```powershell
curl http://localhost:3001/health
```

Should return: `{"status":"ok","telegramAuth":true,...}`

If the page loads but socket fails, restart both servers and tunnel, then try again.

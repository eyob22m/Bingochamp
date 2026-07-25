# How to get your REAL Telegram URL (simple guide)

## The #1 mistake

These are **fake examples** — do NOT type or paste them:

```
https://random-words-here.trycloudflare.com   ❌ FAKE
https://....trycloudflare.com                 ❌ FAKE
https://....ngrok-free.app                    ❌ FAKE
```

Your real URL is **created automatically** when you run a command.
It looks similar but has **real random words**, for example:

```
https://solar-moon-basket.trycloudflare.com   ✅ REAL (example only — yours will differ)
```

---

## What you need (3 open windows)

You must keep **3 PowerShell windows open** at the same time.

```
┌─────────────────────┐  ┌─────────────────────┐  ┌─────────────────────┐
│  WINDOW 1           │  │  WINDOW 2           │  │  WINDOW 3           │
│  Backend            │  │  Frontend           │  │  Tunnel             │
│  npm run dev        │  │  npm run dev        │  │  cloudflared ...    │
│  (leave open)       │  │  (leave open)       │  │  (leave open!)      │
└─────────────────────┘  └─────────────────────┘  └─────────────────────┘
```

If you close Window 3, the URL **stops working**.

---

## Step-by-step (copy each block)

### WINDOW 1 — Backend

```powershell
cd C:\Users\WANOS\Bingochamp\backend
npm run dev
```

Wait until you see:
```
Bingo Champ backend listening on http://localhost:3001
Telegram auth: enabled
```

---

### WINDOW 2 — Frontend

Open a **new** PowerShell window:

```powershell
cd C:\Users\WANOS\Bingochamp\frontend
npm run dev
```

Wait until you see something like:
```
➜  Local:   http://localhost:5173/
```

**Test:** open http://localhost:5173 in Chrome on your PC.
You must see the Bingo Champ game. If not, fix this before continuing.

---

### WINDOW 3 — Tunnel (this creates your URL)

Open a **third** PowerShell window:

```powershell
cloudflared tunnel --url http://localhost:5173
```

> If `5173` doesn't work, try `5174` instead (check Window 2 for the port).

After 5–10 seconds you will see lines like:

```
INF +--------------------------------------------------------------------------------------------+
INF |  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):  |
INF |  https://solar-moon-basket.trycloudflare.com                                               |
INF +--------------------------------------------------------------------------------------------+
```

**That `https://solar-moon-basket...` line is your REAL URL.**

1. Select the full `https://.....trycloudflare.com` text
2. Copy it (Ctrl+C)
3. Paste into BotFather

---

## BotFather

1. Open Telegram → @BotFather
2. Send: `/mybots`
3. Tap your bot
4. **Bot Settings** → **Menu Button** → **Configure menu button**
5. Button text: `Play Bingo`
6. URL: paste your copied `https://.....trycloudflare.com`
7. Save

---

## Test

1. Open your bot in Telegram on your phone
2. Tap the menu button (bottom-left or bot menu)
3. Bingo Champ should load

---

## Still not working?

| Problem | What to do |
|---------|------------|
| `cloudflared` not recognized | Close PowerShell, open a **new** window, try again |
| No URL appears in Window 3 | Wait 15 seconds; make sure Window 2 shows the game at localhost |
| "Site can't be reached" | You used a fake `....` URL — copy from Window 3 output only |
| URL worked then stopped | Window 3 was closed — run cloudflared again (URL will change!) |
| Game loads but no numbers | Window 1 (backend) is not running |

---

## Or use the helper script

With backend + frontend already running:

```powershell
cd C:\Users\WANOS\Bingochamp
powershell -File scripts\start-tunnel.ps1
```

Copy the URL from the output.

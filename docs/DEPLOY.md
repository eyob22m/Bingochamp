# Deploy Bingo Champ to a VPS

Deploy **backend + player app + admin web** with Docker. You can add a domain and HTTPS later without rebuilding from scratch.

## What you need

| Item | Your status |
|------|-------------|
| VPS account | **Create one** (see below) |
| Domain | Optional now; **required for Telegram Mini App HTTPS** |
| Telegram bot token | You have it |
| Admin password | Set on server only (never commit) |
| TeleBirr account | `0900208300` |
| ShegerPay API key | Get from ShegerPay dashboard |

## Step 1 — Create a VPS (≈5 minutes)

Recommended: **Hetzner Cloud** (cheap, reliable) or **DigitalOcean**.

1. Sign up: https://www.hetzner.com/cloud or https://www.digitalocean.com  
2. Create a server:
   - **Ubuntu 24.04**
   - **2 GB RAM** minimum (CX22 / $6 droplet)
   - Region closest to Ethiopia if available
3. Add your **SSH key** (or use root password they email you)
4. Note the **public IP** (e.g. `123.45.67.89`)

## Step 2 — Push code to GitHub (if not already)

```bash
git remote add origin https://github.com/YOUR_USER/Bingochamp.git
git push -u origin main
```

Or upload the project folder with `scp` / FileZilla.

## Step 3 — SSH into the server

```bash
ssh root@YOUR_SERVER_IP
```

## Step 4 — Clone and configure

```bash
git clone https://github.com/YOUR_USER/Bingochamp.git /opt/bingo-champ
cd /opt/bingo-champ/deploy
cp env.example .env
nano .env
```

Fill in `.env`:

```env
TELEGRAM_BOT_TOKEN=paste_your_botfather_token
ADMIN_PASSWORD=your_strong_admin_password
ADMIN_SECRET=generate_a_long_random_string_here
DEV_MODE=false
TELEBIRR_ACCOUNT=0900208300
TELEBIRR_NAME=Bingo Champ
PAYMENT_VERIFY_API_KEY=your_shegerpay_live_or_test_key
```

Save and exit (`Ctrl+O`, `Enter`, `Ctrl+X`).

## Step 5 — Install Docker and start

```bash
chmod +x setup-server.sh
./setup-server.sh
```

Or manually:

```bash
apt update && apt install -y docker.io docker-compose-v2 git
cd /opt/bingo-champ/deploy
docker compose up -d --build
```

First build takes **5–10 minutes**.

## Step 6 — Open the apps

Replace `YOUR_SERVER_IP`:

| App | URL |
|-----|-----|
| **Player** | http://YOUR_SERVER_IP/ |
| **Admin web** | http://YOUR_SERVER_IP/admin/ |
| **API** | http://YOUR_SERVER_IP/api/ |

Login: `admin@bingochamp.com` + your `ADMIN_PASSWORD`.

## Step 7 — Admin mobile APK (production)

On your **PC**, rebuild the APK with the live server URL:

```powershell
cd admin
$env:VITE_API_URL="http://YOUR_SERVER_IP"
npm run apk:debug
```

Copy `admin/public/bingo-champ-admin.apk` to phones. On login, backend URL is pre-filled (or enter `http://YOUR_SERVER_IP`).

Upload APK to server (optional, for sidebar download):

```bash
scp admin/public/bingo-champ-admin.apk root@YOUR_SERVER_IP:/opt/bingo-champ/admin/public/
docker compose -f /opt/bingo-champ/deploy/docker-compose.yml restart web
```

## Step 8 — Telegram Mini App (needs HTTPS + domain)

Telegram **requires HTTPS** for Mini Apps. Until you have a domain:

- Use **admin web** and **APK** over HTTP IP
- Or temporary tunnel: `cloudflared tunnel --url http://localhost:80`

**When you buy a domain** (e.g. Namecheap, ~$10/year):

1. Point `A` records to your VPS IP:
   - `play.yourdomain.com` → player
   - `admin.yourdomain.com` → admin (or same IP, path `/admin/`)
   - `api.yourdomain.com` → optional
2. Add Let's Encrypt (Certbot) on nginx — we can automate this in a follow-up.
3. In @BotFather → your bot → **Menu Button / Web App** → set URL to `https://play.yourdomain.com`

## Updating after deploy

SSH in, pull changes, rebuild:

```bash
cd /opt/bingo-champ
git pull
cd deploy
docker compose up -d --build
```

Data (wallets, admin settings, game history) persists in Docker volume `backend-data`.

## Troubleshooting

| Problem | Fix |
|---------|-----|
| Can't open site | Check VPS firewall allows **port 80** (Hetzner/DO cloud firewall) |
| Admin login fails | Check `ADMIN_PASSWORD` in `deploy/.env`, restart: `docker compose restart backend` |
| Phone APK "Failed to fetch" | Use `http://SERVER_IP` not `localhost` |
| Telegram app blank | Need HTTPS domain; set `DEV_MODE=false` and valid bot token |
| Payment verify fails | Set `PAYMENT_VERIFY_API_KEY` in `.env` |

## Still need from you

1. **VPS public IP** after you create the server  
2. **ShegerPay API key** (from your dashboard)  
3. **Telegram bot token** (paste only into server `.env`, not chat)  
4. **Domain name** when ready (for Telegram HTTPS)

Send the **server IP** when the VPS is live and we can walk through the first deploy together.

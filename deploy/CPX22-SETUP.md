# Hetzner CPX22 — Bingo Champ deploy

CPX22 (2 vCPU, 4 GB RAM) is enough for backend + player + admin.

## 1. Create the server (Hetzner Cloud)

1. https://console.hetzner.cloud → **Add Server**
2. **Ubuntu 24.04**
3. **CPX22** (or CPX11 minimum)
4. Region: closest to users (e.g. Falkenstein / Helsinki)
5. **SSH key** — add your PC public key ([generate](https://docs.hetzner.com/cloud/servers/faq/#how-do-i-connect-to-my-server) if needed)
6. **Firewall** (recommended): allow **22**, **80**, **443** inbound
7. Create → note **public IPv4** (e.g. `123.45.67.89`)

## 2. SSH in

```bash
ssh root@YOUR_SERVER_IP
```

## 3. Get the code on the server

**Option A — Git (recommended)**

```bash
apt update && apt install -y git
git clone https://github.com/YOUR_USER/Bingochamp.git /opt/bingo-champ
```

**Option B — Upload from PC**

```powershell
scp -r C:\Users\WANOS\Bingochamp root@YOUR_SERVER_IP:/opt/bingo-champ
```

## 4. Configure environment

```bash
cd /opt/bingo-champ/deploy
cp env.example .env
nano .env
```

Fill in (example):

```env
TELEGRAM_BOT_TOKEN=your_botfather_token
TELEGRAM_ADMIN_IDS=your_telegram_user_id
ADMIN_PASSWORD=your_strong_password
ADMIN_SECRET=long_random_string_at_least_32_chars
DEV_MODE=false
PORT=3001

TELEBIRR_ACCOUNT=0900208300
TELEBIRR_NAME=Bingo Champ
CBE_ACCOUNT=
CBE_NAME=Bingo Champ PLC

SMS_GATEWAY_SECRET=317956
```

Generate a random `ADMIN_SECRET`:

```bash
openssl rand -hex 32
```

Save: `Ctrl+O`, Enter, `Ctrl+X`.

## 5. Install Docker and start

```bash
chmod +x /opt/bingo-champ/deploy/setup-server.sh
APP_DIR=/opt/bingo-champ /opt/bingo-champ/deploy/setup-server.sh
```

First build takes **5–15 minutes**.

## 6. Verify

Replace `YOUR_SERVER_IP`:

| Check | URL |
|-------|-----|
| Health | http://YOUR_SERVER_IP/health |
| Player | http://YOUR_SERVER_IP/ |
| Admin | http://YOUR_SERVER_IP/admin/ |
| SMS webhook | http://YOUR_SERVER_IP/webhooks/sms/inbound |

Health should return JSON with `"status":"ok"`.

Admin login: `admin@bingochamp.com` + your `ADMIN_PASSWORD`.

## 7. SMS Gateway (merchant phone)

After deploy, **no tunnel or LAN IP needed**.

1. Admin → **SMS Gateway** → **Pair phone**
2. **Public API base:** `http://YOUR_SERVER_IP` (later `https://yourdomain.com`)
3. Scan QR on gateway app
4. **Test POST** → check **Incoming transfers**

Webhook (auto from QR):

- `http://YOUR_SERVER_IP/webhooks/sms/inbound`
- `http://YOUR_SERVER_IP/webhooks/sms/heartbeat`

## 8. Hetzner Cloud Firewall

In Hetzner console → your server → **Firewalls**:

- Inbound TCP **22** (SSH)
- Inbound TCP **80** (HTTP)
- Inbound TCP **443** (HTTPS, when you add SSL)

## 9. HTTPS + domain (recommended)

Telegram Mini App **requires HTTPS**.

1. Point DNS `A` record → `YOUR_SERVER_IP`
2. Install Certbot on the server (we can add a `deploy/https` script next)
3. Pair gateway with `https://yourdomain.com`

## 10. Updates

```bash
cd /opt/bingo-champ
git pull
cd deploy
docker compose up -d --build
```

Data persists in Docker volume `deploy_backend-data`.

## Troubleshooting

| Problem | Fix |
|---------|-----|
| Site won't load | Hetzner firewall + `docker compose ps` |
| Admin login fails | Check `ADMIN_PASSWORD`, `docker compose logs backend` |
| Gateway network error | Use server IP/domain, not `192.168.x.x` |
| Webhook 404 | Rebuild after nginx update: `docker compose up -d --build` |

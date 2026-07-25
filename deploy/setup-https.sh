#!/usr/bin/env bash
# Obtain a free Let's Encrypt certificate and enable HTTPS for Bingo Champ.
#
# Usage (on the VPS as root):
#   ./setup-https.sh yourdomain.com you@email.com
#
# Prerequisites:
#   1. Domain purchased and DNS A record → this server's public IP
#   2. Ports 80 and 443 open in Hetzner firewall
#   3. docker compose already running (deploy/setup-server.sh)
set -euo pipefail

DOMAIN="${1:-}"
EMAIL="${2:-}"
APP_DIR="${APP_DIR:-/opt/bingo-champ}"
DEPLOY_DIR="$APP_DIR/deploy"
SERVER_IP="${SERVER_IP:-$(curl -sf4 ifconfig.me 2>/dev/null || hostname -I | awk '{print $1}')}"

if [ -z "$DOMAIN" ] || [ -z "$EMAIL" ]; then
  echo "Usage: $0 <domain> <email>"
  echo "Example: $0 bingochamp.com admin@bingochamp.com"
  exit 1
fi

DOMAIN="${DOMAIN,,}"
DOMAIN="${DOMAIN#https://}"
DOMAIN="${DOMAIN#http://}"
DOMAIN="${DOMAIN%%/*}"

cd "$DEPLOY_DIR"

echo "==> Checking DNS for $DOMAIN → $SERVER_IP"
RESOLVED="$(dig +short A "$DOMAIN" 2>/dev/null | tail -1 || true)"
if [ -z "$RESOLVED" ]; then
  echo "WARNING: $DOMAIN does not resolve yet. Fix DNS first, then re-run."
  echo "  At your registrar, add:  A  @  →  $SERVER_IP"
  echo "  Optional:                 A  www  →  $SERVER_IP"
  read -r -p "Continue anyway? [y/N] " ans
  [ "${ans:-}" = "y" ] || [ "${ans:-}" = "Y" ] || exit 1
elif [ "$RESOLVED" != "$SERVER_IP" ]; then
  echo "WARNING: $DOMAIN resolves to $RESOLVED but this server is $SERVER_IP"
  read -r -p "Continue anyway? [y/N] " ans
  [ "${ans:-}" = "y" ] || [ "${ans:-}" = "Y" ] || exit 1
else
  echo "DNS OK: $DOMAIN → $RESOLVED"
fi

echo "==> Starting web + certbot volumes..."
docker compose up -d web

echo "==> Requesting certificate from Let's Encrypt..."
docker compose run --rm --entrypoint certbot certbot certonly \
  --webroot -w /var/www/certbot \
  --email "$EMAIL" \
  --agree-tos \
  --no-eff-email \
  -d "$DOMAIN" \
  -d "www.$DOMAIN"

echo "==> Writing nginx SSL config..."
sed "s/__DOMAIN__/$DOMAIN/g" "$DEPLOY_DIR/nginx/ssl.conf.template" > "$DEPLOY_DIR/nginx/ssl.conf"
sed "s/__DOMAIN__/$DOMAIN/g" "$DEPLOY_DIR/nginx/default-secure.conf" > "$DEPLOY_DIR/nginx/default.conf"

echo "==> Enabling HTTPS (restart web)..."
docker compose up -d web certbot
docker compose restart web

if grep -q "^PUBLIC_URL=" .env 2>/dev/null; then
  sed -i "s|^PUBLIC_URL=.*|PUBLIC_URL=https://$DOMAIN|" .env
else
  echo "PUBLIC_URL=https://$DOMAIN" >> .env
fi

echo ""
echo "=============================================="
echo " HTTPS enabled for https://$DOMAIN"
echo "=============================================="
echo ""
echo "Verify:"
echo "  https://$DOMAIN/health"
echo "  https://$DOMAIN/"
echo "  https://$DOMAIN/admin/"
echo ""
echo "Telegram (@BotFather):"
echo "  Menu button URL → https://$DOMAIN"
echo ""
echo "SMS Gateway (admin): re-pair phone with https://$DOMAIN"
echo ""
echo "Admin APK: rebuild with:"
echo "  .\\deploy\\build-production-apk.ps1 -ServerUrl https://$DOMAIN"
echo ""
echo "Certificates auto-renew via the certbot container."

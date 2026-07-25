#!/usr/bin/env bash
set -euo pipefail

DOMAIN="${1:-bingochampgame.lat}"
DEPLOY="${APP_DIR:-/opt/bingo-champ}/deploy"

echo "==> Checking certs in web container"
docker compose -f "$DEPLOY/docker-compose.yml" exec -T web \
  ls "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" \
     "/etc/letsencrypt/live/$DOMAIN/privkey.pem"

echo "==> Writing nginx HTTPS configs for $DOMAIN"
sed "s/__DOMAIN__/$DOMAIN/g" "$DEPLOY/nginx/ssl.conf.template" > "$DEPLOY/nginx/ssl.conf"
sed "s/__DOMAIN__/$DOMAIN/g" "$DEPLOY/nginx/default-secure.conf" > "$DEPLOY/nginx/default.conf"

echo "==> Testing and restarting web"
docker compose -f "$DEPLOY/docker-compose.yml" exec -T web nginx -t
docker compose -f "$DEPLOY/docker-compose.yml" restart web
sleep 2

curl -skS -o /dev/null -w "https_health:%{http_code}\n" --connect-timeout 5 https://127.0.0.1/health
curl -skS -o /dev/null -w "https_admin:%{http_code}\n" --connect-timeout 5 https://127.0.0.1/admin/
curl -skS -o /dev/null -w "https_voice:%{http_code}\n" --connect-timeout 5 https://127.0.0.1/admin/voice-editor
echo "DONE"

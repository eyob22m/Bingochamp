#!/usr/bin/env bash
set -euo pipefail

DOMAIN="${PUBLIC_DOMAIN:-bingochampgame.lat}"
DEPLOY=/opt/bingo-champ/deploy

sed "s/__DOMAIN__/$DOMAIN/g" "$DEPLOY/nginx/ssl.conf.template" > "$DEPLOY/nginx/ssl.conf"
sed "s/__DOMAIN__/$DOMAIN/g" "$DEPLOY/nginx/default-secure.conf" > "$DEPLOY/nginx/default.conf"

cd "$DEPLOY"
docker compose build backend web
docker compose up -d backend web
sleep 3
curl -skS -o /dev/null -w "https_health:%{http_code}\n" https://127.0.0.1/health
curl -skS -o /dev/null -w "ai_I17:%{http_code}\n" https://127.0.0.1/audio/amharic/male/I17.mp3
echo "DONE"

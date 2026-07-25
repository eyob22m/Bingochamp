#!/usr/bin/env bash
set -euo pipefail

DOMAIN="${PUBLIC_DOMAIN:-bingochampgame.lat}"
DEPLOY=/opt/bingo-champ/deploy

mkdir -p /opt/bingo-champ/frontend/public
cd /opt/bingo-champ/frontend/public
tar -xzf /tmp/bingo-audio.tgz
rm -f /tmp/bingo-audio.tgz
test -f audio/amharic/male/bingo.mp3
test -f audio/amharic/male/out.mp3
test -f audio/amharic/male/I17.mp3
echo "source_audio_ok"

WEB=$(docker compose -f "$DEPLOY/docker-compose.yml" ps -q web)
docker exec "$WEB" mkdir -p /usr/share/nginx/html/audio
docker cp /opt/bingo-champ/frontend/public/audio/. "$WEB":/usr/share/nginx/html/audio/
curl -sS -o /dev/null -w "live_bingo:%{http_code}\n" http://127.0.0.1/audio/amharic/male/bingo.mp3
curl -sS -o /dev/null -w "live_out:%{http_code}\n" http://127.0.0.1/audio/amharic/male/out.mp3

cd "$DEPLOY"
docker compose build web
docker compose up -d web

if docker compose exec -T web test -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem"; then
  sed "s/__DOMAIN__/$DOMAIN/g" nginx/ssl.conf.template > nginx/ssl.conf
  sed "s/__DOMAIN__/$DOMAIN/g" nginx/default-secure.conf > nginx/default.conf
  docker compose restart web
fi

sleep 2
curl -skS -o /dev/null -w "https_bingo:%{http_code}\n" "https://127.0.0.1/audio/amharic/male/bingo.mp3"
curl -skS -o /dev/null -w "https_health:%{http_code}\n" https://127.0.0.1/health
echo "DONE"

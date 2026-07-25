#!/usr/bin/env bash
set -euo pipefail

mkdir -p /opt/bingo-champ/frontend/public
cd /opt/bingo-champ/frontend/public
tar -xzf /tmp/bingo-audio.tgz
rm -f /tmp/bingo-audio.tgz
test -f audio/amharic/male/I17.mp3
echo "source_ok"

WEB=$(docker compose -f /opt/bingo-champ/deploy/docker-compose.yml ps -q web)
docker exec "$WEB" mkdir -p /usr/share/nginx/html/audio
docker cp /opt/bingo-champ/frontend/public/audio/. "$WEB":/usr/share/nginx/html/audio/
docker compose -f /opt/bingo-champ/deploy/docker-compose.yml exec -T web \
  ls /usr/share/nginx/html/audio/amharic/male/I17.mp3
curl -sS -o /dev/null -w "live_I17:%{http_code}\n" http://127.0.0.1/audio/amharic/male/I17.mp3

cd /opt/bingo-champ/deploy
docker compose build web
docker compose up -d web

# Repo copies ship placeholder ssl.conf — restore HTTPS if certs exist
DOMAIN="${PUBLIC_DOMAIN:-bingochampgame.lat}"
if docker compose exec -T web test -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem"; then
  sed "s/__DOMAIN__/$DOMAIN/g" nginx/ssl.conf.template > nginx/ssl.conf
  sed "s/__DOMAIN__/$DOMAIN/g" nginx/default-secure.conf > nginx/default.conf
  docker compose restart web
fi

curl -sS -o /dev/null -w "baked_I17:%{http_code}\n" http://127.0.0.1/audio/amharic/male/I17.mp3
curl -skS -o /dev/null -w "https_health:%{http_code}\n" https://127.0.0.1/health || true
echo "DONE"

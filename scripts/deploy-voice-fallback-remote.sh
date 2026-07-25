#!/usr/bin/env bash
set -euo pipefail
DOMAIN=bingochampgame.lat
DEPLOY=/opt/bingo-champ/deploy

# Ensure selam audio still present in build context
test -f /opt/bingo-champ/frontend/public/audio/amharic/hasab-selam/B1.wav

cd "$DEPLOY"
sed "s/__DOMAIN__/$DOMAIN/g" nginx/ssl.conf.template > nginx/ssl.conf
sed "s/__DOMAIN__/$DOMAIN/g" nginx/default-secure.conf > nginx/default.conf
docker compose build web
docker compose up -d web
sleep 2

bash /tmp/fix-voice-active-remote.sh

curl -skS -o /dev/null -w "selam_B1:%{http_code}\n" https://127.0.0.1/audio/amharic/hasab-selam/B1.wav
curl -skS -o /dev/null -w "male_B1:%{http_code}\n" https://127.0.0.1/audio/amharic/male/B1.mp3
echo DONE

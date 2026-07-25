#!/usr/bin/env bash
set -euo pipefail
DOMAIN=bingochampgame.lat
DEPLOY=/opt/bingo-champ/deploy
cd "$DEPLOY"
sed "s/__DOMAIN__/$DOMAIN/g" nginx/ssl.conf.template > nginx/ssl.conf
sed "s/__DOMAIN__/$DOMAIN/g" nginx/default-secure.conf > nginx/default.conf
# Ensure /audio/ block is in live ssl.conf (from template)
grep -q 'location /audio/' nginx/ssl.conf
docker compose build web
docker compose up -d web
sleep 2
# Missing audio must 404, not return HTML
code=$(curl -skS -o /dev/null -w "%{http_code}" https://127.0.0.1/audio/amharic/hasab-selam/B1.mp3)
echo "missing_mp3_should_404:$code"
code2=$(curl -skS -o /dev/null -w "%{http_code}" https://127.0.0.1/audio/amharic/hasab-selam/B1.wav)
echo "wav_should_200:$code2"
echo DONE

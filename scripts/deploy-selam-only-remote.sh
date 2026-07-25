#!/usr/bin/env bash
set -euo pipefail
DOMAIN=bingochampgame.lat
DEPLOY=/opt/bingo-champ/deploy

mkdir -p /opt/bingo-champ/frontend/public/audio/amharic
cd /opt/bingo-champ/frontend/public/audio/amharic
tar -xzf /tmp/hasab-selam.tgz
echo "selam=$(ls hasab-selam | wc -l)"
test -f hasab-selam/B1.wav
test -f hasab-selam/O75.wav
test -f hasab-selam/bingo.wav
test -f hasab-selam/out.wav

cd "$DEPLOY"
sed "s/__DOMAIN__/$DOMAIN/g" nginx/ssl.conf.template > nginx/ssl.conf
sed "s/__DOMAIN__/$DOMAIN/g" nginx/default-secure.conf > nginx/default.conf
docker compose build web
docker compose up -d web
sleep 2

for f in B1 O75 bingo out; do
  curl -skS -o /dev/null -w "${f}:%{http_code}\n" "https://127.0.0.1/audio/amharic/hasab-selam/${f}.wav"
done
echo DONE

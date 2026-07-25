#!/usr/bin/env bash
set -euo pipefail

DOMAIN=bingochampgame.lat
DEPLOY=/opt/bingo-champ/deploy

mkdir -p /opt/bingo-champ/frontend/public/audio/amharic
cd /opt/bingo-champ/frontend/public/audio/amharic
tar -xzf /tmp/hasab-selam.tgz
echo "clips=$(ls hasab-selam | wc -l)"
test -f hasab-selam/B1.wav
test -f hasab-selam/I17.wav

cd "$DEPLOY"
sed "s/__DOMAIN__/$DOMAIN/g" nginx/ssl.conf.template > nginx/ssl.conf
sed "s/__DOMAIN__/$DOMAIN/g" nginx/default-secure.conf > nginx/default.conf
docker compose build backend web
docker compose up -d backend web
sleep 4

cat > /tmp/set-selam-voice.mjs <<'NODE'
import Database from "better-sqlite3";
const db = new Database("/app/data/settings.db");
const row = db.prepare("SELECT value_json FROM settings WHERE key = ?").get("voiceCallouts");
if (!row) {
  console.log("no_voice_settings");
  process.exit(0);
}
const v = JSON.parse(row.value_json);
v.activeVoiceId = "hasab-selam";
v.activeGender = "female";
v.voiceSource = "neural";
db.prepare(
  "UPDATE settings SET value_json = ?, updated_at = ?, updated_by = ? WHERE key = ?"
).run(JSON.stringify(v), Date.now(), "deploy-selam", "voiceCallouts");
console.log("settings_updated", v.activeVoiceId);
NODE

docker cp /tmp/set-selam-voice.mjs "$(docker compose -f "$DEPLOY/docker-compose.yml" ps -q backend)":/tmp/set-selam-voice.mjs
docker compose -f "$DEPLOY/docker-compose.yml" exec -T backend node /tmp/set-selam-voice.mjs

curl -skS -o /dev/null -w "health:%{http_code}\n" https://127.0.0.1/health
curl -skS -o /dev/null -w "B1:%{http_code}\n" https://127.0.0.1/audio/amharic/hasab-selam/B1.wav
curl -skS -o /dev/null -w "I17:%{http_code}\n" https://127.0.0.1/audio/amharic/hasab-selam/I17.wav
echo DONE

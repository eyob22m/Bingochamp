#!/usr/bin/env bash
set -euo pipefail
DOMAIN=bingochampgame.lat
DEPLOY=/opt/bingo-champ/deploy

mkdir -p /opt/bingo-champ/frontend/public/audio/amharic
cd /opt/bingo-champ/frontend/public/audio/amharic
tar -xzf /tmp/hasab-packs.tgz
echo "selam=$(ls hasab-selam 2>/dev/null | wc -l) yared=$(ls hasab-yared 2>/dev/null | wc -l)"
test -f hasab-selam/B1.wav
test -f hasab-selam/out.wav
test -f hasab-selam/bingo.wav
test -f hasab-selam/O75.wav

cd "$DEPLOY"
sed "s/__DOMAIN__/$DOMAIN/g" nginx/ssl.conf.template > nginx/ssl.conf
sed "s/__DOMAIN__/$DOMAIN/g" nginx/default-secure.conf > nginx/default.conf
docker compose build web backend
docker compose up -d web backend
sleep 3

cat > /tmp/set-voices.mjs <<'NODE'
import Database from "better-sqlite3";
const db = new Database("/app/data/settings.db");
const row = db.prepare("SELECT value_json FROM settings WHERE key = ?").get("voiceCallouts");
if (!row) process.exit(0);
const v = JSON.parse(row.value_json);
v.enabled = true;
v.voiceSource = "neural";
v.activeVoiceId = "hasab-selam";
v.activeGender = "female";
if (Array.isArray(v.voices)) {
  v.voices = v.voices.map((voice) => {
    if (String(voice.id || "").startsWith("hasab-")) {
      return { ...voice, rate: 0, pitch: 0, stylePreset: "custom" };
    }
    return voice;
  });
}
db.prepare(
  "UPDATE settings SET value_json = ?, updated_at = ?, updated_by = ? WHERE key = ?"
).run(JSON.stringify(v), Date.now(), "deploy-hasab-packs", "voiceCallouts");
console.log("active", v.activeVoiceId);
NODE

BACKEND=$(docker compose ps -q backend)
docker cp /tmp/set-voices.mjs "$BACKEND":/app/set-voices.mjs
docker compose exec -T -w /app backend node /app/set-voices.mjs

for f in B1 O75 bingo out; do
  curl -skS -o /dev/null -w "${f}:%{http_code}\n" "https://127.0.0.1/audio/amharic/hasab-selam/${f}.wav"
done
echo DONE

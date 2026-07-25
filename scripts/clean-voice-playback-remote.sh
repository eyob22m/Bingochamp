#!/usr/bin/env bash
set -euo pipefail
DOMAIN=bingochampgame.lat
DEPLOY=/opt/bingo-champ/deploy

cd "$DEPLOY"
sed "s/__DOMAIN__/$DOMAIN/g" nginx/ssl.conf.template > nginx/ssl.conf
sed "s/__DOMAIN__/$DOMAIN/g" nginx/default-secure.conf > nginx/default.conf
docker compose build backend web
docker compose up -d backend web
sleep 3

cat > /tmp/clean-voice.mjs <<'NODE'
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
    if (String(voice.id || "").startsWith("hasab-") || String(voice.audioFolder || "").startsWith("hasab-")) {
      return { ...voice, rate: 0, pitch: 0, stylePreset: "custom" };
    }
    return voice;
  });
}
db.prepare(
  "UPDATE settings SET value_json = ?, updated_at = ?, updated_by = ? WHERE key = ?"
).run(JSON.stringify(v), Date.now(), "clean-voice", "voiceCallouts");
const active = (v.voices || []).find((x) => x.id === v.activeVoiceId) || {};
console.log("voice", v.activeVoiceId, "rate", active.rate, "pitch", active.pitch);
NODE

BACKEND=$(docker compose ps -q backend)
docker cp /tmp/clean-voice.mjs "$BACKEND":/app/clean-voice.mjs
docker compose exec -T -w /app backend node /app/clean-voice.mjs

curl -skS https://127.0.0.1/api/platform/status -o /tmp/ps.json
python3 - <<'PY'
import json
with open("/tmp/ps.json") as f:
    v = json.load(f)["voiceCallouts"]
print(v.get("activeVoiceId"), v.get("rate"), v.get("pitch"), v.get("audioBasePath"))
PY
echo DONE

#!/usr/bin/env bash
set -euo pipefail
DOMAIN=bingochampgame.lat
DEPLOY=/opt/bingo-champ/deploy
ROOT=/opt/bingo-champ

mkdir -p "$ROOT/frontend/public/audio/amharic"
cd "$ROOT/frontend/public/audio/amharic"
tar -xzf /tmp/metaappz-achird.tgz
echo "metaappz-achird=$(ls metaappz-achird | wc -l)"
test -f metaappz-achird/B1-1.wav
test -f metaappz-achird/B1-5.wav
test -f metaappz-achird/O75-1.wav
test -f metaappz-achird/O75-5.wav
test -f metaappz-achird/bingo-1.wav
test -f metaappz-achird/out-5.wav
test -f metaappz-achird/B1.wav
test -f metaappz-achird/bingo.wav
test -f metaappz-achird/out.wav

cd "$DEPLOY"
WEB=$(docker compose ps -q web)
if [[ -n "$WEB" ]]; then
  docker exec "$WEB" mkdir -p /usr/share/nginx/html/audio/amharic
  docker cp "$ROOT/frontend/public/audio/amharic/metaappz-achird" \
    "$WEB":/usr/share/nginx/html/audio/amharic/metaappz-achird
fi

sed "s/__DOMAIN__/$DOMAIN/g" nginx/ssl.conf.template > nginx/ssl.conf
sed "s/__DOMAIN__/$DOMAIN/g" nginx/default-secure.conf > nginx/default.conf
docker compose build web backend
docker compose up -d web backend
sleep 3

sed "s/__DOMAIN__/$DOMAIN/g" nginx/ssl.conf.template > nginx/ssl.conf
sed "s/__DOMAIN__/$DOMAIN/g" nginx/default-secure.conf > nginx/default.conf
docker compose up -d web
sleep 2

cat > /tmp/activate-metaappz.mjs <<'NODE'
import Database from "better-sqlite3";
const db = new Database("/app/data/settings.db");
const row = db.prepare("SELECT value_json FROM settings WHERE key = ?").get("voiceCallouts");
if (!row) {
  console.log("no_voice_settings");
  process.exit(1);
}
const v = JSON.parse(row.value_json);
v.enabled = true;
v.voiceSource = "neural";
v.activeVoiceId = "metaappz-achird";
v.activeGender = "male";
if (!Array.isArray(v.voices)) v.voices = [];
let active = v.voices.find((x) => x.id === "metaappz-achird");
if (!active) {
  active = {
    id: "metaappz-achird",
    label: "Achird — Male (B1–O75 ×5)",
    voiceId: "gemini:Achird",
    gender: "male",
    audioFolder: "metaappz-achird",
    rate: 0,
    pitch: 0,
    volume: 100,
    stylePreset: "custom",
  };
  v.voices.push(active);
} else {
  active.rate = 0;
  active.pitch = 0;
  active.audioFolder = "metaappz-achird";
  active.gender = "male";
  active.voiceId = "gemini:Achird";
}
v.male = active;
db.prepare(
  "UPDATE settings SET value_json = ?, updated_at = ?, updated_by = ? WHERE key = ?"
).run(JSON.stringify(v), Date.now(), "deploy-metaappz-achird", "voiceCallouts");
console.log("activeVoiceId=", v.activeVoiceId, "enabled=", v.enabled);
NODE

BACKEND=$(docker compose ps -q backend)
docker cp /tmp/activate-metaappz.mjs "$BACKEND":/app/activate-metaappz.mjs
docker compose exec -T -w /app backend node /app/activate-metaappz.mjs

for f in B1 B1-1 O75-5 bingo out bingo-3; do
  curl -skS -o /dev/null -w "${f}:%{http_code}\n" "https://127.0.0.1/audio/amharic/metaappz-achird/${f}.wav"
done

curl -skS https://127.0.0.1/api/platform/status -o /tmp/ps.json
python3 - <<'PY'
import json
with open("/tmp/ps.json") as f:
    v = json.load(f)["voiceCallouts"]
print("active", v.get("activeVoiceId"), v.get("audioBasePath"), "enabled", v.get("enabled"))
PY
echo DONE

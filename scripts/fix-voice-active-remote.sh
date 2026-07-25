#!/usr/bin/env bash
set -euo pipefail
cd /opt/bingo-champ/deploy

cat > /tmp/fix-voice-active.mjs <<'NODE'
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
// Only hasab-selam audio is deployed; other hasab-* folders are empty.
v.activeVoiceId = "hasab-selam";
v.activeGender = "female";
db.prepare(
  "UPDATE settings SET value_json = ?, updated_at = ?, updated_by = ? WHERE key = ?"
).run(JSON.stringify(v), Date.now(), "fix-voice-active", "voiceCallouts");
console.log("activeVoiceId=", v.activeVoiceId, "enabled=", v.enabled);
NODE

BACKEND=$(docker compose ps -q backend)
docker cp /tmp/fix-voice-active.mjs "$BACKEND":/app/fix-voice-active.mjs
docker compose exec -T -w /app backend node /app/fix-voice-active.mjs

curl -skS https://127.0.0.1/api/platform/status -o /tmp/ps.json
python3 - <<'PY'
import json
with open("/tmp/ps.json") as f:
    v = json.load(f)["voiceCallouts"]
print(v["activeVoiceId"], v["audioBasePath"], v["enabled"])
PY
curl -skS -o /dev/null -w "B1:%{http_code}\n" https://127.0.0.1/audio/amharic/hasab-selam/B1.wav

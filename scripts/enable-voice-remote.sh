#!/usr/bin/env bash
set -euo pipefail
cd /opt/bingo-champ/deploy

cat > /tmp/enable-voice.mjs <<'NODE'
import Database from "better-sqlite3";
const db = new Database("/app/data/settings.db");
const row = db.prepare("SELECT value_json FROM settings WHERE key = ?").get("voiceCallouts");
if (!row) {
  console.log("no_voice_settings");
  process.exit(1);
}
const v = JSON.parse(row.value_json);
v.enabled = true;
v.activeVoiceId = "hasab-selam";
v.activeGender = "female";
v.voiceSource = "neural";
db.prepare(
  "UPDATE settings SET value_json = ?, updated_at = ?, updated_by = ? WHERE key = ?"
).run(JSON.stringify(v), Date.now(), "enable-voice", "voiceCallouts");
console.log("enabled", v.enabled, "voice", v.activeVoiceId);
NODE

BACKEND=$(docker compose ps -q backend)
docker cp /tmp/enable-voice.mjs "$BACKEND":/app/enable-voice.mjs
docker compose exec -T -w /app backend node /app/enable-voice.mjs

curl -skS https://127.0.0.1/api/platform/status -o /tmp/platform-status.json
python3 - <<'PY'
import json
with open("/tmp/platform-status.json") as f:
    v = json.load(f).get("voiceCallouts", {})
print("enabled=", v.get("enabled"), "path=", v.get("audioBasePath"), "id=", v.get("activeVoiceId"))
PY

#!/usr/bin/env bash
set -euo pipefail
cd /opt/bingo-champ/deploy
BACKEND=$(docker compose ps -q backend)
docker cp /tmp/set-selam-voice.mjs "$BACKEND":/app/set-selam-voice.mjs
docker compose exec -T -w /app backend node /app/set-selam-voice.mjs
curl -skS https://127.0.0.1/api/platform/status > /tmp/platform-status.json
python3 - <<'PY'
import json
with open("/tmp/platform-status.json") as f:
    d = json.load(f)
v = d.get("voiceCallouts", {})
print(v.get("activeVoiceId"), v.get("audioBasePath"), v.get("voiceLabel"))
PY
curl -skS -o /dev/null -w "B1:%{http_code}\n" https://127.0.0.1/audio/amharic/hasab-selam/B1.wav
curl -skS -o /dev/null -w "I17:%{http_code}\n" https://127.0.0.1/audio/amharic/hasab-selam/I17.wav
echo DONE

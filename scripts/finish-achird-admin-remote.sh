#!/usr/bin/env bash
set -euo pipefail
cd /opt/bingo-champ/deploy
WEB=$(docker compose ps -q web)
docker cp /opt/bingo-champ/frontend/public/audio/amharic/metaappz-achird \
  "$WEB":/usr/share/nginx/html/audio/amharic/metaappz-achird
BACKEND=$(docker compose ps -q backend)
docker cp /tmp/activate-achird.mjs "$BACKEND":/app/activate-achird.mjs
docker compose exec -T -w /app backend node /app/activate-achird.mjs
curl -skS -o /dev/null -w "B1:%{http_code}\n" https://127.0.0.1/audio/amharic/metaappz-achird/B1.wav
curl -skS https://127.0.0.1/api/platform/status -o /tmp/ps.json
python3 - <<'PY'
import json
with open("/tmp/ps.json") as f:
    v = json.load(f)["voiceCallouts"]
print("active", v.get("activeVoiceId"), v.get("audioBasePath"))
ids = [x.get("id") for x in (v.get("voices") or [])]
print("has_achird", "metaappz-achird" in ids)
PY
echo DONE

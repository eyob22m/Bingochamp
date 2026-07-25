#!/usr/bin/env bash
set -euo pipefail

echo "=== platform voiceCallouts ==="
curl -skS https://127.0.0.1/api/platform/status -o /tmp/platform-status.json
python3 - <<'PY'
import json
with open("/tmp/platform-status.json") as f:
    d = json.load(f)
v = d.get("voiceCallouts", {})
keys = [
  "enabled", "voiceSource", "voiceSourceMode", "activeVoiceId",
  "audioBasePath", "callStyle", "rate", "pitch", "volume",
]
print(json.dumps({k: v.get(k) for k in keys}, indent=2))
PY

echo "=== web container audio ==="
docker compose -f /opt/bingo-champ/deploy/docker-compose.yml exec -T web sh -c '
  echo "hasab-selam count: $(ls /usr/share/nginx/html/audio/amharic/hasab-selam 2>/dev/null | wc -l)"
  echo "male count: $(ls /usr/share/nginx/html/audio/amharic/male 2>/dev/null | wc -l)"
  ls -la /usr/share/nginx/html/audio/amharic/hasab-selam/B1.wav /usr/share/nginx/html/audio/amharic/male/B1.mp3 2>&1
'

echo "=== http ==="
for url in \
  /audio/amharic/hasab-selam/B1.wav \
  /audio/amharic/hasab-selam/B1.mp3 \
  /audio/amharic/male/B1.mp3 \
  /audio/amharic/hasab-selam/I17.wav
do
  curl -skS -o /dev/null -w "%{http_code} %{content_type} %{size_download} ${url}\n" "https://127.0.0.1${url}"
done

echo "=== nginx audio block ==="
grep -A3 "location /audio/" /opt/bingo-champ/deploy/nginx/ssl.conf || echo "no /audio/ block"

echo "=== web logs ==="
docker compose -f /opt/bingo-champ/deploy/docker-compose.yml logs --tail=20 web

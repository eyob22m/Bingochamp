#!/usr/bin/env bash
set -euo pipefail

DOMAIN="${PUBLIC_DOMAIN:-bingochampgame.lat}"
DEPLOY=/opt/bingo-champ/deploy

# Refresh HTTPS configs from templates (includes /audio/human/ proxy)
sed "s/__DOMAIN__/$DOMAIN/g" "$DEPLOY/nginx/ssl.conf.template" > "$DEPLOY/nginx/ssl.conf"
sed "s/__DOMAIN__/$DOMAIN/g" "$DEPLOY/nginx/default-secure.conf" > "$DEPLOY/nginx/default.conf"

# Ensure HTTP default also has human audio proxy if used
if ! grep -q 'location /audio/human/' "$DEPLOY/nginx/default.conf"; then
  # default-secure only redirects; ssl.conf has the real routes
  true
fi

# Inject /audio/human/ into live ssl.conf if template was applied
if ! grep -q 'location /audio/human/' "$DEPLOY/nginx/ssl.conf"; then
  echo "ERROR: ssl.conf missing /audio/human/ — check template"
  exit 1
fi

cd "$DEPLOY"
docker compose build backend web
docker compose up -d backend web
sleep 3

curl -skS -o /dev/null -w "https_health:%{http_code}\n" https://127.0.0.1/health
curl -skS -o /dev/null -w "human_status:%{http_code}\n" https://127.0.0.1/api/admin/voice/human/male/status || true
echo "DONE"

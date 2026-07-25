#!/usr/bin/env bash
# Run on a fresh Ubuntu 24.04 VPS as root (or with sudo).
set -euo pipefail

echo "==> Installing Docker..."
apt-get update -qq
apt-get install -y ca-certificates curl git
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "${VERSION_CODENAME}") stable" \
  > /etc/apt/sources.list.d/docker.list
apt-get update -qq
apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin

APP_DIR="${APP_DIR:-/opt/bingo-champ}"
echo "==> App directory: $APP_DIR"

if [ ! -f "$APP_DIR/deploy/docker-compose.yml" ]; then
  echo "Missing $APP_DIR/deploy/docker-compose.yml — upload the project first."
  exit 1
fi

cd "$APP_DIR/deploy"
if [ ! -f .env ]; then
  cp env.example .env
  echo "Created deploy/.env — edit it before starting (nano .env)"
  exit 1
fi

docker compose up -d --build
echo ""
echo "Deployed. Open http://$(curl -s ifconfig.me 2>/dev/null || hostname -I | awk '{print $1}')/"
echo "Admin:   http://SERVER_IP/admin/"

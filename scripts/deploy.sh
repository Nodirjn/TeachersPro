#!/usr/bin/env bash
# Copy the project to the server and (re)start it. Run from the project folder:
#   scripts/deploy.sh <server-ip>
# Requires a filled-in .env next to docker-compose.yml (see .env.example).
set -euo pipefail

HOST="${1:?usage: scripts/deploy.sh <server-ip>}"
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "❌ .env is missing (copy .env.example and fill it in)"; exit 1; }

echo "==> Uploading project to $HOST"
rsync -az --delete --chmod=Dgo+rx,Fgo+r \
  --exclude .git --exclude node_modules --exclude .venv --exclude webapp/dist \
  --exclude 'backend/.env' --exclude '*.db' --exclude backups --exclude '__pycache__' \
  ./ "root@$HOST:/opt/ustozpro/"

echo "==> Building and starting containers (first run takes a few minutes)"
ssh "root@$HOST" 'cd /opt/ustozpro \
  && chmod -R a+rX content \
  && export APP_RELEASE=$(date +%Y%m%d%H%M) \
  && docker compose up -d --build \
  && echo "==> Waiting for the backend (database migrations run on start)" \
  && for i in $(seq 1 60); do docker compose exec -T backend python -c "import urllib.request; urllib.request.urlopen(\"http://127.0.0.1:8000/health\")" >/dev/null 2>&1 && break; sleep 2; done \
  && docker compose exec -T backend python -m app.cli content load /content/courses \
  && docker compose exec -T backend python -m app.cli content vocab /content/vocab \
  && docker compose ps'

echo "✅ Deployed"

#!/usr/bin/env bash
# Nightly database backup. Add to the server's crontab:
#   0 3 * * * /opt/ustozpro/scripts/backup.sh >> /var/log/ustozpro-backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; source .env; set +a

mkdir -p backups
file="backups/ustozpro-$(date +%Y%m%d-%H%M).sql.gz"
docker compose exec -T db pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB" | gzip > "$file"
find backups -name '*.sql.gz' -mtime +14 -delete
echo "backup written: $file"

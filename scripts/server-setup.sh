#!/usr/bin/env bash
# One-time preparation of a fresh Ubuntu server. Run from your computer:
#   ssh root@<server-ip> 'bash -s' < scripts/server-setup.sh
set -euo pipefail

echo "==> Swap (lets a 1 GB server build the images)"
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "==> Docker"
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sh
fi

echo "==> Firewall: SSH, HTTP, HTTPS only"
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443 >/dev/null
ufw --force enable >/dev/null

mkdir -p /opt/ustozpro
echo "✅ Server is ready"

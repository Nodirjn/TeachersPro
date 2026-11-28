# Deployment (DigitalOcean)

The whole stack runs on one Droplet with Docker Compose:

- `caddy`: HTTPS (Let's Encrypt), the Mini App's static files, and the reverse proxy to the API
- `backend`: FastAPI and the aiogram bot (webhook mode); runs migrations on start
- `db`: PostgreSQL 16 with a persistent volume

## 1. Prepare external services

| Service | What you need |
| --- | --- |
| BotFather | Bot token. Later: `/newapp` or *Bot Settings → Menu Button* with your domain |
| Domain | An `A` record pointing to the Droplet IP, for example `ustozpro.uz` |
| Mux | Signing key (ID + base64 private key) |
| DO Spaces | Bucket, access key and secret |
| @userinfobot | Your Telegram ID, used for `ADMIN_TELEGRAM_IDS` |

## 2. Create the Droplet

Use Ubuntu 24.04 with 2 GB RAM. Then on the server:

```bash
curl -fsSL https://get.docker.com | sh
sudo mkdir -p /opt/ustozpro && sudo chown $USER /opt/ustozpro
git clone https://github.com/Nodirjn/TeachersPro.git /opt/ustozpro
cd /opt/ustozpro
cp .env.example .env && nano .env      # fill every value
docker compose up -d --build
docker compose exec backend python -m app.cli content load /content/courses
```

Open `https://<DOMAIN>/health`; it should return `{"status":"ok"}`. Send `/start` to the bot.

## 3. Firewall

```bash
sudo ufw allow OpenSSH && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw enable
```

PostgreSQL is not exposed to the internet; it is reachable only inside the Compose network.

## 4. Backups

```bash
crontab -e
0 3 * * * /opt/ustozpro/scripts/backup.sh >> /var/log/ustozpro-backup.log 2>&1
```

Copy the `backups/` folder off the server regularly, for example to Spaces with `s3cmd sync`, or enable Droplet backups.

## 5. Continuous deployment

`.github/workflows/deploy.yml` deploys after CI succeeds on `main`. Add these repository secrets:

| Secret | Value |
| --- | --- |
| `DEPLOY_HOST` | Droplet IP |
| `DEPLOY_USER` | SSH user that owns `/opt/ustozpro` and can run Docker |
| `DEPLOY_SSH_KEY` | Private key whose public key is in that user's `~/.ssh/authorized_keys` |

Create a dedicated deploy key (`ssh-keygen -t ed25519 -f deploy_key`) instead of using your personal key.

## Useful commands

```bash
docker compose logs -f backend                      # logs
docker compose exec backend alembic upgrade head    # migrations (also run on start)
docker compose exec db psql -U ustozpro             # database shell
docker compose exec backend python -m app.cli access grant <tg_id> <slug> --days 90
```

## Estimated monthly cost

| Item | Approx. |
| --- | --- |
| Droplet, 2 GB | $12 |
| Spaces | $5 |
| Mux | $0–2 at pilot scale |
| Domain | ~$1 (yearly fee) |

Check current prices with each provider.

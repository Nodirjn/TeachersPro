# Teachers (schools)

One server runs several English teachers. Each teacher has:

- **their own Telegram bot** (made with @BotFather by the teacher);
- **their own students** — a student belongs to one teacher only;
- **their own content** — courses, word lists, assignments.

The app looks the same for everyone; only the content differs.

## The default teacher: Laylo

Laylo's school is the default one. It keeps using `BOT_TOKEN` and `ADMIN_TELEGRAM_IDS`
from `.env`, the original webhook URL `/bot/webhook` and the plain Mini App link, so
nothing changes for her students. All data that existed before belongs to her.

The games that ship as files (Critical Thinking Gym, Detective, Debate Club, Battle
grammar) belong to Laylo's school. Other schools see these sections only when they
have their own content (editors come in a later phase); empty sections say
"nothing here yet".

## Adding a teacher

1. The teacher creates a bot with @BotFather and sends you the token **privately**
   (never in a group chat).
2. On the server:

   ```bash
   ssh root@<server-ip>
   cd /opt/ustozpro
   docker compose exec backend python -m app.cli teacher add aziza "Aziza Karimova" --admin 123456789
   # BotFather token: (paste it; it is not shown and not saved in shell history)
   docker compose restart backend
   ```

   - `aziza` is a short id (lowercase letters, digits, `-`) used in the Mini App link
     `https://<domain>/?t=aziza`.
   - `--admin` is the teacher's Telegram ID (repeat it for assistants).

3. After the restart the server sets the new bot's webhook
   (`/bot/webhook/<id>`, with its own secret), its commands and its "Ustozpro" menu
   button. Students press /start in **that** bot.

Other commands:

```bash
docker compose exec backend python -m app.cli teacher list
docker compose exec backend python -m app.cli teacher off aziza      # then restart
docker compose exec backend python -m app.cli content load /content/courses/x.yaml --teacher aziza
docker compose exec backend python -m app.cli content vocab /content/vocab/x.csv --teacher aziza
```

## Security

- Bot tokens are stored encrypted (Fernet) with `TOKEN_ENCRYPTION_KEY`. Set this key
  once and keep it; if it changes, the stored tokens can't be read.
- Each bot has its own webhook secret.
- Mini App logins are checked with the token of the school's own bot.
- Teachers (and their admins) see and decide only for their own students, in the bot
  and in the app.

## Web admin panel

`https://<domain>/admin` — teachers sign in with Telegram (no password).

- **Teachers and assistants** see only their own school: an overview, every student
  with progress (lessons, Beginner 1000, word games, speaking, Gym, Detective/Debate,
  Battle), a full report per student, access and course requests, course access, and
  Gym answers to review.
- **Owners** (`OWNER_TELEGRAM_IDS` only) see every
  school and can add, edit and switch off teachers. A new teacher's bot starts at once.

One-time setup: the sign-in button is the Telegram Login Widget of the default
teacher's bot. In @BotFather send `/setdomain`, choose that bot and enter the domain
(the `DOMAIN` value from `.env`, e.g. `161-35-26-171.sslip.io`).

## Reading (PDF)

Admin panel → **Reading**: upload a PDF (up to 40 MB; the page count is read
automatically), then give pages of it to a class or to one student with a minimum
reading time and an optional deadline. Students find it in the Mini App under
**Mashq → O'qish** ("My Reading") and read it inside the app.

How progress is counted (all on the server):
- the reader sends a heartbeat about every 15 seconds while the student is active;
  each heartbeat adds at most 20 seconds, measured with the server's clock;
- nothing is counted while paused, in the background, offline, or after 3 minutes
  without a touch or scroll; a silence longer than 60 seconds adds nothing;
- a page is "viewed" after 5 validated seconds on screen;
- "completed" = every assigned page viewed **and** the minimum time reached;
- opening the book on a second device closes the first sitting.

This records page visibility and active reading time — indicators of reading
activity, not proof that the text was read or understood.

PDFs are stored on the server (Docker volume `reading_files`) and are only sent to
the students they are assigned to. CSV export: Reading → CSV.

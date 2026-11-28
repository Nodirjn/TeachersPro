# Architecture

<p align="center">
  <img src="architecture.svg" alt="System architecture" width="100%" />
</p>

## Components

| Component | Technology | Responsibility |
| --- | --- | --- |
| Mini App | React 19, TypeScript, Vite, Tailwind CSS v4, TanStack Query, i18next | Student UI inside Telegram |
| API | FastAPI, Pydantic v2 | Authentication, courses, lessons, progress |
| Bot | aiogram 3 | `/start`, enrollment review, notifications, admin commands |
| Database | PostgreSQL 16, SQLAlchemy 2 (async), Alembic | Users, content, enrollments, progress |
| Video | Mux (private, signed playback) / YouTube (public) | Streaming |
| Files | DigitalOcean Spaces (S3 API) | Worksheets |
| Edge | Caddy | HTTPS, static files, reverse proxy |

The API and the bot run in the **same process**. In production the bot receives updates through a webhook served by FastAPI (`POST /bot/webhook`, protected by a secret header). Locally it uses long polling.

## Authentication

1. Telegram passes signed `initData` to the Mini App.
2. The Mini App sends it to `POST /api/v1/auth/telegram`.
3. The API checks the HMAC-SHA256 signature with the bot token and rejects data older than 24 hours ([`core/security.py`](../backend/app/core/security.py)).
4. The user is created or updated, and the API returns a short-lived JWT used as a Bearer token.

**Admins are defined only by `ADMIN_TELEGRAM_IDS`.** Nobody can become an admin by editing the database or a request.

## Access control

All rules live in [`services/access.py`](../backend/app/services/access.py) and are enforced on every request. The UI only displays the result.

| Course access state | Meaning | Can open lessons |
| --- | --- | --- |
| `admin` | User is in `ADMIN_TELEGRAM_IDS` | All, never locked |
| `public` | Course is public | Yes |
| `enrolled` | Active enrollment, not expired | Yes |
| `pending` | Request waiting for review | Free-preview lessons only |
| `expired` | Enrollment expired, suspended or revoked | Free-preview lessons only |
| `none` | No request yet | Free-preview lessons only |

Inside an accessible course with `sequential: true`, a lesson is locked until the previous published lesson is completed.

Expiry is checked at request time (`expires_at > now`), so access closes on time without a background job. Revoking an enrollment takes effect on the next API call, and Mux tokens expire after `VIDEO_TOKEN_TTL_SECONDS`.

## Lesson completion

- **Video lessons:** the player reports positions every 10 seconds. Only continuous playback counts as watched time; seeking does not. The server marks the lesson complete when watched time reaches `LESSON_COMPLETE_RATIO` (90 %) of its duration.
- **Lessons without a video** are completed with an explicit button.

## Data model

<p align="center">
  <img src="data-model.svg" alt="Data model: course content, access, progress and users tables with their relationships" width="100%" />
</p>

- `activities.payload` is JSON whose shape depends on `kind` (see [content-format.md](content-format.md)).
- Answers and explanations are stripped from the payload before it is sent to the client.
- `activity_progress.score` keeps the best attempt (0..1). The "Skill Progress" screen averages these scores per skill.

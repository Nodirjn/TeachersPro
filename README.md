<div align="center">

# Teachers Pro

**A white-label language-learning platform for teachers, learning centres and universities, delivered as a Telegram Mini App.**

Each teacher gets their own branded app: courses, vocabulary games, grammar practice, extensive reading, daily AI speaking tasks, marathons and leaderboards, all in the language they teach. Teachers upload spreadsheets and PDFs, and the platform builds the student experience from them.

![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![aiogram](https://img.shields.io/badge/aiogram-3-26A5E4?logo=telegram&logoColor=white)
![SQLAlchemy](https://img.shields.io/badge/SQLAlchemy-2-D71F00)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-4-06B6D4?logo=tailwindcss&logoColor=white)
![Tests](https://img.shields.io/badge/tests-197%20passing-2EA44F)

<img src="docs/screenshots/home.png" width="180" />
<img src="docs/screenshots/practice.png" width="180" />
<img src="docs/screenshots/units.png" width="180" />
<img src="docs/screenshots/unit-games.png" width="180" />
<img src="docs/screenshots/reading.png" width="180" />

</div>

---

## The problem

Language teachers in Uzbekistan and Central Asia run their classes through Telegram groups. Homework, word lists, reading and speaking practice are scattered across chats, PDFs and third-party apps that only teach English and cannot carry the teacher's own name or materials.

Teachers Pro started as **Laylo Ustozpro**, an English-learning app I built for my own students (Enterprise-series courses, 2,000+ vocabulary words, AI speaking feedback). It has since been rebuilt as a **multi-tenant SaaS**: any teacher, of any language, can open a school on the platform in minutes and give students the same experience with their own content.

## Who it is for

| | Audience | What they get |
| --- | --- | --- |
| 🧑‍🏫 | **Private tutors** | A branded app in their students' Telegram, a section builder fed by Excel, games, marathons, AI speaking checks |
| 🏫 | **Learning centres** | Several teachers and assistants, classes and access requests, courses, announcements, centre-wide leaderboards, a 5-language interface |
| 🎓 | **Universities and academia** | Course-only materials, server-graded grammar sets, a reading library, a gradebook, H5P/Quizlet/Wordwall embeds; LTI/SSO is planned |

## Features

### For students (Telegram Mini App)
- **Telegram-native sign-in.** The Mini App's `initData` is verified on the server with each school's bot token: no passwords, no impersonation.
- **Extra Practice by skill**: Vocabulary, Grammar, Reading, Listening, Speaking and Writing, laid out like the original Laylo app.
- **Vocabulary games built from a CSV.** Every unit gets *Flashcards + Quiz*, *Fill the Gap*, *Match Pairs* and *Spelling Sprint* (60 s), with a direction switch in the school's languages (`TR → UZ`, `UZ → TR`, `KO → UZ`…). Spaced repetition with Leitner boxes brings mistakes back sooner.
- **Grammar practice sets** grouped by unit and topic, with a mixed test per unit. All answers are graded on the server, so correct answers never reach the client.
- **Extensive reading**: a PDF library with reading streaks, daily goals, a calendar, tap-to-translate in the book's language, a personal word bank, notes, a reading journal, badges and page-by-page audio.
- **Daily Speaking Task**: a topic per day and level (A2–C1). Students answer with a voice message and get a score, corrections and an improved answer from AI (Gemini, with Groq Whisper + LLM as a fallback).
- **Marathons** of four kinds: daily tasks, days in a row, points races and "finish a section".
- **Battle**: live 1-vs-1 duels over WebSocket on any word section, with a robot opponent when no classmate is online.
- **Leaderboards**, courses with sequential unlocking, protected video delivery and certificates.

### For teachers (web admin panel)
- **"Sections" dashboard** that mirrors the student home screen. A teacher opens a tile and fills it.
- **Vocabulary types** (like *Beginner 1000* or *Enterprise 3*): name one, upload a CSV (`unit, word, translation, definition, example`), and units and games are generated.
- **Spreadsheet import with zero typing.** Column names are recognised in Uzbek, English, Russian, Korean and Turkish. If headers can't be recognised, an LLM only maps the columns, and every row is still read by code.
- **Grammar import**: one question per row (options as `A/B/C` columns or `a | b | c`, answers as a letter or text). Questions are sorted into unit → topic sets, with a preview before saving.
- **Section builder**: day-by-day word paths, unit games, forms tables (irregular verbs, Turkish tenses, Korean conjugations), embedded outside activities.
- **Reading**: upload PDFs (cover generated automatically), assign pages to a class or student with a minimum time, track active reading.
- **Daily Task topics** per day and level; AI fills any day the teacher leaves empty.
- Students, classes, access requests, gradebook, announcements, audit history; the panel itself in 5 languages.

### For the platform owner (SaaS)
- **Multi-tenancy.** Every row is scoped by school (`teacher_id`). Each school has its own bot, branding, languages and enabled sections, and schools cannot read each other's data (tested).
- **Self-serve onboarding.** A public `/start` page explains what each audience gets. Signing up (Telegram Login Widget) creates the school on a 14-day trial, and a setup wizard ends with connecting the teacher's own BotFather token.
- **Billing**: setup fee, monthly platform plan and a separately switchable AI add-on. Discounts for 6 and 12 months, a 5-day grace period, then the student app pauses automatically. Card payments run through a pluggable processor (mock in development); bank transfers are reported by the teacher and confirmed by the owner; reminders go out through the bot.
- **Owner console**: revenue, transfers to confirm, every school's state, and a *test clock* to simulate time passing.

<p align="center">
  <img src="docs/screenshots/admin-sections.png" width="49%" />
  <img src="docs/screenshots/admin-vocabulary.png" width="49%" />
  <img src="docs/screenshots/admin-grammar.png" width="49%" />
  <img src="docs/screenshots/admin-billing.png" width="49%" />
</p>

<p align="center">
  <img src="docs/screenshots/start.png" width="80%" />
</p>

## Architecture

```mermaid
flowchart LR
  subgraph Telegram
    S[Student] -->|Mini App| MA[React Mini App]
    S -->|voice, commands| BOTS[Each school's bot]
    T[Teacher] -->|Login Widget| AP[Admin panel]
  end
  MA -->|REST + WebSocket| API
  AP -->|REST| API
  BOTS -->|webhook / polling| API
  subgraph Backend["One Python process"]
    API[FastAPI] --- BOT[aiogram dispatcher<br/>bot registry per school]
    API --- SVC[Services: access, collections,<br/>sheet import, reading, billing, battle]
  end
  SVC --> DB[(PostgreSQL)]
  SVC --> AI[Gemini / Groq<br/>speaking, lookups, header mapping]
  SVC --> TTS[edge-tts<br/>voice per target language]
  SVC --> FILES[PDFs, covers, audio cache]
```

- **One process** serves the REST API, the WebSocket Battle lobby and every school's Telegram bot (a registry of bots keyed by school), sharing models and services.
- **Tenant isolation** sits in the service layer: every query filters by the school, and route dependencies return 404 for sections a school switched off, so old links can't reach them either.
- **Languages are data.** A school picks the language it teaches (voice, tap-to-translate, AI prompts) and the interface languages its students may use (uz, en, ru, ko, tr). Missing translations fall back to English.
- **Content engines vs. content.** An engine (word path, unit games, forms table, embed) is written once. A *collection* is one teacher's content for an engine, so one codebase serves Korean, Turkish and English schools.

## Tech stack

| Layer | Tools |
| --- | --- |
| Backend | Python 3.12, FastAPI, aiogram 3, SQLAlchemy 2 (async), Alembic, Pydantic 2, httpx, openpyxl, pypdf |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, TanStack Query, React Router, i18next, Telegram WebApp SDK |
| Data | PostgreSQL 16 (production), SQLite (tests and local demo) |
| AI and audio | Google Gemini, Groq (Whisper + LLM), Microsoft Edge neural voices (edge-tts) |
| Quality | pytest (173 tests), node:test (24), ruff, mypy, oxlint, Prettier, GitHub Actions |
| Ops | Docker Compose, Caddy (automatic HTTPS), DigitalOcean |

## Try it locally in one command

Requirements: Python 3.12 with [uv](https://docs.astral.sh/uv/) and Node.js 22. No Docker and no Telegram bot are needed for the demo.

```bash
make setup     # install dependencies (once)
make demo      # fresh SQLite demo with 4 schools; API on :8000, app on :5173
```

Open **http://localhost:5173/demo** and pick who to be:

| Persona | What to look at |
| --- | --- |
| Platform owner | Billing console, test clock, sign-ups |
| Hangeul Academy teacher (Korean, paid) | Sections dashboard, vocabulary types, forms tables |
| Türkçe Merkezi teacher (Turkish, trial) | Vocabulary CSV upload, grammar import, reading |
| Students of each school | The Mini App in Korean, Turkish or English |
| Deutsch Plus student | A suspended school's "closed" screen |

The public onboarding page is at **http://localhost:5173/start**. A step-by-step guide in Uzbek is in [DEMO_QOLLANMA.md](DEMO_QOLLANMA.md).

## Development

```bash
make db                                 # PostgreSQL in Docker
cp backend/.env.example backend/.env    # BOT_TOKEN, ADMIN_TELEGRAM_IDS, AI keys
make migrate content                    # tables + sample courses
make api                                # API + bot (polling)
make web                                # Mini App on :5173
make test                               # backend + frontend tests
make lint                               # ruff, mypy, oxlint, tsc
```

| Path | What lives there |
| --- | --- |
| `backend/app/api/routes/` | REST endpoints: Mini App, admin panel, public signup |
| `backend/app/services/` | Business logic: access, collections, sheet import, reading, billing, battle, sections |
| `backend/app/bot/` | aiogram handlers, per-school bot registry, notifications |
| `backend/app/models/` | SQLAlchemy models (schools, courses, collections, billing…) |
| `backend/alembic/` | Migrations |
| `backend/tests/` | Pytest suite, including tenant-isolation and billing-clock tests |
| `webapp/src/` | Mini App (`pages/`, `collections/`, `reading/`), admin panel (`admin/`), `/start` page |
| `content/` | Courses, grammar books, word lists and demo books as files |
| `docs/` | Architecture, SaaS design, data model, deployment, roadmap |

## Design decisions worth reading

- [docs/saas.md](docs/saas.md): tenancy, billing states, trial and grace logic, why payments sit behind one `charge_card` function.
- [docs/architecture.md](docs/architecture.md): access control and the data model.
- `backend/app/services/sheet_import.py`: multilingual column recognition, with AI used only for header mapping.
- `backend/app/services/collections.py`: one engine, any language; server-side grading and Leitner progress.

## Roadmap

- Listening and Writing skills in Extra Practice
- AI speaking feedback and auto-generated topics in every target language (today they are English-only)
- LTI 1.3 and SSO for universities (Moodle, Google Workspace)
- Real payment providers (Payme, Click) behind the existing processor interface

## Author

**Nodir** — English teacher, teacher trainer and student at Central Asian University (Tashkent). I designed and built Teachers Pro end to end, from the product and pedagogy to the backend, frontend and infrastructure, and use it with my own students.

## License

Copyright © 2026 Nodir. All rights reserved. The source is published for review; please contact me before reusing it.

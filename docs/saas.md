# Multi-school SaaS

One deployment serves many teachers ("schools", the tenants). Each school has its own
bot, students, content, languages, home-screen sections and subscription. Every row
that belongs to a school carries `teacher_id`; every query is scoped by it.

## Languages

| Setting | Where | Effect |
| --- | --- | --- |
| `target_language` | Admin → Languages & sections | What the school teaches: TTS voice (`services/languages.py: VOICES`), script, RTL flag sent to the app |
| `ui_languages` | same | Interface languages students may pick (`webapp/src/i18n/*.json`) |
| `default_language` | same | First language of a new student |

Interface translations: `uz`, `en` (complete), `ru`, `ko`, `tr` (core screens and every
new screen; the remaining English-only sections fall back to English). The admin panel
has its own namespace (`webapp/src/admin/locales`). To add a language: add the JSON
files, register the code in `services/languages.py: UI_LANGUAGES` and `i18n/index.ts`.

## Sections

`Teacher.modules` holds switched-off sections (`services/modules.py`). The home screen
hides them and their API routes answer 404 (`main.py: SECTION_OF`, `modules.require`).
`courses` and `progress` are always on.

Teacher-built sections (admin panel → Extra Practice / Marathons / Resources /
Leaderboard), all in `services/sections.py` and `api/routes/school_sections.py`:

- **Extra Practice sets**: questions in the grammar JSON format (mcq, gap_fill,
  error_correction, transformation, word_order). Answers never leave the server.
  A grammar book JSON can be imported as one set per topic.
- **Marathons**: N days; day 1 opens on joining, one more each calendar day. Tasks are
  text, links or practice sets. Completing a day gives points once.
- **Resources**: links, videos, audio, PDFs and notes.
- **Leaderboard**: points from practice and marathons (`points_events`, idempotent per
  user/source/ref) plus lessons (10) and activities (2); week / month / all time.
- **Templates**: course skeletons and marathon templates, tips in the editors.

## Billing

`services/billing.py`. Products: `setup` (one-time, includes the first platform month),
`platform` (monthly) and `ai` (monthly add-on). Each product's state is computed from
`subscriptions.paid_until` and the clock, never stored:

```
active → (paid_until) → grace (BILLING_GRACE_DAYS) → suspended
```

- A new school gets a free trial (`TRIAL_DAYS`).
- `platform` not usable → students get **402 `school_suspended`** on every API call and
  the app shows a "paused" screen; teachers still sign in. Nothing is deleted.
- `ai` not usable (or platform not usable) → only AI stops: speaking answers are kept
  for the teacher's review instead of AI feedback.
- The platform's own school (`billing_exempt`) is never billed.
- Reminders to the school's admins: `BILLING_REMIND_DAYS` before the end and daily while
  overdue (`services/reminders.py`).

Payments: `PAYMENTS_MODE=mock` simulates a card processor (test cards
`8600 0000 0000 0001` ok, `…0002` insufficient funds, `…0003` expired). A bank/card
transfer can be reported with a note and confirmed or rejected by an owner in the
billing console. To connect a real processor (Payme, Click), replace
`billing.charge_card` and call `billing.mark_paid` from the processor's callback;
`mark_paid` is idempotent. Mock payments and the test clock are refused in production.

Prices: `PRICE_SETUP_USD`, `PRICE_PLATFORM_USD`, `PRICE_AI_USD`; 6 months −10 %,
12 months −20 %.

## Local demo

```bash
make setup      # once
make demo       # SQLite, no Docker, no bots → open http://localhost:5173/demo
```

Four schools: Laylo (English, never billed), Hangeul Academy (Korean, paid, AI transfer
waiting for confirmation), Türkçe Merkezi (Turkish, trial ends in 2 days), Deutsch Plus
(German, suspended). Pick the owner, a teacher or a student on `/demo`.

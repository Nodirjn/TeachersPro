# Course content format

Courses are YAML files in `content/courses/`. Load them with:

```bash
make content
# production
docker compose exec backend python -m app.cli content load /content/courses
```

> **Edited in the admin panel?** Once a course is changed in the panel (Kontent), the loader skips it on every later deploy, so the teacher's edits are never overwritten. The same goes for a word list imported in the panel. To manage such a course from YAML again, set `edited_in_panel = false` for it in the database.

Loading is **idempotent**. Rows are matched by course `slug`, unit `number`, lesson `number` and activity `key`, so re-running the loader updates them without losing student progress. Items you remove from a file are kept in the database and reported. To hide a lesson, set `published: false`.

## Course

```yaml
slug: enterprise-a2          # unique, used in URLs and bot commands
title: Enterprise A2
subtitle: Elementary English
description: Longer text shown on the Overview tab.
level: A2
cover_url: /covers/enterprise-a2.svg   # file in webapp/public or a full URL
access: private              # public | private
duration_days: 90            # informational; access length is chosen at approval
sequential: true             # lessons unlock one after another
published: true
position: 1                  # order in the catalog
units: [...]
```

## Unit and lesson

```yaml
units:
  - number: 3
    title: A trip
    lessons:
      - number: 3
        title: Travel plans
        description: Optional text under the video.
        free_preview: false  # visible without access to a private course
        published: true
        video:
          provider: mux      # mux (private) | youtube (public courses only) | telegram (set by the bot)
          id: <MUX_PLAYBACK_ID or YOUTUBE_VIDEO_ID>
          duration: "18:24"  # needed for completion tracking
        activities: [...]
```

### Easiest: send the video to the bot

An admin sends the video file to the bot with a caption naming the lesson:

```
enterprise-a2 3 3
```

That is the course slug, the unit number and the lesson number. The bot replies with ✅ and the lesson now has a video. The file stays on Telegram's servers. When a student taps **Watch video** in the Mini App, the bot sends it to their chat with forwarding and saving disabled, after checking the same access rules as the lesson itself. `/removevideo enterprise-a2 3 3` detaches it.

Videos added this way are not written to the YAML file, and reloading content keeps them. A lesson's video changes only if its YAML entry has a `video` key.

> An unlisted YouTube link is **not** protection, because anyone who has the link can watch it. Use Mux for private courses.

### Adding a private video with Mux

1. Upload the video in the Mux dashboard and choose the **signed** playback policy.
2. Copy the playback ID into `video.id` and set `duration`.
3. Make sure `MUX_SIGNING_KEY_ID` and `MUX_SIGNING_PRIVATE_KEY` are set on the server (Mux → Settings → Signing keys).

## Activities

Every activity has `key` (unique within the lesson), `kind` and `title`. The remaining fields depend on `kind`.

### Auto-graded: `vocabulary`, `grammar`, `reading`, `listening`, `quiz`

```yaml
- key: grammar
  kind: grammar
  title: Grammar Practice
  questions:
    - id: q1
      prompt: We ___ visit Samarkand next summer.
      options: [are going to, going to, go to]
      answer: 0                  # index into options
      explanation: Shown after the student checks the answers.
```

### `worksheet`

```yaml
- key: worksheet
  kind: worksheet
  title: Worksheet (PDF)
  file_key: worksheets/enterprise-a2/unit-3-lesson-3.pdf   # object key in the Spaces bucket
```

Upload the file to the bucket as **private**. Students receive a link that expires after 15 minutes.

### `speaking` and `writing`

```yaml
- key: speaking
  kind: speaking
  title: Speaking Task
  prompt: Talk about a trip you are planning.
  max_seconds: 120
```

The student marks these as done. In-app recording and review are on the [roadmap](roadmap.md).

## Daily speaking topics

Students choose a level (A2, B1, B2 or C1). Every day the AI writes one topic with 3–4 guiding questions per level, avoiding the last 45 days' topics, and stores it so all students at that level get the same task. Feedback is graded against what is expected at the student's level.

`content/speaking/prompts.yaml` is the fallback used when no AI provider answers. It holds one topic per day, used in order from `start_date` and repeating when the list ends. Changes take effect without a restart.

```yaml
start_date: 2026-11-09
prompts:
  - title: A memorable trip
    prompt: Talk about a trip you remember well. Where did you go? ...
```

Answers are checked by AI. Set `GEMINI_API_KEY` (free at aistudio.google.com) and optionally `GROQ_API_KEY` (free at console.groq.com) as a fallback. Each student gets `SPEAKING_DAILY_ATTEMPTS` attempts a day (default 3); an attempt the AI could not check does not count.

## Vocabulary lists (word games)

`content/vocab/<deck>.csv`, for example `enterprise3.csv`, with the columns
`unit, english, uzbek, pos, definition, example`. Load or update with:

```bash
uv run python -m app.cli content vocab ../content/vocab
```

Rows are matched by unit, english and pos, so editing a translation or an example keeps students' progress. How the `english` field is read:

| In the file | Shown | Accepted answer |
| --- | --- | --- |
| `suit (n)` | suit | suit |
| `tear (tore - torn)` | tear | tear; *tore* and *torn* are found in example sentences |
| `participate (in)` | participate (in) | participate |
| `care about sb/sth` | care about sb/sth | care about |
| `turn (a)round` | turn (a)round | turn round, turn around |

Fill the Gap only uses rows whose example sentence contains the word (also as +s, +es, +ed, +d, +ing, irregular past forms, or a plural noun phrase); currently 97% of Enterprise 3.

## Beginner 1000 (word path)

`content/vocab/beginner1000.csv` uses the vocabulary columns plus three more:

| Column | Meaning |
| --- | --- |
| `unit` | The day of the 100-day path (10 words a day) |
| `topic` | Topic shown on the card and used for harder wrong options |
| `gap` | The example sentence with `___` in place of the word |
| `gap_wrong` | Three wrong options for the gap, separated by `\|` |

It loads with the same `content vocab` command. A day runs: flashcards → listening →
EN→UZ → UZ→EN → fill the gap → dictation → review (days d-1, d-3, d-7 and repeated
mistakes). Students without an active course enrollment get one new day per date and
the free steps only (flashcards, listening, EN→UZ, review of d-1).

Pronunciation comes from `GET /api/v1/tts/word/{id}.mp3`, made once with the free
Edge voices and cached in the `tts_cache` volume. If it fails, the phone's own voice
is used.

## Critical Thinking games

`content/critical/games.yaml`: nine cases, each with a short text and eight questions
(two each of `analyzing`, `comparing`, `reasoning`, `conclusion`), four options and
the letter of the right `answer`. The file is read when the server starts, so restart
the backend after editing it (`docker compose restart backend`).

## Debate Club

`content/critical/debates.yaml`: ten debates. Each has a `motion`, six `statements`
(`side`: `for`, `against` or `irrelevant`, plus a `why`), an `evidence` question and a
`conclusion` question with three options each (`answer` is 1-based, every option has a
`why`). Scoring: 1 point per sorted statement, 2 for evidence, 2 for the conclusion;
9+ = ⭐⭐⭐, 7+ = ⭐⭐, 5+ = ⭐. Restart the backend after editing the file.

## Battle (Marathons)

Live 1-vs-1 duels run on the WebSocket `/api/v1/battle/ws`. Words come from the
vocabulary decks that are already loaded (`beginner1000` for **A1 Words**, `enterprise3`
for **Enterprise**); grammar questions live in `content/battle/grammar.json`
(`q` with `___`, the right answer `a`, three wrong answers `w`). Restart the backend
after editing it. Every student with the app open is online and gets an in-app
notification when a classmate looks for an opponent. After 60 s with no opponent the
student is asked whether to play the Robot (right about 65% of the time).
Settings are in `Config` in `backend/app/services/battle.py`.

## Critical Thinking Gym

Nine activities, one YAML file each in `content/gym/` (`why_ladder.yaml`,
`argument_builder.yaml`, `example_hunter.yaml`, `three_reasons.yaml`,
`reason_ranking.yaml`, `missing_link.yaml`, `five_perspectives.yaml`,
`argument_auction.yaml`, `weak_argument.yaml`). Each file starts with a comment that
explains its fields. To add a topic, copy a set inside the file, give it a new `id`, and
set `title`, `topic`, `grades` (10 / 11) and `level` (`beginner`, `intermediate` or
`advanced`). Then deploy; the server checks every file on start and names the file and
set if something is missing.

How answers are checked (no AI):

* Choices, ordering, ranking and auction bids use the answer keys in the file.
* Open answers are matched against `keywords` and the answer bank (`reasons`, `ideas`,
  per-perspective `keywords`) and checked for structure (a reason word, a specific
  example, enough sentences). Results are **Relevant**, **Needs development** or
  **Reconsider**, always with an explanation. An on-topic idea that is not in the bank
  is never marked wrong: it is flagged as original for the teacher.
* Language (capital letters, full stops) is a separate score and never lowers the
  thinking score.

Teachers (the admins in `ADMIN_TELEGRAM_IDS`) open **Gym → O'qituvchi** to see the class
report, each student's answers, students who struggle with justification, examples or
evaluation, to review answers (comment and change statuses) and to assign activities.

## App access (teacher approval)

Nobody can use the app until Laylo or Nodir (the IDs in `ADMIN_TELEGRAM_IDS`) approve
them. On /start the bot asks for the student's name and class, or the Mini App shows the
same form. Both admins get the request with ✅ / ❌ buttons; whoever answers first
decides and both messages are updated. Approved students get a message with the app
button. A rejected student can ask again after 10 minutes.

Admins can also: `/requests` (waiting requests), `/remove <telegram id | @username>`
(close the app for a student), or use **Gym → O'qituvchi → So'rovlar** in the Mini App.
The server checks access on every request, so a shared link does not open the app.

## Enterprise 3 Grammar

`content/grammar/enterprise3.json` holds 25 units → topics (lesson + exercises + mini test) → unit practice texts. Exercise types: `mcq`, `gap_fill`, `error_correction`, `transformation`, `word_order`, and for unit practice `text_gap` / `dialogue_gap`. The file is read when the server starts (restart or deploy after editing) and validated: every right answer must be among the options and every error word must be in its sentence. Answers never reach the app; the server checks them. A topic counts as passed when its mini test reaches `pass_percent`; the best topic scores feed the Grammar skill. Only the default teacher's school sees this book.

## Extensive reading extras (PDF books)

Reading streaks, the daily goal, the calendar and badges are filled only from the reader's server-checked heartbeats (a reading day = 10+ minutes). Tapping a word looks it up in the school's word lists first, then asks the AI (Gemini/Groq) and stores the answer in `word_lookups`, so every word is asked only once. "Read & Listen" reads a page aloud from the PDF's own text (edge-tts, cached); scanned pages without a text layer have no audio and no tap-to-translate. A teacher can add an optional 3–5 question quiz to a book in Panel → Reading → Test.

## Irregular verbs

`content/verbs/irregular.json` holds 107 verbs (A1–B1): V1/V2/V3 (+ accepted alternatives such as learnt/learned), Uzbek meaning, IPA for each form, CEFR level, group (A-A-A, A-B-B, A-B-A, A-B-C) and three examples (one each for V1, V2 and V3, the verb form marked in `word`). Audio for every form and example is made on demand by `/api/v1/tts/verb/...` and cached. Progress (Leitner boxes, mastery, XP, streak, badges) is stored per student in `verb_progress`, `verb_days`, `verb_prefs` and `verb_badges`; the feature is open in every school.

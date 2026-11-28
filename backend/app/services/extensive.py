"""Extensive reading: streaks, daily goals, the calendar, badges, word look-up, the
vocabulary bank (spaced repetition), comprehension quizzes and journal feedback.

Reading time comes only from the reader's heartbeats, which the server checks
(services/reading.py), so none of these numbers can be typed in by a student.
"""

from __future__ import annotations

import asyncio
import logging
import random
import re
from dataclasses import dataclass
from datetime import date, timedelta
from functools import lru_cache
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.time import utcnow
from app.models import (
    BankWord,
    ReadingBadge,
    ReadingDay,
    ReadingJournal,
    ReadingPrefs,
    ReadingProgress,
    ReadingQuizResult,
    User,
    VocabWord,
    WordLookup,
)
from app.services.speaking import today

log = logging.getLogger(__name__)

ACTIVE_DAY_SECONDS = 10 * 60  # a reading day = at least 10 minutes of real reading
GOAL_MINUTES = (10, 15, 20, 30)
STREAK_BADGES = (3, 7, 14, 30, 60, 100)
REVIEW_DAYS = (0, 1, 3, 7, 14, 30)  # Leitner boxes 0..5: days until the next review
STATUSES = ("new", "learning", "familiar", "mastered")


# --- recording a day ---------------------------------------------------------------------


async def record_day(
    session: AsyncSession, user_id: int, seconds: int, pages: int, *, new_sitting: bool
) -> None:
    """Add reading to today's row (called inside the heartbeat transaction)."""
    day = today(get_settings())
    row = await session.scalar(
        select(ReadingDay)
        .where(ReadingDay.user_id == user_id, ReadingDay.day == day)
        .with_for_update()
    )
    if row is None:
        row = ReadingDay(user_id=user_id, day=day, seconds=0, pages=0, sessions=0)
        session.add(row)
    row.seconds = (row.seconds or 0) + seconds
    row.pages = (row.pages or 0) + max(0, pages)
    if new_sitting:
        row.sessions = (row.sessions or 0) + 1


# --- goals, streaks, the calendar ----------------------------------------------------------


async def prefs(session: AsyncSession, user: User) -> ReadingPrefs:
    row = await session.scalar(select(ReadingPrefs).where(ReadingPrefs.user_id == user.id))
    if row is None:
        row = ReadingPrefs(user_id=user.id, goal_minutes=15, goal_pages=None)
        session.add(row)
        await session.flush()
    return row


async def days(
    session: AsyncSession, user: User, since: date | None = None
) -> dict[date, ReadingDay]:
    query = select(ReadingDay).where(ReadingDay.user_id == user.id)
    if since:
        query = query.where(ReadingDay.day >= since)
    return {d.day: d for d in await session.scalars(query)}


def is_active(row: ReadingDay | None) -> bool:
    return row is not None and row.seconds >= ACTIVE_DAY_SECONDS


def goal_met(row: ReadingDay | None, p: ReadingPrefs) -> bool:
    if row is None:
        return False
    if row.seconds >= p.goal_minutes * 60:
        return True
    return bool(p.goal_pages) and row.pages >= (p.goal_pages or 0)


def streaks(active: set[date], now: date) -> tuple[int, int]:
    """(current, longest). Today still counts as "not missed" until it is over."""
    cursor = now if now in active else now - timedelta(days=1)
    current = 0
    while cursor in active:
        current += 1
        cursor -= timedelta(days=1)
    longest = run = 0
    previous: date | None = None
    for d in sorted(active):
        run = run + 1 if previous and d - previous == timedelta(days=1) else 1
        longest = max(longest, run)
        previous = d
    return current, max(longest, current)


async def stats(session: AsyncSession, user: User, settings: Settings) -> dict[str, Any]:
    now = today(settings)
    p = await prefs(session, user)
    all_days = await days(session, user)
    active = {d for d, row in all_days.items() if is_active(row)}
    current, longest = streaks(active, now)
    row = all_days.get(now)
    seconds = row.seconds if row else 0
    pages = row.pages if row else 0
    parts = [min(1.0, seconds / (p.goal_minutes * 60))]
    if p.goal_pages:
        parts.append(min(1.0, pages / p.goal_pages))
    monday = now - timedelta(days=now.weekday())
    week = []
    for i in range(7):
        d = monday + timedelta(days=i)
        r = all_days.get(d)
        week.append(
            {
                "day": d.isoformat(),
                "seconds": r.seconds if r else 0,
                "active": d in active,
                "goal": goal_met(r, p),
                "future": d > now,
            }
        )
    # A small target: last 4 weeks of goal days.
    month_start = now - timedelta(days=27)
    return {
        "today": {
            "seconds": seconds,
            "pages": pages,
            "goal_minutes": p.goal_minutes,
            "goal_pages": p.goal_pages,
            "percent": round(100 * max(parts)) if p.goal_pages else round(100 * parts[0]),
            "done": goal_met(row, p),
        },
        "streak": {
            "current": current,
            "longest": longest,
            "today_counted": now in active,
            "next_badge": next((b for b in STREAK_BADGES if b > current), None),
        },
        "week": week,
        "week_goal_days": sum(1 for w in week if w["goal"]),
        "four_weeks_goal_days": sum(
            1 for d, r in all_days.items() if d >= month_start and goal_met(r, p)
        ),
        "goal_options": list(GOAL_MINUTES),
    }


async def calendar(session: AsyncSession, user: User, year: int, month: int) -> dict[str, Any]:
    first = date(year, month, 1)
    nxt = date(year + (month == 12), month % 12 + 1, 1)
    rows = await session.scalars(
        select(ReadingDay).where(
            ReadingDay.user_id == user.id, ReadingDay.day >= first, ReadingDay.day < nxt
        )
    )
    items = sorted(rows, key=lambda r: r.day)
    total = sum(r.seconds for r in items)
    weeks: dict[int, int] = {}
    for r in items:
        weeks[r.day.isocalendar().week] = weeks.get(r.day.isocalendar().week, 0) + r.seconds
    return {
        "month": f"{year:04d}-{month:02d}",
        "days": [
            {
                "day": r.day.isoformat(),
                "seconds": r.seconds,
                "pages": r.pages,
                "sessions": r.sessions,
                "active": is_active(r),
            }
            for r in items
            if r.seconds > 0
        ],
        "active_days": sum(1 for r in items if is_active(r)),
        "seconds": total,
        "sessions": sum(r.sessions for r in items),
        "pages": sum(r.pages for r in items),
        "weeks": [{"week": w, "seconds": s} for w, s in sorted(weeks.items())],
    }


# --- badges ------------------------------------------------------------------------------


@dataclass(frozen=True)
class Badge:
    code: str
    icon: str
    title: str
    text: str
    group: str  # streak | books | time | words | reflect


BADGES: tuple[Badge, ...] = (
    *(
        Badge(
            f"streak_{n}",
            "🔥",
            f"{n} kun ketma-ket",
            f"{n} kun ketma-ket kitob o'qidingiz",
            "streak",
        )
        for n in STREAK_BADGES
    ),
    Badge("books_1", "📗", "Birinchi kitob", "Birinchi kitobni tugatdingiz", "books"),
    Badge("books_5", "📚", "5 ta kitob", "5 ta kitobni oxirigacha o'qidingiz", "books"),
    Badge("books_10", "🏛️", "10 ta kitob", "10 ta kitob — haqiqiy kitobxon!", "books"),
    Badge("books_25", "👑", "25 ta kitob", "25 ta kitob o'qildi", "books"),
    Badge("pages_100", "📄", "100 bet", "Jami 100 bet o'qidingiz", "books"),
    Badge("pages_500", "📜", "500 bet", "Jami 500 bet o'qidingiz", "books"),
    Badge("pages_1000", "🗞️", "1000 bet", "Jami 1000 bet o'qidingiz", "books"),
    Badge("time_60", "⏱️", "1 soat", "Jami 1 soat o'qidingiz", "time"),
    Badge("time_600", "⌛", "10 soat", "Jami 10 soat o'qidingiz", "time"),
    Badge("time_3000", "🏆", "50 soat", "Jami 50 soat o'qidingiz", "time"),
    Badge("goal_7", "🎯", "Maqsad ustasi", "Kunlik maqsadga 7 marta erishdingiz", "time"),
    Badge("words_10", "🔤", "10 ta so'z", "Lug'atingizga 10 ta so'z saqladingiz", "words"),
    Badge("words_50", "🧠", "50 ta so'z", "Lug'atingizda 50 ta so'z bor", "words"),
    Badge(
        "mastered_25", "💎", "25 ta so'z yodlandi", "25 ta so'zni to'liq o'zlashtirdingiz", "words"
    ),
    Badge(
        "journal_1", "✍️", "Birinchi fikr", "Kitob haqida birinchi fikringizni yozdingiz", "reflect"
    ),
    Badge("journal_5", "📝", "Fikrlovchi o'quvchi", "5 ta kitob haqida fikr yozdingiz", "reflect"),
    Badge("quiz_100", "⭐", "A'lo tushunish", "Kitob testida 100% oldingiz", "reflect"),
)
BADGE_BY_CODE = {b.code: b for b in BADGES}


async def _metrics(session: AsyncSession, user: User, settings: Settings) -> dict[str, int]:
    all_days = await days(session, user)
    active = {d for d, r in all_days.items() if is_active(r)}
    _, longest = streaks(active, today(settings))
    p = await prefs(session, user)
    books = await session.scalar(
        select(func.count(ReadingProgress.id)).where(
            ReadingProgress.user_id == user.id, ReadingProgress.status == "completed"
        )
    )
    words = await session.scalar(select(func.count(BankWord.id)).where(BankWord.user_id == user.id))
    mastered = await session.scalar(
        select(func.count(BankWord.id)).where(
            BankWord.user_id == user.id, BankWord.status == "mastered"
        )
    )
    journals = await session.scalar(
        select(func.count(ReadingJournal.id)).where(ReadingJournal.user_id == user.id)
    )
    perfect = await session.scalar(
        select(func.count(ReadingQuizResult.id)).where(
            ReadingQuizResult.user_id == user.id, ReadingQuizResult.best >= 100
        )
    )
    return {
        "streak": longest,
        "books": books or 0,
        "pages": sum(r.pages for r in all_days.values()),
        "minutes": sum(r.seconds for r in all_days.values()) // 60,
        "goals": sum(1 for r in all_days.values() if goal_met(r, p)),
        "words": words or 0,
        "mastered": mastered or 0,
        "journals": journals or 0,
        "perfect": perfect or 0,
    }


def _earned(m: dict[str, int]) -> set[str]:
    out: set[str] = set()
    out |= {f"streak_{n}" for n in STREAK_BADGES if m["streak"] >= n}
    out |= {f"books_{n}" for n in (1, 5, 10, 25) if m["books"] >= n}
    out |= {f"pages_{n}" for n in (100, 500, 1000) if m["pages"] >= n}
    out |= {f"time_{n}" for n in (60, 600, 3000) if m["minutes"] >= n}
    if m["goals"] >= 7:
        out.add("goal_7")
    out |= {f"words_{n}" for n in (10, 50) if m["words"] >= n}
    if m["mastered"] >= 25:
        out.add("mastered_25")
    out |= {f"journal_{n}" for n in (1, 5) if m["journals"] >= n}
    if m["perfect"]:
        out.add("quiz_100")
    return out


async def badges(session: AsyncSession, user: User, settings: Settings) -> dict[str, Any]:
    """Award what was reached, and list every badge (earned or locked)."""
    have = {
        b.code: b
        for b in await session.scalars(select(ReadingBadge).where(ReadingBadge.user_id == user.id))
    }
    m = await _metrics(session, user, settings)
    now = utcnow()
    for code in _earned(m) - have.keys():
        badge = ReadingBadge(user_id=user.id, code=code, earned_at=now, seen=False)
        session.add(badge)
        have[code] = badge
    await session.commit()
    return {
        "metrics": m,
        "badges": [
            {
                "code": b.code,
                "icon": b.icon,
                "title": b.title,
                "text": b.text,
                "group": b.group,
                "earned_at": have[b.code].earned_at.isoformat() if b.code in have else None,
            }
            for b in BADGES
        ],
        "new": [
            {"code": c, "icon": BADGE_BY_CODE[c].icon, "title": BADGE_BY_CODE[c].title}
            for c, b in have.items()
            if not b.seen and c in BADGE_BY_CODE
        ],
    }


async def mark_badges_seen(session: AsyncSession, user: User) -> None:
    for b in await session.scalars(
        select(ReadingBadge).where(ReadingBadge.user_id == user.id, ReadingBadge.seen.is_(False))
    ):
        b.seen = True
    await session.commit()


# --- looking up a word -------------------------------------------------------------------


WORD_RE = re.compile(r"^[a-z][a-z'\-]{0,40}$")


def clean_word(text: str) -> str:
    word = (text or "").strip().lower().replace("’", "'")
    word = re.sub(r"^[^a-z]+|[^a-z]+$", "", word)
    return word.removesuffix("'s")


# Books in other languages (a Turkish or Korean school): words are kept under
# "<language>:<word>" so "on" in Turkish never meets "on" in English.
OTHER_WORD_RE = re.compile(r"^[a-z]{2}:[^\W\d_][\w'\-]{0,40}$")


def word_key(text: str, lang: str = "en") -> str:
    if lang == "en":
        return clean_word(text)
    word = (text or "").strip().lower().replace("’", "'")
    word = re.sub(r"^[\W\d_]+|[\W\d_]+$", "", word)
    return f"{lang}:{word}" if word else ""


def valid_key(key: str) -> bool:
    return bool(WORD_RE.match(key) or OTHER_WORD_RE.match(key))


def bare(key: str) -> str:
    return key.split(":", 1)[1] if ":" in key else key


async def target_of(session: AsyncSession, user: User) -> str:
    """The language the student's school teaches (books are read in it)."""
    from app.services import teachers

    return (await teachers.teacher_of(session, user)).target_language or "en"


def language_name(code: str) -> str:
    from app.services.languages import TARGET_LANGUAGES

    return TARGET_LANGUAGES.get(code, TARGET_LANGUAGES["en"])["name"].split(" (")[-1].rstrip(")")


def candidates(word: str) -> list[str]:
    """The word and the dictionary forms it may come from (books → book, studied → study)."""
    out = [word]
    rules = (
        ("ies", "y"),
        ("ied", "y"),
        ("ves", "f"),
        ("es", ""),
        ("s", ""),
        ("ed", ""),
        ("ed", "e"),
        ("d", ""),
        ("ing", ""),
        ("ing", "e"),
        ("er", ""),
        ("est", ""),
        ("ly", ""),
    )
    for suffix, repl in rules:
        if word.endswith(suffix) and len(word) - len(suffix) >= 2:
            out.append(word[: -len(suffix)] + repl)
    for suffix in ("ing", "ed"):
        stem = word[: -len(suffix)]
        if word.endswith(suffix) and len(stem) >= 3 and stem[-1] == stem[-2]:
            out.append(stem[:-1])  # running → run, stopped → stop
    return list(dict.fromkeys(out))


def _list_key(english: str) -> str:
    return clean_word(english.split("(")[0].split("/")[0])


_LISTS: tuple[float, dict[str, list[dict[str, Any]]]] | None = None
LISTS_TTL = 600  # seconds; word lists change rarely


async def _list_index(session: AsyncSession) -> dict[str, list[dict[str, Any]]]:
    """Every word-list entry by its plain form, kept in memory for fast look-ups."""
    import time

    global _LISTS
    if _LISTS and time.monotonic() - _LISTS[0] < LISTS_TTL:
        return _LISTS[1]
    index: dict[str, list[dict[str, Any]]] = {}
    rows = await session.execute(
        select(
            VocabWord.english,
            VocabWord.pos,
            VocabWord.uzbek,
            VocabWord.definition,
            VocabWord.example,
            VocabWord.teacher_id,
        )
    )
    for english, pos, uzbek, definition, example, teacher_id in rows:
        key = _list_key(english)
        if key:
            index.setdefault(key, []).append(
                {
                    "lemma": key,
                    "pos": pos or "",
                    "uzbek": uzbek or "",
                    "definition": definition or "",
                    "example": example or "",
                    "teacher_id": teacher_id,
                }
            )
    _LISTS = (time.monotonic(), index)
    return index


def _from_index(
    index: dict[str, list[dict[str, Any]]], word: str, teacher_id: int | None
) -> dict[str, Any] | None:
    """The best list entry for a word or one of its dictionary forms."""
    for form in candidates(word):
        entries = [e for e in index.get(form, []) if e["uzbek"]]
        if entries:
            entries.sort(key=lambda e: (e["teacher_id"] != teacher_id, not e["definition"]))
            e = entries[0]
            return {
                "lemma": e["lemma"],
                "pos": e["pos"],
                "phonetic": "",
                "definition": e["definition"],
                "uzbek": e["uzbek"],
                "example": e["example"],
                "source": "list",
            }
    return None


def _row(word: str, data: dict[str, Any]) -> WordLookup:
    row = WordLookup(word=word, **{k: str(v)[:500] for k, v in data.items()})
    row.lemma = row.lemma[:64]
    row.pos = row.pos[:24]
    row.phonetic = row.phonetic[:64]
    return row


def lookup_out(row: WordLookup, form: str, saved: bool) -> dict[str, Any]:
    return {
        "id": row.id,
        "word": row.lemma or bare(form),
        "form": bare(form),
        "pos": row.pos,
        "phonetic": row.phonetic,
        "definition": row.definition,
        "uzbek": row.uzbek,
        "example": row.example,
        "source": row.source,
        "saved": saved,
    }


async def _saved_words(session: AsyncSession, user: User) -> set[str]:
    return set(await session.scalars(select(BankWord.word).where(BankWord.user_id == user.id)))


async def lookup(
    session: AsyncSession, settings: Settings, text: str, user: User, context: str = ""
) -> dict[str, Any] | None:
    lang = await target_of(session, user)
    word = word_key(text, lang)
    if not valid_key(word):
        return None
    cached = await session.scalar(select(WordLookup).where(WordLookup.word == word))
    if cached is None and word in _pending:
        # The page's words are being looked up right now: wait for that answer.
        for _ in range(8):  # a short wait; then ask on its own (faster than a long batch)
            await asyncio.sleep(0.25)
            cached = await session.scalar(select(WordLookup).where(WordLookup.word == word))
            if cached is not None or word not in _pending:
                break
    if cached is None:
        # The word lists answer at once; the AI only for words that are not in them.
        data = (
            _from_index(await _list_index(session), word, user.teacher_id) if lang == "en" else None
        )
        if data is None:
            data = await _ask_ai(settings, bare(word), context, lang)
        if data is None:
            return None
        cached = _row(word, data)
        session.add(cached)
        try:
            await session.commit()
        except Exception:
            await session.rollback()
            cached = await session.scalar(select(WordLookup).where(WordLookup.word == word))
            if cached is None:
                return None
    saved = await _saved_words(session, user)
    return lookup_out(cached, word, bool({cached.lemma, bare(word)} & saved))


# --- prefetching the words of a page ------------------------------------------------------

STOP_WORDS = set(
    [
        "the",
        "a",
        "an",
        "and",
        "or",
        "but",
        "if",
        "of",
        "to",
        "in",
        "on",
        "at",
        "by",
        "for",
        "from",
        "with",
        "as",
        "is",
        "are",
        "was",
        "were",
        "be",
        "been",
        "am",
        "i",
        "you",
        "he",
        "she",
        "it",
        "we",
        "they",
        "me",
        "him",
        "her",
        "us",
        "them",
        "my",
        "your",
        "his",
        "its",
        "our",
        "their",
        "this",
        "that",
        "these",
        "those",
        "there",
        "here",
        "what",
        "who",
        "whom",
        "which",
        "when",
        "where",
        "why",
        "how",
        "not",
        "no",
        "yes",
        "do",
        "does",
        "did",
        "have",
        "has",
        "had",
        "will",
        "would",
        "can",
        "could",
        "shall",
        "should",
        "may",
        "might",
        "must",
        "so",
        "than",
        "then",
        "too",
        "very",
        "just",
        "also",
        "up",
        "down",
        "out",
        "over",
        "about",
        "into",
        "all",
        "any",
        "some",
        "each",
        "more",
        "most",
        "other",
        "such",
        "only",
        "own",
        "same",
    ]
)
_pending: set[str] = set()
AI_BATCH = 10  # small batches answer faster; several run at the same time
AI_PARALLEL = 3


async def prefetch(
    session: AsyncSession, settings: Settings, words: list[str], user: User
) -> tuple[dict[str, dict[str, Any]], list[str]]:
    """Meanings already known (cache and word lists) now; the rest are left for the AI."""
    lang = await target_of(session, user)
    cleaned = list(
        dict.fromkeys(
            w
            for w in (word_key(x, lang) for x in words)
            if valid_key(w) and len(bare(w)) >= 2 and w not in STOP_WORDS
        )
    )[:150]
    if not cleaned:
        return {}, []
    rows = {
        r.word: r
        for r in await session.scalars(select(WordLookup).where(WordLookup.word.in_(cleaned)))
    }
    index = await _list_index(session)
    for w in cleaned if lang == "en" else []:
        if w not in rows and (data := _from_index(index, w, user.teacher_id)):
            rows[w] = _row(w, data)
            session.add(rows[w])
    try:
        await session.commit()
    except Exception:
        await session.rollback()
        rows = {
            r.word: r
            for r in await session.scalars(select(WordLookup).where(WordLookup.word.in_(cleaned)))
        }
    saved = await _saved_words(session, user)
    known = {bare(w): lookup_out(r, w, bool({r.lemma, bare(w)} & saved)) for w, r in rows.items()}
    missing = [w for w in cleaned if w not in rows and w not in _pending]
    return known, missing


BATCH_PROMPT = """You are a {lang}-Uzbek learner's dictionary for school students (A2-B2).
For each {lang} word below give its dictionary entry.
Reply with JSON only: {{"words": [{{"word": the word exactly as given,
"lemma": dictionary form, "pos": "noun|verb|adjective|adverb|...",
"phonetic": IPA like /ˈwɜːd/ (or romanization), "definition": a simple {lang} definition (max 15 words),
"uzbek": the Uzbek translation in Latin script (1-3 words, comma separated),
"example": one short natural {lang} example sentence}}]}}
Leave out anything that is not a {lang} word (names, numbers, typos).

Words: {words}"""


async def ai_batch(settings: Settings, words: list[str], lang: str = "en") -> None:
    """Ask the AI about many words at once (in the background) and remember the answers."""
    from app.db import session as db
    from app.services.speaking_ai import ask_json

    words = [w for w in words if w not in _pending]
    _pending.update(words)
    gate = asyncio.Semaphore(AI_PARALLEL)

    async def one_batch(chunk: list[str]) -> None:
        async with gate:
            prompt = BATCH_PROMPT.format(
                lang=language_name(lang), words=", ".join(bare(w) for w in chunk)
            )
            reply = await ask_json(settings, prompt, fast=True)
        items = reply.get("words") if isinstance(reply, dict) else None
        if not isinstance(items, list):
            return
        async with db.SessionFactory() as session:
            have = set(
                await session.scalars(select(WordLookup.word).where(WordLookup.word.in_(chunk)))
            )
            for item in items:
                if not isinstance(item, dict):
                    continue
                word = word_key(str(item.get("word", "")), lang)
                if word not in chunk or word in have or not str(item.get("uzbek", "")).strip():
                    continue
                have.add(word)
                session.add(
                    _row(
                        word,
                        {
                            "lemma": bare(word_key(str(item.get("lemma", "")), lang)) or bare(word),
                            "pos": str(item.get("pos", "")),
                            "phonetic": str(item.get("phonetic", "")),
                            "definition": str(item.get("definition", "")),
                            "uzbek": str(item.get("uzbek", "")),
                            "example": str(item.get("example", "")),
                            "source": "ai",
                        },
                    )
                )
            try:
                await session.commit()
            except Exception:
                await session.rollback()
        _pending.difference_update(chunk)  # these can be tapped now

    try:
        await asyncio.gather(
            *(one_batch(words[k : k + AI_BATCH]) for k in range(0, len(words), AI_BATCH))
        )
    except Exception as exc:
        log.warning("Word prefetch failed: %s", exc)
    finally:
        _pending.difference_update(words)


LOOKUP_PROMPT = """You are a {lang}-Uzbek learner's dictionary for school students (A2-B2).
Explain the {lang} word "{word}"{context}.
Reply with JSON only:
{{"lemma": dictionary form, "pos": "noun|verb|adjective|adverb|...",
"phonetic": IPA like /ˈwɜːd/ (or romanization), "definition": a simple {lang} definition (max 15 words),
"uzbek": the Uzbek translation in Latin script (1-3 words, comma separated),
"example": one short natural {lang} example sentence}}
If "{word}" is not a {lang} word, reply {{"lemma": ""}}."""


async def _ask_ai(
    settings: Settings, word: str, context: str, lang: str = "en"
) -> dict[str, str] | None:
    from app.services.speaking_ai import ask_json

    hint = f' as used in: "{context[:200]}"' if context else ""
    prompt = LOOKUP_PROMPT.format(word=word, context=hint, lang=language_name(lang))
    reply = await ask_json(settings, prompt, fast=True)
    if not reply or not str(reply.get("lemma", "")).strip():
        return None
    lemma = str(reply.get("lemma", word))
    return {
        "lemma": (clean_word(lemma) if lang == "en" else lemma.strip().lower()[:64]) or word,
        "pos": str(reply.get("pos", ""))[:24],
        "phonetic": str(reply.get("phonetic", ""))[:64],
        "definition": str(reply.get("definition", "")),
        "uzbek": str(reply.get("uzbek", "")),
        "example": str(reply.get("example", "")),
        "source": "ai",
    }


# --- the vocabulary bank ----------------------------------------------------------------


def bank_out(w: BankWord) -> dict[str, Any]:
    return {
        "id": w.id,
        "word": w.word,
        "pos": w.pos,
        "phonetic": w.phonetic,
        "definition": w.definition,
        "uzbek": w.uzbek,
        "example": w.example,
        "list": w.list_name,
        "status": w.status,
        "box": w.box,
        "due": w.due.isoformat() if w.due else None,
        "reviews": w.reviews,
        "correct": w.correct,
        "lookup_id": w.lookup_id,
        "created_at": w.created_at.isoformat() if w.created_at else None,
    }


def status_for(box: int) -> str:
    return "new" if box == 0 else "learning" if box <= 2 else "familiar" if box <= 4 else "mastered"


def review(word: BankWord, knew: bool, now: date) -> None:
    """Leitner: right → next box (longer wait), wrong → back to box 1 (tomorrow)."""
    word.reviews += 1
    if knew:
        word.correct += 1
        word.box = min(len(REVIEW_DAYS) - 1, word.box + 1)
    else:
        word.box = 1
    word.status = status_for(word.box)
    word.due = now + timedelta(days=REVIEW_DAYS[word.box])


def quiz_from_bank(words: list[BankWord], count: int = 8) -> list[dict[str, Any]]:
    """English word → pick its Uzbek meaning (other meanings from the bank as distractors)."""
    usable = [w for w in words if w.uzbek.strip()]
    if len(usable) < 4:
        return []
    rng = random.Random()
    chosen = rng.sample(usable, min(count, len(usable)))
    out = []
    for w in chosen:
        others = rng.sample([o.uzbek for o in usable if o.id != w.id and o.uzbek != w.uzbek], 3)
        options = [*others, w.uzbek]
        rng.shuffle(options)
        out.append({"id": w.id, "word": w.word, "options": options})
    return out


# --- comprehension quiz (written by the teacher) --------------------------------------------


def validate_quiz(questions: list[dict]) -> list[dict]:
    out = []
    for i, q in enumerate(questions[:10]):
        kind = q.get("type")
        prompt = str(q.get("prompt", "")).strip()
        if not prompt:
            raise ValueError(f"{i + 1}-savol matni bo'sh")
        item: dict[str, Any] = {"id": f"q{i + 1}", "type": kind, "prompt": prompt[:500]}
        if kind == "mcq":
            options = [str(o).strip() for o in q.get("options", []) if str(o).strip()]
            answer = int(q.get("answer", -1))
            if len(options) < 2 or not 0 <= answer < len(options):
                raise ValueError(f"{i + 1}-savol: kamida 2 javob va to'g'ri javob kerak")
            item |= {"options": options[:6], "answer": answer}
        elif kind == "true_false":
            item["answer"] = bool(q.get("answer"))
        elif kind == "short":
            answers = [str(a).strip() for a in q.get("answers", []) if str(a).strip()]
            if not answers:
                raise ValueError(f"{i + 1}-savol: to'g'ri javob(lar)ni yozing")
            item["answers"] = answers[:5]
        else:
            raise ValueError(f"{i + 1}-savol turi noto'g'ri")
        item["explanation"] = str(q.get("explanation", "")).strip()[:500]
        out.append(item)
    return out


def quiz_public(questions: list[dict]) -> list[dict]:
    return [
        {k: v for k, v in q.items() if k not in ("answer", "answers", "explanation")}
        for q in questions
    ]


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").strip().lower().replace("’", "'")).rstrip(".!?")


def quiz_check(q: dict, answer: Any) -> dict[str, Any]:
    if q["type"] == "mcq":
        try:
            correct = int(answer) == q["answer"]
        except (TypeError, ValueError):
            correct = False
        solution: Any = q["options"][q["answer"]]
    elif q["type"] == "true_false":
        correct = answer is q["answer"] or str(answer).lower() == str(q["answer"]).lower()
        solution = "True" if q["answer"] else "False"
    else:
        correct = _norm(str(answer or "")) in {_norm(a) for a in q["answers"]}
        solution = q["answers"][0]
    return {
        "id": q["id"],
        "correct": correct,
        "solution": solution,
        "explanation": q["explanation"],
    }


# --- journal ---------------------------------------------------------------------------------


JOURNAL_QUESTIONS = (
    "What did you enjoy most about this story?",
    "Who was your favourite character? Why?",
    "What surprised you?",
    "What would you do differently if you were the main character?",
    "What lesson did you learn from this story?",
    "Would you recommend this story to another student? Why?",
)

FEEDBACK_PROMPT = """You are a kind English teacher. A student (level about {level}) wrote these
answers after reading the book "{title}". Give short, encouraging feedback.
Reply with JSON only:
{{"summary_uz": 1-2 sentences in Uzbek (Latin script) praising their ideas,
"grammar": [{{"wrong": "...", "right": "...", "why_uz": "..."}}] (max 4, only real mistakes),
"vocabulary": [up to 3 better word choices as "plain → better"],
"clarity_uz": one tip in Uzbek on making the writing clearer}}

{answers}"""


async def journal_feedback(
    settings: Settings, title: str, level: str, answers: dict[str, str]
) -> dict[str, Any] | None:
    from app.services.speaking_ai import ask_json

    text = "\n\n".join(f"Q: {q}\nA: {a}" for q, a in answers.items() if a.strip())
    if not text:
        return None
    reply = await ask_json(
        settings, FEEDBACK_PROMPT.format(level=level or "B1", title=title, answers=text[:6000])
    )
    if not reply:
        return None
    return {
        "summary_uz": str(reply.get("summary_uz", ""))[:600],
        "grammar": [
            {
                "wrong": str(g.get("wrong", ""))[:200],
                "right": str(g.get("right", ""))[:200],
                "why_uz": str(g.get("why_uz", ""))[:300],
            }
            for g in (reply.get("grammar") or [])[:4]
            if isinstance(g, dict)
        ],
        "vocabulary": [str(v)[:120] for v in (reply.get("vocabulary") or [])[:3]],
        "clarity_uz": str(reply.get("clarity_uz", ""))[:400],
    }


# --- the text of a PDF page (for listening) --------------------------------------------------


def page_text(path: str, page: int) -> str:
    import pypdfium2 as pdfium

    pdf = pdfium.PdfDocument(path)
    try:
        if not 1 <= page <= len(pdf):
            return ""
        text = pdf[page - 1].get_textpage().get_text_range()
    finally:
        pdf.close()
    text = re.sub(r"-\s*\n\s*", "", text)  # words split over two lines
    text = re.sub(r"\s+", " ", text)
    return text.strip()


# --- listening in short parts --------------------------------------------------------------

FIRST_CHUNK = 140  # the first part is short, so the voice starts almost at once
CHUNK = 320


@lru_cache(maxsize=256)
def _page_text_cached(path: str, mtime: float, page: int) -> str:
    return page_text(path, page)


def page_chunks(path: str, page: int) -> list[str]:
    """The page text in sentence groups: the first one short, the others longer."""
    import os

    text = _page_text_cached(path, os.path.getmtime(path), page)
    # A new sentence starts with a capital, a digit or a letter of a script without
    # capitals (Korean, Arabic…).
    sentences = re.split(r"(?<=[.!?…。])\s+(?=[\"“‘A-Z0-9]|[^\x00-\x7F])", text)
    chunks: list[str] = []
    current = ""
    for sentence in sentences:
        limit = FIRST_CHUNK if not chunks else CHUNK
        if current and len(current) + len(sentence) + 1 > limit:
            chunks.append(current)
            current = sentence
        else:
            current = f"{current} {sentence}".strip()
        while len(current) > CHUNK * 2:  # one very long "sentence": cut at a space
            cut = current.rfind(" ", 0, CHUNK) or CHUNK
            chunks.append(current[:cut])
            current = current[cut:].strip()
    if current:
        chunks.append(current)
    return [c for c in chunks if len(c) >= 2]

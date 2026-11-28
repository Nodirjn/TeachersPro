"""Irregular verbs: the verb list, spaced repetition, XP, streaks, challenges and badges.

The app checks each answer on the phone (the forms are not secret: the Learn section
shows them) and sends the results here; the server keeps the long-term memory of
every verb (Leitner boxes) and the student's XP, streak and badges.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.time import utcnow
from app.models import User, VerbBadge, VerbDay, VerbPrefs, VerbProgress
from app.services.speaking import today

_DIRS = (Path("/content/verbs"), Path(__file__).resolve().parents[3] / "content" / "verbs")
INTERVALS = (0, 1, 2, 4, 7, 15, 30)  # days until the next review for each Leitner box
XP_CORRECT = 10
XP_TIMED_BONUS = 5
ACTIVE_DAY_ANSWERS = 10  # a streak day = at least 10 answers
GOAL_OPTIONS = (30, 50, 100, 150)
MODES = {"flashcard", "mcq", "gap", "match", "type", "build", "timed", "context", "review"}


@lru_cache
def load(directory: str | None = None) -> dict[str, Any]:
    folder = Path(directory) if directory else next((d for d in _DIRS if d.exists()), _DIRS[-1])
    data = json.loads((folder / "irregular.json").read_text(encoding="utf-8"))
    data["by_id"] = {v["id"]: v for v in data["verbs"]}
    return data


def verb_ids() -> set[str]:
    return set(load()["by_id"])


# --- one answer -------------------------------------------------------------------------------


def status_of(p: VerbProgress | None) -> str:
    if p is None or p.correct + p.wrong == 0:
        return "new"
    if p.mastery >= 80 and p.box >= 4:
        return "mastered"
    if p.mastery >= 50:
        return "familiar"
    return "learning"


def apply_answer(p: VerbProgress, correct: bool, now_day: date) -> None:
    """Right → next box and a longer wait; wrong → back to the start, due again today."""
    if correct:
        p.correct += 1
        p.box = min(len(INTERVALS) - 1, p.box + 1)
        p.mastery = min(100, p.mastery + 15)
        p.next_review = now_day + timedelta(days=INTERVALS[p.box])
    else:
        p.wrong += 1
        p.box = 0
        p.mastery = max(0, p.mastery - 25)
        p.next_review = now_day  # difficult verbs come back first
    p.last_correct = correct
    p.last_reviewed = utcnow()
    if status_of(p) == "mastered" and p.mastered_at is None:
        p.mastered_at = now_day
    elif status_of(p) != "mastered":
        p.mastered_at = None


async def record(
    session: AsyncSession,
    user: User,
    answers: list[tuple[str, bool, str]],
    timed_score: int | None,
    settings: Settings | None = None,
) -> dict[str, int]:
    settings = settings or get_settings()
    now_day = today(settings)
    known = verb_ids()
    ids = {v for v, _, _ in answers if v in known}
    rows = {
        p.verb: p
        for p in await session.scalars(
            select(VerbProgress).where(VerbProgress.user_id == user.id, VerbProgress.verb.in_(ids))
        )
    }
    xp = right = 0
    for verb, correct, mode in answers:
        if verb not in known:
            continue
        p = rows.get(verb)
        if p is None:
            p = VerbProgress(user_id=user.id, verb=verb, correct=0, wrong=0, box=0, mastery=0)
            session.add(p)
            rows[verb] = p
        apply_answer(p, correct, now_day)
        if correct:
            right += 1
            xp += XP_CORRECT + (XP_TIMED_BONUS if mode == "timed" else 0)
    day = await session.scalar(
        select(VerbDay).where(VerbDay.user_id == user.id, VerbDay.day == now_day)
    )
    if day is None:
        day = VerbDay(user_id=user.id, day=now_day, xp=0, answers=0, correct=0, best_timed=0)
        session.add(day)
    day.xp += xp
    day.answers += len([a for a in answers if a[0] in known])
    day.correct += right
    if timed_score is not None:
        day.best_timed = max(day.best_timed, timed_score)
    await session.commit()
    return {"xp": xp, "correct": right, "total": len(answers)}


# --- the dashboard -----------------------------------------------------------------------------


@dataclass(frozen=True)
class Badge:
    code: str
    icon: str
    title: str
    text: str


BADGES = (
    Badge("first_answer", "🌱", "Birinchi qadam", "Birinchi mashqni bajardingiz"),
    Badge("learned_10", "📗", "10 ta fe'l", "10 ta fe'lni to'liq o'zlashtirdingiz"),
    Badge("learned_25", "📘", "25 ta fe'l", "25 ta fe'l yodlandi"),
    Badge("learned_50", "📙", "50 ta fe'l", "50 ta fe'l yodlandi"),
    Badge("learned_all", "👑", "Hammasi!", "Barcha noto'g'ri fe'llar yodlandi"),
    Badge("streak_3", "🔥", "3 kun ketma-ket", "3 kun ketma-ket mashq qildingiz"),
    Badge("streak_7", "⚡", "7 kun ketma-ket", "Bir hafta uzluksiz mashq"),
    Badge("streak_30", "🌟", "30 kun ketma-ket", "Bir oy uzluksiz mashq"),
    Badge("xp_500", "💪", "500 XP", "500 XP to'pladingiz"),
    Badge("xp_2000", "🏆", "2000 XP", "2000 XP to'pladingiz"),
    Badge("timed_20", "⏱️", "Tezkor", "Vaqtli sinovda 20 ta to'g'ri javob"),
    Badge("level_A1", "🥉", "A1 tugadi", "A1 darajadagi barcha fe'llar yodlandi"),
    Badge("level_A2", "🥈", "A2 tugadi", "A2 darajadagi barcha fe'llar yodlandi"),
    Badge("level_B1", "🥇", "B1 tugadi", "B1 darajadagi barcha fe'llar yodlandi"),
    Badge("weekly", "🎯", "Haftalik g'olib", "Haftalik challenge'ni bajardingiz"),
)


def streaks(active: set[date], now: date) -> tuple[int, int]:
    cursor = now if now in active else now - timedelta(days=1)
    current = 0
    while cursor in active:
        current += 1
        cursor -= timedelta(days=1)
    longest = run = 0
    prev: date | None = None
    for d in sorted(active):
        run = run + 1 if prev and d - prev == timedelta(days=1) else 1
        longest = max(longest, run)
        prev = d
    return current, max(longest, current)


def weekly_challenge(now: date, days: list[VerbDay], rows: list[VerbProgress]) -> dict[str, Any]:
    """One challenge a week, taking turns: XP, right answers, or verbs mastered."""
    monday = now - timedelta(days=now.weekday())
    week = [d for d in days if d.day >= monday]
    kind = now.isocalendar().week % 3
    if kind == 0:
        goal, value, title = 300, sum(d.xp for d in week), "Bu hafta 300 XP to'plang"
    elif kind == 1:
        goal, value, title = (
            100,
            sum(d.correct for d in week),
            "Bu hafta 100 ta to'g'ri javob bering",
        )
    else:
        goal = 10
        value = sum(1 for p in rows if p.mastered_at and p.mastered_at >= monday)
        title = "Bu hafta 10 ta fe'lni yodlang"
    return {
        "title": title,
        "goal": goal,
        "value": min(value, goal),
        "done": value >= goal,
        "ends": (monday + timedelta(days=6)).isoformat(),
    }


async def prefs(session: AsyncSession, user: User) -> VerbPrefs:
    p = await session.scalar(select(VerbPrefs).where(VerbPrefs.user_id == user.id))
    if p is None:
        p = VerbPrefs(user_id=user.id, goal_xp=50)
        session.add(p)
        await session.flush()
    return p


async def dashboard(session: AsyncSession, user: User, settings: Settings) -> dict[str, Any]:
    now = today(settings)
    data = load()
    verbs = data["verbs"]
    rows = list(await session.scalars(select(VerbProgress).where(VerbProgress.user_id == user.id)))
    by_verb = {p.verb: p for p in rows}
    days = list(await session.scalars(select(VerbDay).where(VerbDay.user_id == user.id)))
    p = await prefs(session, user)
    active = {d.day for d in days if d.answers >= ACTIVE_DAY_ANSWERS}
    current, longest = streaks(active, now)
    today_row = next((d for d in days if d.day == now), None)
    statuses = {v["id"]: status_of(by_verb.get(v["id"])) for v in verbs}
    counts = {
        s: sum(1 for x in statuses.values() if x == s)
        for s in ("new", "learning", "familiar", "mastered")
    }
    correct = sum(r.correct for r in rows)
    wrong = sum(r.wrong for r in rows)
    levels = []
    for level in ("A1", "A2", "B1"):
        ids = [v["id"] for v in verbs if v["level"] == level]
        done = sum(1 for i in ids if statuses[i] == "mastered")
        levels.append(
            {
                "level": level,
                "total": len(ids),
                "mastered": done,
                "percent": round(100 * done / len(ids)),
            }
        )
    difficult = sorted(
        (r for r in rows if r.wrong > 0 and statuses[r.verb] != "mastered"),
        key=lambda r: (r.mastery, -r.wrong),
    )[:8]
    due = [r for r in rows if r.next_review and r.next_review <= now and statuses[r.verb] != "new"]
    total_xp = sum(d.xp for d in days)
    challenge = weekly_challenge(now, days, rows)

    # Badges
    earned: set[str] = set()
    if rows:
        earned.add("first_answer")
    m = counts["mastered"]
    earned |= {f"learned_{n}" for n in (10, 25, 50) if m >= n}
    if m >= len(verbs):
        earned.add("learned_all")
    earned |= {f"streak_{n}" for n in (3, 7, 30) if longest >= n}
    earned |= {f"xp_{n}" for n in (500, 2000) if total_xp >= n}
    if max((d.best_timed for d in days), default=0) >= 20:
        earned.add("timed_20")
    earned |= {f"level_{lv['level']}" for lv in levels if lv["mastered"] == lv["total"]}
    if challenge["done"]:
        earned.add("weekly")
    have = {
        b.code: b
        for b in await session.scalars(select(VerbBadge).where(VerbBadge.user_id == user.id))
    }
    stamp = utcnow()
    for code in earned - have.keys():
        badge = VerbBadge(user_id=user.id, code=code, earned_at=stamp, seen=False)
        session.add(badge)
        have[code] = badge
    await session.commit()

    week = []
    monday = now - timedelta(days=now.weekday())
    by_day = {d.day: d for d in days}
    for i in range(7):
        d = monday + timedelta(days=i)
        row = by_day.get(d)
        week.append(
            {
                "day": d.isoformat(),
                "xp": row.xp if row else 0,
                "active": d in active,
                "future": d > now,
            }
        )

    return {
        "total": len(verbs),
        "counts": counts,
        "learned": m,
        "remaining": len(verbs) - m,
        "accuracy": round(100 * correct / (correct + wrong)) if correct + wrong else None,
        "answers": correct + wrong,
        "xp": {"total": total_xp, "today": today_row.xp if today_row else 0, "goal": p.goal_xp},
        "goal_options": list(GOAL_OPTIONS),
        "streak": {"current": current, "longest": longest, "today": now in active},
        "week": week,
        "levels": levels,
        "challenge": challenge,
        "difficult": [
            {"verb": r.verb, "mastery": r.mastery, "wrong": r.wrong, "correct": r.correct}
            for r in difficult
        ],
        "due": len(due),
        "recommend": recommendation(counts, len(due), difficult),
        "progress": {
            r.verb: {
                "status": statuses[r.verb],
                "mastery": r.mastery,
                "correct": r.correct,
                "wrong": r.wrong,
                "box": r.box,
                "last_reviewed": r.last_reviewed.isoformat() if r.last_reviewed else None,
                "next_review": r.next_review.isoformat() if r.next_review else None,
            }
            for r in rows
        },
        "badges": [
            {
                "code": b.code,
                "icon": b.icon,
                "title": b.title,
                "text": b.text,
                "earned_at": have[b.code].earned_at.isoformat() if b.code in have else None,
            }
            for b in BADGES
        ],
        "new_badges": [
            {"code": c, "icon": b.icon, "title": b.title}
            for b in BADGES
            for c in [b.code]
            if c in have and not have[c].seen
        ],
    }


def recommendation(counts: dict[str, int], due: int, difficult: list[VerbProgress]) -> str:
    if due >= 5:
        return f"Bugun {due} ta fe'lni takrorlash vaqti keldi — Revision bo'limiga kiring."
    if difficult:
        names = ", ".join(r.verb for r in difficult[:3])
        return f"Qiyin fe'llar: {names}. Ularni Flashcards bilan yana bir ko'rib chiqing."
    if counts["new"] == sum(counts.values()):
        return "A1 darajadagi fe'llardan boshlang: Learn → A1."
    if counts["new"]:
        return f"Yana {counts['new']} ta yangi fe'l bor — Practice'da yangilarini o'rganing."
    return "Ajoyib! Hamma fe'llarni ko'rib chiqdingiz — Timed challenge'da tezlikni oshiring."


async def review_queue(
    session: AsyncSession, user: User, settings: Settings, limit: int = 15
) -> list[str]:
    """Due verbs, the ones answered wrong last time and the weakest first."""
    now = today(settings)
    rows = await session.scalars(
        select(VerbProgress).where(VerbProgress.user_id == user.id, VerbProgress.next_review <= now)
    )
    ordered = sorted(rows, key=lambda r: (r.last_correct is not False, r.mastery, r.next_review))
    return [r.verb for r in ordered[:limit]]


async def mark_badges_seen(session: AsyncSession, user: User) -> None:
    for b in await session.scalars(
        select(VerbBadge).where(VerbBadge.user_id == user.id, VerbBadge.seen.is_(False))
    ):
        b.seen = True
    await session.commit()


async def summary(session: AsyncSession, user: User) -> dict[str, Any] | None:
    """For the teacher's view of a student."""
    rows = list(await session.scalars(select(VerbProgress).where(VerbProgress.user_id == user.id)))
    if not rows:
        return None
    correct = sum(r.correct for r in rows)
    wrong = sum(r.wrong for r in rows)
    return {
        "practised": len(rows),
        "mastered": sum(1 for r in rows if status_of(r) == "mastered"),
        "total": len(load()["verbs"]),
        "accuracy": round(100 * correct / (correct + wrong)) if correct + wrong else None,
    }

"""Sections a teacher builds in the admin panel: Extra Practice sets, Marathons,
Resources and the school leaderboard, plus the templates that help start them.

Every query is scoped by `teacher_id`, the tenant key: a school only ever sees and
changes its own rows.
"""

from __future__ import annotations

import secrets
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.time import utcnow
from app.models import (
    ActivityProgress,
    LessonProgress,
    Marathon,
    MarathonDay,
    MarathonEntry,
    PointsEvent,
    PracticeResult,
    PracticeSet,
    User,
    UserRole,
)
from app.services import grammar

SKILLS = ("grammar", "vocabulary", "reading", "listening", "writing", "mixed")
RESOURCE_KINDS = ("link", "video", "audio", "pdf", "note")
TASK_KINDS = ("text", "link", "practice")
MAX_QUESTIONS = 200
MAX_DAYS = 60
LESSON_POINTS = 10
ACTIVITY_POINTS = 2


class SectionError(ValueError):
    pass


def local_today() -> date:
    return utcnow().astimezone(ZoneInfo(get_settings().timezone)).date()


# --- Extra Practice -------------------------------------------------------------------------


def clean_questions(questions: list[dict]) -> list[dict]:
    """Validate questions (grammar JSON format) and give every one a stable id."""
    if not questions:
        raise SectionError("add at least one question")
    if len(questions) > MAX_QUESTIONS:
        raise SectionError(f"at most {MAX_QUESTIONS} questions in one set")
    out, seen = [], set()
    for i, raw in enumerate(questions, 1):
        q = dict(raw)
        q["id"] = str(q.get("id") or f"q{i}-{secrets.token_hex(3)}")
        if q["id"] in seen:
            q["id"] = f"{q['id']}-{i}"
        seen.add(q["id"])
        try:
            grammar._check_item(q)
            if q["type"] in ("text_gap", "dialogue_gap"):
                raise grammar.GrammarError("text and dialogue gaps belong in lessons")
        except (grammar.GrammarError, KeyError, TypeError) as exc:
            raise SectionError(f"question {i}: {exc}") from exc
        out.append(q)
    return out


def sets_from_book(book: dict) -> list[dict[str, Any]]:
    """Turn a grammar book JSON (units → topics → exercises) into practice sets."""
    sets = []
    for unit in book.get("units") or []:
        for topic in unit.get("topics") or []:
            items = [
                e for e in topic.get("exercises") or [] if e.get("type") in grammar.QUESTION_TYPES
            ]
            if not items:
                continue
            lesson = topic.get("lesson") or {}
            sets.append(
                {
                    "title": topic.get("title") or f"Unit {unit.get('unit')}",
                    "group": f"Unit {unit.get('unit')}",
                    "skill": "grammar",
                    "level": book.get("level", "")[:8],
                    "description": "\n".join(
                        x
                        for x in (lesson.get("formula", ""), lesson.get("explanation_uz", ""))
                        if x
                    ),
                    "questions": clean_questions(items),
                }
            )
    if not sets:
        raise SectionError("no questions found in this file")
    return sets


async def practice_sets(
    session: AsyncSession, teacher_id: int, published_only: bool
) -> list[PracticeSet]:
    query = select(PracticeSet).where(PracticeSet.teacher_id == teacher_id)
    if published_only:
        query = query.where(PracticeSet.published.is_(True))
    return list(await session.scalars(query.order_by(PracticeSet.position, PracticeSet.id)))


async def grade_set(
    session: AsyncSession, user: User, practice: PracticeSet, answers: dict[str, Any]
) -> dict[str, Any]:
    results = []
    for q in practice.questions:
        results.append(grammar.check(q, answers.get(q["id"])))
    score = sum(r["score"] for r in results) / max(1, len(results))
    row = await session.scalar(
        select(PracticeResult).where(
            PracticeResult.user_id == user.id, PracticeResult.set_id == practice.id
        )
    )
    if row is None:
        row = PracticeResult(user_id=user.id, set_id=practice.id, best_score=0, attempts=0)
        session.add(row)
    row.attempts += 1
    row.last_score = score
    row.best_score = max(row.best_score, score)
    points = round(score * 20)
    if score >= 0.6:  # points once per set, for a passing first result
        await award(session, user, "practice", f"set:{practice.id}", points)
    await mark_active(session, user)
    await session.commit()
    return {"score": score, "best": row.best_score, "attempts": row.attempts, "results": results}


# --- Marathons ------------------------------------------------------------------------------


def clean_tasks(tasks: list[dict], set_ids: set[int]) -> list[dict]:
    out = []
    for t in tasks:
        kind = t.get("kind", "text")
        label = str(t.get("label", "")).strip()
        if kind not in TASK_KINDS:
            raise SectionError(f"unknown task kind {kind}")
        if not label:
            raise SectionError("every task needs a label")
        task: dict[str, Any] = {"kind": kind, "label": label[:200]}
        if kind == "link":
            url = str(t.get("url", "")).strip()
            if not url.startswith(("http://", "https://")):
                raise SectionError("a link task needs an http(s) URL")
            task["url"] = url[:1024]
        if kind == "practice":
            try:
                set_id = int(t.get("set_id"))  # type: ignore[arg-type]
            except (TypeError, ValueError) as exc:
                raise SectionError("choose a practice set") from exc
            if set_id not in set_ids:
                raise SectionError("that practice set is not in this school")
            task["set_id"] = set_id
        out.append(task)
    return out


def unlocked_day(entry: MarathonEntry, total: int, today: date) -> int:
    """Day 1 opens when the student joins; one more day opens every calendar day."""
    return max(1, min(total, (today - entry.joined_on).days + 1))


async def marathon_view(
    session: AsyncSession, marathon: Marathon, user: User | None, today: date
) -> dict[str, Any]:
    days = list(
        await session.scalars(
            select(MarathonDay)
            .where(MarathonDay.marathon_id == marathon.id)
            .order_by(MarathonDay.day)
        )
    )
    entry = (
        await session.scalar(
            select(MarathonEntry).where(
                MarathonEntry.user_id == user.id, MarathonEntry.marathon_id == marathon.id
            )
        )
        if user
        else None
    )
    total = len(days)
    open_to = unlocked_day(entry, total, today) if entry else 0
    done = (entry.done or {}) if entry else {}
    participants = await session.scalar(
        select(func.count(MarathonEntry.id)).where(MarathonEntry.marathon_id == marathon.id)
    )
    entries = list(
        await session.scalars(select(MarathonEntry).where(MarathonEntry.marathon_id == marathon.id))
    )
    scores = await marathon_scores(session, marathon, entries, today)
    goal = await marathon_goal(session, marathon, total)
    names = (
        {
            u.id: u.display_name or "—"
            for u in await session.scalars(select(User).where(User.id.in_(list(scores))))
        }
        if scores
        else {}
    )
    standings = sorted(scores.items(), key=lambda kv: -kv[1])[:10]
    rules = dict(marathon.rules or {})
    ends = None
    if marathon.kind in ("points", "collection") and rules.get("start"):
        ends = (
            date.fromisoformat(rules["start"]) + timedelta(days=int(rules.get("days", 1)))
        ).isoformat()
    return {
        "id": marathon.id,
        "kind": marathon.kind,
        "rules": rules,
        "ends": ends,
        "goal": goal,
        "mine": scores.get(user.id, 0) if user and entry else 0,
        "standings": [
            {
                "user_id": uid,
                "name": names.get(uid, "—"),
                "value": v,
                "me": bool(user and uid == user.id),
            }
            for uid, v in standings
        ],
        "title": marathon.title,
        "description": marathon.description,
        "prize": marathon.prize,
        "day_points": marathon.day_points,
        "total_days": total,
        "participants": participants or 0,
        "joined": entry is not None,
        "joined_on": entry.joined_on.isoformat() if entry else None,
        "completed": sum(1 for d in days if str(d.day) in done),
        "days": [
            {
                "day": d.day,
                "title": d.title,
                "tasks": d.tasks if entry and d.day <= open_to else [],
                "locked": not entry or d.day > open_to,
                "done": str(d.day) in done,
            }
            for d in days
        ],
    }


async def complete_day(
    session: AsyncSession, user: User, marathon: Marathon, day: int, today: date
) -> None:
    entry = await session.scalar(
        select(MarathonEntry).where(
            MarathonEntry.user_id == user.id, MarathonEntry.marathon_id == marathon.id
        )
    )
    if entry is None:
        raise SectionError("join the marathon first")
    total = await session.scalar(
        select(func.count(MarathonDay.id)).where(MarathonDay.marathon_id == marathon.id)
    )
    if not 1 <= day <= unlocked_day(entry, total or 0, today):
        raise SectionError("this day is not open yet")
    done = dict(entry.done or {})
    if str(day) not in done:
        done[str(day)] = today.isoformat()
        entry.done = done
        await award(session, user, "marathon", f"m{marathon.id}:d{day}", marathon.day_points)
        await mark_active(session, user)
    await session.commit()


# --- points & leaderboard -------------------------------------------------------------------


async def award(session: AsyncSession, user: User, source: str, ref: str, points: int) -> None:
    """Give points once per (user, source, ref)."""
    if points <= 0 or user.teacher_id is None:
        return
    exists = await session.scalar(
        select(PointsEvent.id).where(
            PointsEvent.user_id == user.id, PointsEvent.source == source, PointsEvent.ref == ref
        )
    )
    if exists:
        return
    session.add(
        PointsEvent(
            teacher_id=user.teacher_id,
            user_id=user.id,
            source=source,
            ref=ref,
            points=points,
            created_at=utcnow(),
        )
    )
    try:
        await session.flush()
    except IntegrityError:  # the same award at the same moment
        await session.rollback()


async def mark_active(session: AsyncSession, user: User) -> None:
    """Remember that the student practised today (streak marathons count these days)."""
    if user.teacher_id is None:
        return
    ref = local_today().isoformat()
    exists = await session.scalar(
        select(PointsEvent.id).where(
            PointsEvent.user_id == user.id, PointsEvent.source == "active", PointsEvent.ref == ref
        )
    )
    if exists:
        return
    session.add(
        PointsEvent(
            teacher_id=user.teacher_id,
            user_id=user.id,
            source="active",
            ref=ref,
            points=0,
            created_at=utcnow(),
        )
    )
    try:
        await session.flush()
    except IntegrityError:
        await session.rollback()


# --- marathon kinds --------------------------------------------------------------------------
# tasks: daily tasks the teacher writes (one day opens per calendar day).
# streak: practise anything N days in a row; nothing to write, the app counts.
# points: who earns the most points between start and end.
# collection: finish one of the teacher's collections (days/units) before the end.
MARATHON_KINDS = ("tasks", "streak", "points", "collection")


def clean_rules(kind: str, rules: dict, collection_ids: set[int]) -> dict:
    if kind not in MARATHON_KINDS:
        raise SectionError("unknown marathon kind")
    days = int(rules.get("days") or 0)
    if kind != "tasks" and not 1 <= days <= 365:
        raise SectionError("days must be between 1 and 365")
    out: dict[str, Any] = {"days": days} if kind != "tasks" else {}
    if kind in ("points", "collection"):
        start = rules.get("start") or local_today().isoformat()
        try:
            out["start"] = date.fromisoformat(str(start)).isoformat()
        except ValueError as exc:
            raise SectionError("bad start date") from exc
    if kind == "collection":
        cid = int(rules.get("collection_id") or 0)
        if cid not in collection_ids:
            raise SectionError("choose one of your collections")
        out["collection_id"] = cid
    return out


def _streak(active: set[date], today: date, since: date) -> int:
    """Days in a row ending today (or yesterday, if today is not done yet)."""
    day = today if today in active else today - timedelta(days=1)
    n = 0
    while day in active and day >= since:
        n += 1
        day -= timedelta(days=1)
    return n


async def marathon_scores(
    session: AsyncSession, marathon: Marathon, entries: list[MarathonEntry], today: date
) -> dict[int, int]:
    """Each participant's number for this marathon (days, points or items learned)."""
    users = [e.user_id for e in entries]
    if not users:
        return {}
    rules = marathon.rules or {}
    if marathon.kind == "tasks":
        return {e.user_id: len(e.done or {}) for e in entries}
    if marathon.kind == "streak":
        rows = (
            await session.execute(
                select(PointsEvent.user_id, PointsEvent.ref).where(
                    PointsEvent.user_id.in_(users), PointsEvent.source == "active"
                )
            )
        ).all()
        active: dict[int, set[date]] = {}
        for uid, ref in rows:
            active.setdefault(uid, set()).add(date.fromisoformat(ref))
        return {
            e.user_id: min(
                int(rules.get("days", 1)), _streak(active.get(e.user_id, set()), today, e.joined_on)
            )
            for e in entries
        }
    start = date.fromisoformat(rules.get("start", today.isoformat()))
    end = start + timedelta(days=int(rules.get("days", 1)))
    tz = ZoneInfo(get_settings().timezone)
    lo = datetime.combine(start, datetime.min.time(), tz)
    hi = datetime.combine(end, datetime.min.time(), tz)
    if marathon.kind == "points":
        rows = (  # type: ignore[assignment]
            await session.execute(
                select(PointsEvent.user_id, func.sum(PointsEvent.points))
                .where(
                    PointsEvent.user_id.in_(users),
                    PointsEvent.created_at >= lo,
                    PointsEvent.created_at < hi,
                )
                .group_by(PointsEvent.user_id)
            )
        ).all()
        got = {uid: int(total or 0) for uid, total in rows}
        return {u: got.get(u, 0) for u in users}
    from app.models import ItemProgress

    rows = (  # type: ignore[assignment]
        await session.execute(
            select(ItemProgress.user_id, func.count(ItemProgress.id))
            .where(
                ItemProgress.user_id.in_(users),
                ItemProgress.collection_id == rules.get("collection_id"),
                ItemProgress.box >= 1,
            )
            .group_by(ItemProgress.user_id)
        )
    ).all()
    got = {uid: int(n) for uid, n in rows}
    return {u: got.get(u, 0) for u in users}


async def marathon_goal(session: AsyncSession, marathon: Marathon, total_days: int) -> int:
    rules = marathon.rules or {}
    if marathon.kind == "tasks":
        return total_days
    if marathon.kind == "streak":
        return int(rules.get("days", 1))
    if marathon.kind == "collection":
        from app.models import CollectionItem

        return int(
            await session.scalar(
                select(func.count(CollectionItem.id)).where(
                    CollectionItem.collection_id == rules.get("collection_id")
                )
            )
            or 0
        )
    return 0  # points: no finish line, the most points wins


def period_start(period: str) -> datetime | None:
    now = utcnow()
    if period == "week":
        return now - timedelta(days=7)
    if period == "month":
        return now - timedelta(days=30)
    return None


async def leaderboard(
    session: AsyncSession, teacher_id: int, period: str, me: User | None, limit: int = 50
) -> dict[str, Any]:
    """Points from practice and marathons, plus lessons and activities completed."""
    since = period_start(period)
    students = {
        u.id: u
        for u in await session.scalars(
            select(User).where(User.teacher_id == teacher_id, User.role != UserRole.ADMIN)
        )
    }
    totals: dict[int, int] = dict.fromkeys(students, 0)

    q = select(PointsEvent.user_id, func.sum(PointsEvent.points)).where(
        PointsEvent.teacher_id == teacher_id
    )
    if since:
        q = q.where(PointsEvent.created_at >= since)
    for uid, pts in (await session.execute(q.group_by(PointsEvent.user_id))).all():
        if uid in totals:
            totals[uid] += int(pts or 0)

    for model, points in ((LessonProgress, LESSON_POINTS), (ActivityProgress, ACTIVITY_POINTS)):
        q2 = select(model.user_id, func.count(model.id)).where(
            model.user_id.in_(list(students)), model.completed_at.is_not(None)
        )
        if since:
            q2 = q2.where(model.completed_at >= since)
        for uid, n in (await session.execute(q2.group_by(model.user_id))).all():
            totals[uid] += int(n) * points

    ranked = sorted(
        ((uid, pts) for uid, pts in totals.items() if pts > 0),
        key=lambda x: (-x[1], students[x[0]].display_name.lower()),
    )
    rows = [
        {
            "rank": i,
            "name": students[uid].display_name or "—",
            "points": pts,
            "me": bool(me and uid == me.id),
        }
        for i, (uid, pts) in enumerate(ranked, 1)
    ]
    mine = next((r for r in rows if r["me"]), None)
    return {"period": period, "rows": rows[:limit], "me": mine}


# --- templates (the admin panel's suggestions) ----------------------------------------------

COURSE_TEMPLATES: list[dict[str, Any]] = [
    {
        "key": "beginner",
        "title": "Beginner (A1) — 12 units",
        "description": "Har bir unit: 1 video dars, so‘zlar, grammatika va mini test.",
        "units": [f"Unit {i}" for i in range(1, 13)],
        "lessons": ["Video lesson", "Vocabulary", "Grammar", "Mini test"],
    },
    {
        "key": "grammar",
        "title": "Grammar course — 8 topics",
        "description": "Har bir mavzu: qoida, mashqlar, test.",
        "units": [f"Topic {i}" for i in range(1, 9)],
        "lessons": ["Rule", "Practice", "Test"],
    },
    {
        "key": "exam",
        "title": "Exam preparation — 6 weeks",
        "description": "Haftalik: o‘qish, tinglash, yozish, gapirish va mock test.",
        "units": [f"Week {i}" for i in range(1, 7)],
        "lessons": ["Reading", "Listening", "Writing", "Speaking", "Mock test"],
    },
]

MARATHON_TEMPLATES: list[dict[str, Any]] = [
    {
        "key": "7",
        "days": 7,
        "title": "7-day starter challenge",
        "tasks": [
            "Learn 10 new words",
            "Write 5 sentences with them",
            "Record a 1-minute voice message",
        ],
    },
    {
        "key": "21",
        "days": 21,
        "title": "21-day habit marathon",
        "tasks": ["15 minutes of practice", "Learn 10 new words", "Read one short text"],
    },
    {
        "key": "30",
        "days": 30,
        "title": "30-day speaking marathon",
        "tasks": [
            "Answer today's speaking question",
            "Shadow a 1-minute audio",
            "Write 3 new phrases",
        ],
    },
]

DAILY_TASK_TIPS = [
    "5–10 daqiqalik vazifa eng yaxshi ishlaydi: o‘quvchi har kuni qaytadi.",
    "Bir kunda 3 xil mashq turi: so‘z + grammatika + gapirish.",
    "Mavzuni o‘quvchining hayotiga bog‘lang (oila, maktab, sevimli ovqat).",
    "Haftaning oxirida takrorlash kuni qo‘ying.",
]
MARATHON_TIPS = [
    "21 yoki 30 kun — odat shakllanishi uchun eng mos davomiylik.",
    "Har kungi vazifa 15 daqiqadan oshmasin.",
    "Sovrin e’lon qiling: birinchi 3 o‘rin yoki marafonni tugatganlarga sertifikat.",
]
PRACTICE_TIPS = [
    "Bir to‘plamda 8–15 ta savol: o‘quvchi charchamaydi.",
    "Turli savol turlarini aralashtiring: test, bo‘sh joy, xatoni topish.",
    "Har bir savolga qisqa izoh yozing — o‘quvchi xatosidan o‘rganadi.",
]

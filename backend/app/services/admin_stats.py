"""Numbers for the web admin panel: one row per student and a full student report."""

from __future__ import annotations

from collections import defaultdict
from datetime import timedelta
from typing import Any

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.time import as_utc, utcnow
from app.models import (
    AccessStatus,
    BattleStat,
    Course,
    CriticalResult,
    Enrollment,
    EnrollmentRequest,
    GymAttempt,
    LessonProgress,
    RequestStatus,
    SpeakingSubmission,
    SubmissionStatus,
    User,
    UserRole,
    VocabProgress,
    WordPathDay,
)
from app.services.access import build_outline, enrollment_is_active, load_course
from app.services.progress import skill_breakdown, skill_scores
from app.services.wordpath import DECK

ACTIVE_DAYS = 7


def _iso(value) -> str | None:  # type: ignore[no-untyped-def]
    return value.isoformat() if value is not None else None


def person(user: User) -> dict[str, Any]:
    return {
        "id": user.id,
        "telegram_id": user.telegram_id,
        "name": user.display_name or str(user.telegram_id),
        "telegram_name": user.full_name,
        "username": user.username,
        "group": user.group_name,
        "access": "approved" if user.is_approved else str(user.access),
        "requested_at": _iso(user.access_requested_at),
        "last_seen_at": _iso(user.last_seen_at),
        "joined_at": _iso(user.created_at),
    }


async def _grouped(session: AsyncSession, query, ids: list[int]) -> dict[int, tuple]:  # type: ignore[no-untyped-def]
    if not ids:
        return {}
    return {row[0]: tuple(row[1:]) for row in (await session.execute(query)).all()}


async def school_students(session: AsyncSession, teacher_id: int) -> list[dict[str, Any]]:
    """Every student of a school with a short summary of all their work."""
    users = list(
        await session.scalars(
            select(User)
            .where(User.teacher_id == teacher_id, User.role != UserRole.ADMIN)
            .order_by(User.group_name, User.real_name, User.first_name)
        )
    )
    ids = [u.id for u in users]
    lessons = await _grouped(
        session,
        select(LessonProgress.user_id, func.count(LessonProgress.id))
        .where(LessonProgress.user_id.in_(ids), LessonProgress.completed_at.is_not(None))
        .group_by(LessonProgress.user_id),
        ids,
    )
    words = await _grouped(
        session,
        select(
            VocabProgress.user_id,
            func.count(VocabProgress.id),
            func.sum(VocabProgress.correct),
            func.sum(VocabProgress.seen),
        )
        .where(VocabProgress.user_id.in_(ids))
        .group_by(VocabProgress.user_id),
        ids,
    )
    path = await _grouped(
        session,
        select(WordPathDay.user_id, func.count(WordPathDay.id))
        .where(WordPathDay.user_id.in_(ids), WordPathDay.deck == DECK)
        .group_by(WordPathDay.user_id),
        ids,
    )
    best_per_day = (
        select(
            SpeakingSubmission.user_id.label("uid"),
            func.max(SpeakingSubmission.score).label("best"),
        )
        .where(
            SpeakingSubmission.user_id.in_(ids),
            SpeakingSubmission.status == SubmissionStatus.EVALUATED,
        )
        .group_by(SpeakingSubmission.user_id, SpeakingSubmission.day)
        .subquery()
    )
    speaking = await _grouped(
        session,
        select(best_per_day.c.uid, func.count(), func.avg(best_per_day.c.best)).group_by(
            best_per_day.c.uid
        ),
        ids,
    )
    gym = await _grouped(
        session,
        select(
            GymAttempt.user_id,
            func.count(GymAttempt.id),
            func.avg(GymAttempt.score),
            func.sum(
                case(
                    (GymAttempt.needs_review.is_(True) & GymAttempt.reviewed_at.is_(None), 1),
                    else_=0,
                )
            ),
        )
        .where(GymAttempt.user_id.in_(ids))
        .group_by(GymAttempt.user_id),
        ids,
    )
    critical = await _grouped(
        session,
        select(CriticalResult.user_id, func.sum(CriticalResult.stars))
        .where(CriticalResult.user_id.in_(ids))
        .group_by(CriticalResult.user_id),
        ids,
    )
    battle = await _grouped(
        session,
        select(BattleStat.user_id, BattleStat.battles, BattleStat.wins, BattleStat.points).where(
            BattleStat.user_id.in_(ids)
        ),
        ids,
    )
    enrolled: dict[int, int] = defaultdict(int)
    if ids:
        for e in await session.scalars(select(Enrollment).where(Enrollment.user_id.in_(ids))):
            if enrollment_is_active(e):
                enrolled[e.user_id] += 1

    rows = []
    for u in users:
        w = words.get(u.id, (0, 0, 0))
        s = speaking.get(u.id, (0, None))
        g = gym.get(u.id, (0, None, 0))
        b = battle.get(u.id, (0, 0, 0))
        rows.append(
            {
                **person(u),
                "courses": enrolled.get(u.id, 0),
                "lessons_done": lessons.get(u.id, (0,))[0],
                "words_seen": w[0] or 0,
                "words_accuracy": round(100 * (w[1] or 0) / w[2]) if w[2] else None,
                "word_path_days": path.get(u.id, (0,))[0],
                "speaking_days": s[0] or 0,
                "speaking_average": round(float(s[1]), 1) if s[1] is not None else None,
                "gym_attempts": g[0] or 0,
                "gym_average": round(float(g[1])) if g[1] is not None else None,
                "gym_to_review": int(g[2] or 0),
                "critical_stars": int(critical.get(u.id, (0,))[0] or 0),
                "battles": b[0] or 0,
                "battle_wins": b[1] or 0,
                "battle_points": b[2] or 0,
            }
        )
    return rows


async def school_overview(session: AsyncSession, teacher_id: int) -> dict[str, Any]:
    students = await school_students(session, teacher_id)
    since = utcnow() - timedelta(days=ACTIVE_DAYS)
    approved = [s for s in students if s["access"] == "approved"]
    pending_requests = await session.scalar(
        select(func.count(EnrollmentRequest.id))
        .join(Course, Course.id == EnrollmentRequest.course_id)
        .where(Course.teacher_id == teacher_id, EnrollmentRequest.status == RequestStatus.PENDING)
    )
    active = [
        s for s in approved if s["last_seen_at"] and as_utc(_parse(s["last_seen_at"])) >= since
    ]
    return {
        "students": len(approved),
        "pending": sum(1 for s in students if s["access"] == AccessStatus.PENDING),
        "active_week": len(active),
        "course_requests": pending_requests or 0,
        "gym_to_review": sum(s["gym_to_review"] for s in approved),
        "speaking_days": sum(s["speaking_days"] for s in approved),
        "lessons_done": sum(s["lessons_done"] for s in approved),
        "top": sorted(
            approved,
            key=lambda s: -(s["lessons_done"] + s["word_path_days"] + s["speaking_days"]),
        )[:5],
        "inactive": [s for s in approved if s not in active][:20],
    }


def _parse(value: str):  # type: ignore[no-untyped-def]
    from datetime import datetime

    return datetime.fromisoformat(value)


async def student_report(session: AsyncSession, user: User, settings: Settings) -> dict[str, Any]:
    """Everything a teacher may want to know about one student."""
    from app.api.routes.gym import _attempt_out, _progress, _user_attempts
    from app.models import Lesson, Unit

    enrollments = {
        e.course_id: e
        for e in await session.scalars(select(Enrollment).where(Enrollment.user_id == user.id))
    }
    started = set(
        await session.scalars(
            select(Unit.course_id)
            .join(Lesson, Lesson.unit_id == Unit.id)
            .join(LessonProgress, LessonProgress.lesson_id == Lesson.id)
            .where(LessonProgress.user_id == user.id)
        )
    )
    courses = []
    for course_id in sorted(set(enrollments) | started):
        course = await load_course(session, teacher_id=user.teacher_id, course_id=course_id)
        if course is None:
            continue
        outline = await build_outline(session, user, course)
        e = enrollments.get(course_id)
        courses.append(
            {
                "id": course.id,
                "slug": course.slug,
                "title": course.title,
                "enrolled": e is not None,
                "active": enrollment_is_active(e) if e else False,
                "expires_at": _iso(e.expires_at) if e else None,
                "completed": outline.completed,
                "total": outline.total,
                "percent": outline.percent,
                "finished": outline.total > 0 and outline.completed >= outline.total,
                "units": [
                    {
                        "number": u.unit.number,
                        "title": u.unit.title,
                        "completed": u.completed,
                        "total": u.total,
                        "percent": round(100 * u.completed / u.total) if u.total else 0,
                    }
                    for u in outline.units
                ],
            }
        )

    from app.api.routes.admin_school import speaking_out

    speaking = [
        speaking_out(s)
        for s in await session.scalars(
            select(SpeakingSubmission)
            .where(SpeakingSubmission.user_id == user.id)
            .order_by(SpeakingSubmission.id.desc())
            .limit(30)
        )
    ]
    path_days = list(
        await session.scalars(
            select(WordPathDay)
            .where(WordPathDay.user_id == user.id, WordPathDay.deck == DECK)
            .order_by(WordPathDay.day)
        )
    )
    critical = [
        {
            "mode": r.mode,
            "game": r.game,
            "best_score": r.best_score,
            "stars": r.stars,
            "attempts": r.attempts,
        }
        for r in await session.scalars(
            select(CriticalResult)
            .where(CriticalResult.user_id == user.id)
            .order_by(CriticalResult.mode, CriticalResult.game)
        )
    ]
    battle = await session.scalar(select(BattleStat).where(BattleStat.user_id == user.id))
    attempts = await _user_attempts(session, user.id)
    words = (
        await session.execute(
            select(
                func.count(VocabProgress.id),
                func.sum(VocabProgress.correct),
                func.sum(VocabProgress.seen),
            ).where(VocabProgress.user_id == user.id)
        )
    ).one()
    return {
        "student": person(user),
        "skills": await skill_scores(session, user),
        "skill_breakdown": await skill_breakdown(session, user),
        "courses": courses,
        "words": {
            "seen": words[0] or 0,
            "accuracy": round(100 * (words[1] or 0) / words[2]) if words[2] else None,
        },
        "word_path": [
            {
                "day": d.day,
                "correct": d.correct,
                "total": d.total,
                "date": d.local_date.isoformat(),
            }
            for d in path_days
        ],
        "speaking": speaking,
        "gym": {
            "progress": _progress(attempts),
            "attempts": [_attempt_out(a) for a in attempts[:30]],
        },
        "critical": critical,
        "battle": (
            {
                "battles": battle.battles,
                "wins": battle.wins,
                "robot_wins": battle.robot_wins,
                "losses": battle.losses,
                "draws": battle.draws,
                "points": battle.points,
                "best_score": battle.best_score,
            }
            if battle
            else None
        ),
    }

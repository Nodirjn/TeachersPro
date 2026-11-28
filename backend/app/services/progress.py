from __future__ import annotations

from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time import utcnow
from app.models import Activity, ActivityKind, ActivityProgress, Lesson, LessonProgress, User
from app.services.speaking import average_score
from app.services.vocab import vocabulary_accuracy

# Skills shown on the "My Progress" screen, and the activity kinds that feed each one.
SKILL_SOURCES: dict[str, set[ActivityKind]] = {
    "vocabulary": {ActivityKind.VOCABULARY},
    "grammar": {ActivityKind.GRAMMAR, ActivityKind.QUIZ},
    "listening": {ActivityKind.LISTENING},
    "reading": {ActivityKind.READING},
    "speaking": {ActivityKind.SPEAKING},
    "writing": {ActivityKind.WRITING},
}


async def _get_or_create_lesson_progress(
    session: AsyncSession, user: User, lesson: Lesson
) -> LessonProgress:
    progress = await session.scalar(
        select(LessonProgress).where(
            LessonProgress.user_id == user.id, LessonProgress.lesson_id == lesson.id
        )
    )
    if progress is None:
        progress = LessonProgress(
            user_id=user.id, lesson_id=lesson.id, position_seconds=0, watched_seconds=0
        )
        session.add(progress)
    return progress


async def record_watch(
    session: AsyncSession,
    user: User,
    lesson: Lesson,
    *,
    position_seconds: int,
    watched_seconds: int,
    complete_ratio: float,
) -> LessonProgress:
    """Store playback position. A lesson is completed once enough of the video was watched.

    `watched_seconds` only ever grows, so seeking backwards never loses progress.
    """
    progress = await _get_or_create_lesson_progress(session, user, lesson)
    duration = max(lesson.duration_seconds, 0)
    watched = max(progress.watched_seconds or 0, min(watched_seconds, duration or watched_seconds))
    progress.watched_seconds = watched
    progress.position_seconds = max(0, min(position_seconds, duration or position_seconds))
    if progress.completed_at is None and duration and watched >= duration * complete_ratio:
        progress.completed_at = utcnow()
    await session.commit()
    await session.refresh(progress)
    return progress


async def mark_lesson_complete(session: AsyncSession, user: User, lesson: Lesson) -> LessonProgress:
    """For lessons without a video: completing them is an explicit action."""
    progress = await _get_or_create_lesson_progress(session, user, lesson)
    if progress.completed_at is None:
        progress.completed_at = utcnow()
    await session.commit()
    await session.refresh(progress)
    return progress


async def record_activity(
    session: AsyncSession, user: User, activity: Activity, score: float
) -> ActivityProgress:
    progress = await session.scalar(
        select(ActivityProgress).where(
            ActivityProgress.user_id == user.id, ActivityProgress.activity_id == activity.id
        )
    )
    if progress is None:
        progress = ActivityProgress(user_id=user.id, activity_id=activity.id, score=0, attempts=0)
        session.add(progress)
    progress.attempts = (progress.attempts or 0) + 1
    progress.score = max(progress.score or 0, score)
    if progress.completed_at is None:
        progress.completed_at = utcnow()
    await session.commit()
    await session.refresh(progress)
    return progress


async def skill_scores(session: AsyncSession, user: User) -> dict[str, int | None]:
    """Average best score per skill, as a percentage. `None` = no data yet."""
    rows = await session.execute(
        select(Activity.kind, ActivityProgress.score)
        .join(Activity, Activity.id == ActivityProgress.activity_id)
        .where(ActivityProgress.user_id == user.id)
    )
    by_kind: dict[str, list[float]] = defaultdict(list)
    for kind, score in rows:
        by_kind[str(kind)].append(score)

    # Daily speaking task results count towards the Speaking skill.
    daily_speaking = await average_score(session, user)
    word_games = await vocabulary_accuracy(session, user)
    grammar_tests = await _grammar_topic_scores(session, user)

    result: dict[str, int | None] = {}
    for skill, kinds in SKILL_SOURCES.items():
        scores = [s for kind in kinds for s in by_kind.get(str(kind), [])]
        if skill == "speaking" and daily_speaking is not None:
            scores.append(daily_speaking)
        if skill == "vocabulary" and word_games is not None:
            scores.append(word_games)
        if skill == "grammar":
            scores.extend(grammar_tests.values())
        result[skill] = round(100 * sum(scores) / len(scores)) if scores else None
    return result


async def _grammar_topic_scores(session: AsyncSession, user: User) -> dict[str, float]:
    """Best mini test of each Enterprise 3 Grammar topic, as 0..1 (feeds the Grammar skill)."""
    from app.models import GrammarResult

    rows = await session.scalars(
        select(GrammarResult).where(GrammarResult.user_id == user.id, GrammarResult.kind == "topic")
    )
    return {r.ref: r.best / 100 for r in rows}


DECK_NAMES = {"enterprise3": "Enterprise 3", "beginner1000": "Beginner 1000"}


def _part(group: str, label: str, percent, done=None, total=None, unit="mashq") -> dict:  # type: ignore[no-untyped-def]
    return {
        "group": group,
        "label": label,
        "percent": None if percent is None else round(percent),
        "done": done,
        "total": total,
        "unit": unit,
        "finished": bool(total) and done is not None and done >= total,
    }


async def skill_breakdown(session: AsyncSession, user: User) -> dict[str, dict]:
    """Where each skill's number comes from, unit by unit. Only units (days, books) the
    student has actually worked on are listed, never the untouched ones. The "overall"
    value is the same number the student sees in the app (Progress → Skills)."""
    from sqlalchemy import func

    from app.models import (
        Course,
        ReadingAssignment,
        ReadingProgress,
        SpeakingSubmission,
        SubmissionStatus,
        Unit,
        VocabProgress,
        VocabWord,
    )

    overall = await skill_scores(session, user)
    parts: dict[str, list[dict]] = defaultdict(list)

    # 1. Course units: average best score of the activities done in each unit.
    done = {
        activity_id: score
        for activity_id, score in await session.execute(
            select(ActivityProgress.activity_id, ActivityProgress.score).where(
                ActivityProgress.user_id == user.id
            )
        )
    }
    unit_ids = set(
        await session.scalars(
            select(Lesson.unit_id)
            .join(Activity, Activity.lesson_id == Lesson.id)
            .where(Activity.id.in_(list(done) or [0]))
        )
    )
    rows = await session.execute(
        select(Course.title, Unit.id, Unit.number, Unit.title, Activity.id, Activity.kind)
        .join(Unit, Unit.course_id == Course.id)
        .join(Lesson, Lesson.unit_id == Unit.id)
        .join(Activity, Activity.lesson_id == Lesson.id)
        .where(Unit.id.in_(unit_ids or {0}))
        .order_by(Course.position, Course.id, Unit.position, Unit.number)
    )
    kind_to_skill = {str(k): s for s, kinds in SKILL_SOURCES.items() for k in kinds}
    per: dict[str, dict[int, dict]] = defaultdict(dict)
    for course_title, unit_id, number, title, activity_id, kind in rows:
        skill = kind_to_skill.get(str(kind))
        if skill is None:
            continue
        item = per[skill].setdefault(
            unit_id,
            {"group": course_title, "label": f"Unit {number}: {title}", "scores": [], "total": 0},
        )
        item["total"] += 1
        if activity_id in done:
            item["scores"].append(done[activity_id])
    for skill, units in per.items():
        for u in units.values():
            if u["scores"]:  # only units the student has worked in
                parts[skill].append(
                    _part(
                        u["group"],
                        u["label"],
                        100 * sum(u["scores"]) / len(u["scores"]),
                        len(u["scores"]),
                        u["total"],
                    )
                )

    # 2. Word games: one line per deck unit (Enterprise 3 unit, Beginner 1000 day).
    sizes = {
        (deck, unit): n
        for deck, unit, n in await session.execute(
            select(VocabWord.deck, VocabWord.unit, func.count(VocabWord.id))
            .where(VocabWord.teacher_id == user.teacher_id)
            .group_by(VocabWord.deck, VocabWord.unit)
        )
    }
    vocab_rows = await session.execute(
        select(
            VocabWord.deck,
            VocabWord.unit,
            func.count(VocabProgress.id),
            func.sum(VocabProgress.correct),
            func.sum(VocabProgress.seen),
        )
        .join(VocabWord, VocabWord.id == VocabProgress.word_id)
        .where(VocabProgress.user_id == user.id)
        .group_by(VocabWord.deck, VocabWord.unit)
        .order_by(VocabWord.deck.desc(), VocabWord.unit)
    )
    for deck, unit, words, correct, seen in vocab_rows:
        name = DECK_NAMES.get(deck, deck)
        label = f"{unit}-kun" if deck == "beginner1000" else f"Unit {unit}"
        parts["vocabulary"].append(
            _part(
                name,
                label,
                100 * (correct or 0) / seen if seen else None,
                words,
                sizes.get((deck, unit)),
                "so'z",
            )
        )

    # 3. Daily speaking: one line per day (teacher's mark wins over the AI score).
    speaking_rows = await session.execute(
        select(
            SpeakingSubmission.day,
            func.max(SpeakingSubmission.score),
            func.max(SpeakingSubmission.teacher_score),
            func.max(SpeakingSubmission.prompt_title),
        )
        .where(
            SpeakingSubmission.user_id == user.id,
            SpeakingSubmission.status == SubmissionStatus.EVALUATED,
        )
        .group_by(SpeakingSubmission.day)
        .order_by(SpeakingSubmission.day)
    )
    for day, best, teacher, topic in speaking_rows:
        score = teacher if teacher is not None else best
        parts["speaking"].append(
            _part(
                "Daily speaking",
                f"{day:%d.%m} · {topic}",
                None if score is None else 10 * score,
            )
        )

    # 4. Enterprise 3 Grammar: per unit, the topics tested and their average best score.
    topic_scores = await _grammar_topic_scores(session, user)
    if topic_scores:
        from app.services import grammar

        try:
            book = grammar.load()
        except (OSError, ValueError):
            book = None
        for u in book.units if book else []:
            ids = [t["id"] for t in u["topics"]]
            done_ids = [i for i in ids if i in topic_scores]
            if done_ids:
                parts["grammar"].append(
                    _part(
                        "Enterprise 3 Grammar (mini testlar)",
                        f"Unit {u['unit']}: {u['title']}",
                        100 * sum(topic_scores[i] for i in done_ids) / len(done_ids),
                        len(done_ids),
                        len(ids),
                        "mavzu",
                    )
                )

    # Irregular verbs (Mini App → Grammar → Irregular verbs).
    from app.services import verbs as verb_service

    verbs_done = await verb_service.summary(session, user)
    if verbs_done:
        parts["grammar"].append(
            _part(
                "Irregular verbs",
                f"Yodlangan fe'llar: {verbs_done['mastered']}/{verbs_done['total']}",
                verbs_done["accuracy"],
                verbs_done["mastered"],
                verbs_done["total"],
                "fe'l",
            )
        )

    # 5. PDF books (Reading): pages read of the pages given.
    reading_rows = await session.execute(
        select(ReadingProgress, ReadingAssignment)
        .join(ReadingAssignment, ReadingAssignment.id == ReadingProgress.assignment_id)
        .where(ReadingProgress.user_id == user.id)
        .order_by(ReadingProgress.id)
    )
    for progress, assignment in reading_rows:
        pages = assignment.end_page - assignment.start_page + 1
        read = len(
            {
                p
                for p in (progress.viewed_pages or [])
                if assignment.start_page <= int(p) <= assignment.end_page
            }
        )
        if not read:
            continue
        parts["reading"].append(
            _part(
                "Kitoblar (PDF) — ko'nikma foiziga kirmaydi",
                assignment.material.title,
                100 * read / pages if pages else None,
                read,
                pages,
                "bet",
            )
        )

    return {
        skill: {"overall": overall.get(skill), "parts": parts.get(skill, [])}
        for skill in SKILL_SOURCES
    }

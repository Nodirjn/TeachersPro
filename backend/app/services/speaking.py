"""Daily speaking task: today's topic, attempts, streaks and the weekly calendar."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import yaml
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.time import as_utc, utcnow
from app.models import SpeakingSubmission, SubmissionStatus, User

LEVELS = ("A2", "B1", "B2", "C1")
DEFAULT_LEVEL = "A2"


@dataclass(frozen=True, slots=True)
class SpeakingPrompt:
    title: str
    text: str
    questions: tuple[str, ...] = ()
    level: str = DEFAULT_LEVEL

    def with_level(self, level: str) -> SpeakingPrompt:
        return SpeakingPrompt(self.title, self.text, self.questions, level)


@dataclass(frozen=True, slots=True)
class PromptBook:
    start_date: date
    prompts: tuple[SpeakingPrompt, ...]

    def for_day(self, day: date) -> SpeakingPrompt:
        index = (day - self.start_date).days % len(self.prompts)
        return self.prompts[index]


_cache: dict[Path, tuple[float, PromptBook]] = {}


def load_prompts(path: Path) -> PromptBook:
    """Read the topics file, re-reading it only when it changes on disk."""
    mtime = path.stat().st_mtime
    cached = _cache.get(path)
    if cached and cached[0] == mtime:
        return cached[1]
    data: dict[str, Any] = yaml.safe_load(path.read_text(encoding="utf-8"))
    prompts = tuple(
        SpeakingPrompt(
            title=str(p["title"]),
            text=str(p["prompt"]),
            questions=tuple(str(q) for q in p.get("questions") or ()),
        )
        for p in data["prompts"]
    )
    if not prompts:
        raise ValueError(f"{path}: no speaking prompts")
    start = data.get("start_date") or date(2026, 1, 5)
    book = PromptBook(start_date=start, prompts=prompts)
    _cache[path] = (mtime, book)
    return book


def today(settings: Settings, now: datetime | None = None) -> date:
    now = now or datetime.now(ZoneInfo(settings.timezone))
    return now.astimezone(ZoneInfo(settings.timezone)).date()


def bank_prompt(settings: Settings, day: date, level: str = DEFAULT_LEVEL) -> SpeakingPrompt:
    """Topic from the YAML bank: the fallback when AI can't generate one."""
    return load_prompts(settings.speaking_prompts_path).for_day(day).with_level(level)


# --- Submissions -------------------------------------------------------------

# A check that hasn't finished within this time is treated as lost (e.g. a restart).
STALE_PENDING = timedelta(minutes=5)


def counts_as_attempt(submission: SpeakingSubmission, now: datetime) -> bool:
    """Evaluated answers count; failed ones and checks that got stuck don't."""
    if submission.status == SubmissionStatus.EVALUATED:
        return True
    return (
        submission.status == SubmissionStatus.PENDING
        and now - as_utc(submission.created_at) < STALE_PENDING
    )


async def submissions_on(session: AsyncSession, user: User, day: date) -> list[SpeakingSubmission]:
    rows = await session.scalars(
        select(SpeakingSubmission)
        .where(SpeakingSubmission.user_id == user.id, SpeakingSubmission.day == day)
        .order_by(SpeakingSubmission.id.desc())
    )
    return list(rows)


async def attempts_on(session: AsyncSession, user: User, day: date) -> int:
    now = utcnow()
    return sum(counts_as_attempt(s, now) for s in await submissions_on(session, user, day))


async def already_received(session: AsyncSession, user: User, file_id: str) -> bool:
    """The same voice message must never be evaluated (or counted) twice."""
    found = await session.scalar(
        select(SpeakingSubmission.id).where(
            SpeakingSubmission.user_id == user.id,
            SpeakingSubmission.telegram_file_id == file_id,
            SpeakingSubmission.status != SubmissionStatus.FAILED,
        )
    )
    return found is not None


async def create_submission(
    session: AsyncSession,
    user: User,
    day: date,
    prompt: SpeakingPrompt,
    file_id: str,
    duration_seconds: int,
) -> SpeakingSubmission:
    submission = SpeakingSubmission(
        user_id=user.id,
        day=day,
        level=prompt.level,
        prompt_title=prompt.title,
        prompt_text=prompt.text,
        telegram_file_id=file_id,
        duration_seconds=duration_seconds,
        status=SubmissionStatus.PENDING,
    )
    session.add(submission)
    await session.commit()
    await session.refresh(submission)
    return submission


async def save_evaluation(
    session: AsyncSession,
    submission: SpeakingSubmission,
    *,
    provider: str,
    score: float,
    transcript: str,
    feedback: dict[str, Any],
) -> None:
    submission.status = SubmissionStatus.EVALUATED
    submission.provider = provider
    submission.score = score
    submission.transcript = transcript
    submission.feedback = feedback
    await session.commit()


async def mark_failed(session: AsyncSession, submission: SpeakingSubmission) -> None:
    submission.status = SubmissionStatus.FAILED
    await session.commit()


# --- Progress ----------------------------------------------------------------


@dataclass(slots=True)
class DayStatus:
    day: date
    done: bool
    is_today: bool
    is_future: bool


@dataclass(slots=True)
class SpeakingStats:
    day: date
    prompt: SpeakingPrompt
    attempts_used: int
    best_score: float | None
    streak: int
    week: list[DayStatus]
    latest: SpeakingSubmission | None


async def _done_days(session: AsyncSession, user: User, since: date) -> set[date]:
    rows = await session.scalars(
        select(SpeakingSubmission.day)
        .where(
            SpeakingSubmission.user_id == user.id,
            SpeakingSubmission.status == SubmissionStatus.EVALUATED,
            SpeakingSubmission.day >= since,
        )
        .distinct()
    )
    return set(rows)


def streak_from(done: set[date], day: date) -> int:
    """Consecutive completed days ending today (or yesterday, if today isn't done yet)."""
    cursor = day if day in done else day - timedelta(days=1)
    streak = 0
    while cursor in done:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


async def stats(
    session: AsyncSession, user: User, settings: Settings, prompt: SpeakingPrompt
) -> SpeakingStats:
    day = today(settings)
    done = await _done_days(session, user, day - timedelta(days=400))
    monday = day - timedelta(days=day.weekday())
    week = [
        DayStatus(d, d in done, d == day, d > day)
        for d in (monday + timedelta(days=i) for i in range(7))
    ]
    todays = await submissions_on(session, user, day)
    now = utcnow()
    scores = [s.score for s in todays if s.score is not None]
    latest = await session.scalar(
        select(SpeakingSubmission)
        .where(
            SpeakingSubmission.user_id == user.id,
            SpeakingSubmission.status == SubmissionStatus.EVALUATED,
        )
        .order_by(SpeakingSubmission.id.desc())
        .limit(1)
    )
    return SpeakingStats(
        day=day,
        prompt=prompt,
        attempts_used=sum(counts_as_attempt(s, now) for s in todays),
        best_score=max(scores) if scores else None,
        streak=streak_from(done, day),
        week=week,
        latest=latest,
    )


async def average_score(session: AsyncSession, user: User) -> float | None:
    """Mean of the best score of each day, as 0..1 (feeds the Speaking skill bar)."""
    best_per_day = (
        select(func.max(SpeakingSubmission.score).label("best"))
        .where(
            SpeakingSubmission.user_id == user.id,
            SpeakingSubmission.status == SubmissionStatus.EVALUATED,
        )
        .group_by(SpeakingSubmission.day)
        .subquery()
    )
    value = await session.scalar(select(func.avg(best_per_day.c.best)))
    return None if value is None else float(value) / 10

"""Beginner 1000: a 100-day path of 10 new words a day, with spaced review.

Each day is played in the Mini App as a chain of short exercises (flashcards, listening,
two quizzes, fill the gap, dictation, review). The server decides which days are open,
which words are reviewed and who gets the premium exercises.

Review follows the 1-3-7 rule: day *d* repeats the words of days d-1, d-3 and d-7, plus
words the student keeps getting wrong. The free version reviews only day d-1.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Enrollment,
    User,
    UserRole,
    VocabProgress,
    VocabWord,
    WordPathDay,
)
from app.services.access import enrollment_is_active

DECK = "beginner1000"
TITLE = "Beginner 1000"
WORDS_PER_DAY = 10
REVIEW_OFFSETS = (1, 3, 7)
FREE_REVIEW_OFFSETS = (1,)
MAX_MISTAKES = 10
FREE_NEW_DAYS_PER_DATE = 1


class PathError(ValueError):
    """The requested day is not open for this student."""


@dataclass
class PathState:
    total_days: int
    total_words: int
    completed: dict[int, WordPathDay]
    current_day: int
    can_start_new: bool
    streak: int
    premium: bool
    topics: list[tuple[str, int, int]] = field(default_factory=list)  # name, total, learned

    @property
    def finished(self) -> bool:
        return len(self.completed) >= self.total_days

    @property
    def learned(self) -> int:
        return min(self.total_words, len(self.completed) * WORDS_PER_DAY)


async def is_premium(session: AsyncSession, user: User) -> bool:
    """Admins and students with an active course enrollment get every exercise."""
    if user.role == UserRole.ADMIN:
        return True
    enrollments = await session.scalars(select(Enrollment).where(Enrollment.user_id == user.id))
    return any(enrollment_is_active(e) for e in enrollments)


async def _words_by_day(
    session: AsyncSession, teacher_id: int | None
) -> dict[int, list[VocabWord]]:
    days: dict[int, list[VocabWord]] = defaultdict(list)
    rows = await session.scalars(
        select(VocabWord)
        .where(VocabWord.deck == DECK, VocabWord.teacher_id == teacher_id)
        .order_by(VocabWord.position)
    )
    for word in rows:
        days[word.unit].append(word)
    return days


def streak_from(dates: set[date], today: date) -> int:
    """Days in a row with at least one finished path day, counting back from today.

    A streak survives until the end of today, so yesterday's streak still shows in the
    morning before the student has played.
    """
    cursor = today if today in dates else today - timedelta(days=1)
    streak = 0
    while cursor in dates:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


async def get_state(session: AsyncSession, user: User, today: date) -> PathState:
    days = await _words_by_day(session, user.teacher_id)
    total_days = max(days) if days else 0
    rows = await session.scalars(
        select(WordPathDay).where(WordPathDay.user_id == user.id, WordPathDay.deck == DECK)
    )
    completed = {row.day: row for row in rows}
    premium = await is_premium(session, user)

    current = 1
    while current in completed:
        current += 1
    new_today = sum(1 for row in completed.values() if row.local_date == today)
    can_start_new = current <= total_days and (premium or new_today < FREE_NEW_DAYS_PER_DATE)

    topic_total: dict[str, int] = defaultdict(int)
    topic_learned: dict[str, int] = defaultdict(int)
    order: list[str] = []
    for day in sorted(days):
        for word in days[day]:
            if word.topic not in topic_total:
                order.append(word.topic)
            topic_total[word.topic] += 1
            if day in completed:
                topic_learned[word.topic] += 1

    return PathState(
        total_days=total_days,
        total_words=sum(len(w) for w in days.values()),
        completed=completed,
        current_day=min(current, total_days) if total_days else 1,
        can_start_new=can_start_new,
        streak=streak_from({row.local_date for row in completed.values()}, today),
        premium=premium,
        topics=[(t, topic_total[t], topic_learned[t]) for t in order if t],
    )


async def build_session(
    session: AsyncSession, user: User, day: int, today: date
) -> tuple[PathState, list[int], list[int]]:
    """Word ids for a day: its 10 new words and the words to review with them."""
    state = await get_state(session, user, today)
    if day < 1 or day > state.total_days:
        raise PathError("Unknown day")
    if day not in state.completed and (day != state.current_day or not state.can_start_new):
        raise PathError("This day is not open yet")

    days = await _words_by_day(session, user.teacher_id)
    new_ids = [w.id for w in days[day]]
    offsets = REVIEW_OFFSETS if state.premium else FREE_REVIEW_OFFSETS
    review: list[int] = []
    for offset in offsets:
        review.extend(w.id for w in days.get(day - offset, []))

    # Words this student keeps missing, from days already reached.
    reached = {w.id for d, words in days.items() if d < day for w in words}
    mistakes = await session.scalars(
        select(VocabProgress)
        .where(
            VocabProgress.user_id == user.id,
            VocabProgress.word_id.in_(reached),
            VocabProgress.wrong > 0,
            VocabProgress.streak == 0,
        )
        .order_by(VocabProgress.wrong.desc())
        .limit(MAX_MISTAKES)
    )
    seen = set(review) | set(new_ids)
    for record in mistakes:
        if record.word_id not in seen:
            review.append(record.word_id)
            seen.add(record.word_id)
    return state, new_ids, review


async def complete_day(
    session: AsyncSession, user: User, day: int, correct: int, total: int, today: date
) -> PathState:
    state = await get_state(session, user, today)
    record = state.completed.get(day)
    if record is None:
        if day != state.current_day or not state.can_start_new:
            raise PathError("This day is not open yet")
        record = WordPathDay(
            user_id=user.id, deck=DECK, day=day, correct=0, total=0, local_date=today
        )
        session.add(record)
    # Keep the best run, judged by share of correct answers.
    old = record.correct / record.total if record.total else -1
    if total and correct / total >= old:
        record.correct, record.total = min(correct, total), total
    await session.commit()
    return await get_state(session, user, today)

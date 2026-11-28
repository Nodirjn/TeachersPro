"""One AI-generated speaking topic per day and CEFR level, stored so everyone gets the same."""

from __future__ import annotations

import asyncio
import logging
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.db.session import SessionFactory
from app.models import SpeakingTopic
from app.services.speaking import LEVELS, SpeakingPrompt, bank_prompt, today
from app.services.speaking_ai import AllProvidersFailed, generate_topic

log = logging.getLogger(__name__)

# Prevents two requests generating the same day's topic at the same moment.
_locks: dict[tuple[date, str], asyncio.Lock] = {}


def _to_prompt(topic: SpeakingTopic) -> SpeakingPrompt:
    return SpeakingPrompt(
        title=topic.title,
        text=topic.prompt,
        questions=tuple(topic.questions or ()),
        level=topic.level,
    )


async def _shared_id(session: AsyncSession) -> int:
    """Daily AI topics are shared by every school (kept under the default teacher)."""
    from app.services.teachers import get_default

    return (await get_default(session)).id


async def _stored(session: AsyncSession, day: date, level: str) -> SpeakingTopic | None:
    return await session.scalar(
        select(SpeakingTopic).where(
            SpeakingTopic.day == day,
            SpeakingTopic.level == level,
            SpeakingTopic.teacher_id == await _shared_id(session),
            SpeakingTopic.own.is_(False),
        )
    )


async def own_topic(
    session: AsyncSession, teacher_id: int, day: date, level: str
) -> SpeakingTopic | None:
    """A topic the teacher wrote in the admin panel for this day and level."""
    return await session.scalar(
        select(SpeakingTopic).where(
            SpeakingTopic.day == day,
            SpeakingTopic.level == level,
            SpeakingTopic.teacher_id == teacher_id,
            SpeakingTopic.own.is_(True),
        )
    )


async def get_topic(
    session: AsyncSession,
    settings: Settings,
    day: date,
    level: str,
    teacher_id: int | None = None,
) -> SpeakingPrompt:
    if level not in LEVELS:
        level = LEVELS[0]
    if teacher_id is not None and (mine := await own_topic(session, teacher_id, day, level)):
        return _to_prompt(mine)
    if topic := await _stored(session, day, level):
        return _to_prompt(topic)

    lock = _locks.setdefault((day, level), asyncio.Lock())
    async with lock:
        if topic := await _stored(session, day, level):
            return _to_prompt(topic)

        recent = await session.scalars(
            select(SpeakingTopic.title)
            .where(
                SpeakingTopic.level == level,
                SpeakingTopic.day >= day - timedelta(days=45),
                SpeakingTopic.own.is_(False),
            )
            .order_by(SpeakingTopic.day.desc())
        )
        try:
            prompt, provider = await asyncio.wait_for(
                generate_topic(settings, level, day.isoformat(), list(recent)),
                timeout=settings.topic_timeout_seconds,
            )
            source = f"ai:{provider}"
        except (AllProvidersFailed, TimeoutError):
            log.warning("No AI topic for %s %s; using the topic bank", day, level)
            prompt, source = bank_prompt(settings, day, level), "bank"

        session.add(
            SpeakingTopic(
                teacher_id=await _shared_id(session),
                day=day,
                level=level,
                title=prompt.title,
                prompt=prompt.text,
                questions=list(prompt.questions),
                source=source,
            )
        )
        try:
            await session.commit()
        except IntegrityError:  # another worker saved it first
            await session.rollback()
            if topic := await _stored(session, day, level):
                return _to_prompt(topic)
        _locks.pop((day, level), None)
        return prompt


async def prepare_topics(settings: Settings) -> None:
    """Make sure today's and tomorrow's topics exist for every level."""
    first = today(settings)
    for day in (first, first + timedelta(days=1)):
        for level in LEVELS:
            async with SessionFactory() as session:
                await get_topic(session, settings, day, level)


async def keep_topics_ready(settings: Settings, every_seconds: float = 1800) -> None:
    """Background loop, so a student never waits for the AI to write a topic."""
    while True:
        try:
            await prepare_topics(settings)
        except Exception:
            log.exception("Preparing speaking topics failed")
        await asyncio.sleep(every_seconds)

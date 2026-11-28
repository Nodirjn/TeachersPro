"""Lesson videos stored in Telegram.

The teacher sends a video to the bot with a caption such as ``enterprise-a2 3 3``
(course slug, unit number, lesson number). The bot keeps Telegram's ``file_id``;
the file itself never touches our server. Students ask the Mini App for the video
and the bot sends it to them with ``protect_content`` (no forwarding or saving).
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Course, Lesson, Unit, VideoProvider

_CAPTION = re.compile(r"^\s*([a-z0-9][a-z0-9-]*)\s+(\d+)\s*[\s.:/-]\s*(\d+)\s*$", re.IGNORECASE)


@dataclass(frozen=True, slots=True)
class LessonAddress:
    course_slug: str
    unit_number: int
    lesson_number: int

    def __str__(self) -> str:
        return f"{self.course_slug} {self.unit_number} {self.lesson_number}"


def parse_caption(caption: str | None) -> LessonAddress | None:
    """`enterprise-a2 3 3`, `enterprise-a2 3.3` and `Enterprise-A2 3/3` are all accepted."""
    match = _CAPTION.match(caption or "")
    if match is None:
        return None
    slug, unit, lesson = match.groups()
    return LessonAddress(slug.lower(), int(unit), int(lesson))


async def find_lesson(
    session: AsyncSession, address: LessonAddress, teacher_id: int | None = None
) -> Lesson | None:
    if teacher_id is None:
        from app.services.teachers import get_default

        teacher_id = (await get_default(session)).id
    return await session.scalar(
        select(Lesson)
        .join(Unit, Unit.id == Lesson.unit_id)
        .join(Course, Course.id == Unit.course_id)
        .where(
            Course.teacher_id == teacher_id,
            Course.slug == address.course_slug,
            Unit.number == address.unit_number,
            Lesson.number == address.lesson_number,
        )
    )


async def attach_telegram_video(
    session: AsyncSession, lesson: Lesson, file_id: str, duration_seconds: int
) -> Lesson:
    lesson.video_provider = VideoProvider.TELEGRAM
    lesson.video_id = file_id
    lesson.duration_seconds = max(0, duration_seconds)
    await session.commit()
    return lesson


async def detach_video(session: AsyncSession, lesson: Lesson) -> None:
    lesson.video_provider = VideoProvider.NONE
    lesson.video_id = None
    lesson.duration_seconds = 0
    await session.commit()

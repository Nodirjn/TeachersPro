"""Teacher announcements: a message sent to students through the school's bot."""

from __future__ import annotations

import asyncio
import html
import logging

from aiogram import Bot
from aiogram.exceptions import TelegramAPIError, TelegramRetryAfter
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.time import utcnow
from app.models import AccessStatus, Announcement, User, UserRole

log = logging.getLogger(__name__)

TEXT_MAX = 3500
PAUSE_S = 0.05  # Telegram allows about 30 messages a second per bot


class AnnouncementError(ValueError):
    pass


async def recipients(
    session: AsyncSession,
    teacher_id: int,
    target: str,
    group_name: str | None = None,
    student_ids: list[int] | None = None,
) -> list[User]:
    query = select(User).where(
        User.teacher_id == teacher_id,
        User.role != UserRole.ADMIN,
        User.access == AccessStatus.APPROVED,
    )
    if target == "class":
        if not group_name:
            raise AnnouncementError("Sinfni tanlang")
        query = query.where(User.group_name == group_name)
    elif target == "students":
        if not student_ids:
            raise AnnouncementError("O'quvchilarni tanlang")
        query = query.where(User.id.in_(student_ids))
    elif target != "all":
        raise AnnouncementError("Unknown target")
    return list(await session.scalars(query))


def message_text(text: str, teacher_name: str) -> str:
    return f"📢 <b>{html.escape(teacher_name)}</b>\n\n{html.escape(text.strip())}"


async def deliver(
    factory: async_sessionmaker[AsyncSession],
    bot: Bot,
    announcement_id: int,
    chat_ids: list[int],
    text: str,
) -> None:
    """Send in the background and keep the counters up to date."""
    delivered = failed = 0

    async def save(done: bool = False) -> None:
        async with factory() as session:
            item = await session.get(Announcement, announcement_id)
            if item is not None:
                item.delivered, item.failed = delivered, failed
                if done:
                    item.status = "done"
                    item.finished_at = utcnow()
                await session.commit()

    for n, chat_id in enumerate(chat_ids, 1):
        for _ in range(3):
            try:
                await bot.send_message(chat_id, text)
                delivered += 1
                break
            except TelegramRetryAfter as exc:
                await asyncio.sleep(exc.retry_after + 1)
            except TelegramAPIError:
                failed += 1  # blocked the bot, deleted the chat, …
                break
        else:
            failed += 1
        await asyncio.sleep(PAUSE_S)
        if n % 25 == 0:
            await save()
    await save(done=True)

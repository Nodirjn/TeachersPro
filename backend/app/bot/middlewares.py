from collections.abc import Awaitable, Callable
from typing import Any

from aiogram import BaseMiddleware
from aiogram.types import TelegramObject

from app.bot.registry import registry
from app.db.session import SessionFactory
from app.models import Teacher
from app.services import teachers


class DbSessionMiddleware(BaseMiddleware):
    """Gives every handler its own `session` and the `teacher` whose bot got the update."""

    async def __call__(
        self,
        handler: Callable[[TelegramObject, dict[str, Any]], Awaitable[Any]],
        event: TelegramObject,
        data: dict[str, Any],
    ) -> Any:
        async with SessionFactory() as session:
            data["session"] = session
            teacher_id = registry.teacher_id_for(data.get("bot"))
            teacher = await session.get(Teacher, teacher_id) if teacher_id else None
            data["teacher"] = teacher or await teachers.get_default(session)
            return await handler(event, data)

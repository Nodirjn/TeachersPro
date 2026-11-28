from aiogram.filters import BaseFilter
from aiogram.types import CallbackQuery, Message

from app.models import Teacher
from app.services import teachers


class IsAdmin(BaseFilter):
    """The sender runs the school whose bot received the message."""

    async def __call__(
        self, event: Message | CallbackQuery, teacher: Teacher | None = None
    ) -> bool:
        user = event.from_user
        return user is not None and user.id in teachers.admin_ids(teacher)

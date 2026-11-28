from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import TelegramUser
from app.models import Teacher, User, UserRole
from app.services import teachers
from app.services.languages import UI_LANGUAGES

SUPPORTED_LANGUAGES = tuple(UI_LANGUAGES)


def _language(code: str | None) -> str:
    """The Telegram app's language if we have that translation, else Uzbek."""
    code = (code or "")[:2].lower()
    return code if code in UI_LANGUAGES else "uz"


async def get_by_telegram_id(session: AsyncSession, telegram_id: int) -> User | None:
    return await session.scalar(select(User).where(User.telegram_id == telegram_id))


async def upsert_telegram_user(
    session: AsyncSession, tg: TelegramUser, teacher: Teacher | None = None
) -> User:
    """Create the user on first contact and keep the Telegram profile fields fresh.

    `teacher` is the school the person came through (its bot or Mini App link). A student
    belongs to one teacher only: arriving through another teacher raises WrongTeacher.
    """
    teacher = teacher or await teachers.get_default(session)
    # Read these now: a rollback below expires every loaded object.
    teacher_id, admins = teacher.id, teachers.admin_ids(teacher)
    for _ in range(2):
        user = await get_by_telegram_id(session, tg.id)
        if user is None:
            user = User(
                telegram_id=tg.id, language=_language(tg.language_code), teacher_id=teacher_id
            )
            session.add(user)
        elif user.teacher_id is None:
            user.teacher_id = teacher_id
        elif user.teacher_id != teacher_id:
            raise teachers.WrongTeacher(user.teacher_id)
        user.first_name = tg.first_name
        user.last_name = tg.last_name
        user.username = tg.username
        if tg.photo_url:
            user.photo_url = tg.photo_url
        # Admins are defined in configuration, so access can't be granted from the database alone.
        user.role = UserRole.ADMIN if tg.id in admins else UserRole.STUDENT
        try:
            await session.commit()
        except IntegrityError:
            # Two first logins at once (the app often sends two): the other one created
            # the user, so load it and update that one instead.
            await session.rollback()
            continue
        await session.refresh(user)
        return user
    raise RuntimeError("Could not save the user")

"""/start and the access request: name → class → request sent to the teachers."""

import html

from aiogram import F, Router
from aiogram.filters import CommandStart, Filter
from aiogram.types import KeyboardButton, Message, ReplyKeyboardMarkup, ReplyKeyboardRemove
from sqlalchemy.ext.asyncio import AsyncSession

from app.bot.keyboards import open_app_keyboard
from app.bot.texts import t
from app.core.security import TelegramUser
from app.core.time import utcnow
from app.models import AccessStatus, Teacher, User
from app.services import app_access, classes, teachers
from app.services.users import get_by_telegram_id, upsert_telegram_user

router = Router(name="start")

GROUP_SUGGESTIONS = [["9", "10", "11"], ["Talaba", "Kattalar"]]


def _lang(user: User) -> str:
    return "en" if user.language == "en" else "uz"


async def _welcome(message: Message, user: User, teacher: Teacher) -> None:
    url = teachers.webapp_url(teacher)
    if not url:
        await message.answer(t("app_not_configured", user.language))
        return
    await message.answer(
        t("welcome", user.language, name=user.display_name or "👋"),
        reply_markup=open_app_keyboard(url, user.language),
    )


@router.message(CommandStart())
async def cmd_start(
    message: Message, session: AsyncSession, teacher: Teacher | None = None
) -> None:
    if message.from_user is None:
        return
    teacher = teacher or await teachers.get_default(session)
    tg = message.from_user
    try:
        user = await upsert_telegram_user(
            session,
            TelegramUser(
                id=tg.id,
                first_name=tg.first_name,
                last_name=tg.last_name,
                username=tg.username,
                language_code=tg.language_code,
            ),
            teacher,
        )
    except teachers.WrongTeacher:
        # One student, one teacher: this person already studies with someone else.
        lang = "en" if (tg.language_code or "").startswith("en") else "uz"
        await message.answer(t("other_teacher", lang))
        return
    lang = _lang(user)

    # A class invite link: t.me/<bot>?start=c_<code>
    parts = (message.text or "").split(maxsplit=1)
    payload = parts[1].strip() if len(parts) > 1 else ""
    joined = None
    if payload.startswith("c_"):
        cls = await classes.by_code(session, payload[2:])
        if cls is not None and cls.teacher_id == teacher.id:
            joined = cls
            user.group_name = cls.name
            if not user.is_approved and cls.auto_approve:
                user.access = AccessStatus.APPROVED
                user.access_reviewed_at = utcnow()
                user.real_name = user.real_name or user.full_name
                user.onboarding_step = None
            await session.commit()
            await message.answer(t("class_joined", lang, name=html.escape(cls.name)))

    if user.is_approved:
        await _welcome(message, user, teacher)
        return
    if user.access == AccessStatus.PENDING:
        await message.answer(t("access_pending", lang))
        return
    wait = app_access.retry_in(user)
    if wait is not None:
        minutes = max(1, round(wait.total_seconds() / 60))
        await message.answer(t("access_wait", lang, minutes=minutes))
        return
    # Came with a class link: only the name is asked, the class is known.
    user.onboarding_step = "name_class" if joined else "name"
    await session.commit()
    await message.answer(t("access_intro", lang), reply_markup=ReplyKeyboardRemove())
    await message.answer(t("access_ask_name", lang))


class InOnboarding(Filter):
    """Only messages from someone who is answering the request questions."""

    async def __call__(
        self, message: Message, session: AsyncSession, teacher: Teacher | None = None
    ) -> bool | dict:
        if message.from_user is None:
            return False
        user = await get_by_telegram_id(session, message.from_user.id)
        if user is None or user.onboarding_step is None or user.is_approved:
            return False
        if teacher is not None and user.teacher_id != teacher.id:
            return False
        return {"user": user}


@router.message(F.text, ~F.text.startswith("/"), InOnboarding())
async def on_onboarding_text(message: Message, session: AsyncSession, user: User) -> None:
    """Collect the name, then the class, then send the request to the teachers."""
    lang = _lang(user)
    text = message.text or ""
    school_classes = (
        await classes.school_classes(session, user.teacher_id) if user.teacher_id else []
    )
    if user.onboarding_step == "name_class":
        try:
            name = app_access.clean_name(text)
            await app_access.submit_request(session, user, name, user.group_name, message.bot)
        except app_access.AccessError:
            await message.answer(t("access_bad_name", lang))
            return
        await message.answer(t("access_sent", lang), reply_markup=ReplyKeyboardRemove())
        return
    if user.onboarding_step == "name":
        try:
            user.real_name = app_access.clean_name(text)
        except app_access.AccessError:
            await message.answer(t("access_bad_name", lang))
            return
        user.onboarding_step = "group"
        await session.commit()
        names = [c.name for c in school_classes]
        rows = [names[i : i + 3] for i in range(0, len(names), 3)] if names else GROUP_SUGGESTIONS
        await message.answer(
            t("access_ask_group", lang),
            reply_markup=ReplyKeyboardMarkup(
                keyboard=[[KeyboardButton(text=x) for x in row] for row in rows],
                resize_keyboard=True,
                one_time_keyboard=True,
            ),
        )
        return
    if user.onboarding_step == "group":
        if school_classes:
            # The school keeps a list of classes: the answer must be one of them.
            cls = await classes.find(session, user.teacher_id, text)  # type: ignore[arg-type]
            if cls is None:
                await message.answer(t("access_pick_class", lang))
                return
            text = cls.name
        try:
            app_access.clean_group(text)
            await app_access.submit_request(session, user, user.real_name, text, message.bot)
        except app_access.AccessError:
            await message.answer(t("access_bad_group", lang))
            return
        await message.answer(t("access_sent", lang), reply_markup=ReplyKeyboardRemove())

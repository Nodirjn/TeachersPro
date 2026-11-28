"""Outgoing Telegram notifications, used by both the bot and the REST API."""

from __future__ import annotations

import html
import logging

from aiogram import Bot
from aiogram.exceptions import TelegramAPIError

from app.bot.keyboards import review_keyboard
from app.bot.texts import t
from app.db.session import SessionFactory
from app.models import Enrollment, EnrollmentRequest, Teacher, User
from app.services import teachers
from app.services.enrollments import get_request

log = logging.getLogger(__name__)


def format_request(request: EnrollmentRequest) -> str:
    user = request.user
    username = f"@{user.username}" if user.username else "—"
    return (
        "🆕 <b>Yangi kursga yozilish so'rovi</b>\n\n"
        f"👤 {html.escape(user.full_name or '—')} ({username})\n"
        f"🆔 <code>{user.telegram_id}</code>\n"
        f"📞 {html.escape(user.phone or '—')}\n"
        f"📚 <b>{html.escape(request.course.title)}</b>\n"
        f"🕒 {request.created_at:%Y-%m-%d %H:%M} UTC"
    )


async def notify_admins_about_request(bot: Bot | None, request_id: int) -> None:
    if bot is None:
        return
    async with SessionFactory() as session:
        request = await get_request(session, request_id)
        if request is None:
            return
        text = format_request(request)
        teacher = await session.get(Teacher, request.course.teacher_id)
        admins = teachers.admin_ids(teacher) if teacher else []
    for admin_id in admins:
        try:
            await bot.send_message(admin_id, text, reply_markup=review_keyboard(request_id))
        except TelegramAPIError:
            log.exception("Could not notify admin %s", admin_id)


async def notify_student(bot: Bot | None, user: User, text: str) -> None:
    if bot is None:
        return
    try:
        await bot.send_message(user.telegram_id, text)
    except TelegramAPIError:
        log.warning("Could not notify user %s", user.telegram_id)


def approval_text(user: User, course_title: str, enrollment: Enrollment) -> str:
    lang = user.language
    expiry = (
        t("expiry_until", lang, date=f"{enrollment.expires_at:%d.%m.%Y}")
        if enrollment.expires_at
        else t("expiry_unlimited", lang)
    )
    return t("approved", lang, course=html.escape(course_title), expiry=expiry)

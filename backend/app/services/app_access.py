"""Who may use the app: every student is approved by Laylo or Nodir first.

A student sends a request (name and class) from the bot or the Mini App. Both admins
get the request with ✅ / ❌ buttons; whoever answers first decides, and both messages
are updated. A rejected student may ask again after a short pause.
"""

from __future__ import annotations

import contextlib
import html
import logging
from datetime import timedelta

from aiogram import Bot
from aiogram.exceptions import TelegramAPIError
from aiogram.filters.callback_data import CallbackData
from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup, WebAppInfo
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time import as_utc, utcnow
from app.models import AccessStatus, User, UserRole
from app.services import teachers

log = logging.getLogger(__name__)

RETRY_AFTER = timedelta(minutes=10)
NAME_MAX = 64
GROUP_MAX = 20


class AccessError(ValueError):
    pass


class AccessCallback(CallbackData, prefix="access"):
    action: str  # "approve" | "reject"
    user_id: int


def review_keyboard(user_id: int) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(
                    text="✅ Qabul qilish",
                    callback_data=AccessCallback(action="approve", user_id=user_id).pack(),
                ),
                InlineKeyboardButton(
                    text="❌ Rad etish",
                    callback_data=AccessCallback(action="reject", user_id=user_id).pack(),
                ),
            ]
        ]
    )


def retry_in(user: User) -> timedelta | None:
    """How long a rejected student must wait before asking again (None = may ask now)."""
    if user.access != AccessStatus.REJECTED or user.access_reviewed_at is None:
        return None
    left = as_utc(user.access_reviewed_at) + RETRY_AFTER - utcnow()
    return left if left > timedelta(0) else None


def can_request(user: User) -> bool:
    if user.role == UserRole.ADMIN or user.access in (AccessStatus.APPROVED, AccessStatus.PENDING):
        return False
    return retry_in(user) is None


def clean_name(text: str) -> str:
    name = " ".join((text or "").split())
    if len(name) < 3 or len(name) > NAME_MAX or name.startswith("/"):
        raise AccessError("name")
    return name


def clean_group(text: str) -> str:
    group = " ".join((text or "").split())
    if not group or len(group) > GROUP_MAX or group.startswith("/"):
        raise AccessError("group")
    return group


def request_text(user: User) -> str:
    username = f"@{html.escape(user.username)}" if user.username else "—"
    when = as_utc(user.access_requested_at or utcnow()) + timedelta(hours=5)  # Tashkent time
    return (
        "🆕 <b>Ilovadan foydalanish so'rovi</b>\n\n"
        f"👤 <b>{html.escape(user.real_name or user.full_name or '—')}</b>\n"
        f"🏫 Sinf: <b>{html.escape(user.group_name or '—')}</b>\n"
        f"✈️ Telegram: {html.escape(user.full_name or '—')} ({username})\n"
        f"🆔 <code>{user.telegram_id}</code>\n"
        f"🕒 {when:%d.%m.%Y %H:%M}"
    )


async def submit_request(
    session: AsyncSession, user: User, name: str, group: str, bot: Bot | None
) -> User:
    if not can_request(user):
        raise AccessError("not_allowed")
    user.real_name = clean_name(name)
    user.group_name = clean_group(group)
    user.access = AccessStatus.PENDING
    user.access_requested_at = utcnow()
    user.access_reviewed_at = None
    user.access_reviewed_by = None
    user.onboarding_step = None
    await session.commit()
    teacher = await teachers.teacher_of(session, user)
    user.access_messages = await _send_to_admins(bot, user, teachers.admin_ids(teacher))
    await session.commit()
    return user


async def _send_to_admins(bot: Bot | None, user: User, admins: list[int]) -> list[list[int]]:
    if bot is None:
        return []
    sent: list[list[int]] = []
    for admin_id in admins:
        try:
            message = await bot.send_message(
                admin_id, request_text(user), reply_markup=review_keyboard(user.id)
            )
            sent.append([admin_id, message.message_id])
        except TelegramAPIError:
            log.warning("Could not send the access request to admin %s", admin_id)
    return sent


async def decide(
    session: AsyncSession, user: User, admin: User, approve: bool, bot: Bot | None
) -> bool:
    """Approve or reject a pending request. Returns False if someone already decided."""
    if user.access != AccessStatus.PENDING:
        return False
    user.access = AccessStatus.APPROVED if approve else AccessStatus.REJECTED
    user.access_reviewed_at = utcnow()
    user.access_reviewed_by = admin.id
    await session.commit()
    await _update_admin_messages(bot, user, admin, approve)
    await _tell_student(
        bot, user, "approved" if approve else "rejected", await _app_url(session, user)
    )
    return True


async def revoke(session: AsyncSession, user: User, admin: User, bot: Bot | None) -> None:
    """Close the app for an approved student (they may ask again after the pause)."""
    user.access = AccessStatus.REJECTED
    user.access_reviewed_at = utcnow()
    user.access_reviewed_by = admin.id
    await session.commit()
    await _tell_student(bot, user, "revoked", "")


async def _app_url(session: AsyncSession, user: User) -> str:
    return teachers.webapp_url(await teachers.teacher_of(session, user))


async def _update_admin_messages(bot: Bot | None, user: User, admin: User, approve: bool) -> None:
    if bot is None:
        return
    who = html.escape(admin.display_name or "admin")
    verdict = f"✅ <b>{who} qabul qildi</b>" if approve else f"❌ <b>{who} rad etdi</b>"
    for chat_id, message_id in user.access_messages or []:
        with contextlib.suppress(TelegramAPIError):  # already edited or deleted
            await bot.edit_message_text(
                f"{request_text(user)}\n\n{verdict}", chat_id=chat_id, message_id=message_id
            )


STUDENT_TEXTS = {
    "approved": {
        "uz": "✅ <b>So'rovingiz qabul qilindi!</b>\n\nXush kelibsiz! Endi ilovadan foydalanishingiz mumkin 👇",
        "en": "✅ <b>Your request was approved!</b>\n\nWelcome! You can now use the app 👇",
    },
    "rejected": {
        "uz": "Afsuski, so'rovingiz qabul qilinmadi.\n\nAgar xato bo'lsa, 10 daqiqadan keyin /start bosib qaytadan so'rov yuborishingiz mumkin.",
        "en": "Unfortunately, your request was not approved.\n\nIf this is a mistake, press /start in 10 minutes to send a new request.",
    },
    "revoked": {
        "uz": "Ilovadan foydalanish yopildi. Savollar bo'lsa, ustozingizga murojaat qiling.",
        "en": "Your access to the app has been closed. Please contact your teacher.",
    },
}


async def _tell_student(bot: Bot | None, user: User, key: str, url: str) -> None:
    if bot is None:
        return
    lang = "en" if user.language == "en" else "uz"
    markup = None
    if key == "approved" and url:
        label = "📚 Ilovani ochish" if lang == "uz" else "📚 Open the app"
        markup = InlineKeyboardMarkup(
            inline_keyboard=[[InlineKeyboardButton(text=label, web_app=WebAppInfo(url=url))]]
        )
    try:
        await bot.send_message(user.telegram_id, STUDENT_TEXTS[key][lang], reply_markup=markup)
    except TelegramAPIError:
        log.warning("Could not notify user %s about access", user.telegram_id)


async def pending_users(session: AsyncSession, teacher_id: int) -> list[User]:
    rows = await session.scalars(
        select(User)
        .where(
            User.access == AccessStatus.PENDING,
            User.role != UserRole.ADMIN,
            User.teacher_id == teacher_id,
        )
        .order_by(User.access_requested_at)
    )
    return list(rows)

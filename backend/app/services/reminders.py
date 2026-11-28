"""Automatic messages from each school's bot.

- A student who hasn't opened the app for 3 days gets a friendly nudge (again after
  7, 14 and 21 days of silence, then no more until they come back).
- A reading task due within 24 hours: a reminder to students who haven't finished it.
- Every Monday morning the teacher (and assistants) get a weekly report.

Each message has a key in `sent_reminders`, so nothing is sent twice. Messages go out
only between 9:00 and 21:00 local time. A school can switch them off in the panel.
"""

from __future__ import annotations

import asyncio
import contextlib
import html
import logging
from collections.abc import Awaitable, Callable
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup, WebAppInfo
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.time import as_utc, utcnow
from app.models import (
    AccessStatus,
    ReadingAssignment,
    ReadingProgress,
    SentReminder,
    Teacher,
    User,
    UserRole,
)
from app.services import admin_stats, reading, teachers

log = logging.getLogger(__name__)

INACTIVE_DAYS = 3
QUIET_FROM, QUIET_TO = 21, 9  # no messages at night (local time)

# (chat_id, text, markup) -> delivered?
Sender = Callable[[int, str, InlineKeyboardMarkup | None], Awaitable[bool]]

TEXTS = {
    "inactive": {
        "uz": "👋 <b>{name}</b>, sizni sog'indik!\n\n{days} kundan beri ilovaga kirmadingiz. "
        "Bugun 10 daqiqa ingliz tili bilan shug'ullanamizmi? 💪",
        "en": "👋 <b>{name}</b>, we miss you!\n\nYou haven't opened the app for {days} days. "
        "How about 10 minutes of English today? 💪",
    },
    "reading_due": {
        "uz": "📖 Eslatma: <b>{title}</b> o'qish vazifasining muddati ertaga tugaydi "
        "({deadline}). Hozircha {viewed}/{total} sahifa o'qildi.",
        "en": "📖 Reminder: the reading task <b>{title}</b> is due tomorrow ({deadline}). "
        "So far {viewed}/{total} pages.",
    },
    "open": {"uz": "📚 Ilovani ochish", "en": "📚 Open the app"},
}


def _lang(user: User) -> str:
    return "en" if user.language == "en" else "uz"


def _open_button(url: str, lang: str) -> InlineKeyboardMarkup | None:
    if not url:
        return None
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [InlineKeyboardButton(text=TEXTS["open"][lang], web_app=WebAppInfo(url=url))]
        ]
    )


Claim = Callable[[str], Awaitable[bool]]


def _claimer(factory: async_sessionmaker[AsyncSession], now: datetime) -> Claim:
    async def claim(key: str) -> bool:
        """Reserve a reminder key (in its own session). False if it was already sent."""
        async with factory() as session:
            session.add(SentReminder(key=key, sent_at=now))
            try:
                await session.commit()
                return True
            except IntegrityError:
                await session.rollback()
                return False

    return claim


async def _students(session: AsyncSession, teacher_id: int) -> list[User]:
    return list(
        await session.scalars(
            select(User).where(
                User.teacher_id == teacher_id,
                User.role != UserRole.ADMIN,
                User.access == AccessStatus.APPROVED,
            )
        )
    )


async def _inactive(
    session: AsyncSession,
    teacher: Teacher,
    send: Sender,
    now: datetime,
    settings: Settings,
    claim: Claim,
) -> int:
    sent = 0
    url = teachers.webapp_url(teacher, settings)
    # Read everything first: a skipped (already sent) key rolls the session back.
    # Only students whose last visit is known (it is recorded since 13.11.2026), so nobody
    # gets a "we miss you" message by mistake.
    people = [
        (u.id, u.telegram_id, _lang(u), u.display_name, as_utc(u.last_seen_at))
        for u in await _students(session, teacher.id)
        if u.last_seen_at is not None
    ]
    for user_id, chat_id, lang, name, since in people:
        days = (now - since).days
        if days < INACTIVE_DAYS:
            continue
        bucket = min(days // 7, 3)  # day 3, 7, 14 and 21+: at most four nudges
        if not await claim(f"inactive:{user_id}:{since.date().isoformat()}:{bucket}"):
            continue
        text = TEXTS["inactive"][lang].format(name=html.escape(name or "👋"), days=days)
        if await send(chat_id, text, _open_button(url, lang)):
            sent += 1
    return sent


async def _reading_due(
    session: AsyncSession,
    teacher: Teacher,
    send: Sender,
    now: datetime,
    settings: Settings,
    claim: Claim,
) -> int:
    tz = ZoneInfo(settings.timezone)
    due = list(
        (
            await session.scalars(
                select(ReadingAssignment).where(
                    ReadingAssignment.teacher_id == teacher.id,
                    ReadingAssignment.active.is_(True),
                    ReadingAssignment.self_chosen.is_(False),
                    ReadingAssignment.deadline.is_not(None),
                    ReadingAssignment.deadline > now,
                    ReadingAssignment.deadline <= now + timedelta(hours=24),
                )
            )
        ).unique()
    )
    if not due:
        return 0
    students = await _students(session, teacher.id)
    url = teachers.webapp_url(teacher, settings)
    # Work out every message first: a skipped key rolls the session back.
    messages: list[tuple[str, int, str, str]] = []
    for a in due:
        progress = {
            p.user_id: p
            for p in await session.scalars(
                select(ReadingProgress).where(ReadingProgress.assignment_id == a.id)
            )
        }
        for user in students:
            if not reading.applies_to(a, user):
                continue
            p = progress.get(user.id)
            if p is not None and p.status == "completed":
                continue
            lang = _lang(user)
            text = TEXTS["reading_due"][lang].format(
                title=html.escape(reading.display_title(a.material.title)),
                deadline=as_utc(a.deadline).astimezone(tz).strftime("%d.%m %H:%M"),  # type: ignore[arg-type]
                viewed=len(p.viewed_pages or []) if p else 0,
                total=reading.total_pages(a),
            )
            messages.append((f"reading-due:{a.id}:{user.id}", user.telegram_id, lang, text))
    sent = 0
    for key, chat_id, lang, text in messages:
        if await claim(key) and await send(chat_id, text, _open_button(url, lang)):
            sent += 1
    return sent


def weekly_text(teacher: Teacher, rows: list[dict], overview: dict, now: datetime) -> str:
    week_ago = now - timedelta(days=7)
    approved = [r for r in rows if r["access"] == "approved"]

    def seen(r: dict) -> datetime | None:
        return datetime.fromisoformat(r["last_seen_at"]) if r["last_seen_at"] else None

    active = [r for r in approved if (s := seen(r)) and as_utc(s) >= week_ago]
    sleeping = [r for r in approved if r not in active]
    top = sorted(
        active, key=lambda r: -(r["lessons_done"] + r["word_path_days"] + r["speaking_days"])
    )[:3]
    lines = [
        f"📊 <b>Haftalik hisobot · {html.escape(teacher.name)}</b>",
        "",
        f"👥 O'quvchilar: <b>{len(approved)}</b>, shu hafta faol: <b>{len(active)}</b>",
    ]
    if overview["pending"]:
        lines.append(f"🔔 Ilovaga kirish so'rovlari: <b>{overview['pending']}</b>")
    if overview["course_requests"]:
        lines.append(f"📚 Kursga yozilish so'rovlari: <b>{overview['course_requests']}</b>")
    if overview["gym_to_review"]:
        lines.append(f"🏋️ Tekshirilmagan Gym javoblari: <b>{overview['gym_to_review']}</b>")
    if top:
        lines += ["", "🏆 <b>Eng faollar:</b>"]
        lines += [f"• {html.escape(r['name'])} ({r['group'] or '—'})" for r in top]
    if sleeping:
        lines += ["", f"😴 <b>7 kundan beri kirmaganlar ({len(sleeping)}):</b>"]
        lines += [f"• {html.escape(r['name'])} ({r['group'] or '—'})" for r in sleeping[:10]]
        if len(sleeping) > 10:
            lines.append(f"… va yana {len(sleeping) - 10} kishi")
    lines += ["", "Batafsil: admin panel → Umumiy"]
    return "\n".join(lines)


async def _weekly(
    session: AsyncSession,
    teacher: Teacher,
    send: Sender,
    now: datetime,
    settings: Settings,
    claim: Claim,
) -> int:
    local = now.astimezone(ZoneInfo(settings.timezone))
    if local.weekday() != 0 or local.hour < 9:  # Monday morning
        return 0
    year, week, _ = local.isocalendar()
    rows = await admin_stats.school_students(session, teacher.id)
    overview = await admin_stats.school_overview(session, teacher.id)
    text = weekly_text(teacher, rows, overview, now)
    admins = teachers.admin_ids(teacher, settings)
    if not await claim(f"weekly:{teacher.id}:{year}-{week}"):
        return 0
    sent = 0
    for admin_id in admins:
        if await send(admin_id, text, None):
            sent += 1
    return sent


PRODUCT_NAMES = {"platform": "Platforma", "ai": "AI"}


async def _billing(
    factory: async_sessionmaker[AsyncSession],
    settings: Settings,
    sender_for: Callable[[int], Sender | None],
    claim: Claim,
) -> int:
    """Remind each school's admins before a subscription ends and while it is overdue."""
    from app.bot.texts import t
    from app.services import billing

    sent = 0
    async with factory() as session:
        due = await billing.due_soon(session, settings)
        default_id = (await teachers.get_default(session)).id
    for teacher, product, days_left in due:
        # A school without its own bot hears from the platform's bot.
        send = sender_for(teacher.id) or sender_for(default_id)
        if send is None:
            continue
        # One message per school, product and day of the countdown.
        if not await claim(f"billing:{teacher.id}:{product}:{days_left}"):
            continue
        name = PRODUCT_NAMES.get(product, product)
        text = (
            t("billing_due", "uz", school=teacher.name, product=name, days=days_left)
            if days_left >= 0
            else t(
                "billing_overdue",
                "uz",
                school=teacher.name,
                product=name,
                grace=max(0, settings.billing_grace_days + days_left),
            )
        )
        for admin_id in teachers.admin_ids(teacher, settings):
            if await send(admin_id, text, None):
                sent += 1
    return sent


async def run_once(
    factory: async_sessionmaker[AsyncSession],
    settings: Settings,
    sender_for: Callable[[int], Sender | None],
    now: datetime | None = None,
) -> dict[str, int]:
    now = now or utcnow()
    totals = {"inactive": 0, "reading_due": 0, "weekly": 0, "billing": 0}
    claim = _claimer(factory, now)
    totals["billing"] = await _billing(factory, settings, sender_for, claim)
    async with factory() as session:
        schools = await teachers.active_teachers(session)
    for school in schools:
        async with factory() as session:
            teacher = await session.get(Teacher, school.id)
            if teacher is None:
                continue
            send = sender_for(teacher.id)
            if send is None:
                continue
            if teacher.reminders_enabled:
                totals["inactive"] += await _inactive(session, teacher, send, now, settings, claim)
                totals["reading_due"] += await _reading_due(
                    session, teacher, send, now, settings, claim
                )
            if teacher.weekly_report:
                totals["weekly"] += await _weekly(session, teacher, send, now, settings, claim)
    return totals


def bot_sender(teacher_id: int) -> Sender | None:
    from aiogram.exceptions import TelegramAPIError

    from app.bot.registry import bot_for

    bot = bot_for(teacher_id)
    if bot is None:
        return None

    async def send(chat_id: int, text: str, markup: InlineKeyboardMarkup | None) -> bool:
        try:
            await bot.send_message(chat_id, text, reply_markup=markup)
            await asyncio.sleep(0.05)
            return True
        except TelegramAPIError:
            return False

    return send


async def keep_sending(settings: Settings, every_seconds: float = 900) -> None:
    """Background loop started with the app (one worker)."""
    from app.db.session import SessionFactory

    tz = ZoneInfo(settings.timezone)
    while True:
        await asyncio.sleep(every_seconds)
        hour = utcnow().astimezone(tz).hour
        if QUIET_TO <= hour < QUIET_FROM:
            with contextlib.suppress(Exception):
                totals = await run_once(SessionFactory, settings, bot_sender)
                if any(totals.values()):
                    log.info("Reminders sent: %s", totals)

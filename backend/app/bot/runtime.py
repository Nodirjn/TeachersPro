"""Starting and stopping teachers' bots, at start-up and from the admin panel."""

from __future__ import annotations

import contextlib
import logging

from aiogram import Bot

from app.bot.factory import configure_bot, create_bot
from app.bot.registry import registry
from app.core.config import Settings
from app.models import Teacher
from app.services import teachers

log = logging.getLogger(__name__)

WEBHOOK_PATH = "/bot/webhook"


def webhook_path(teacher: Teacher) -> str:
    return WEBHOOK_PATH if teacher.is_default else f"{WEBHOOK_PATH}/{teacher.id}"


def bots_enabled(settings: Settings) -> bool:
    return bool(settings.bot_token) and settings.bot_mode != "disabled"


async def start_teacher_bot(teacher: Teacher, settings: Settings) -> Bot | None:
    """Configure one teacher's bot and register it. Updates `teacher.bot_username`
    (the caller commits). In webhook mode the webhook is set too."""
    try:
        token = teachers.bot_token(teacher, settings)
    except teachers.TeacherError:
        log.exception("Teacher %s: bot token can't be read", teacher.slug)
        return None
    if not token:
        return None
    bot = create_bot(token)
    try:
        await configure_bot(bot, teacher, settings)
        me = await bot.me()
        if me.username and teacher.bot_username != me.username:
            teacher.bot_username = me.username
    except Exception:
        log.exception("Bot of teacher %s: configuration failed", teacher.slug)
    try:
        if settings.bot_mode == "webhook":
            await bot.set_webhook(
                f"{settings.webhook_base_url.rstrip('/')}{webhook_path(teacher)}",
                secret_token=teachers.webhook_secret(teacher, settings),
                drop_pending_updates=True,
            )
        else:
            await bot.delete_webhook(drop_pending_updates=True)
    except Exception:
        log.exception("Webhook setup failed for teacher %s", teacher.slug)
    registry.add(
        teacher.id,
        bot,
        default=teacher.is_default,
        secret=teachers.webhook_secret(teacher, settings),
    )
    return bot


async def stop_teacher_bot(teacher_id: int) -> None:
    bot = registry.remove(teacher_id)
    if bot is None:
        return
    with contextlib.suppress(Exception):
        await bot.delete_webhook()
    with contextlib.suppress(Exception):
        await bot.session.close()

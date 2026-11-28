"""Daily speaking task: voice answers get instant AI feedback."""

from __future__ import annotations

import asyncio
import html
import logging
import time
from io import BytesIO

from aiogram import Bot, F, Router
from aiogram.enums import ChatAction
from aiogram.types import Message
from sqlalchemy.ext.asyncio import AsyncSession

from app.bot.texts import t
from app.core.config import get_settings
from app.core.security import TelegramUser
from app.models import Teacher, User, UserRole, UserStatus
from app.services import billing, speaking, teachers
from app.services.speaking_ai import AllProvidersFailed, Evaluation, evaluate_speech
from app.services.speaking_topics import get_topic
from app.services.users import upsert_telegram_user

log = logging.getLogger(__name__)
router = Router(name="speaking")

# Telegram messages are limited to 4096 characters.
MAX_MESSAGE = 4000


def format_feedback(evaluation: Evaluation, title: str, lang: str, attempts_left: int) -> str:
    e = html.escape
    score = f"{evaluation.score:g}/10" + (f" · {e(evaluation.level)}" if evaluation.level else "")
    lines = [
        t("speaking_result", lang, title=e(title)),
        "",
        f"⭐ <b>{t('speaking_score', lang)}: {score}</b>",
    ]
    lines += ["", e(evaluation.summary)]
    if evaluation.transcript:
        lines += ["", f"<b>{t('speaking_heard', lang)}:</b>", f"<i>{e(evaluation.transcript)}</i>"]
    if evaluation.strengths:
        lines += ["", f"<b>{t('speaking_strengths', lang)}</b>"]
        lines += [f"• {e(item)}" for item in evaluation.strengths]
    if evaluation.corrections:
        lines += ["", f"<b>{t('speaking_corrections', lang)}</b>"]
        for c in evaluation.corrections:
            line = (
                f"• <s>{e(c.original)}</s> → <b>{e(c.corrected)}</b>"
                if c.original
                else f"• <b>{e(c.corrected)}</b>"
            )
            lines.append(line + (f"\n  <i>{e(c.explanation)}</i>" if c.explanation else ""))
    if evaluation.pronunciation_tips:
        lines += ["", f"<b>{t('speaking_pronunciation', lang)}</b>"]
        lines += [f"• {e(tip)}" for tip in evaluation.pronunciation_tips]
    if evaluation.improved_answer:
        lines += [
            "",
            f"<b>{t('speaking_improved', lang)}</b>",
            f"<blockquote>{e(evaluation.improved_answer)}</blockquote>",
        ]
    if attempts_left > 0:
        lines += ["", t("speaking_attempts_left", lang, left=attempts_left)]
    text = "\n".join(lines)
    return text if len(text) <= MAX_MESSAGE else text[: MAX_MESSAGE - 1] + "…"


@router.message(F.voice)
async def on_voice_answer(
    message: Message, session: AsyncSession, bot: Bot, teacher: Teacher | None = None
) -> None:
    if message.from_user is None or message.voice is None:
        return
    settings = get_settings()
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
        return
    if user.status == UserStatus.BLOCKED:
        return
    if not user.is_approved:
        await message.reply(t("access_needed", user.language))
        return
    lang = user.language
    minutes = max(1, settings.speaking_max_seconds // 60)
    school = await teachers.teacher_of(session, user)
    ent = await billing.entitlements(session, school, settings)
    if not ent["platform"].usable and user.role != UserRole.ADMIN:
        await message.reply(t("school_closed", lang))
        return

    if message.voice.duration > settings.speaking_max_seconds:
        await message.reply(t("speaking_too_long", lang, minutes=minutes))
        return

    if await speaking.already_received(session, user, message.voice.file_id):
        return  # a repeated delivery of a message we are already checking

    day = speaking.today(settings)
    used = await speaking.attempts_on(session, user, day)
    if used >= settings.speaking_daily_attempts:
        await message.reply(t("speaking_limit", lang, count=settings.speaking_daily_attempts))
        return

    prompt = await get_topic(session, settings, day, user.speaking_level, user.teacher_id)
    submission = await speaking.create_submission(
        session, user, day, prompt, message.voice.file_id, message.voice.duration
    )
    if not ent["ai"].usable:
        # The school's AI add-on is off: keep the recording for the teacher to review.
        await speaking.mark_failed(session, submission)
        await message.reply(t("speaking_ai_off", lang))
        return
    status = await message.reply(t("speaking_checking", lang))
    await bot.send_chat_action(message.chat.id, ChatAction.TYPING)

    buffer = BytesIO()
    started = time.monotonic()
    try:
        await bot.download(message.voice.file_id, destination=buffer)
        evaluation = await asyncio.wait_for(
            evaluate_speech(settings, buffer.getvalue(), prompt, lang),
            timeout=settings.speaking_total_timeout_seconds,
        )
    except (AllProvidersFailed, TimeoutError):
        await speaking.mark_failed(session, submission)
        await status.edit_text(t("speaking_failed", lang))
        return
    except Exception:
        log.exception("Speaking evaluation crashed")
        await speaking.mark_failed(session, submission)
        await status.edit_text(t("speaking_failed", lang))
        return

    log.info(
        "Speaking answer %s evaluated by %s in %.1fs",
        submission.id,
        evaluation.provider,
        time.monotonic() - started,
    )
    try:
        await speaking.save_evaluation(
            session,
            submission,
            provider=evaluation.provider,
            score=evaluation.score,
            transcript=evaluation.transcript,
            feedback=evaluation.feedback_json(),
        )
        left = settings.speaking_daily_attempts - (used + 1)
        await status.edit_text(format_feedback(evaluation, prompt.title, lang, left))
    except Exception:
        # Never leave the student looking at "checking…" forever.
        log.exception("Could not deliver speaking feedback for answer %s", submission.id)
        await session.rollback()
        await speaking.mark_failed(session, submission)
        await status.edit_text(t("speaking_failed", lang))


async def send_task(bot: Bot, session: AsyncSession, user: User) -> None:
    """Send today's topic for the student's level to their chat (called from the Mini App)."""
    settings = get_settings()
    prompt = await get_topic(
        session, settings, speaking.today(settings), user.speaking_level, user.teacher_id
    )
    questions = "".join(f"\n• {html.escape(q)}" for q in prompt.questions)
    await bot.send_message(
        user.telegram_id,
        t(
            "speaking_task",
            user.language,
            level=prompt.level,
            title=html.escape(prompt.title),
            prompt=html.escape(prompt.text),
            questions=questions,
            minutes=max(1, settings.speaking_max_seconds // 60),
        ),
    )

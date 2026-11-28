from aiogram.exceptions import TelegramAPIError, TelegramForbiddenError
from fastapi import APIRouter, HTTPException, Request, status

from app.api.deps import CurrentUser, SessionDep, SettingsDep
from app.bot.handlers.speaking import send_task
from app.bot.registry import bot_for
from app.schemas import SpeakingDay, SpeakingLevelIn, SpeakingResult, SpeakingToday
from app.services import billing, speaking, teachers
from app.services.speaking_ai import configured_providers
from app.services.speaking_topics import get_topic

router = APIRouter(prefix="/speaking", tags=["speaking"])


@router.get("/today", response_model=SpeakingToday)
async def get_today(user: CurrentUser, session: SessionDep, settings: SettingsDep):
    prompt = await get_topic(
        session, settings, speaking.today(settings), user.speaking_level, user.teacher_id
    )
    s = await speaking.stats(session, user, settings, prompt)
    latest = s.latest
    return SpeakingToday(
        date=s.day,
        level=prompt.level,
        levels=list(speaking.LEVELS),
        title=prompt.title,
        prompt=prompt.text,
        questions=list(prompt.questions),
        attempts_used=s.attempts_used,
        attempts_max=settings.speaking_daily_attempts,
        best_score=s.best_score,
        streak=s.streak,
        max_seconds=settings.speaking_max_seconds,
        week=[
            SpeakingDay(date=d.day, done=d.done, is_today=d.is_today, is_future=d.is_future)
            for d in s.week
        ],
        latest=SpeakingResult(
            score=latest.score or 0,
            level=(latest.feedback or {}).get("level"),
            summary=(latest.feedback or {}).get("summary", ""),
            created_at=latest.created_at,
        )
        if latest
        else None,
        # AI feedback needs a configured provider and the school's AI subscription.
        ai_enabled=bool(configured_providers(settings))
        and await billing.ai_available(session, await teachers.teacher_of(session, user)),
    )


@router.put("/level", status_code=status.HTTP_204_NO_CONTENT)
async def set_level(body: SpeakingLevelIn, user: CurrentUser, session: SessionDep):
    user.speaking_level = body.level
    await session.commit()


@router.post("/today/ask", status_code=status.HTTP_204_NO_CONTENT)
async def ask_in_chat(request: Request, user: CurrentUser, session: SessionDep):
    """The bot posts today's topic in the student's chat, where they reply by voice."""
    bot = bot_for(user.teacher_id)
    if bot is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Bot is not running")
    try:
        await send_task(bot, session, user)
    except TelegramForbiddenError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, "bot_not_started") from exc
    except TelegramAPIError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "send_failed") from exc

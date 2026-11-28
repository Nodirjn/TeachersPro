"""ASGI entrypoint: REST API for the Mini App + Telegram bot in one process."""

from __future__ import annotations

import asyncio
import contextlib
import hmac
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from aiogram import Bot, Dispatcher
from aiogram.types import Update
from fastapi import FastAPI, Header, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import (
    access,
    activities,
    admin,
    admin_content,
    admin_platform,
    admin_reading,
    admin_saas,
    admin_school,
    auth,
    battle,
    collections,
    courses,
    critical,
    debate,
    extensive,
    grammar,
    gym,
    lessons,
    me,
    public,
    reading,
    school_sections,
    schools,
    speaking,
    tts,
    verbs,
    vocab,
    wordpath,
)
from app.bot.factory import create_dispatcher
from app.bot.registry import registry
from app.bot.runtime import WEBHOOK_PATH, bots_enabled, start_teacher_bot
from app.core.config import Settings, get_settings
from app.core.logging import setup_logging
from app.db.session import SessionFactory
from app.services import modules, teachers
from app.services.audio_warm import warm as warm_audio
from app.services.reminders import keep_sending
from app.services.speaking_topics import keep_topics_ready

log = logging.getLogger(__name__)


async def _start_bots(settings: Settings) -> list[Bot]:
    """One bot per active teacher; the default teacher's bot uses BOT_TOKEN."""
    started: list[Bot] = []
    async with SessionFactory() as session:
        await teachers.get_default(session)
        for teacher in await teachers.active_teachers(session):
            bot = await start_teacher_bot(teacher, settings)
            if bot is not None:
                started.append(bot)
        await session.commit()
    return started


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings: Settings = app.state.settings
    dp: Dispatcher | None = None
    polling: asyncio.Task[None] | None = None
    bots: list[Bot] = []

    if bots_enabled(settings):
        dp = create_dispatcher()
        bots = await _start_bots(settings)
        if settings.bot_mode == "polling" and bots:
            polling = asyncio.create_task(dp.start_polling(*bots, handle_signals=False))
        log.info("%d Telegram bot(s) started in %s mode", len(bots), settings.bot_mode)

    app.state.dp = dp
    app.state.bot = registry.default
    warmer = (
        asyncio.create_task(keep_topics_ready(settings))
        if settings.prewarm_topics and settings.environment != "test"
        else None
    )
    # Automatic reminders and the weekly report (only when bots run).
    reminder_loop = (
        asyncio.create_task(keep_sending(settings))
        if dp is not None and settings.environment != "test"
        else None
    )
    # Pronunciation clips made ahead of time (only on the real server).
    audio_warmer = (
        asyncio.create_task(warm_audio(settings)) if settings.environment == "production" else None
    )
    try:
        yield
    finally:
        if audio_warmer is not None:
            audio_warmer.cancel()
        if warmer is not None:
            warmer.cancel()
        if reminder_loop is not None:
            reminder_loop.cancel()
        if polling is not None and dp is not None:
            await dp.stop_polling()
            polling.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await polling
        for bot in list(registry.bots.values()):
            with contextlib.suppress(Exception):
                await bot.session.close()
        registry.clear()


# Route modules that belong to a section a school can switch off.
SECTION_OF = {
    "speaking": "daily_task",
    "gym": "games",
    "critical": "games",
    "debate": "games",
    "battle": "games",
    "reading": "reading",
    "extensive": "reading",
    "grammar": "extra_practice",
    "verbs": "extra_practice",
}


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    setup_logging(settings.log_level)

    app = FastAPI(
        title="Laylo Ustozpro API",
        version="0.1.0",
        lifespan=lifespan,
        docs_url=None if settings.is_production else "/docs",
        redoc_url=None,
        openapi_url=None if settings.is_production else "/openapi.json",
    )
    app.state.settings = settings
    app.state.bot = None
    app.state.seen_updates = {}
    app.state.background_tasks = set()
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    for module in (
        admin,
        admin_reading,
        admin_school,
        access,
        auth,
        battle,
        me,
        courses,
        lessons,
        activities,
        speaking,
        vocab,
        wordpath,
        critical,
        debate,
        gym,
        grammar,
        extensive,
        reading,
        schools,
        tts,
        admin_content,
        admin_platform,
        verbs,
        admin_saas,
        school_sections,
        collections,
        public,
    ):
        # Sections a school can switch off answer 404 for its students (see services/modules).
        section = SECTION_OF.get(module.__name__.rsplit(".", 1)[-1])
        app.include_router(
            module.router,
            prefix=settings.api_prefix,
            dependencies=[modules.require(section)] if section else [],
        )

    app.include_router(collections.admin_router, prefix=settings.api_prefix)

    @app.get("/health", tags=["system"])
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    async def _feed(
        request: Request, teacher_id: int | None, secret: str | None
    ) -> dict[str, bool]:
        bot = registry.for_teacher(teacher_id)
        dp = request.app.state.dp
        if bot is None or dp is None:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE)
        expected = (
            settings.webhook_secret if teacher_id is None else registry.secrets.get(teacher_id)
        )
        if not expected or secret is None or not hmac.compare_digest(secret, expected):
            raise HTTPException(status.HTTP_403_FORBIDDEN)
        update = Update.model_validate(await request.json(), context={"bot": bot})

        # Telegram re-sends an update when the reply takes too long. Answer at once,
        # handle the update in the background (AI feedback can take a while) and
        # ignore any repeat of an update already being handled.
        seen: dict[tuple[int, int], None] = request.app.state.seen_updates
        key = (teacher_id or 0, update.update_id)
        if key in seen:
            return {"ok": True}
        seen[key] = None
        if len(seen) > 1000:
            seen.pop(next(iter(seen)))

        task = asyncio.create_task(dp.feed_update(bot, update))
        background: set[asyncio.Task[object]] = request.app.state.background_tasks
        background.add(task)
        task.add_done_callback(background.discard)
        return {"ok": True}

    @app.post(WEBHOOK_PATH, include_in_schema=False)
    async def telegram_webhook(
        request: Request,
        x_telegram_bot_api_secret_token: str | None = Header(default=None),
    ) -> dict[str, bool]:
        """Updates of the default teacher's bot (the original URL keeps working)."""
        return await _feed(request, None, x_telegram_bot_api_secret_token)

    @app.post(WEBHOOK_PATH + "/{teacher_id}", include_in_schema=False)
    async def teacher_webhook(
        teacher_id: int,
        request: Request,
        x_telegram_bot_api_secret_token: str | None = Header(default=None),
    ) -> dict[str, bool]:
        """Updates of another teacher's bot, checked with that teacher's own secret."""
        if teacher_id == registry.default_teacher_id:
            raise HTTPException(status.HTTP_404_NOT_FOUND)
        return await _feed(request, teacher_id, x_telegram_bot_api_secret_token)

    return app


app = create_app()

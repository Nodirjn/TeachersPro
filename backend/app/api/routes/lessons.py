import html
import logging

from aiogram.exceptions import TelegramAPIError, TelegramForbiddenError
from fastapi import APIRouter, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import CurrentUser, SessionDep, SettingsDep
from app.bot.registry import bot_for
from app.models import (
    Activity,
    ActivityProgress,
    Lesson,
    LessonProgress,
    Unit,
    User,
    VideoProvider,
)
from app.schemas import (
    ActivityItem,
    LessonDetail,
    LessonProgressOut,
    LessonRef,
    WatchProgressIn,
)
from app.services import progress as progress_service
from app.services.access import CourseOutline, LessonState, build_outline, load_course
from app.services.media import MediaNotConfigured, playback_for

log = logging.getLogger(__name__)
router = APIRouter(prefix="/lessons", tags=["lessons"])

# Videos whose watch time the Mini App can measure. Others are completed explicitly.
TRACKED_PROVIDERS = {VideoProvider.YOUTUBE, VideoProvider.MUX}


async def resolve_lesson(
    session: AsyncSession, user: User, lesson_id: int
) -> tuple[LessonState, CourseOutline]:
    """Load a lesson and enforce every access rule. Raises 404/403 on failure."""
    lesson = await session.get(Lesson, lesson_id)
    unit = await session.get(Unit, lesson.unit_id) if lesson else None
    course = (
        await load_course(session, teacher_id=user.teacher_id, course_id=unit.course_id)
        if unit
        else None
    )
    if course is None or not course.is_published:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lesson not found")

    outline = await build_outline(session, user, course)
    state = outline.find(lesson_id)
    if state is None:  # unpublished
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lesson not found")
    if state.locked:
        detail = "lesson_locked" if outline.access.can_view_content else "course_access_required"
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail)
    return state, outline


@router.get("/{lesson_id}", response_model=LessonDetail)
async def get_lesson(lesson_id: int, user: CurrentUser, session: SessionDep, settings: SettingsDep):
    state, outline = await resolve_lesson(session, user, lesson_id)
    lesson = state.lesson

    progress = await session.scalar(
        select(LessonProgress).where(
            LessonProgress.user_id == user.id, LessonProgress.lesson_id == lesson.id
        )
    )
    rows = await session.execute(
        select(Activity, ActivityProgress)
        .outerjoin(
            ActivityProgress,
            (ActivityProgress.activity_id == Activity.id) & (ActivityProgress.user_id == user.id),
        )
        .where(Activity.lesson_id == lesson.id)
        .order_by(Activity.position)
    )
    activities = [
        ActivityItem(
            id=activity.id,
            kind=str(activity.kind),
            title=activity.title,
            completed=bool(p and p.completed_at),
            score=round(100 * p.score) if p and p.completed_at else None,
        )
        for activity, p in rows
    ]

    try:
        playback = playback_for(lesson, settings)
    except MediaNotConfigured:
        playback = None

    ordered = outline.lessons
    index = next(i for i, item in enumerate(ordered) if item.lesson.id == lesson.id)
    prev_item = ordered[index - 1] if index > 0 else None
    next_item = ordered[index + 1] if index + 1 < len(ordered) else None
    unit = next(u.unit for u in outline.units if any(i.lesson.id == lesson.id for i in u.lessons))

    return LessonDetail(
        id=lesson.id,
        number=lesson.number,
        title=lesson.title,
        description=lesson.description,
        duration_seconds=lesson.duration_seconds,
        course_slug=outline.course.slug,
        course_title=outline.course.title,
        unit=LessonRef(id=unit.id, number=unit.number, title=unit.title),
        playback=playback,
        progress=LessonProgressOut(
            position_seconds=progress.position_seconds if progress else 0,
            watched_seconds=progress.watched_seconds if progress else 0,
            completed=state.completed,
        ),
        activities=activities,
        prev_lesson_id=prev_item.lesson.id if prev_item else None,
        next_lesson_id=next_item.lesson.id if next_item else None,
    )


@router.post("/{lesson_id}/progress", response_model=LessonProgressOut)
async def save_watch_progress(
    lesson_id: int,
    body: WatchProgressIn,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
):
    state, _ = await resolve_lesson(session, user, lesson_id)
    progress = await progress_service.record_watch(
        session,
        user,
        state.lesson,
        position_seconds=body.position_seconds,
        watched_seconds=body.watched_seconds,
        complete_ratio=settings.lesson_complete_ratio,
    )
    return LessonProgressOut(
        position_seconds=progress.position_seconds,
        watched_seconds=progress.watched_seconds,
        completed=progress.completed_at is not None,
    )


@router.post("/{lesson_id}/complete", response_model=LessonProgressOut)
async def complete_lesson(lesson_id: int, user: CurrentUser, session: SessionDep):
    """Completes lessons whose watch time can't be measured (no video, or a Telegram video)."""
    state, _ = await resolve_lesson(session, user, lesson_id)
    if state.lesson.video_id and state.lesson.video_provider in TRACKED_PROVIDERS:
        raise HTTPException(status.HTTP_409_CONFLICT, "Video lessons complete by watching")
    progress = await progress_service.mark_lesson_complete(session, user, state.lesson)
    return LessonProgressOut(
        position_seconds=progress.position_seconds,
        watched_seconds=progress.watched_seconds,
        completed=True,
    )


@router.post("/{lesson_id}/send-video", status_code=status.HTTP_204_NO_CONTENT)
async def send_video_to_chat(
    lesson_id: int, request: Request, user: CurrentUser, session: SessionDep
):
    """Ask the bot to send the lesson video to the student's chat.

    Access is checked exactly like opening the lesson. The video is sent with
    `protect_content`, so Telegram blocks forwarding and saving it.
    """
    state, outline = await resolve_lesson(session, user, lesson_id)
    lesson = state.lesson
    if lesson.video_provider != VideoProvider.TELEGRAM or not lesson.video_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This lesson has no Telegram video")

    bot = bot_for(user.teacher_id)
    if bot is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Bot is not running")

    caption = f"<b>{html.escape(outline.course.title)}</b>\n{html.escape(lesson.title)}"
    try:
        await bot.send_video(
            user.telegram_id, lesson.video_id, caption=caption, protect_content=True
        )
    except TelegramForbiddenError as exc:  # the student blocked the bot or never started it
        raise HTTPException(status.HTTP_409_CONFLICT, "bot_not_started") from exc
    except TelegramAPIError as exc:
        log.exception("Could not send video for lesson %s", lesson.id)
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "video_send_failed") from exc

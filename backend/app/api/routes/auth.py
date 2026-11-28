from fastapi import APIRouter, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import SessionDep, SettingsDep
from app.api.presenters import user_out
from app.core.security import (
    InvalidInitData,
    TelegramUser,
    create_access_token,
    validate_init_data,
)
from app.models import AccessStatus, Teacher, User
from app.schemas import DevAuthIn, TelegramAuthIn, TokenOut
from app.services import teachers
from app.services.users import upsert_telegram_user

router = APIRouter(prefix="/auth", tags=["auth"])


async def _school(session: AsyncSession, slug: str | None) -> Teacher:
    teacher = await teachers.get_by_slug(session, slug)
    if teacher is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "teacher_not_found")
    return teacher


async def _upsert(session: AsyncSession, tg: TelegramUser, teacher: Teacher) -> User:
    try:
        return await upsert_telegram_user(session, tg, teacher)
    except teachers.WrongTeacher as exc:
        # One student, one teacher: this person already studies in another school.
        raise HTTPException(status.HTTP_403_FORBIDDEN, "other_teacher") from exc


@router.post("/telegram", response_model=TokenOut)
async def login_with_telegram(body: TelegramAuthIn, session: SessionDep, settings: SettingsDep):
    """Exchange Mini App `initData` (verified with the school's bot token) for an API token."""
    # The data is signed with the token of the bot that opened the app. Without `?t=`
    # (e.g. an old link) every school's bot is tried, the default one first.
    candidates = (
        [await _school(session, body.teacher)]
        if body.teacher
        else sorted(await teachers.active_teachers(session), key=lambda x: not x.is_default)
    )
    tg_user, teacher = None, None
    for candidate in candidates:
        try:
            tg_user = validate_init_data(
                body.init_data,
                teachers.bot_token(candidate, settings),
                settings.init_data_max_age_seconds,
            )
        except (InvalidInitData, teachers.TeacherError):
            continue
        teacher = candidate
        break
    if tg_user is None or teacher is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid Telegram data")

    user = await _upsert(session, tg_user, teacher)
    token = create_access_token(user.id, settings.jwt_secret, settings.jwt_ttl_minutes)
    return TokenOut(access_token=token, user=user_out(user))


@router.post("/dev", response_model=TokenOut, include_in_schema=False)
async def login_for_development(body: DevAuthIn, session: SessionDep, settings: SettingsDep):
    """Log in without Telegram. Only available when DEV_AUTH_ENABLED=true outside production."""
    if settings.is_production or not settings.dev_auth_enabled:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    teacher = await _school(session, body.teacher)
    user = await _upsert(
        session, TelegramUser(id=body.telegram_id, first_name=body.first_name), teacher
    )
    if body.approved and user.access != AccessStatus.APPROVED:
        user.access = AccessStatus.APPROVED
        await session.commit()
    token = create_access_token(user.id, settings.jwt_secret, settings.jwt_ttl_minutes)
    return TokenOut(access_token=token, user=user_out(user))

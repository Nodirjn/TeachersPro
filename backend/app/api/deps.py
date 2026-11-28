from datetime import timedelta
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.security import decode_access_token
from app.core.time import as_utc, utcnow
from app.db.session import get_session
from app.models import User, UserRole, UserStatus

bearer = HTTPBearer(auto_error=False)
SEEN_EVERY = timedelta(minutes=5)

SessionDep = Annotated[AsyncSession, Depends(get_session)]
SettingsDep = Annotated[Settings, Depends(get_settings)]


async def get_current_user(
    session: SessionDep,
    settings: SettingsDep,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> User:
    unauthorized = HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    if credentials is None:
        raise unauthorized
    try:
        user_id = decode_access_token(credentials.credentials, settings.jwt_secret)
    except jwt.PyJWTError as exc:
        raise unauthorized from exc

    user = await session.get(User, user_id)
    if user is None:
        raise unauthorized
    if user.status == UserStatus.BLOCKED:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Account is blocked")
    now = utcnow()
    if user.last_seen_at is None or now - as_utc(user.last_seen_at) > SEEN_EVERY:
        user.last_seen_at = now  # for the teacher's "last active" column
        await session.commit()
    return user


AnyUser = Annotated[User, Depends(get_current_user)]


async def get_approved_user(user: AnyUser, session: SessionDep) -> User:
    """Everything in the app needs a teacher's approval first (admins always pass),
    and a school whose subscription is active (or in its grace days)."""
    if not user.is_approved:
        raise HTTPException(status.HTTP_403_FORBIDDEN, f"access_{user.access}")
    if user.role != UserRole.ADMIN:
        from app.services import billing, teachers

        if not await billing.platform_open(session, await teachers.teacher_of(session, user)):
            # 402: the school's subscription ended. Data is kept; paying reopens the app.
            raise HTTPException(status.HTTP_402_PAYMENT_REQUIRED, "school_suspended")
    return user


CurrentUser = Annotated[User, Depends(get_approved_user)]


async def require_builtin_content(user: CurrentUser, session: SessionDep) -> None:
    """Games that ship as files belong to the default teacher's school only (for now)."""
    from app.services import teachers

    if not await teachers.has_builtin_content(session, user):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "not_in_this_school")

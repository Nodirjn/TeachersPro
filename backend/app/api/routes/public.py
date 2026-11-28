"""The public /start page: who the platform is for, prices, and self-serve signup.

Signing up needs no one from our side: the person proves their Telegram account
(the Login Widget; a plain ID only in development), a school is created on the free
trial with the sections that suit their audience, and they land in the admin panel's
setup wizard with a session. Every signup is also kept as a lead for the owners.
"""

from __future__ import annotations

import time
from collections import deque
from typing import Any, Literal

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.deps import SessionDep, SettingsDep
from app.api.routes.admin import LOGIN_MAX_AGE, OwnerDep, WidgetIn
from app.core.security import InvalidInitData, create_admin_token, validate_login_widget
from app.models import Lead
from app.services import billing, languages, teachers

router = APIRouter(prefix="/public", tags=["public"])

Audience = Literal["tutor", "center", "university"]

# Sections switched on for each audience (they can change it later in the panel).
AUDIENCES: dict[str, dict[str, Any]] = {
    "tutor": {"modules": {}, "students": ["1-20", "20-50", "50-100", "100+"]},
    "center": {"modules": {}, "students": ["50-200", "200-500", "500-1000", "1000+"]},
    "university": {
        "modules": {"games": False, "daily_task": False, "marathons": False},
        "students": ["100-500", "500-2000", "2000+"],
    },
}

# A tiny limiter: at most N signups per address per hour (one process; enough for a form).
_RECENT: dict[str, deque[float]] = {}
SIGNUPS_PER_HOUR = 5


def _limit(request: Request) -> None:
    key = request.client.host if request.client else "?"
    now = time.monotonic()
    hits = _RECENT.setdefault(key, deque())
    while hits and now - hits[0] > 3600:
        hits.popleft()
    if len(hits) >= SIGNUPS_PER_HOUR:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "too_many_signups")
    hits.append(now)


@router.get("/start")
async def start_info(session: SessionDep, settings: SettingsDep):
    default = await teachers.get_default(session)
    return {
        # The platform's own bot signs people in on the page (Telegram Login Widget).
        "bot_username": default.bot_username,
        "audiences": {k: {"students": v["students"]} for k, v in AUDIENCES.items()},
        "prices": billing.prices(settings),
        "trial_days": settings.trial_days,
        "setup_includes_months": settings.setup_includes_months,
        "catalog": languages.catalog(),
        "dev_signup": not settings.is_production and settings.dev_auth_enabled,
    }


class SignupIn(BaseModel):
    audience: Audience
    name: str = Field(min_length=2, max_length=160)
    school_name: str = Field(min_length=2, max_length=128)
    contact: str = Field(default="", max_length=160)
    students: str = Field(default="", max_length=16)
    target_language: str = Field(max_length=8)
    ui_languages: list[str] = Field(min_length=1, max_length=8)
    telegram: WidgetIn | None = None
    telegram_id: int | None = None  # development only


async def _who(session: SessionDep, body: SignupIn, settings) -> int:  # type: ignore[no-untyped-def]
    if body.telegram is not None:
        default = await teachers.get_default(session)
        try:
            tg = validate_login_widget(
                body.telegram.model_dump(), teachers.bot_token(default, settings), LOGIN_MAX_AGE
            )
        except (InvalidInitData, teachers.TeacherError) as exc:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid_telegram") from exc
        return tg.id
    if body.telegram_id and not settings.is_production and settings.dev_auth_enabled:
        return body.telegram_id
    raise HTTPException(status.HTTP_401_UNAUTHORIZED, "telegram_required")


@router.post("/signup", status_code=status.HTTP_201_CREATED)
async def signup(body: SignupIn, request: Request, session: SessionDep, settings: SettingsDep):
    _limit(request)
    telegram_id = await _who(session, body, settings)
    lead = Lead(
        audience=body.audience,
        name=body.name.strip(),
        organisation=body.school_name.strip(),
        contact=body.contact.strip(),
        telegram_id=telegram_id,
        language=body.ui_languages[0],
        students=body.students,
    )
    session.add(lead)
    await session.commit()
    try:
        school = await teachers.create_self_serve(
            session,
            body.school_name,
            telegram_id,
            body.target_language,
            body.ui_languages,
            AUDIENCES[body.audience]["modules"],
        )
    except teachers.TeacherError as exc:
        lead.note = str(exc)
        await session.commit()
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc
    lead.teacher_id = school.id
    await session.commit()
    token = create_admin_token(telegram_id, settings.jwt_secret, settings.jwt_ttl_minutes)
    return {"access_token": token, "name": body.name, "school_id": school.id}


@router.get("/leads")
async def leads(admin: OwnerDep, session: SessionDep):
    rows = await session.scalars(select(Lead).order_by(Lead.id.desc()).limit(500))
    return [
        {
            "id": r.id,
            "audience": r.audience,
            "name": r.name,
            "organisation": r.organisation,
            "contact": r.contact,
            "telegram_id": r.telegram_id,
            "students": r.students,
            "school_id": r.teacher_id,
            "note": r.note,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]

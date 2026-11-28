"""Web admin panel API (https://<domain>/admin).

People sign in with the Telegram Login Widget. A teacher (or an assistant) manages
their own school; platform owners (OWNER_TELEGRAM_IDS) also see every school and
can add teachers.
"""

from __future__ import annotations

import html
from typing import Annotated, Any

import jwt
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import SessionDep, SettingsDep
from app.bot.notify import approval_text, notify_student
from app.bot.registry import bot_for, registry
from app.bot.texts import t
from app.core.config import Settings
from app.core.security import (
    InvalidInitData,
    create_admin_token,
    decode_admin_token,
    validate_login_widget,
)
from app.models import Course, RequestStatus, Teacher, User, UserRole
from app.services import admin_stats, app_access, audit, enrollments, teachers
from app.services.users import get_by_telegram_id

router = APIRouter(prefix="/admin", tags=["admin panel"])
bearer = HTTPBearer(auto_error=False)
LOGIN_MAX_AGE = 24 * 60 * 60


# --- who is signed in ------------------------------------------------------------------


class Admin:
    def __init__(self, telegram_id: int, owner: bool, schools: list[Teacher]) -> None:
        self.telegram_id = telegram_id
        self.owner = owner
        self.schools = schools

    def school(self, school_id: int) -> Teacher:
        for school in self.schools:
            if school.id == school_id:
                return school
        raise HTTPException(status.HTTP_404_NOT_FOUND, "School not found")


async def _schools_of(session: AsyncSession, telegram_id: int, settings: Settings) -> Admin:
    await teachers.get_default(session)
    owner = telegram_id in settings.owners
    every = list(await session.scalars(select(Teacher).order_by(Teacher.id)))
    mine = [
        s for s in every if owner or (s.active and telegram_id in teachers.admin_ids(s, settings))
    ]
    return Admin(telegram_id, owner, mine)


async def current_admin(
    session: SessionDep,
    settings: SettingsDep,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> Admin:
    if credentials is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    try:
        telegram_id = decode_admin_token(credentials.credentials, settings.jwt_secret)
    except jwt.PyJWTError as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated") from exc
    admin = await _schools_of(session, telegram_id, settings)
    if not admin.schools:  # removed as an admin since signing in
        raise HTTPException(status.HTTP_403_FORBIDDEN, "not_admin")
    return admin


AdminDep = Annotated[Admin, Depends(current_admin)]


def require_owner(admin: AdminDep) -> Admin:
    if not admin.owner:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Owners only")
    return admin


OwnerDep = Annotated[Admin, Depends(require_owner)]


async def _acting_user(session: AsyncSession, admin: Admin, school: Teacher) -> User:
    """The admin as a user row (for "approved by …"). Created on first use."""
    user = await get_by_telegram_id(session, admin.telegram_id)
    if user is None:
        user = User(
            telegram_id=admin.telegram_id,
            teacher_id=school.id,
            role=UserRole.ADMIN,
            first_name="Admin",
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)
    return user


def _school_out(school: Teacher, settings: Settings) -> dict[str, Any]:
    return {
        "id": school.id,
        "slug": school.slug,
        "name": school.name,
        "is_default": school.is_default,
        "active": school.active,
        "bot_username": school.bot_username,
        "bot_running": registry.for_teacher(school.id) is not None,
        "admin_ids": teachers.admin_ids(school, settings),
        "app_url": teachers.webapp_url(school, settings),
        "reminders_enabled": school.reminders_enabled,
        "weekly_report": school.weekly_report,
        **teachers.branding(school),
    }


# --- signing in ---------------------------------------------------------------------------


@router.get("/auth/config")
async def auth_config(session: SessionDep, settings: SettingsDep):
    """The bot whose Login Widget the sign-in page shows (the default teacher's bot)."""
    default = await teachers.get_default(session)
    return {"bot_username": default.bot_username, "dev": settings.dev_auth_enabled}


class WidgetIn(BaseModel):
    id: int
    first_name: str = ""
    last_name: str | None = None
    username: str | None = None
    photo_url: str | None = None
    auth_date: int
    hash: str = Field(min_length=10, max_length=128)


async def _session_for(session: AsyncSession, telegram_id: int, settings: Settings, name: str):
    admin = await _schools_of(session, telegram_id, settings)
    if not admin.schools:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "not_admin")
    token = create_admin_token(telegram_id, settings.jwt_secret, settings.jwt_ttl_minutes)
    return {"access_token": token, "name": name}


@router.post("/auth/telegram")
async def login_with_widget(body: WidgetIn, session: SessionDep, settings: SettingsDep):
    data = body.model_dump()
    tg = None
    for school in sorted(await teachers.active_teachers(session), key=lambda s: not s.is_default):
        try:
            tg = validate_login_widget(data, teachers.bot_token(school, settings), LOGIN_MAX_AGE)
            break
        except (InvalidInitData, teachers.TeacherError):
            continue
    if tg is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid Telegram data")
    name = " ".join(p for p in (tg.first_name, tg.last_name) if p) or (tg.username or "")
    return await _session_for(session, tg.id, settings, name)


class DevLoginIn(BaseModel):
    telegram_id: int


@router.post("/auth/dev", include_in_schema=False)
async def login_for_development(body: DevLoginIn, session: SessionDep, settings: SettingsDep):
    if settings.is_production or not settings.dev_auth_enabled:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    return await _session_for(session, body.telegram_id, settings, "Developer")


@router.get("/me")
async def me(admin: AdminDep, settings: SettingsDep):
    return {
        "telegram_id": admin.telegram_id,
        "owner": admin.owner,
        "schools": [_school_out(s, settings) for s in admin.schools],
    }


# --- one school ------------------------------------------------------------------------------


@router.get("/schools/{school_id}/overview")
async def overview(school_id: int, admin: AdminDep, session: SessionDep, settings: SettingsDep):
    school = admin.school(school_id)
    return {
        "school": _school_out(school, settings),
        **(await admin_stats.school_overview(session, school.id)),
    }


@router.get("/schools/{school_id}/students")
async def students(school_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    return await admin_stats.school_students(session, school.id)


async def _student(session: AsyncSession, school: Teacher, user_id: int) -> User:
    user = await session.get(User, user_id)
    if user is None or user.teacher_id != school.id or user.role == UserRole.ADMIN:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Student not found")
    return user


@router.get("/schools/{school_id}/students/{user_id}")
async def student(
    school_id: int, user_id: int, admin: AdminDep, session: SessionDep, settings: SettingsDep
):
    user = await _student(session, admin.school(school_id), user_id)
    return await admin_stats.student_report(session, user, settings)


@router.post("/schools/{school_id}/students/{user_id}/access/{action}")
async def change_access(
    school_id: int, user_id: int, action: str, admin: AdminDep, session: SessionDep
):
    school = admin.school(school_id)
    user = await _student(session, school, user_id)
    actor = await _acting_user(session, admin, school)
    bot = bot_for(school.id)
    if action in ("approve", "reject"):
        if not await app_access.decide(session, user, actor, action == "approve", bot):
            raise HTTPException(status.HTTP_409_CONFLICT, "already_decided")
    elif action == "revoke":
        await app_access.revoke(session, user, actor, bot)
    else:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown action")
    await audit.record(
        session, admin.telegram_id, school.id, f"access.{action}", admin_stats.person(user)["name"]
    )
    return admin_stats.person(user)


@router.get("/schools/{school_id}/courses")
async def courses(school_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    rows = await session.scalars(
        select(Course).where(Course.teacher_id == school.id).order_by(Course.position, Course.id)
    )
    return [
        {
            "id": c.id,
            "slug": c.slug,
            "title": c.title,
            "level": c.level,
            "access": str(c.access),
            "published": c.is_published,
        }
        for c in rows
    ]


@router.get("/schools/{school_id}/course-requests")
async def course_requests(school_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    return [
        {
            "id": r.id,
            "student": admin_stats.person(r.user),
            "course": {"id": r.course.id, "title": r.course.title},
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in await enrollments.list_pending(session, school.id)
    ]


class DecisionIn(BaseModel):
    days: int | None = Field(default=None, ge=1, le=3650)  # None = unlimited


@router.post("/schools/{school_id}/course-requests/{request_id}/{action}")
async def decide_course_request(
    school_id: int,
    request_id: int,
    action: str,
    body: DecisionIn,
    admin: AdminDep,
    session: SessionDep,
):
    school = admin.school(school_id)
    request = await enrollments.get_request(session, request_id)
    if request is None or request.course.teacher_id != school.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Request not found")
    if request.status != RequestStatus.PENDING:
        raise HTTPException(status.HTTP_409_CONFLICT, "already_decided")
    actor = await _acting_user(session, admin, school)
    student, course = request.user, request.course
    bot = bot_for(school.id)
    if action == "approve":
        enrollment = await enrollments.grant(session, student, course, body.days, granted_by=actor)
        await notify_student(bot, student, approval_text(student, course.title, enrollment))
    elif action == "reject":
        await enrollments.reject(session, request, actor)
        await notify_student(
            bot, student, t("rejected", student.language, course=html.escape(course.title))
        )
    else:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown action")
    await audit.record(
        session,
        admin.telegram_id,
        school.id,
        f"course_request.{action}",
        f"{admin_stats.person(student)['name']} → {course.title}",
    )
    return {"ok": True}


class GrantIn(BaseModel):
    course_id: int
    days: int | None = Field(default=None, ge=1, le=3650)


@router.post("/schools/{school_id}/students/{user_id}/courses")
async def grant_course(
    school_id: int, user_id: int, body: GrantIn, admin: AdminDep, session: SessionDep
):
    school = admin.school(school_id)
    user = await _student(session, school, user_id)
    course = await session.get(Course, body.course_id)
    if course is None or course.teacher_id != school.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    actor = await _acting_user(session, admin, school)
    enrollment = await enrollments.grant(session, user, course, body.days, granted_by=actor)
    await notify_student(bot_for(school.id), user, approval_text(user, course.title, enrollment))
    await audit.record(
        session,
        admin.telegram_id,
        school.id,
        "course.grant",
        f"{admin_stats.person(user)['name']} → {course.title}"
        + (f" ({body.days} kun)" if body.days else ""),
    )
    return {"ok": True, "expires_at": admin_stats._iso(enrollment.expires_at)}


@router.delete(
    "/schools/{school_id}/students/{user_id}/courses/{course_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def revoke_course(
    school_id: int, user_id: int, course_id: int, admin: AdminDep, session: SessionDep
):
    school = admin.school(school_id)
    user = await _student(session, school, user_id)
    course = await session.get(Course, course_id)
    if course is None or course.teacher_id != school.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    await enrollments.revoke(session, user, course)
    await audit.record(
        session,
        admin.telegram_id,
        school.id,
        "course.revoke",
        f"{admin_stats.person(user)['name']} → {course.title}",
    )


# --- owners: teachers -------------------------------------------------------------------------


@router.get("/teachers")
async def list_teachers(admin: OwnerDep, session: SessionDep, settings: SettingsDep):
    out = []
    for school in admin.schools:
        stats = await admin_stats.school_overview(session, school.id)
        out.append(
            {
                **_school_out(school, settings),
                "students": stats["students"],
                "pending": stats["pending"],
                "active_week": stats["active_week"],
            }
        )
    return out


class TeacherIn(BaseModel):
    slug: str = Field(min_length=3, max_length=32)
    name: str = Field(min_length=2, max_length=128)
    bot_token: str = Field(min_length=20, max_length=128)
    admin_ids: list[int] = Field(min_length=1, max_length=10)


async def _start_bot(request: Request, school: Teacher, settings: Settings) -> None:
    from app.bot.runtime import bots_enabled, start_teacher_bot

    if bots_enabled(settings) and request.app.state.dp is not None:
        await start_teacher_bot(school, settings)


@router.post("/teachers", status_code=status.HTTP_201_CREATED)
async def add_teacher(
    body: TeacherIn, request: Request, admin: OwnerDep, session: SessionDep, settings: SettingsDep
):
    try:
        school = await teachers.create_teacher(
            session, body.slug, body.name, body.bot_token, body.admin_ids
        )
    except teachers.TeacherError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    await _start_bot(request, school, settings)  # works at once, no restart needed
    await session.commit()  # the bot's username
    await audit.record(session, admin.telegram_id, school.id, "teacher.create", school.name)
    return _school_out(school, settings)


class TeacherUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=128)
    admin_ids: list[int] | None = Field(default=None, min_length=1, max_length=10)
    active: bool | None = None


@router.patch("/teachers/{school_id}")
async def update_teacher(
    school_id: int,
    body: TeacherUpdate,
    request: Request,
    admin: OwnerDep,
    session: SessionDep,
    settings: SettingsDep,
):
    from app.bot.runtime import stop_teacher_bot

    school = admin.school(school_id)
    if body.name is not None:
        school.name = body.name.strip()
    if body.admin_ids is not None:
        school.admin_ids = list(dict.fromkeys(body.admin_ids))
    if body.active is not None and not school.is_default and body.active != school.active:
        school.active = body.active
        if body.active:
            await _start_bot(request, school, settings)
        else:
            await stop_teacher_bot(school.id)
    await session.commit()
    await audit.record(session, admin.telegram_id, school.id, "teacher.update", school.name)
    return _school_out(school, settings)


# --- Gym: the teacher's review of an answer ------------------------------------------------


class GymReviewIn(BaseModel):
    comment: str = Field(default="", max_length=2000)
    overrides: dict[str, str] = Field(default_factory=dict)


@router.post("/schools/{school_id}/gym/attempts/{attempt_id}/review")
async def review_gym_attempt(
    school_id: int, attempt_id: int, body: GymReviewIn, admin: AdminDep, session: SessionDep
):
    from app.api.routes.gym import _attempt_out
    from app.core.time import utcnow
    from app.models import GymAttempt
    from app.services import gym_text

    school = admin.school(school_id)
    attempt = await session.get(GymAttempt, attempt_id)
    owner = await session.get(User, attempt.user_id) if attempt else None
    if attempt is None or owner is None or owner.teacher_id != school.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Attempt not found")
    actor = await _acting_user(session, admin, school)
    keys = {item["key"] for item in attempt.feedback}
    attempt.teacher_comment = body.comment.strip()
    attempt.teacher_overrides = {
        k: v for k, v in body.overrides.items() if k in keys and v in gym_text.STATUS_SCORE
    }
    attempt.reviewed_at = utcnow()
    attempt.reviewed_by = actor.id
    await session.commit()
    await audit.record(
        session, admin.telegram_id, school.id, "gym.review", admin_stats.person(owner)["name"]
    )
    return _attempt_out(attempt)

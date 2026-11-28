"""Admin panel: platform numbers for owners, the activity history and school branding."""

from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, File, HTTPException, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.deps import SessionDep, SettingsDep
from app.api.routes.admin import AdminDep, OwnerDep
from app.core.time import as_utc, utcnow
from app.models import (
    ActivityProgress,
    LessonProgress,
    ReadingSession,
    SpeakingSubmission,
    User,
    UserRole,
    WordPathDay,
)
from app.services import audit, branding, teachers

router = APIRouter(prefix="/admin", tags=["admin panel"])
DAYS = 30


# --- owners: the whole platform ----------------------------------------------------------------


@router.get("/platform")
async def platform(admin: OwnerDep, session: SessionDep, settings: SettingsDep):
    tz = ZoneInfo(settings.timezone)
    now = utcnow()
    since = now - timedelta(days=DAYS)
    today = now.astimezone(tz).date()
    days = [today - timedelta(days=i) for i in range(DAYS - 1, -1, -1)]

    def local(ts) -> date:  # type: ignore[no-untyped-def]
        return as_utc(ts).astimezone(tz).date()

    users = list(await session.scalars(select(User).where(User.role != UserRole.ADMIN)))
    school_of = {u.id: u.teacher_id for u in users}
    series: dict[str, dict[date, int]] = defaultdict(lambda: defaultdict(int))
    per_school: dict[int, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    # Active = did something that day (any of the sources below).
    active_days: dict[date, set[int]] = defaultdict(set)

    for u in users:
        s = per_school[u.teacher_id or 0]
        if u.is_approved:
            s["students"] += 1
        elif str(u.access) == "pending":
            s["pending"] += 1
        if u.created_at and as_utc(u.created_at) >= since:
            series["new"][local(u.created_at)] += 1
            s["new"] += 1
        if u.last_seen_at and as_utc(u.last_seen_at) >= now - timedelta(days=7):
            s["active_week"] += 1

    async def collect(name: str, query) -> None:  # type: ignore[no-untyped-def]
        for uid, ts in (await session.execute(query)).all():
            if ts is None or uid not in school_of:
                continue
            d = ts if isinstance(ts, date) and not hasattr(ts, "hour") else local(ts)
            series[name][d] += 1
            per_school[school_of[uid] or 0][name] += 1
            active_days[d].add(uid)

    await collect(
        "lessons",
        select(LessonProgress.user_id, LessonProgress.completed_at).where(
            LessonProgress.completed_at >= since
        ),
    )
    await collect(
        "activities",
        select(ActivityProgress.user_id, ActivityProgress.completed_at).where(
            ActivityProgress.completed_at >= since
        ),
    )
    await collect(
        "speaking",
        select(SpeakingSubmission.user_id, SpeakingSubmission.created_at).where(
            SpeakingSubmission.created_at >= since
        ),
    )
    await collect(
        "words",
        select(WordPathDay.user_id, WordPathDay.local_date).where(
            WordPathDay.local_date >= since.astimezone(tz).date()
        ),
    )
    await collect(
        "reading",
        select(ReadingSession.user_id, ReadingSession.created_at).where(
            ReadingSession.created_at >= since
        ),
    )

    schools = []
    for school in admin.schools:
        s = per_school.get(school.id, {})
        schools.append(
            {
                "id": school.id,
                "name": school.name,
                "active": school.active,
                "bot_username": school.bot_username,
                **{
                    k: s.get(k, 0)
                    for k in (
                        "students",
                        "pending",
                        "active_week",
                        "new",
                        "lessons",
                        "activities",
                        "speaking",
                        "words",
                        "reading",
                    )
                },
            }
        )
    totals = {
        k: sum(row[k] for row in schools)  # type: ignore[misc]
        for k in ("students", "pending", "active_week", "new", "lessons", "speaking", "words")
    }
    totals["schools"] = sum(1 for s in admin.schools if s.active)
    return {
        "days": [d.isoformat() for d in days],
        "series": {
            "active": [len(active_days.get(d, ())) for d in days],
            **{
                name: [series[name].get(d, 0) for d in days]
                for name in ("new", "lessons", "activities", "speaking", "words", "reading")
            },
        },
        "totals": totals,
        "schools": sorted(schools, key=lambda r: -r["active_week"]),
    }


# --- the activity history ---------------------------------------------------------------------


@router.get("/audit")
async def audit_log(
    admin: AdminDep,
    session: SessionDep,
    school_id: int | None = None,
    before: int | None = None,
):
    ids = [s.id for s in admin.schools]
    if school_id is not None:
        admin.school(school_id)
        ids = [school_id]
    rows = await audit.recent(session, ids, limit=100, before=before)
    actors = {r.actor_id for r in rows}
    names = {
        u.telegram_id: u.display_name
        for u in await session.scalars(select(User).where(User.telegram_id.in_(actors or {0})))
    }
    schools = {s.id: s.name for s in admin.schools}
    return {
        "items": [audit.out(r, names, schools) for r in rows],
        "next": rows[-1].id if len(rows) == 100 else None,
    }


# --- branding -------------------------------------------------------------------------------------


class BrandingIn(BaseModel):
    app_title: str | None = Field(default=None, max_length=64)
    tagline: str | None = Field(default=None, max_length=128)
    brand_color: str | None = None


@router.patch("/schools/{school_id}/branding")
async def update_branding(school_id: int, body: BrandingIn, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    if body.brand_color is not None:
        if body.brand_color not in branding.COLORS:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Unknown colour")
        school.brand_color = body.brand_color
    if body.app_title is not None:
        school.app_title = body.app_title.strip()
    if body.tagline is not None:
        school.tagline = body.tagline.strip()
    await session.commit()
    await audit.record(
        session,
        admin.telegram_id,
        school.id,
        "branding.update",
        f"{school.app_title or school.name} · {school.brand_color}",
    )
    return teachers.branding(school)


@router.post("/schools/{school_id}/logo")
async def upload_logo(
    school_id: int,
    admin: AdminDep,
    session: SessionDep,
    settings: SettingsDep,
    file: UploadFile = File(...),
):
    school = admin.school(school_id)
    try:
        branding.store_logo(school, await file.read(branding.LOGO_MAX_BYTES + 1), settings)
    except branding.BrandingError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    await session.commit()
    await audit.record(session, admin.telegram_id, school.id, "branding.update", "Yangi logo")
    return teachers.branding(school)


@router.delete("/schools/{school_id}/logo")
async def delete_logo(school_id: int, admin: AdminDep, session: SessionDep, settings: SettingsDep):
    school = admin.school(school_id)
    branding.remove_logo(school, settings)
    await session.commit()
    await audit.record(
        session, admin.telegram_id, school.id, "branding.update", "Logo olib tashlandi"
    )
    return teachers.branding(school)

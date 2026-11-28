"""Mini App: the sections each teacher builds — Resources, Extra Practice sets,
Marathons and the school leaderboard. Everything is limited to the student's school."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.deps import CurrentUser, SessionDep, SettingsDep
from app.models import Marathon, MarathonEntry, PracticeResult, PracticeSet, Resource, User
from app.services import grammar, modules, sections, teachers

router = APIRouter(tags=["school sections"])


async def _section_on(session: SessionDep, user: User, key: str) -> int:
    teacher = await teachers.teacher_of(session, user)
    if not modules.enabled(teacher, key):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "section_off")
    return teacher.id


# --- Resources --------------------------------------------------------------------------------


@router.get("/resources")
async def list_resources(user: CurrentUser, session: SessionDep):
    school = await _section_on(session, user, "resources")
    rows = await session.scalars(
        select(Resource)
        .where(Resource.teacher_id == school, Resource.published.is_(True))
        .order_by(Resource.position, Resource.id)
    )
    return [
        {
            "id": r.id,
            "title": r.title,
            "description": r.description,
            "kind": r.kind,
            "url": r.url,
            "body": r.body,
            "tag": r.tag,
        }
        for r in rows
    ]


# --- Extra Practice sets ---------------------------------------------------------------------


@router.get("/practice/sets")
async def list_practice_sets(user: CurrentUser, session: SessionDep):
    school = await _section_on(session, user, "extra_practice")
    sets = await sections.practice_sets(session, school, published_only=True)
    results = {
        r.set_id: r
        for r in await session.scalars(
            select(PracticeResult).where(PracticeResult.user_id == user.id)
        )
    }
    return [
        {
            "id": s.id,
            "title": s.title,
            "description": s.description,
            "skill": s.skill,
            "level": s.level,
            "group": s.group,
            "questions": len(s.questions),
            "best": results[s.id].best_score if s.id in results else None,
            "attempts": results[s.id].attempts if s.id in results else 0,
        }
        for s in sets
    ]


async def _practice_set(session: SessionDep, user: User, set_id: int) -> PracticeSet:
    school = await _section_on(session, user, "extra_practice")
    item = await session.get(PracticeSet, set_id)
    if item is None or item.teacher_id != school or not item.published:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Set not found")
    return item


@router.get("/practice/sets/{set_id}")
async def get_practice_set(set_id: int, user: CurrentUser, session: SessionDep):
    item = await _practice_set(session, user, set_id)
    return {
        "id": item.id,
        "title": item.title,
        "description": item.description,
        "skill": item.skill,
        # Answers stay on the server; the app sends the student's answers back.
        "questions": [grammar.public(q) for q in item.questions],
    }


class PracticeAnswers(BaseModel):
    answers: dict[str, Any] = Field(default_factory=dict)


@router.post("/practice/sets/{set_id}/submit")
async def submit_practice_set(
    set_id: int, body: PracticeAnswers, user: CurrentUser, session: SessionDep
):
    item = await _practice_set(session, user, set_id)
    return await sections.grade_set(session, user, item, body.answers)


# --- Marathons -------------------------------------------------------------------------------


@router.get("/marathons")
async def list_marathons(user: CurrentUser, session: SessionDep):
    school = await _section_on(session, user, "marathons")
    rows = await session.scalars(
        select(Marathon)
        .where(Marathon.teacher_id == school, Marathon.published.is_(True))
        .order_by(Marathon.position, Marathon.id)
    )
    today = sections.local_today()
    out = []
    for m in rows:
        view = await sections.marathon_view(session, m, user, today)
        view.pop("days")
        out.append(view)
    return out


async def _marathon(session: SessionDep, user: User, marathon_id: int) -> Marathon:
    school = await _section_on(session, user, "marathons")
    marathon = await session.get(Marathon, marathon_id)
    if marathon is None or marathon.teacher_id != school or not marathon.published:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Marathon not found")
    return marathon


@router.get("/marathons/{marathon_id}")
async def get_marathon(marathon_id: int, user: CurrentUser, session: SessionDep):
    marathon = await _marathon(session, user, marathon_id)
    return await sections.marathon_view(session, marathon, user, sections.local_today())


@router.post("/marathons/{marathon_id}/join")
async def join_marathon(marathon_id: int, user: CurrentUser, session: SessionDep):
    marathon = await _marathon(session, user, marathon_id)
    exists = await session.scalar(
        select(MarathonEntry).where(
            MarathonEntry.user_id == user.id, MarathonEntry.marathon_id == marathon.id
        )
    )
    if exists is None:
        session.add(
            MarathonEntry(
                user_id=user.id,
                marathon_id=marathon.id,
                joined_on=sections.local_today(),
                done={},
            )
        )
        await session.commit()
    return await sections.marathon_view(session, marathon, user, sections.local_today())


@router.post("/marathons/{marathon_id}/days/{day}/done")
async def complete_marathon_day(marathon_id: int, day: int, user: CurrentUser, session: SessionDep):
    marathon = await _marathon(session, user, marathon_id)
    try:
        await sections.complete_day(session, user, marathon, day, sections.local_today())
    except sections.SectionError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc
    return await sections.marathon_view(session, marathon, user, sections.local_today())


# --- Leaderboard -----------------------------------------------------------------------------


@router.get("/leaderboard")
async def school_leaderboard(
    user: CurrentUser,
    session: SessionDep,
    period: str | None = Query(default=None, pattern="^(week|month|all)$"),
):
    teacher = await teachers.teacher_of(session, user)
    if not modules.enabled(teacher, "leaderboard"):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "section_off")
    return await sections.leaderboard(
        session, teacher.id, period or teacher.leaderboard_period, user
    )


# --- demo launcher (local testing only) ------------------------------------------------------


@router.get("/demo/personas", include_in_schema=False)
async def demo_personas(settings: SettingsDep):
    """The people to sign in as on the local demo page. 404 unless dev login is on."""
    if settings.is_production or not settings.dev_auth_enabled:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    from app.demo import PERSONAS

    return PERSONAS

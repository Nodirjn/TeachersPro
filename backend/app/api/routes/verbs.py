"""Irregular verbs in the Mini App."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field

from app.api.deps import CurrentUser, SessionDep, SettingsDep
from app.services import verbs

router = APIRouter(prefix="/verbs", tags=["irregular verbs"])


@router.get("")
async def verb_list(user: CurrentUser):
    data = verbs.load()
    return {"groups": data["groups"], "verbs": data["verbs"]}


@router.get("/dashboard")
async def dashboard(user: CurrentUser, session: SessionDep, settings: SettingsDep):
    return await verbs.dashboard(session, user, settings)


@router.get("/review")
async def review(user: CurrentUser, session: SessionDep, settings: SettingsDep):
    return {"verbs": await verbs.review_queue(session, user, settings)}


class AnswerIn(BaseModel):
    verb: str = Field(max_length=32)
    correct: bool
    mode: Literal["flashcard", "mcq", "gap", "match", "type", "build", "timed", "context", "review"]


class AnswersIn(BaseModel):
    answers: list[AnswerIn] = Field(default_factory=list, max_length=100)
    timed_score: int | None = Field(default=None, ge=0, le=200)


@router.post("/answers")
async def answers(body: AnswersIn, user: CurrentUser, session: SessionDep, settings: SettingsDep):
    if not body.answers and body.timed_score is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "No answers")
    result = await verbs.record(
        session,
        user,
        [(a.verb, a.correct, a.mode) for a in body.answers],
        body.timed_score,
        settings,
    )
    return result


class GoalIn(BaseModel):
    xp: int


@router.put("/goal", status_code=status.HTTP_204_NO_CONTENT)
async def set_goal(body: GoalIn, user: CurrentUser, session: SessionDep):
    if body.xp not in verbs.GOAL_OPTIONS:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Choose 30, 50, 100 or 150")
    p = await verbs.prefs(session, user)
    p.goal_xp = body.xp
    await session.commit()


@router.post("/badges/seen", status_code=status.HTTP_204_NO_CONTENT)
async def badges_seen(user: CurrentUser, session: SessionDep):
    await verbs.mark_badges_seen(session, user)

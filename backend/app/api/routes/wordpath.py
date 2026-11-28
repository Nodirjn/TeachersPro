from fastapi import APIRouter, HTTPException, status

from app.api.deps import CurrentUser, SessionDep, SettingsDep
from app.schemas import (
    PathCompleteIn,
    PathDayOut,
    PathSessionOut,
    PathStateOut,
    PathTopicOut,
)
from app.services import wordpath
from app.services.speaking import today

router = APIRouter(prefix="/path", tags=["beginner 1000"])


def _state_out(state: wordpath.PathState) -> PathStateOut:
    return PathStateOut(
        deck=wordpath.DECK,
        title=wordpath.TITLE,
        total_days=state.total_days,
        words_per_day=wordpath.WORDS_PER_DAY,
        total_words=state.total_words,
        learned=state.learned,
        current_day=state.current_day,
        can_start_new=state.can_start_new,
        finished=state.finished,
        streak=state.streak,
        premium=state.premium,
        completed=[
            PathDayOut(day=r.day, correct=r.correct, total=r.total)
            for r in sorted(state.completed.values(), key=lambda r: r.day)
        ],
        topics=[PathTopicOut(name=n, total=t, learned=lrn) for n, t, lrn in state.topics],
    )


@router.get("", response_model=PathStateOut)
async def get_path(user: CurrentUser, session: SessionDep, settings: SettingsDep):
    state = await wordpath.get_state(session, user, today(settings))
    if not state.total_days:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "The word list is not loaded yet")
    return _state_out(state)


@router.get("/days/{day}", response_model=PathSessionOut)
async def get_day(day: int, user: CurrentUser, session: SessionDep, settings: SettingsDep):
    try:
        state, new_ids, review_ids = await wordpath.build_session(
            session, user, day, today(settings)
        )
    except wordpath.PathError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, str(exc)) from exc
    return PathSessionOut(
        day=day,
        is_new=day not in state.completed,
        word_ids=new_ids,
        review_ids=review_ids,
        premium=state.premium,
    )


@router.post("/days/{day}/complete", response_model=PathStateOut)
async def complete_day(
    day: int, body: PathCompleteIn, user: CurrentUser, session: SessionDep, settings: SettingsDep
):
    try:
        state = await wordpath.complete_day(
            session, user, day, body.correct, body.total, today(settings)
        )
    except wordpath.PathError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, str(exc)) from exc
    return _state_out(state)

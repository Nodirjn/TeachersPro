from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status

from app.api.deps import CurrentUser, SessionDep, require_builtin_content
from app.models import User
from app.schemas import (
    CriticalBestOut,
    CriticalCheckIn,
    CriticalCheckOut,
    CriticalFinishIn,
    CriticalFinishOut,
    CriticalGameOut,
    CriticalListOut,
    CriticalQuestionOut,
    LeaderboardOut,
    LeaderRowOut,
)
from app.services import critical

router = APIRouter(
    prefix="/critical", tags=["critical thinking"], dependencies=[Depends(require_builtin_content)]
)


def _game(game_id: int) -> critical.Game:
    try:
        return critical.load_catalog().get(game_id)
    except critical.CriticalError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc)) from exc


def _best(record) -> CriticalBestOut | None:
    if record is None:
        return None
    return CriticalBestOut(
        score=record.best_score,
        correct=record.best_correct,
        stars=record.stars,
        attempts=record.attempts,
    )


@router.get("", response_model=CriticalListOut)
async def list_games(user: CurrentUser, session: SessionDep):
    catalog = critical.load_catalog()
    best = await critical.results(session, user)
    opened = critical.unlocked_ids(catalog, best)
    games = [
        CriticalGameOut(
            id=g.id,
            title=g.title,
            emoji=g.emoji,
            units=g.units,
            text=g.text,
            unlocked=g.id in opened,
            best=_best(best.get(g.id)),
            questions=[
                CriticalQuestionOut(
                    n=q.n,
                    component=q.component,
                    instruction=catalog.instructions.get(q.component, ""),
                    question=q.question,
                    options=list(q.options),
                )
                for q in g.questions
            ],
        )
        for g in catalog.games
    ]
    solved = sum(1 for g in catalog.games if g.id in best and best[g.id].stars >= 1)
    return CriticalListOut(
        games=games,
        total_stars=sum(r.stars for r in best.values()),
        max_stars=3 * len(catalog.games),
        total_score=sum(r.best_score for r in best.values()),
        solved=solved,
        badge=solved == len(catalog.games),
        seconds_per_question=critical.SECONDS_PER_QUESTION,
    )


@router.post("/{game_id}/check", response_model=CriticalCheckOut)
async def check_answer(game_id: int, body: CriticalCheckIn, user: CurrentUser, session: SessionDep):
    game = _game(game_id)
    opened = critical.unlocked_ids(critical.load_catalog(), await critical.results(session, user))
    if game.id not in opened:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This case is locked")
    question = next((q for q in game.questions if q.n == body.n), None)
    if question is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown question")
    return CriticalCheckOut(
        correct=body.choice == question.answer,
        answer=question.answer,
        explanation=question.explanation,
    )


@router.post("/{game_id}/finish", response_model=CriticalFinishOut)
async def finish_game(game_id: int, body: CriticalFinishIn, user: CurrentUser, session: SessionDep):
    game = _game(game_id)
    catalog = critical.load_catalog()
    if game.id not in critical.unlocked_ids(catalog, await critical.results(session, user)):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This case is locked")
    result = await critical.finish(
        session, user, game, [(a.n, a.choice, a.ms) for a in body.answers]
    )
    best = await critical.results(session, user)
    opened = critical.unlocked_ids(catalog, best)
    following = [g.id for g in catalog.games if g.id > game.id]
    solved = sum(1 for g in catalog.games if g.id in best and best[g.id].stars >= 1)
    return CriticalFinishOut(
        score=result.score,
        correct=result.correct,
        total=result.total,
        stars=result.stars,
        components=result.components,
        best=_best(result.record),  # type: ignore[arg-type]
        is_best=result.is_best,
        next_unlocked=bool(following) and following[0] in opened,
        badge=solved == len(catalog.games),
    )


def _row(row: tuple[int, User, int, int], me: User) -> LeaderRowOut:
    rank, person, score, stars = row
    name = person.first_name or (f"@{person.username}" if person.username else "Student")
    if person.last_name:
        name += f" {person.last_name[:1]}."
    return LeaderRowOut(rank=rank, name=name, score=score, stars=stars, me=person.id == me.id)


@router.get("/leaderboard", response_model=LeaderboardOut)
async def get_leaderboard(
    user: CurrentUser,
    session: SessionDep,
    mode: Literal["detective", "debate"] = "detective",
):
    top, mine = await critical.leaderboard(session, user, mode)
    return LeaderboardOut(rows=[_row(r, user) for r in top], me=_row(mine, user) if mine else None)

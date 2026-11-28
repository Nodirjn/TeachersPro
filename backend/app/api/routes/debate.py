from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.api.deps import CurrentUser, SessionDep, require_builtin_content
from app.schemas import CriticalBestOut
from app.services import critical, debate

router = APIRouter(
    prefix="/debate", tags=["critical thinking"], dependencies=[Depends(require_builtin_content)]
)

Side = Literal["for", "against", "irrelevant"]


class StatementOut(BaseModel):
    n: int
    text: str


class ChoiceOut(BaseModel):
    question: str
    options: list[str]


class DebateOut(BaseModel):
    id: int
    title: str
    emoji: str
    units: str
    motion: str
    unlocked: bool
    best: CriticalBestOut | None
    statements: list[StatementOut]
    evidence: ChoiceOut
    conclusion: ChoiceOut


class DebateListOut(BaseModel):
    debates: list[DebateOut]
    total_stars: int
    max_stars: int
    total_score: int
    solved: int
    max_score: int


class CheckIn(BaseModel):
    stage: Literal["sort", "evidence", "conclusion"]
    n: int = 0  # statement number, for "sort"
    side: Side | None = None
    choice: int | None = Field(default=None, ge=0, le=5)


class CheckOut(BaseModel):
    correct: bool
    answer: str | int
    why: str
    why_picked: str = ""


class FinishIn(BaseModel):
    sort: dict[int, Side] = Field(default_factory=dict)
    evidence: int | None = None
    conclusion: int | None = None


class FinishOut(BaseModel):
    score: int
    max_score: int
    stars: int
    parts: dict[str, list[int]]  # stage -> [points, max]
    best: CriticalBestOut
    is_best: bool
    next_unlocked: bool
    all_done: bool


def _best(record) -> CriticalBestOut | None:
    if record is None:
        return None
    return CriticalBestOut(
        score=record.best_score,
        correct=record.best_correct,
        stars=record.stars,
        attempts=record.attempts,
    )


def _ids() -> list[int]:
    return [d.id for d in debate.load_debates()]


async def _open_debate(debate_id: int, user, session) -> debate.Debate:
    try:
        item = debate.get_debate(debate_id)
    except debate.DebateError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc)) from exc
    best = await critical.results(session, user, critical.DEBATE)
    if item.id not in critical.unlocked_in_order(_ids(), best):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This debate is locked")
    return item


@router.get("", response_model=DebateListOut)
async def list_debates(user: CurrentUser, session: SessionDep):
    debates = debate.load_debates()
    best = await critical.results(session, user, critical.DEBATE)
    opened = critical.unlocked_in_order(_ids(), best)
    return DebateListOut(
        debates=[
            DebateOut(
                id=d.id,
                title=d.title,
                emoji=d.emoji,
                units=d.units,
                motion=d.motion,
                unlocked=d.id in opened,
                best=_best(best.get(d.id)),
                statements=[StatementOut(n=s.n, text=s.text) for s in d.statements],
                evidence=ChoiceOut(question=d.evidence.question, options=list(d.evidence.options)),
                conclusion=ChoiceOut(
                    question=d.conclusion.question, options=list(d.conclusion.options)
                ),
            )
            for d in debates
        ],
        total_stars=sum(r.stars for r in best.values()),
        max_stars=3 * len(debates),
        total_score=sum(r.best_score for r in best.values()),
        solved=sum(1 for r in best.values() if r.stars >= 1),
        max_score=debate.MAX_SCORE,
    )


@router.post("/{debate_id}/check", response_model=CheckOut)
async def check(debate_id: int, body: CheckIn, user: CurrentUser, session: SessionDep):
    item = await _open_debate(debate_id, user, session)
    if body.stage == "sort":
        statement = next((s for s in item.statements if s.n == body.n), None)
        if statement is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown statement")
        return CheckOut(
            correct=body.side == statement.side, answer=statement.side, why=statement.why
        )
    part = item.evidence if body.stage == "evidence" else item.conclusion
    picked = body.choice if body.choice is not None and body.choice < len(part.options) else None
    return CheckOut(
        correct=picked == part.answer,
        answer=part.answer,
        why=part.whys[part.answer],
        why_picked=part.whys[picked] if picked is not None and picked != part.answer else "",
    )


@router.post("/{debate_id}/finish", response_model=FinishOut)
async def finish(debate_id: int, body: FinishIn, user: CurrentUser, session: SessionDep):
    item = await _open_debate(debate_id, user, session)
    graded = debate.grade(item, body.sort, body.evidence, body.conclusion)  # type: ignore[arg-type]
    stars = debate.stars_for(graded.score)
    record, is_best = await critical.save_result(
        session, user, critical.DEBATE, item.id, graded.score, graded.sort, stars
    )
    best = await critical.results(session, user, critical.DEBATE)
    ids = _ids()
    opened = critical.unlocked_in_order(ids, best)
    following = [i for i in ids if i > item.id]
    return FinishOut(
        score=graded.score,
        max_score=debate.MAX_SCORE,
        stars=stars,
        parts={
            "sort": [graded.sort, 6 * debate.SORT_POINTS],
            "evidence": [graded.evidence, debate.EVIDENCE_POINTS],
            "conclusion": [graded.conclusion, debate.CONCLUSION_POINTS],
        },
        best=_best(record),  # type: ignore[arg-type]
        is_best=is_best,
        next_unlocked=bool(following) and following[0] in opened,
        all_done=all(i in best and best[i].stars >= 1 for i in ids),
    )

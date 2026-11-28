"""Critical Thinking games: nine short cases, eight questions each.

Content lives in content/critical/games.yaml. Answers are checked on the server, and the
final score is recomputed from the submitted answers, so the client cannot fake it.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import yaml
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import CriticalResult, User

COMPONENTS = ("analyzing", "comparing", "reasoning", "conclusion")
SECONDS_PER_QUESTION = 45
POINTS_CORRECT = 10
MAX_SPEED_BONUS = 5
LETTERS = "ABCD"

_CANDIDATES = (
    Path("/content/critical/games.yaml"),
    Path(__file__).resolve().parents[3] / "content" / "critical" / "games.yaml",
)


class CriticalError(ValueError):
    pass


@dataclass(frozen=True)
class Question:
    n: int
    component: str
    question: str
    options: tuple[str, ...]
    answer: int
    explanation: str


@dataclass(frozen=True)
class Game:
    id: int
    title: str
    emoji: str
    units: str
    text: str
    questions: tuple[Question, ...]


@dataclass(frozen=True)
class Catalog:
    games: tuple[Game, ...]
    instructions: dict[str, str]

    def get(self, game_id: int) -> Game:
        for game in self.games:
            if game.id == game_id:
                return game
        raise CriticalError("Unknown game")


def parse_catalog(data: dict) -> Catalog:
    games = []
    for raw in data["games"]:
        questions = []
        for n, q in enumerate(raw["questions"], start=1):
            options = tuple(str(o) for o in q["options"])
            if len(options) != 4 or q["component"] not in COMPONENTS:
                raise CriticalError(
                    f"game {raw['id']} question {n}: needs 4 options and a component"
                )
            questions.append(
                Question(
                    n=n,
                    component=q["component"],
                    question=str(q["question"]),
                    options=options,
                    answer=LETTERS.index(str(q["answer"]).strip().upper()),
                    explanation=str(q.get("explanation", "")),
                )
            )
        games.append(
            Game(
                id=int(raw["id"]),
                title=str(raw["title"]),
                emoji=str(raw.get("emoji", "🕵️")),
                units=str(raw.get("units", "")),
                text=str(raw["text"]).strip(),
                questions=tuple(questions),
            )
        )
    games.sort(key=lambda g: g.id)
    return Catalog(games=tuple(games), instructions=dict(data.get("instructions", {})))


@lru_cache
def load_catalog(path: str | None = None) -> Catalog:
    file = Path(path) if path else next((p for p in _CANDIDATES if p.exists()), _CANDIDATES[-1])
    with file.open(encoding="utf-8") as handle:
        return parse_catalog(yaml.safe_load(handle))


def speed_bonus(ms: int) -> int:
    """Up to +5 points for answering fast: full bonus in the first 10 seconds."""
    limit = SECONDS_PER_QUESTION * 1000
    if ms >= limit:
        return 0
    return round(MAX_SPEED_BONUS * min(1.0, (limit - ms) / (limit - 10_000)))


def stars_for(correct: int, total: int) -> int:
    if total and correct == total:
        return 3
    if correct >= 6:
        return 2
    if correct >= 4:
        return 1
    return 0


DETECTIVE = "detective"
DEBATE = "debate"
MODES = (DETECTIVE, DEBATE)


async def results(
    session: AsyncSession, user: User, mode: str = DETECTIVE
) -> dict[int, CriticalResult]:
    rows = await session.scalars(
        select(CriticalResult).where(CriticalResult.user_id == user.id, CriticalResult.mode == mode)
    )
    return {row.game: row for row in rows}


def unlocked_in_order(ids: list[int], best: dict[int, CriticalResult]) -> set[int]:
    """The first level is open; each next one opens after at least one star."""
    opened: set[int] = set()
    previous_ok = True
    for game_id in ids:
        if previous_ok:
            opened.add(game_id)
        previous_ok = game_id in best and best[game_id].stars >= 1
    return opened


def unlocked_ids(catalog: Catalog, best: dict[int, CriticalResult]) -> set[int]:
    return unlocked_in_order([g.id for g in catalog.games], best)


async def save_result(
    session: AsyncSession, user: User, mode: str, game_id: int, score: int, correct: int, stars: int
) -> tuple[CriticalResult, bool]:
    """Store a finished run, keeping the best score and the most stars."""
    record = (
        await session.scalars(
            select(CriticalResult).where(
                CriticalResult.user_id == user.id,
                CriticalResult.mode == mode,
                CriticalResult.game == game_id,
            )
        )
    ).first()
    if record is None:
        record = CriticalResult(
            user_id=user.id,
            mode=mode,
            game=game_id,
            best_score=0,
            best_correct=0,
            stars=0,
            attempts=0,
        )
        session.add(record)
    is_best = record.attempts == 0 or score > record.best_score
    record.attempts += 1
    if is_best:
        record.best_score = score
        record.best_correct = correct
    record.stars = max(record.stars, stars)
    await session.commit()
    return record, is_best


@dataclass
class FinishResult:
    score: int
    correct: int
    total: int
    stars: int
    components: dict[str, list[int]]
    record: CriticalResult
    is_best: bool


async def finish(
    session: AsyncSession, user: User, game: Game, answers: list[tuple[int, int | None, int]]
) -> FinishResult:
    by_n = {n: (choice, ms) for n, choice, ms in answers}
    score = correct = 0
    components = {c: [0, 0] for c in COMPONENTS}
    for q in game.questions:
        choice, ms = by_n.get(q.n, (None, SECONDS_PER_QUESTION * 1000))
        components[q.component][1] += 1
        if choice == q.answer:
            correct += 1
            components[q.component][0] += 1
            score += POINTS_CORRECT + speed_bonus(ms)
    total = len(game.questions)
    stars = stars_for(correct, total)

    record, is_best = await save_result(session, user, DETECTIVE, game.id, score, correct, stars)
    return FinishResult(score, correct, total, stars, components, record, is_best)


async def leaderboard(
    session: AsyncSession, user: User, mode: str = DETECTIVE, limit: int = 20
) -> tuple[list[tuple[int, User, int, int]], tuple[int, User, int, int] | None]:
    """Rank students by the sum of their best scores (ties: more stars first)."""
    totals = (
        select(
            CriticalResult.user_id,
            func.sum(CriticalResult.best_score).label("score"),
            func.sum(CriticalResult.stars).label("stars"),
        )
        .where(CriticalResult.mode == mode)
        .group_by(CriticalResult.user_id)
        .subquery()
    )
    rows = (
        await session.execute(
            select(User, totals.c.score, totals.c.stars)
            .join(totals, totals.c.user_id == User.id)
            .where(User.teacher_id == user.teacher_id)
            .order_by(totals.c.score.desc(), totals.c.stars.desc(), User.id)
        )
    ).all()
    ranked = [(i + 1, u, int(s or 0), int(st or 0)) for i, (u, s, st) in enumerate(rows)]
    mine = next((r for r in ranked if r[1].id == user.id), None)
    return ranked[:limit], mine

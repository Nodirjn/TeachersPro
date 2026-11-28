"""Debate Club: sort arguments, pick the strongest evidence, choose a balanced conclusion.

Content lives in content/critical/debates.yaml. Answers stay on the server; the
score is recomputed from the submitted choices.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import yaml

SIDES = ("for", "against", "irrelevant")
SORT_POINTS = 1  # per statement, 6 statements
EVIDENCE_POINTS = 2
CONCLUSION_POINTS = 2
MAX_SCORE = 6 * SORT_POINTS + EVIDENCE_POINTS + CONCLUSION_POINTS

_CANDIDATES = (
    Path("/content/critical/debates.yaml"),
    Path(__file__).resolve().parents[3] / "content" / "critical" / "debates.yaml",
)


class DebateError(ValueError):
    pass


@dataclass(frozen=True)
class Statement:
    n: int
    text: str
    side: str
    why: str


@dataclass(frozen=True)
class Choice:
    question: str
    options: tuple[str, ...]
    whys: tuple[str, ...]
    answer: int  # 0-based


@dataclass(frozen=True)
class Debate:
    id: int
    title: str
    emoji: str
    units: str
    motion: str
    statements: tuple[Statement, ...]
    evidence: Choice
    conclusion: Choice


def _choice(raw: dict, where: str) -> Choice:
    options = raw["options"]
    answer = int(raw["answer"]) - 1
    if len(options) < 2 or not 0 <= answer < len(options):
        raise DebateError(f"{where}: bad options or answer")
    return Choice(
        question=str(raw["question"]),
        options=tuple(str(o["text"]) for o in options),
        whys=tuple(str(o.get("why", "")) for o in options),
        answer=answer,
    )


def parse_debates(data: dict) -> tuple[Debate, ...]:
    debates = []
    for raw in data["debates"]:
        statements = []
        for n, s in enumerate(raw["statements"], start=1):
            if s["side"] not in SIDES:
                raise DebateError(f"debate {raw['id']} statement {n}: side must be one of {SIDES}")
            statements.append(
                Statement(n=n, text=str(s["text"]), side=s["side"], why=str(s["why"]))
            )
        if len(statements) != 6:
            raise DebateError(f"debate {raw['id']}: needs 6 statements")
        debates.append(
            Debate(
                id=int(raw["id"]),
                title=str(raw["title"]),
                emoji=str(raw.get("emoji", "🎤")),
                units=str(raw.get("units", "")),
                motion=str(raw["motion"]),
                statements=tuple(statements),
                evidence=_choice(raw["evidence"], f"debate {raw['id']} evidence"),
                conclusion=_choice(raw["conclusion"], f"debate {raw['id']} conclusion"),
            )
        )
    debates.sort(key=lambda d: d.id)
    return tuple(debates)


@lru_cache
def load_debates(path: str | None = None) -> tuple[Debate, ...]:
    file = Path(path) if path else next((p for p in _CANDIDATES if p.exists()), _CANDIDATES[-1])
    with file.open(encoding="utf-8") as handle:
        return parse_debates(yaml.safe_load(handle))


def get_debate(debate_id: int) -> Debate:
    for debate in load_debates():
        if debate.id == debate_id:
            return debate
    raise DebateError("Unknown debate")


def stars_for(score: int) -> int:
    if score >= 9:
        return 3
    if score >= 7:
        return 2
    if score >= 5:
        return 1
    return 0


@dataclass
class Graded:
    sort: int
    evidence: int
    conclusion: int

    @property
    def score(self) -> int:
        return self.sort + self.evidence + self.conclusion


def grade(
    debate: Debate, sort: dict[int, str], evidence: int | None, conclusion: int | None
) -> Graded:
    return Graded(
        sort=sum(SORT_POINTS for s in debate.statements if sort.get(s.n) == s.side),
        evidence=EVIDENCE_POINTS if evidence == debate.evidence.answer else 0,
        conclusion=CONCLUSION_POINTS if conclusion == debate.conclusion.answer else 0,
    )

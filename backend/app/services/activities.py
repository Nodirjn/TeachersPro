"""Activity payloads: hide answers from the client and grade submissions on the server."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from app.models import Activity
from app.models.course import GRADED_KINDS

_SECRET_QUESTION_FIELDS = {"answer", "explanation"}


def public_payload(activity: Activity) -> dict[str, Any]:
    payload = dict(activity.payload or {})
    payload.pop("file_key", None)  # worksheets are served through short-lived links
    if activity.kind in GRADED_KINDS:
        payload["questions"] = [
            {k: v for k, v in question.items() if k not in _SECRET_QUESTION_FIELDS}
            for question in payload.get("questions", [])
        ]
    return payload


@dataclass(slots=True)
class QuestionResult:
    id: str
    correct: bool
    answer: int
    explanation: str | None


@dataclass(slots=True)
class GradeResult:
    score: float
    correct: int
    total: int
    results: list[QuestionResult]


def grade(activity: Activity, answers: dict[str, int]) -> GradeResult:
    questions = (activity.payload or {}).get("questions", [])
    results = [
        QuestionResult(
            id=str(q["id"]),
            correct=answers.get(str(q["id"])) == q["answer"],
            answer=int(q["answer"]),
            explanation=q.get("explanation"),
        )
        for q in questions
    ]
    correct = sum(1 for r in results if r.correct)
    total = len(results)
    return GradeResult(
        score=correct / total if total else 1.0, correct=correct, total=total, results=results
    )

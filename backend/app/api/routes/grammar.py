"""Enterprise 3 Grammar in the Mini App: lessons, instant-check practice and mini tests."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.deps import CurrentUser, SessionDep, require_builtin_content
from app.core.time import utcnow
from app.models import GrammarResult
from app.services import grammar

router = APIRouter(
    prefix="/grammar", tags=["grammar"], dependencies=[Depends(require_builtin_content)]
)


def _book() -> grammar.Book:
    return grammar.load()


async def _results(session, user) -> dict[tuple[str, str], GrammarResult]:  # type: ignore[no-untyped-def]
    rows = await session.scalars(select(GrammarResult).where(GrammarResult.user_id == user.id))
    return {(r.kind, r.ref): r for r in rows}


def _result_out(r: GrammarResult | None) -> dict[str, Any] | None:
    if r is None:
        return None
    return {"best": r.best, "last": r.last, "attempts": r.attempts, "passed": r.passed}


@router.get("")
async def overview(user: CurrentUser, session: SessionDep):
    book = _book()
    results = await _results(session, user)
    units = []
    for u in book.units:
        topics = [
            {
                "id": t["id"],
                "title": t["title"],
                "exercises": len(t.get("exercises") or []),
                "test": _result_out(results.get(("topic", t["id"]))),
            }
            for t in u["topics"]
        ]
        units.append(
            {
                "unit": u["unit"],
                "title": u["title"],
                "topics": topics,
                "practice": len(u.get("unit_practice") or []),
                "test": _result_out(results.get(("unit", str(u["unit"])))),
                "passed_topics": sum(1 for t in topics if t["test"] and t["test"]["passed"]),
            }
        )
    mixed = book.raw.get("mixed_mode") or {}
    return {
        "title": "Enterprise 3 Grammar",
        "units": units,
        "mixed_count": int(mixed.get("default_question_count", 15)),
    }


def _topic(topic_id: str) -> dict:
    topic = _book().topics.get(topic_id)
    if topic is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Topic not found")
    return topic


@router.get("/topics/{topic_id}")
async def topic(topic_id: str, user: CurrentUser, session: SessionDep):
    t = _topic(topic_id)
    book = _book()
    unit = book.unit(t["unit"])
    ids = [x["id"] for x in unit["topics"]]
    index = ids.index(topic_id)
    results = await _results(session, user)
    mt = t.get("mini_test") or {}
    return {
        "id": t["id"],
        "title": t["title"],
        "unit": t["unit"],
        "unit_title": unit["title"],
        "lesson": t.get("lesson") or {},
        "exercises": [grammar.public(e) for e in t.get("exercises") or []],
        "mini_test": {
            "question_count": min(
                int(mt.get("question_count", 6)), len(grammar.topic_questions(book, topic_id))
            ),
            "pass_percent": int(mt.get("pass_percent", 80)),
        },
        "test": _result_out(results.get(("topic", topic_id))),
        "prev": ids[index - 1] if index > 0 else None,
        "next": ids[index + 1] if index + 1 < len(ids) else None,
    }


@router.get("/units/{number}")
async def unit(number: int, user: CurrentUser, session: SessionDep):
    book = _book()
    try:
        u = book.unit(number)
    except KeyError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unit not found") from exc
    pool, count, pass_percent = grammar.test_pool(book, "unit", str(number))
    results = await _results(session, user)
    return {
        "unit": number,
        "title": u["title"],
        "topics": [
            {
                "id": t["id"],
                "title": t["title"],
                "test": _result_out(results.get(("topic", t["id"]))),
            }
            for t in u["topics"]
        ],
        "practice": [
            {**grammar.public(p), "explanation": p.get("explanation_uz", "")}
            for p in u.get("unit_practice") or []
        ],
        "mini_test": {"question_count": min(count, len(pool)), "pass_percent": pass_percent},
        "test": _result_out(results.get(("unit", str(number)))),
    }


class CheckIn(BaseModel):
    id: str = Field(max_length=32)
    answer: Any = None


@router.post("/check")
async def check(body: CheckIn, user: CurrentUser):
    item = _book().items.get(body.id)
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Exercise not found")
    result = grammar.check(item, body.answer)
    if item["type"] in grammar.TEXT_TYPES:
        result["explanation"] = item.get("explanation_uz", "")
    return result


Kind = Literal["topic", "unit", "mixed"]


def _pool(kind: str, ref: str) -> tuple[list[dict], int, int]:
    try:
        return grammar.test_pool(_book(), kind, ref)
    except (KeyError, ValueError) as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Test not found") from exc


@router.get("/test")
async def start_test(user: CurrentUser, kind: Kind, ref: str, count: int | None = None):
    pool, default, pass_percent = _pool(kind, ref)
    if not pool:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No questions")
    wanted = min(count or default, grammar.MAX_TEST_QUESTIONS) if kind == "mixed" else default
    questions = grammar.pick(pool, wanted)
    return {
        "kind": kind,
        "ref": ref,
        "pass_percent": pass_percent,
        "questions": [grammar.public(q) for q in questions],
    }


class TestIn(BaseModel):
    kind: Kind
    ref: str = Field(max_length=16)
    answers: dict[str, Any] = Field(max_length=grammar.MAX_TEST_QUESTIONS)


@router.post("/test")
async def submit_test(body: TestIn, user: CurrentUser, session: SessionDep):
    pool, default, pass_percent = _pool(body.kind, body.ref)
    allowed = {e["id"]: e for e in pool}
    expected = min(default, len(pool))
    if not body.answers or any(i not in allowed for i in body.answers):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Unknown question")
    # A test is graded as a whole: skipping questions does not raise the score.
    if body.kind != "mixed" and len(body.answers) < expected:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Answer every question")
    results = [grammar.check(allowed[i], a) for i, a in body.answers.items()]
    score = round(100 * sum(r["score"] for r in results) / len(results))
    passed = score >= pass_percent if pass_percent else True

    row = await session.scalar(
        select(GrammarResult).where(
            GrammarResult.user_id == user.id,
            GrammarResult.kind == body.kind,
            GrammarResult.ref == body.ref,
        )
    )
    if row is None:
        row = GrammarResult(user_id=user.id, kind=body.kind, ref=body.ref, best=0, attempts=0)
        session.add(row)
    row.attempts = (row.attempts or 0) + 1
    row.last = score
    row.best = max(row.best or 0, score)
    row.passed = bool(row.passed) or passed
    row.last_at = utcnow()
    await session.commit()
    return {
        "score": score,
        "correct": sum(1 for r in results if r["correct"]),
        "total": len(results),
        "passed": passed,
        "pass_percent": pass_percent,
        "best": row.best,
        "results": results,
    }

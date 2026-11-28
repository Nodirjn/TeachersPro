"""Enterprise 3 Grammar: lessons, practice and mini tests (content/grammar/*.json).

The answers never leave the server: the app gets a public copy of every exercise and
sends the student's answer back to be checked.
"""

from __future__ import annotations

import json
import random
import re
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from typing import Any

_DIRS = (Path("/content/grammar"), Path(__file__).resolve().parents[3] / "content" / "grammar")
BOOK = "enterprise3"
QUESTION_TYPES = ("mcq", "gap_fill", "error_correction", "transformation", "word_order")
TEXT_TYPES = ("text_gap", "dialogue_gap")
NO_WORD = {"—", "-", "–", "", "0", "x", "no article", "nothing"}
MAX_TEST_QUESTIONS = 30


class GrammarError(ValueError):
    pass


@dataclass
class Book:
    raw: dict
    units: list[dict]
    topics: dict[str, dict] = field(default_factory=dict)  # id -> topic (with "unit")
    items: dict[str, dict] = field(default_factory=dict)  # exercise / practice id -> item
    item_scope: dict[str, tuple[int, str | None]] = field(default_factory=dict)  # unit, topic

    def unit(self, number: int) -> dict:
        for u in self.units:
            if u["unit"] == number:
                return u
        raise KeyError(number)


def _validate(raw: dict) -> Book:
    book = Book(raw=raw, units=raw.get("units") or [])
    if not book.units:
        raise GrammarError("no units")
    for u in book.units:
        for t in u.get("topics") or []:
            if t["id"] in book.topics:
                raise GrammarError(f"duplicate topic {t['id']}")
            book.topics[t["id"]] = {**t, "unit": u["unit"]}
            for e in t.get("exercises") or []:
                _check_item(e)
                if e["id"] in book.items:
                    raise GrammarError(f"duplicate id {e['id']}")
                book.items[e["id"]] = e
                book.item_scope[e["id"]] = (u["unit"], t["id"])
        for p in u.get("unit_practice") or []:
            _check_item(p)
            book.items[p["id"]] = p
            book.item_scope[p["id"]] = (u["unit"], None)
    return book


def _check_item(e: dict) -> None:
    kind, where = e.get("type"), e.get("id", "?")
    if kind == "mcq" and e.get("answer") not in (e.get("options") or []):
        raise GrammarError(f"{where}: answer not among options")
    if kind == "error_correction":
        if e.get("answer") not in (e.get("options") or []):
            raise GrammarError(f"{where}: answer not among options")
        if error_span(e) is None:
            raise GrammarError(f"{where}: error word not in the sentence")
    if kind in ("gap_fill", "transformation", "word_order") and not e.get("answers"):
        raise GrammarError(f"{where}: no answers")
    if kind in TEXT_TYPES and not e.get("gaps"):
        raise GrammarError(f"{where}: no gaps")
    if kind not in QUESTION_TYPES + TEXT_TYPES:
        raise GrammarError(f"{where}: unknown type {kind}")


@lru_cache
def load(directory: str | None = None) -> Book:
    folder = Path(directory) if directory else next((d for d in _DIRS if d.exists()), _DIRS[-1])
    path = folder / f"{BOOK}.json"
    return _validate(json.loads(path.read_text(encoding="utf-8")))


# --- comparing answers ----------------------------------------------------------------------


def normalize(text: str) -> str:
    text = (text or "").strip().lower()
    text = text.replace("’", "'").replace("‘", "'").replace("`", "'").replace("ʻ", "'")
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r"\s*([,;:])\s*", r"\1 ", text).strip()
    return text.rstrip(" .!?").strip()


def _matches(given: str, accepted: list[str]) -> bool:
    value = normalize(given)
    for answer in accepted:
        if answer.strip() in NO_WORD:
            if value in NO_WORD:
                return True
        elif value == normalize(answer):
            return True
    return False


def _token(word: str) -> str:
    return re.sub(r"^[^\w']+|[^\w']+$", "", word.lower().replace("’", "'"))


def error_span(e: dict) -> tuple[int, int] | None:
    """Indexes [start, end) of the wrong words among the sentence's words."""
    words = [_token(w) for w in e["sentence"].split()]
    wrong = [_token(w) for w in e["error_word"].split()]
    for i in range(len(words) - len(wrong) + 1):
        if words[i : i + len(wrong)] == wrong:
            return i, i + len(wrong)
    return None


# --- what the app sees ----------------------------------------------------------------------


def public(e: dict) -> dict[str, Any]:
    """An exercise without its answers."""
    kind = e["type"]
    out: dict[str, Any] = {"id": e["id"], "type": kind}
    if kind == "mcq":
        out |= {"question": e["question"], "options": e["options"]}
    elif kind == "gap_fill":
        out |= {"sentence": e["sentence"], "gaps": max(1, e["sentence"].count("___"))}
    elif kind == "error_correction":
        out |= {"sentence": e["sentence"], "words": e["sentence"].split(), "options": e["options"]}
    elif kind == "transformation":
        out |= {"instruction": e["instruction"], "source": e["source"]}
    elif kind == "word_order":
        words = list(e["words"])
        random.shuffle(words)
        out |= {"words": words}
    else:  # text_gap / dialogue_gap
        out |= {
            "instruction": e.get("instruction", ""),
            "gaps": [{"n": g["n"], "hint": g.get("hint", "")} for g in e["gaps"]],
        }
        if kind == "text_gap":
            out["text"] = e["text"]
        else:
            out["lines"] = e["lines"]
    return out


def solution(e: dict) -> Any:
    """The correct answer, shown after the student answered."""
    kind = e["type"]
    if kind in ("mcq",):
        return e["answer"]
    if kind == "error_correction":
        return {"error_word": e["error_word"], "answer": e["answer"]}
    if kind in TEXT_TYPES:
        return {str(g["n"]): g["answers"][0] for g in e["gaps"]}
    return e["answers"][0]


def check(e: dict, answer: Any) -> dict[str, Any]:
    """Grade one answer. Returns correct (bool), score (0..1) and the explanation."""
    kind = e["type"]
    feedback = None
    score: float
    detail: dict[str, Any] = {}
    if kind == "mcq":
        value = str(answer or "")
        score = 1.0 if value == e["answer"] else 0.0
        feedback = (e.get("feedback") or {}).get(value)
    elif kind == "error_correction":
        answer = answer if isinstance(answer, dict) else {}
        span = error_span(e)
        try:
            index = int(answer.get("word", -1))
        except (TypeError, ValueError):
            index = -1
        found = span is not None and span[0] <= index < span[1]
        fixed = str(answer.get("option", "")) == e["answer"]
        score = 1.0 if found and fixed else 0.0
        detail = {"found": found, "fixed": fixed, "span": list(span) if span else None}
    elif kind in ("gap_fill", "transformation", "word_order"):
        value = " ".join(answer) if isinstance(answer, list) else str(answer or "")
        score = 1.0 if _matches(value, e["answers"]) else 0.0
    else:  # text_gap / dialogue_gap: one point per gap
        given = answer if isinstance(answer, dict) else {}
        gaps = {
            str(g["n"]): _matches(str(given.get(str(g["n"]), "")), g["answers"]) for g in e["gaps"]
        }
        score = sum(gaps.values()) / len(gaps)
        detail = {"gaps": gaps}
    return {
        "id": e["id"],
        "correct": score == 1.0,
        "score": score,
        "solution": solution(e),
        "explanation": e.get("explanation_uz", ""),
        "feedback": feedback,
        **detail,
    }


# --- tests ----------------------------------------------------------------------------------


def topic_questions(book: Book, topic_id: str) -> list[dict]:
    return [e for e in book.topics[topic_id]["exercises"] if e["type"] in QUESTION_TYPES]


def pick(items: list[dict], count: int, seed: int | None = None) -> list[dict]:
    rng = random.Random(seed)
    items = list(items)
    rng.shuffle(items)
    return items[: max(1, min(count, len(items)))]


def test_pool(book: Book, kind: str, ref: str) -> tuple[list[dict], int, int]:
    """Questions a test may contain, how many to ask and the pass mark (percent)."""
    if kind == "topic":
        topic = book.topics[ref]
        mt = topic.get("mini_test") or {}
        return (
            topic_questions(book, ref),
            int(mt.get("question_count", 6)),
            int(mt.get("pass_percent", 80)),
        )
    if kind == "unit":
        unit = book.unit(int(ref))
        mt = unit.get("mini_test") or {}
        ids = mt.get("pick_from_topics") or [t["id"] for t in unit["topics"]]
        pool = [e for tid in ids for e in topic_questions(book, tid)]
        return pool, int(mt.get("question_count", 10)), int(mt.get("pass_percent", 80))
    if kind == "mixed":
        first, last = parse_range(book, ref)
        mixed = book.raw.get("mixed_mode") or {}
        types = set(mixed.get("include_types") or QUESTION_TYPES)
        pool = [
            e
            for e in book.items.values()
            if e["type"] in types and first <= book.item_scope[e["id"]][0] <= last
        ]
        return pool, int(mixed.get("default_question_count", 15)), 0
    raise KeyError(kind)


def parse_range(book: Book, ref: str) -> tuple[int, int]:
    match = re.fullmatch(r"(\d+)-(\d+)", ref)
    if not match:
        raise KeyError(ref)
    first, last = sorted((int(match.group(1)), int(match.group(2))))
    numbers = [u["unit"] for u in book.units]
    if first < min(numbers) or last > max(numbers):
        raise KeyError(ref)
    return first, last

"""Critical Thinking Gym: nine activities, content from content/gym/*.yaml.

For each activity this module knows:
* how to show a set to a student without the answer keys (`public_set`),
* how to check a submission (`grade`) — answer keys for choices and ordering, text
  checks from `gym_text` for open answers,
* what to reveal afterwards (model answers and explanations).
"""

from __future__ import annotations

import hashlib
import random
from collections.abc import Callable
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

from app.services import gym_text as tx

LEVELS = ("beginner", "intermediate", "advanced")
DIMENSIONS = ("relevance", "reasoning", "explanation", "example", "coherence", "evaluation")
OPINIONS = ("strongly_agree", "agree", "disagree", "strongly_disagree")
PERSPECTIVES = ("individual", "family", "education", "society", "government")
CATEGORIES = ("personal", "education", "society", "technology", "work", "family")
AUCTION_COINS = 100

ACTIVITIES: dict[str, dict[str, Any]] = {
    "why_ladder": {"n": 1, "title": "The Why Ladder", "dims": ["relevance", "reasoning", "explanation", "example", "coherence"]},
    "argument_builder": {"n": 2, "title": "Argument Builder", "dims": ["coherence", "relevance", "explanation", "example"]},
    "example_hunter": {"n": 3, "title": "Example Hunter", "dims": ["evaluation", "explanation", "example"]},
    "three_reasons": {"n": 4, "title": "Think of Three Reasons", "dims": ["relevance", "reasoning", "explanation", "coherence"]},
    "reason_ranking": {"n": 5, "title": "Reason Ranking Game", "dims": ["evaluation", "explanation"]},
    "missing_link": {"n": 6, "title": "Find the Missing Link", "dims": ["reasoning", "explanation"]},
    "five_perspectives": {"n": 7, "title": "One Topic, Five Perspectives", "dims": ["relevance", "reasoning", "coherence", "evaluation"]},
    "argument_auction": {"n": 8, "title": "Argument Auction", "dims": ["evaluation", "explanation"]},
    "weak_argument": {"n": 9, "title": "Spot the Weak Argument", "dims": ["evaluation", "explanation", "reasoning"]},
}  # fmt: skip

_DIRS = (Path("/content/gym"), Path(__file__).resolve().parents[3] / "content" / "gym")


class GymError(ValueError):
    pass


@dataclass(frozen=True)
class Catalog:
    sets: dict[str, dict[str, dict]]  # activity -> set id -> raw set
    extras: dict[str, dict]  # activity -> top-level fields (e.g. weaknesses)

    def get(self, activity: str, set_id: str) -> dict:
        try:
            return self.sets[activity][set_id]
        except KeyError as exc:
            raise GymError("Unknown activity or set") from exc


def parse_files(files: list[Path]) -> Catalog:
    sets: dict[str, dict[str, dict]] = {key: {} for key in ACTIVITIES}
    extras: dict[str, dict] = {key: {} for key in ACTIVITIES}
    seen: set[str] = set()
    for file in files:
        data = yaml.safe_load(file.read_text(encoding="utf-8")) or {}
        activity = data.get("activity")
        if activity not in ACTIVITIES:
            raise GymError(f"{file.name}: unknown activity {activity!r}")
        extras[activity] = {k: v for k, v in data.items() if k not in ("activity", "sets")}
        for raw in data.get("sets", []):
            set_id = str(raw.get("id", ""))
            if not set_id or set_id in seen:
                raise GymError(f"{file.name}: missing or duplicate set id {set_id!r}")
            if raw.get("level") not in LEVELS:
                raise GymError(f"{file.name} {set_id}: level must be one of {LEVELS}")
            seen.add(set_id)
            VALIDATORS[activity](raw, extras[activity], f"{file.name} {set_id}")
            sets[activity][set_id] = raw
    return Catalog(sets=sets, extras=extras)


@lru_cache
def load_catalog(directory: str | None = None) -> Catalog:
    folder = Path(directory) if directory else next((d for d in _DIRS if d.exists()), _DIRS[-1])
    return parse_files(sorted(folder.glob("*.yaml")))


def _shuffled(items: list, seed: str) -> list:
    rng = random.Random(int(hashlib.sha1(seed.encode()).hexdigest()[:8], 16))
    copy = list(items)
    rng.shuffle(copy)
    return copy


def _all_keywords(raw: dict, bank_key: str) -> list[str]:
    """Topic words plus every word from the answer bank."""
    words = list(raw.get("keywords", []))
    for item in raw.get(bank_key, []):
        words.extend(item.get("keywords", []))
    return words


def _need(raw: dict, where: str, *keys: str) -> None:
    for key in keys:
        if key not in raw or raw[key] in (None, "", []):
            raise GymError(f"{where}: missing {key}")


# --- 1. The Why Ladder ---------------------------------------------------------------------


def _v_why(raw: dict, _: dict, where: str) -> None:
    _need(raw, where, "statement", "keywords", "reasons", "model")


def _p_why(raw: dict, _: dict) -> dict:
    return {"statement": raw["statement"], "categories": list(CATEGORIES)}


def _g_why(raw: dict, ans: dict, level: str) -> list[tx.Check]:
    kw = _all_keywords(raw, "reasons")
    short = level == "beginner"
    checks = []
    opinion = ans.get("opinion")
    checks.append(
        tx.Check(
            "opinion", tx.RELEVANT if opinion in OPINIONS else tx.RECONSIDER,
            "Any opinion is fine — what matters is how you support it." if opinion in OPINIONS else "Choose your opinion first.",
            {}, label="Opinion",
        )
    )  # fmt: skip
    checks.append(
        tx.check_reason(
            "reason", ans.get("reason", ""), raw["statement"], kw, raw["reasons"], "Reason"
        )
    )
    checks.append(
        tx.check_explanation(
            "explanation", ans.get("explanation", ""), "Explanation", 5 if short else 8, kw
        )
    )
    checks.append(
        tx.check_example("example", ans.get("example", ""), kw, "Example", 6 if short else 8)
    )
    checks.append(
        tx.check_paragraph("final", ans.get("final", ""), "Complete argument", 20 if short else 30)
    )
    return checks


def _r_why(raw: dict, _: dict) -> dict:
    return {"model": raw["model"], "ideas": [r["idea"] for r in raw["reasons"]]}


# --- 2. Argument Builder (PEEL) --------------------------------------------------------------

PEEL = ("point", "explanation", "example", "link")
LINK_WORDS = ("therefore", "this is why", "that's why", "so ", "for this reason", "consequently", "this means", "as a result", "in conclusion", "overall")  # fmt: skip


def _v_peel(raw: dict, _: dict, where: str) -> None:
    _need(raw, where, "tasks", "why", "own")
    for i, task in enumerate(raw["tasks"]):
        _need(task, f"{where} task {i + 1}", "statement", *PEEL)
    _need(raw["own"], f"{where} own", "statement", "keywords", "model")


def _p_peel(raw: dict, _: dict) -> dict:
    return {
        "tasks": [
            {
                "statement": task["statement"],
                "sentences": _shuffled(
                    [{"key": k, "text": task[k]} for k in PEEL], raw["id"] + str(i)
                ),
            }
            for i, task in enumerate(raw["tasks"])
        ],
        "own": {"statement": raw["own"]["statement"]},
    }


def _g_peel(raw: dict, ans: dict, level: str) -> list[tx.Check]:
    checks = []
    orders = ans.get("orders") or []
    for i, _task in enumerate(raw["tasks"]):
        order = orders[i] if i < len(orders) and isinstance(orders[i], list) else []
        right = sum(1 for pos, key in enumerate(PEEL) if pos < len(order) and order[pos] == key)
        status = (
            tx.RELEVANT if right == 4 else tx.NEEDS_DEVELOPMENT if right >= 2 else tx.RECONSIDER
        )
        message = (
            "Perfect order: Point → Explanation → Example → Link."
            if right == 4
            else f"{right} of 4 in the right place. The order is Point → Explanation → Example → Link."
        )
        checks.append(
            tx.Check(
                f"order{i}",
                status,
                message,
                {"coherence": right / 4},
                label=f"Order {i + 1}",
                extra={"correct": list(PEEL)},
            )
        )
    own = ans.get("own") or {}
    kw = raw["own"]["keywords"]
    statement = raw["own"]["statement"]
    short = level == "beginner"
    checks.append(
        tx.check_reason("own_point", own.get("point", ""), statement, kw, [], "Your Point", 3)
    )
    checks.append(
        tx.check_explanation(
            "own_explanation", own.get("explanation", ""), "Your Explanation", 5 if short else 8, kw
        )
    )
    checks.append(
        tx.check_example(
            "own_example", own.get("example", ""), kw, "Your Example", 6 if short else 8
        )
    )
    link = own.get("link", "")
    lower = " " + link.lower() + " "
    if not tx.words(link):
        checks.append(
            tx.Check(
                "own_link",
                tx.RECONSIDER,
                "Finish with a Link back to the statement.",
                {"coherence": 0},
                label="Your Link",
            )
        )
    elif any(w in lower for w in LINK_WORDS) and tx.matches(link, kw):
        checks.append(
            tx.Check(
                "own_link",
                tx.RELEVANT,
                "Good link back to the statement.",
                {"coherence": 1},
                label="Your Link",
            )
        )
    else:
        checks.append(
            tx.Check(
                "own_link", tx.NEEDS_DEVELOPMENT,
                'Connect back to the statement, e.g. "Therefore, …" and repeat the main idea.',
                {"coherence": 0.5}, label="Your Link",
            )
        )  # fmt: skip
    return checks


def _r_peel(raw: dict, _: dict) -> dict:
    return {
        "why": raw["why"],
        "tasks": [{k: t[k] for k in PEEL} for t in raw["tasks"]],
        "model": raw["own"]["model"],
    }


# --- 3. Example Hunter -----------------------------------------------------------------------


def _v_hunter(raw: dict, _: dict, where: str) -> None:
    _need(raw, where, "statement", "options", "keywords", "model_example")
    verdicts = [o.get("verdict") for o in raw["options"]]
    if verdicts.count("best") != 1 or any(v not in ("best", "weak", "unrelated") for v in verdicts):
        raise GymError(f"{where}: options need exactly one 'best' and the rest 'weak'/'unrelated'")


def _p_hunter(raw: dict, _: dict) -> dict:
    return {
        "statement": raw["statement"],
        "options": [o["text"] for o in raw["options"]],
        "categories": raw.get("categories") or list(CATEGORIES),
    }


def _g_hunter(raw: dict, ans: dict, level: str) -> list[tx.Check]:
    options = raw["options"]
    best = next(i for i, o in enumerate(options) if o["verdict"] == "best")
    checks = []
    picked = ans.get("best")
    ok = picked == best
    checks.append(
        tx.Check(
            "best", tx.RELEVANT if ok else tx.RECONSIDER,
            options[best]["why"] if ok else f"Not quite. {options[picked]['why'] if isinstance(picked, int) and 0 <= picked < len(options) else ''} The best one: {options[best]['why']}".strip(),
            {"evaluation": 1 if ok else 0}, label="Best example", extra={"answer": best},
        )
    )  # fmt: skip
    checks.append(
        tx.check_explanation(
            "why", ans.get("why", ""), "Why it is relevant", 5 if level == "beginner" else 8
        )
    )
    marks = ans.get("marks") or {}
    others = [i for i in range(len(options)) if i != best]
    right = 0
    details = []
    for i in others:
        given = marks.get(str(i), marks.get(i))
        verdict = options[i]["verdict"]
        right += given == verdict
        details.append({"index": i, "given": given, "answer": verdict, "why": options[i]["why"]})
    share = right / len(others) if others else 1
    checks.append(
        tx.Check(
            "marks", tx.RELEVANT if share == 1 else tx.NEEDS_DEVELOPMENT if share >= 0.5 else tx.RECONSIDER,
            f"{right} of {len(others)} other examples judged correctly (weak vs unrelated).",
            {"evaluation": share}, label="Weak or unrelated?", extra={"details": details},
        )
    )  # fmt: skip
    checks.append(
        tx.check_example(
            "own",
            ans.get("own", ""),
            raw["keywords"],
            "Your own example",
            6 if level == "beginner" else 8,
        )
    )
    return checks


def _r_hunter(raw: dict, _: dict) -> dict:
    return {
        "options": [
            {"text": o["text"], "verdict": o["verdict"], "why": o["why"]} for o in raw["options"]
        ],
        "model": raw["model_example"],
    }


# --- 4. Think of Three Reasons -------------------------------------------------------------


def _v_three(raw: dict, _: dict, where: str) -> None:
    _need(raw, where, "statement", "keywords", "ideas", "model")


def _p_three(raw: dict, _: dict) -> dict:
    return {
        "statement": raw["statement"],
        "seconds": int(raw.get("seconds") or 0),
        "dimensions": ["individual", "economic", "social", "educational", "cultural"],
    }


def _g_three(raw: dict, ans: dict, level: str) -> list[tx.Check]:
    reasons = [str(r or "") for r in (ans.get("reasons") or [])][:3]
    reasons += [""] * (3 - len(reasons))
    ideas = raw["ideas"]
    checks = []
    matched: list[int | None] = []
    for i, text in enumerate(reasons):
        check = tx.check_reason(
            f"reason{i}", text, raw["statement"], raw["keywords"], ideas, f"Reason {i + 1}", 1
        )
        idea_index = next((k for k, b in enumerate(ideas) if tx.matches(text, b["keywords"])), None)
        # Same idea as an earlier reason? Three versions of one idea are one reason.
        for j in range(i):
            same_idea = idea_index is not None and matched[j] == idea_index
            if tx.words(text) and (same_idea or tx.similarity(text, reasons[j]) > 0.6):
                check = tx.Check(
                    f"reason{i}", tx.RECONSIDER,
                    f"This looks like the same idea as Reason {j + 1}. Think of a different angle: individual, economic, social, educational or cultural.",
                    {"relevance": 0.5, "reasoning": 0}, label=f"Reason {i + 1}",
                )  # fmt: skip
                break
        if idea_index is not None:
            check.extra["dimension"] = ideas[idea_index]["dimension"]
        matched.append(idea_index)
        checks.append(check)
    strongest = ans.get("strongest")
    develop = ans.get("develop", "")
    if not isinstance(strongest, int) or not 0 <= strongest < 3:
        checks.append(
            tx.Check(
                "strongest",
                tx.RECONSIDER,
                "Choose your strongest reason.",
                {},
                label="Strongest reason",
            )
        )
    else:
        checks.append(
            tx.Check(
                "strongest",
                tx.RELEVANT,
                f"You chose Reason {strongest + 1}.",
                {},
                label="Strongest reason",
            )
        )
    min_words = 15 if level == "beginner" else 25
    develop_check = tx.check_explanation(
        "develop", develop, "Developed argument", min_words, _all_keywords(raw, "ideas")
    )
    paragraph = tx.check_paragraph("develop", develop, "", min_words)
    develop_check.dims["coherence"] = paragraph.dims["coherence"]
    checks.append(develop_check)
    return checks


def _r_three(raw: dict, _: dict) -> dict:
    return {
        "ideas": [{"idea": b["idea"], "dimension": b["dimension"]} for b in raw["ideas"]],
        "model": raw["model"],
    }


# --- 5. Reason Ranking -----------------------------------------------------------------------


def _v_rank(raw: dict, _: dict, where: str) -> None:
    _need(raw, where, "statement", "reasons")
    if len(raw["reasons"]) < 3:
        raise GymError(f"{where}: needs at least 3 reasons")


def _p_rank(raw: dict, _: dict) -> dict:
    items = [{"id": i, "text": r["text"]} for i, r in enumerate(raw["reasons"])]
    return {"statement": raw["statement"], "reasons": _shuffled(items, raw["id"])}


def _g_rank(raw: dict, ans: dict, level: str) -> list[tx.Check]:
    n = len(raw["reasons"])
    order = [x for x in (ans.get("order") or []) if isinstance(x, int)]
    if sorted(order) != list(range(n)):
        order = list(range(n))[::-1]  # an incomplete ranking scores as the reverse
    points = 0.0
    for pos, rid in enumerate(order):
        diff = abs(pos - rid)
        points += 1 if diff == 0 else 0.5 if diff == 1 else 0
    share = points / n
    status = (
        tx.RELEVANT if share >= 0.8 else tx.NEEDS_DEVELOPMENT if share >= 0.4 else tx.RECONSIDER
    )
    message = (
        "Your ranking is very close to the teacher's."
        if share >= 0.8
        else "Some reasons are far from the teacher's ranking — read why below. Strength can depend on context, so your justification matters too."
    )
    checks = [
        tx.Check(
            "ranking",
            status,
            message,
            {"evaluation": share},
            label="Your ranking",
            extra={"answer": list(range(n))},
        )
    ]
    top_ok = order and order[0] == 0
    just = tx.check_explanation(
        "justification",
        ans.get("justification", ""),
        "Why is it the strongest?",
        6 if level == "beginner" else 10,
        raw.get("keywords"),
    )
    if top_ok and just.status == tx.NEEDS_DEVELOPMENT and just.original:
        just.status, just.message = tx.RELEVANT, "Clear justification of your strongest reason."
        just.dims["explanation"] = 1
    checks.append(just)
    return checks


def _r_rank(raw: dict, _: dict) -> dict:
    return {
        "reasons": [
            {"id": i, "text": r["text"], "why": r["why"]} for i, r in enumerate(raw["reasons"])
        ]
    }


# --- 6. Find the Missing Link ----------------------------------------------------------------


def _v_link(raw: dict, _: dict, where: str) -> None:
    _need(raw, where, "items")
    for i, item in enumerate(raw["items"]):
        _need(item, f"{where} item {i + 1}", "claim", "reason", "question", "keywords", "model")
        if raw["level"] != "advanced":
            _need(item, f"{where} item {i + 1}", "options", "answer")


def _p_link(raw: dict, _: dict) -> dict:
    return {
        "items": [
            {
                "claim": it["claim"],
                "reason": it["reason"],
                "question": it["question"],
                "options": it.get("options") if raw["level"] != "advanced" else None,
            }
            for it in raw["items"]
        ],
        "mode": {"beginner": "choose", "intermediate": "choose_explain", "advanced": "write"}[
            raw["level"]
        ],
    }


def _g_link(raw: dict, ans: dict, level: str) -> list[tx.Check]:
    items = ans.get("items") or []
    checks = []
    for i, it in enumerate(raw["items"]):
        given = items[i] if i < len(items) and isinstance(items[i], dict) else {}
        if raw["level"] != "advanced":
            answer = int(it["answer"]) - 1
            ok = given.get("choice") == answer
            checks.append(
                tx.Check(
                    f"choice{i}", tx.RELEVANT if ok else tx.RECONSIDER,
                    "Correct link." if ok else f"The missing link is: {it['options'][answer]}",
                    {"reasoning": 1 if ok else 0}, label=f"Link {i + 1}", extra={"answer": answer},
                )
            )  # fmt: skip
        if raw["level"] != "beginner":
            text = given.get("text", "")
            check = tx.check_explanation(f"text{i}", text, f"Your link {i + 1}", 6, it["keywords"])
            if tx.similarity(text, it["claim"]) > 0.8 or tx.similarity(text, it["reason"]) > 0.8:
                check = tx.Check(
                    f"text{i}",
                    tx.RECONSIDER,
                    "This repeats the claim or reason. Explain the step BETWEEN them.",
                    {"explanation": 0},
                    label=f"Your link {i + 1}",
                )
            check.dims.setdefault("reasoning", check.dims.get("explanation", 0))
            checks.append(check)
    return checks


def _r_link(raw: dict, _: dict) -> dict:
    return {"models": [it["model"] for it in raw["items"]]}


# --- 7. One Topic, Five Perspectives ----------------------------------------------------------


def _v_persp(raw: dict, _: dict, where: str) -> None:
    _need(raw, where, "statement", "keywords", "perspectives")
    if set(raw["perspectives"]) != set(PERSPECTIVES):
        raise GymError(f"{where}: perspectives must be {PERSPECTIVES}")


def _p_persp(raw: dict, _: dict) -> dict:
    return {"statement": raw["statement"], "perspectives": list(PERSPECTIVES)}


def _g_persp(raw: dict, ans: dict, level: str) -> list[tx.Check]:
    given = ans.get("perspectives") or {}
    checks = []
    for name in PERSPECTIVES:
        p = raw["perspectives"][name]
        entry = given.get(name) or {}
        kw = list(p["keywords"]) + list(raw["keywords"])
        for side in ("advantage", "disadvantage"):
            text = entry.get(side, "")
            check = tx.check_reason(
                f"{name}_{side}",
                text,
                raw["statement"],
                kw,
                [{"keywords": p["keywords"], "idea": p[side]}],
                f"{name.title()} — {side}",
                1,
            )
            checks.append(check)
    important = ans.get("important")
    if important not in PERSPECTIVES:
        checks.append(
            tx.Check(
                "important",
                tx.RECONSIDER,
                "Choose the perspective you think is most important.",
                {"evaluation": 0},
                label="Most important",
            )
        )
    else:
        just = tx.check_explanation(
            "justification",
            ans.get("justification", ""),
            "Why it is most important",
            6 if level == "beginner" else 10,
        )
        just.dims["evaluation"] = just.dims.get("explanation", 0)
        checks.append(just)
    filled = sum(
        1
        for c in checks
        if c.key.endswith(("advantage", "disadvantage")) and c.status != tx.RECONSIDER
    )
    for c in checks:
        if c.key.endswith(("advantage", "disadvantage")):
            c.dims["coherence"] = filled / 10
    return checks


def _r_persp(raw: dict, _: dict) -> dict:
    return {
        "samples": {
            n: {
                "advantage": raw["perspectives"][n]["advantage"],
                "disadvantage": raw["perspectives"][n]["disadvantage"],
            }
            for n in PERSPECTIVES
        }
    }


# --- 8. Argument Auction -----------------------------------------------------------------------

QUALITY_VALUE = {"strong": 1.0, "medium": 0.5, "weak": 0.0}


def _v_auction(raw: dict, _: dict, where: str) -> None:
    _need(raw, where, "statement", "cards")
    for card in raw["cards"]:
        if card.get("quality") not in QUALITY_VALUE:
            raise GymError(f"{where}: card quality must be strong / medium / weak")


def _p_auction(raw: dict, _: dict) -> dict:
    cards = [{"id": i, "text": c["text"]} for i, c in enumerate(raw["cards"])]
    return {
        "statement": raw["statement"],
        "coins": AUCTION_COINS,
        "cards": _shuffled(cards, raw["id"]),
    }


def _g_auction(raw: dict, ans: dict, level: str) -> list[tx.Check]:
    bids_raw = ans.get("bids") or {}
    bids: dict[int, int] = {}
    for key, value in bids_raw.items():
        try:
            idx, coins = int(key), int(value)
        except (TypeError, ValueError):
            continue
        if 0 <= idx < len(raw["cards"]) and coins > 0:
            bids[idx] = coins
    spent = sum(bids.values())
    if spent > AUCTION_COINS:
        raise GymError("You can't spend more than 100 coins")
    value = sum(QUALITY_VALUE[raw["cards"][i]["quality"]] * c for i, c in bids.items())
    share = value / spent if spent else 0
    strong_total = sum(1 for c in raw["cards"] if c["quality"] == "strong")
    strong_bought = sum(1 for i in bids if raw["cards"][i]["quality"] == "strong")
    if spent == 0:
        status, message = (
            tx.RECONSIDER,
            "Invest your coins in the arguments you think are strongest.",
        )
    elif share >= 0.75:
        status, message = (
            tx.RELEVANT,
            f"Smart investing: {round(share * 100)}% of your coins went to strong arguments.",
        )
    else:
        status, message = (
            tx.NEEDS_DEVELOPMENT,
            f"{round(share * 100)}% of your coins went to strong arguments. Check which cards were weak and why.",
        )
    checks = [
        tx.Check(
            "portfolio", status, message, {"evaluation": share}, label="Your portfolio",
            extra={"spent": spent, "strong_bought": strong_bought, "strong_total": strong_total},
        )
    ]  # fmt: skip
    reflection = tx.check_explanation(
        "reflection",
        ans.get("reflection", ""),
        "Why you invested",
        6 if level == "beginner" else 10,
    )
    checks.append(reflection)
    return checks


def _r_auction(raw: dict, _: dict) -> dict:
    return {
        "cards": [
            {
                "id": i,
                "text": c["text"],
                "quality": c["quality"],
                "weakness": c.get("weakness"),
                "why": c["why"],
            }
            for i, c in enumerate(raw["cards"])
        ]
    }


# --- 9. Spot the Weak Argument ------------------------------------------------------------------


def _v_weak(raw: dict, extra: dict, where: str) -> None:
    _need(raw, where, "pairs", "rewrite")
    names = extra.get("weaknesses") or {}
    for i, pair in enumerate(raw["pairs"]):
        _need(pair, f"{where} pair {i + 1}", "a", "b", "stronger", "weakness", "why")
        if pair["stronger"] not in ("a", "b") or pair["weakness"] not in names:
            raise GymError(f"{where} pair {i + 1}: bad stronger/weakness")
    _need(raw["rewrite"], f"{where} rewrite", "weak", "keywords", "model")


def _p_weak(raw: dict, extra: dict) -> dict:
    names = extra["weaknesses"]
    pairs = []
    for i, pair in enumerate(raw["pairs"]):
        options = list(names)
        if raw["level"] == "beginner":  # fewer choices with guided practice
            others = _shuffled([n for n in options if n != pair["weakness"]], raw["id"] + str(i))[
                :2
            ]
            options = _shuffled([pair["weakness"], *others], raw["id"] + "o" + str(i))
        pairs.append(
            {
                "a": pair["a"],
                "b": pair["b"],
                "weaknesses": [{"key": k, "label": names[k]} for k in options],
            }
        )
    return {"pairs": pairs, "rewrite": {"weak": raw["rewrite"]["weak"]}}


def _g_weak(raw: dict, ans: dict, level: str) -> list[tx.Check]:
    given = ans.get("pairs") or []
    names = load_catalog().extras["weak_argument"].get("weaknesses", {})
    checks = []
    for i, pair in enumerate(raw["pairs"]):
        g = given[i] if i < len(given) and isinstance(given[i], dict) else {}
        ok = g.get("stronger") == pair["stronger"]
        checks.append(
            tx.Check(
                f"stronger{i}", tx.RELEVANT if ok else tx.RECONSIDER, pair["why"],
                {"evaluation": 1 if ok else 0}, label=f"Pair {i + 1}: stronger argument", extra={"answer": pair["stronger"]},
            )
        )  # fmt: skip
        w_ok = g.get("weakness") == pair["weakness"]
        checks.append(
            tx.Check(
                f"weakness{i}", tx.RELEVANT if w_ok else tx.RECONSIDER,
                ("Correct: " if w_ok else "It is: ") + names.get(pair["weakness"], pair["weakness"]),
                {"evaluation": 1 if w_ok else 0}, label=f"Pair {i + 1}: weakness", extra={"answer": pair["weakness"]},
            )
        )  # fmt: skip
        if level != "beginner":
            checks.append(
                tx.check_explanation(
                    f"explain{i}", g.get("explain", ""), f"Pair {i + 1}: your explanation", 6
                )
            )
    rw = raw["rewrite"]
    checks.append(
        tx.check_rewrite(
            "rewrite", ans.get("rewrite", ""), rw["weak"], rw["keywords"], "Your stronger version"
        )
    )
    return checks


def _r_weak(raw: dict, extra: dict) -> dict:
    return {
        "pairs": [
            {"stronger": p["stronger"], "weakness": p["weakness"], "why": p["why"]}
            for p in raw["pairs"]
        ],
        "model": raw["rewrite"]["model"],
    }


VALIDATORS: dict[str, Callable[[dict, dict, str], None]] = {
    "why_ladder": _v_why, "argument_builder": _v_peel, "example_hunter": _v_hunter,
    "three_reasons": _v_three, "reason_ranking": _v_rank, "missing_link": _v_link,
    "five_perspectives": _v_persp, "argument_auction": _v_auction, "weak_argument": _v_weak,
}  # fmt: skip
PUBLIC: dict[str, Callable[[dict, dict], dict]] = {
    "why_ladder": _p_why, "argument_builder": _p_peel, "example_hunter": _p_hunter,
    "three_reasons": _p_three, "reason_ranking": _p_rank, "missing_link": _p_link,
    "five_perspectives": _p_persp, "argument_auction": _p_auction, "weak_argument": _p_weak,
}  # fmt: skip
GRADERS: dict[str, Callable[[dict, dict, str], list[tx.Check]]] = {
    "why_ladder": _g_why, "argument_builder": _g_peel, "example_hunter": _g_hunter,
    "three_reasons": _g_three, "reason_ranking": _g_rank, "missing_link": _g_link,
    "five_perspectives": _g_persp, "argument_auction": _g_auction, "weak_argument": _g_weak,
}  # fmt: skip
REVEAL: dict[str, Callable[[dict, dict], dict]] = {
    "why_ladder": _r_why, "argument_builder": _r_peel, "example_hunter": _r_hunter,
    "three_reasons": _r_three, "reason_ranking": _r_rank, "missing_link": _r_link,
    "five_perspectives": _r_persp, "argument_auction": _r_auction, "weak_argument": _r_weak,
}  # fmt: skip


def set_summary(raw: dict) -> dict:
    return {
        "id": raw["id"],
        "title": raw.get("title", raw["id"]),
        "topic": raw.get("topic", ""),
        "level": raw["level"],
        "grades": raw.get("grades", [10, 11]),
    }


def public_set(activity: str, raw: dict) -> dict:
    catalog = load_catalog()
    return {
        **set_summary(raw),
        "activity": activity,
        **PUBLIC[activity](raw, catalog.extras[activity]),
    }


def reveal(activity: str, raw: dict) -> dict:
    return REVEAL[activity](raw, load_catalog().extras[activity])


def language_texts(answers: Any) -> list[str]:
    """Every free-text answer of a submission, for the separate language score."""
    out: list[str] = []
    if isinstance(answers, str):
        out.append(answers)
    elif isinstance(answers, dict):
        for v in answers.values():
            out.extend(language_texts(v))
    elif isinstance(answers, list):
        for v in answers:
            out.extend(language_texts(v))
    return out


@dataclass
class Graded:
    checks: list[tx.Check]
    dims: dict[str, int]  # 0..100 per dimension used (plus "language")
    score: int  # 0..100, reasoning dimensions only
    needs_review: bool


def grade(activity: str, raw: dict, answers: dict) -> Graded:
    if not isinstance(answers, dict):
        raise GymError("Answers must be an object")
    checks = GRADERS[activity](raw, answers, raw["level"])
    sums: dict[str, list[float]] = {}
    for c in checks:
        for dim, value in c.dims.items():
            sums.setdefault(dim, []).append(value)
    dims = {d: round(100 * sum(v) / len(v)) for d, v in sums.items() if d in DIMENSIONS}
    lang = [s for s in (tx.language_score(t) for t in language_texts(answers)) if s is not None]
    if lang:
        dims["language"] = round(100 * sum(lang) / len(lang))
    reasoning = [v for d, v in dims.items() if d in DIMENSIONS]
    score = round(sum(reasoning) / len(reasoning)) if reasoning else 0
    needs_review = any(c.original or c.status == tx.NEEDS_DEVELOPMENT for c in checks)
    return Graded(checks=checks, dims=dims, score=score, needs_review=needs_review)

"""Text checks for Critical Thinking Gym answers (no AI).

Open answers are never marked "wrong" for being original. Checks look at structure
(is there a reason word, an example, enough development) and at the topic (does the
answer use words from the topic or the teacher's answer bank). The result is one of
three statuses, each with a short explanation:

* relevant — on topic and developed enough
* needs_development — a good start that needs more (or an original idea the teacher
  will look at)
* reconsider — empty, off the task, or a repeat of something already given
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

RELEVANT = "relevant"
NEEDS_DEVELOPMENT = "needs_development"
RECONSIDER = "reconsider"
STATUS_SCORE = {RELEVANT: 1.0, NEEDS_DEVELOPMENT: 0.5, RECONSIDER: 0.0}

CONNECTORS = (
    "because",
    "so ",
    "so,",
    "this means",
    "as a result",
    "therefore",
    "which",
    "that's why",
    "that is why",
    "this is why",
    "since",
    "lead to",
    "leads to",
    "so that",
    "consequently",
    "due to",
    "thus",
    "if ",
    "when ",
    "as ",
    "this happens",
    "the main reason",
    "this helps",
    "it helps",
    "which means",
    "for this reason",
)
EXAMPLE_MARKERS = ("for example", "for instance", "such as", "e.g.", "like when", "last ")
PERSONAL = {"i", "my", "me", "our", "we", "us", "mine"}
ABSOLUTES = {"everyone", "everybody", "all", "never", "always", "nobody", "everything", "nothing"}
SOFTENERS = ("may", "might", "can", "could", "often", "some", "many", "usually", "sometimes")
STOP = {
    "the", "a", "an", "and", "or", "to", "of", "in", "on", "for", "is", "are", "be", "it",
    "that", "this", "with", "at", "as", "by", "from", "they", "their", "should", "would",
    "will", "can", "do", "does", "have", "has", "not", "more", "than", "you", "your",
}  # fmt: skip

_WORD = re.compile(r"[A-Za-z][A-Za-z'\u2019-]*")


def words(text: str) -> list[str]:
    return _WORD.findall(text or "")


def stem(word: str) -> str:
    w = word.lower().replace("\u2019", "'")
    for suffix in ("ising", "izing", "ing", "ies", "ied", "ed", "es", "s", "e", "ly"):
        if len(w) > len(suffix) + 2 and w.endswith(suffix):
            return w[: -len(suffix)]
    return w


def content_stems(text: str) -> set[str]:
    return {stem(w) for w in words(text) if w.lower() not in STOP and len(w) > 2}


def matches(text: str, keywords: list[str]) -> list[str]:
    """Keywords found in the text (multi-word ones as phrases, others by word stem)."""
    lower = " " + re.sub(r"\s+", " ", (text or "").lower()) + " "
    stems = {stem(w) for w in words(text)}
    found = []
    for kw in keywords:
        kw_l = kw.lower().strip()
        if not kw_l:
            continue
        if " " in kw_l:
            if kw_l in lower:
                found.append(kw)
        elif stem(kw_l) in stems or any(s.startswith(stem(kw_l)) for s in stems if len(kw_l) > 4):
            found.append(kw)
    return found


def similarity(a: str, b: str) -> float:
    sa, sb = content_stems(a), content_stems(b)
    if not sa or not sb:
        return 0.0
    return len(sa & sb) / len(sa | sb)


def has_connector(text: str) -> bool:
    lower = " " + (text or "").lower() + " "
    return any(c in lower for c in CONNECTORS)


def specificity(text: str) -> list[str]:
    """What makes an example concrete: an example phrase, numbers, names, 'I/my', time."""
    lower = (text or "").lower()
    found = []
    if any(m in lower for m in EXAMPLE_MARKERS):
        found.append("example phrase")
    if re.search(r"\d", text or ""):
        found.append("number")
    tokens = words(text)
    if any(t.lower() in PERSONAL for t in tokens):
        found.append("personal")
    # A capitalised word that does not start a sentence is usually a name or place.
    if re.search(r"(?<![.!?]\s)(?<!^)\b[A-Z][a-z]{2,}", (text or "").strip()):
        found.append("name")
    if re.search(r"\b(yesterday|last|ago|every|when i|in 20\d\d|this year|summer|winter)\b", lower):
        found.append("time")
    return found


def language_score(text: str) -> float | None:
    """Very light, separate from reasoning: capital letter, final punctuation, 'I'."""
    text = (text or "").strip()
    if len(words(text)) < 4:
        return None
    points = 0.0
    points += 1 if text[0].isupper() else 0
    points += 1 if text[-1] in ".!?" else 0
    points += 0 if re.search(r"(^|\s)i(\s|')", text) else 1
    return points / 3


@dataclass
class Check:
    key: str
    status: str
    message: str
    dims: dict[str, float] = field(default_factory=dict)  # dimension -> 0..1
    original: bool = False  # not in the answer bank: the teacher should look at it
    label: str = ""
    extra: dict = field(default_factory=dict)

    def as_dict(self) -> dict:
        return {
            "key": self.key,
            "label": self.label,
            "status": self.status,
            "message": self.message,
            "original": self.original,
            **self.extra,
        }


def check_reason(
    key: str,
    text: str,
    statement: str,
    topic_keywords: list[str],
    bank: list[dict],
    label: str = "",
    min_words: int = 2,
) -> Check:
    """A reason or idea: notes are fine; is it relevant and not a copy of the statement?"""
    n = len(words(text))
    if n == 0:
        return Check(
            key,
            RECONSIDER,
            "Write your reason — even a few words is fine.",
            {"relevance": 0},
            label=label,
        )
    if similarity(text, statement) > 0.75:
        return Check(
            key, RECONSIDER,
            "This repeats the statement. Say WHY it is true or not.",
            {"relevance": 0, "reasoning": 0}, label=label,
        )  # fmt: skip
    bank_hit = next((b for b in bank if matches(text, b.get("keywords", []))), None)
    on_topic = bool(matches(text, topic_keywords)) or bank_hit is not None
    if n < min_words:
        return Check(
            key,
            NEEDS_DEVELOPMENT,
            "Add a little more so the idea is clear.",
            {"relevance": 0.5},
            label=label,
        )
    if bank_hit is not None:
        return Check(
            key, RELEVANT, "Relevant reason — it connects clearly to the topic.",
            {"relevance": 1, "reasoning": 1}, label=label, extra={"idea": bank_hit.get("idea", "")},
        )  # fmt: skip
    if on_topic:
        return Check(
            key, RELEVANT, "Relevant — an original idea. Your teacher may comment on it.",
            {"relevance": 1, "reasoning": 0.8}, original=True, label=label,
        )  # fmt: skip
    return Check(
        key, NEEDS_DEVELOPMENT,
        "Show more clearly how this connects to the topic. Your teacher will also review it.",
        {"relevance": 0.5, "reasoning": 0.5}, original=True, label=label,
    )  # fmt: skip


def check_explanation(
    key: str, text: str, label: str = "", min_words: int = 8, keywords: list[str] | None = None
) -> Check:
    """Does it develop the idea: enough words and a cause-and-effect link?"""
    n = len(words(text))
    if n == 0:
        return Check(
            key,
            RECONSIDER,
            "Explain your idea — how or why does it work?",
            {"explanation": 0},
            label=label,
        )
    connector = has_connector(text)
    topical = True if keywords is None else bool(matches(text, keywords))
    if n >= min_words and connector and topical:
        return Check(
            key,
            RELEVANT,
            "Well developed — you explain the cause and effect.",
            {"explanation": 1},
            label=label,
        )
    if n >= min_words and connector:
        return Check(
            key, NEEDS_DEVELOPMENT,
            "Good structure. Make the link to the topic clearer. Your teacher will also review it.",
            {"explanation": 0.6}, original=True, label=label,
        )  # fmt: skip
    if not connector:
        return Check(
            key, NEEDS_DEVELOPMENT,
            'Add HOW or WHY: try "because", "this means that" or "as a result".',
            {"explanation": 0.5}, label=label,
        )  # fmt: skip
    return Check(
        key,
        NEEDS_DEVELOPMENT,
        "Develop this a bit more — add one more detail.",
        {"explanation": 0.5},
        label=label,
    )


def check_example(
    key: str, text: str, topic_keywords: list[str], label: str = "", min_words: int = 8
) -> Check:
    n = len(words(text))
    if n == 0:
        return Check(key, RECONSIDER, "Give a real-life example.", {"example": 0}, label=label)
    signs = specificity(text)
    topical = bool(matches(text, topic_keywords))
    if n >= min_words and len(signs) >= 2 and topical:
        return Check(key, RELEVANT, "Specific and relevant example.", {"example": 1}, label=label)
    if not topical:
        return Check(
            key, NEEDS_DEVELOPMENT,
            "Make sure the example is about this topic. Your teacher will also review it.",
            {"example": 0.4}, original=True, label=label,
        )  # fmt: skip
    score = 0.3 if n < max(3, min_words // 2) else 0.6
    return Check(
        key, NEEDS_DEVELOPMENT,
        "Make it more specific: who, where, when, or a number.",
        {"example": score}, label=label,
    )  # fmt: skip


def check_paragraph(key: str, text: str, label: str = "", min_words: int = 30) -> Check:
    n = len(words(text))
    sentences = len([s for s in re.split(r"[.!?]+", text or "") if len(words(s)) >= 3])
    if n == 0:
        return Check(
            key, RECONSIDER, "Write your complete argument.", {"coherence": 0}, label=label
        )
    parts = [has_connector(text), bool(specificity(text)), sentences >= 3, n >= min_words]
    got = sum(parts)
    if got == 4:
        return Check(
            key,
            RELEVANT,
            "Complete argument: opinion, reason, explanation and example.",
            {"coherence": 1},
            label=label,
        )
    missing = []
    if not parts[0]:
        missing.append("a linking word (because / as a result)")
    if not parts[1]:
        missing.append("a specific example")
    if not parts[2] or not parts[3]:
        missing.append("more sentences")
    return Check(
        key, NEEDS_DEVELOPMENT, "Almost there. Add " + ", ".join(missing) + ".",
        {"coherence": got / 4}, label=label,
    )  # fmt: skip


def check_rewrite(key: str, text: str, weak: str, keywords: list[str], label: str = "") -> Check:
    """A weak argument made stronger: different, reasoned, not absolute."""
    n = len(words(text))
    if n == 0:
        return Check(
            key,
            RECONSIDER,
            "Rewrite the argument to make it stronger.",
            {"reasoning": 0},
            label=label,
        )
    if similarity(text, weak) > 0.8:
        return Check(
            key,
            RECONSIDER,
            "This is almost the same as the weak argument. Change the reasoning.",
            {"reasoning": 0},
            label=label,
        )
    tokens = {w.lower() for w in words(text)}
    absolute = tokens & ABSOLUTES
    softened = any(s in tokens for s in SOFTENERS)
    reasons = has_connector(text)
    if reasons and (not absolute or softened) and n >= 8:
        return Check(
            key,
            RELEVANT,
            "Stronger: you give a reason and avoid over-generalising.",
            {"reasoning": 1, "evaluation": 1},
            label=label,
        )
    tips = []
    if not reasons:
        tips.append('give a reason ("because …")')
    if absolute and not softened:
        tips.append(
            f'avoid absolute words like "{sorted(absolute)[0]}" (try "some", "may", "often")'
        )
    if n < 8:
        tips.append("add a little more detail")
    return Check(
        key,
        NEEDS_DEVELOPMENT,
        "Better — now " + "; ".join(tips) + ".",
        {"reasoning": 0.5, "evaluation": 0.5},
        label=label,
    )

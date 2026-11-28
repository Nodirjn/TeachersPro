"""Turn a teacher's spreadsheet into structured content, with no typing in the panel.

A teacher uploads the Excel/CSV they already have. Column names are recognised in
several languages ("english", "so‘z", "단어", "kelime"…); rows are grouped into units
and topics automatically, like the Enterprise 3 section. Only when the columns can't
be recognised does an AI model (Groq, when configured) map them — the rows themselves
are always read by code, so nothing is invented.
"""

from __future__ import annotations

import json
import logging
import re
from collections import OrderedDict
from typing import Any

import httpx

from app.core.config import Settings
from app.services import grammar

log = logging.getLogger(__name__)


class SheetError(ValueError):
    pass


def _key(name: str) -> str:
    return re.sub(r"[\s_\-’‘'`ʻʼ.:()]+", "", name.strip().lower())


# Our column → names teachers actually use (any of the interface languages).
ALIASES: dict[str, list[str]] = {
    "unit": [
        "unit",
        "units",
        "lesson",
        "dars",
        "bolim",
        "bob",
        "chapter",
        "module",
        "modul",
        "단원",
        "과",
        "ünite",
        "unite",
        "урок",
        "юнит",
        "глава",
        "раздел",
    ],
    "day": ["day", "kun", "gün", "gun", "일차", "день"],
    "term": [
        "term",
        "word",
        "english",
        "front",
        "soz",
        "sozlar",
        "korean",
        "turkish",
        "russian",
        "german",
        "arabic",
        "단어",
        "한국어",
        "kelime",
        "türkçe",
        "слово",
        "vocabulary",
        "vocab",
        "phrase",
    ],
    "translation": [
        "translation",
        "uzbek",
        "ozbek",
        "ozbekcha",
        "meaning",
        "back",
        "tarjima",
        "mano",
        "manosi",
        "번역",
        "뜻",
        "çeviri",
        "anlam",
        "перевод",
        "значение",
    ],
    "transcription": [
        "transcription",
        "pronunciation",
        "romanization",
        "oqilishi",
        "talaffuz",
        "발음",
        "okunuş",
        "транскрипция",
    ],
    "example": ["example", "sentence", "misol", "gap", "예문", "örnek", "пример"],
    "example_translation": [
        "exampletranslation",
        "misoltarjimasi",
        "예문번역",
        "örnekçevirisi",
        "переводпримера",
    ],
    "group": ["group", "guruh", "그룹", "grup", "группа"],
    "topic": ["topic", "mavzu", "grammar", "grammartopic", "title", "주제", "konu", "тема"],
    "type": ["type", "turi", "questiontype", "유형", "tür", "тип"],
    "question": ["question", "savol", "task", "prompt", "문제", "질문", "soru", "вопрос", "item"],
    "options": [
        "options",
        "variants",
        "variantlar",
        "choices",
        "javobvariantlari",
        "보기",
        "seçenekler",
        "варианты",
    ],
    "answer": [
        "answer",
        "answers",
        "correct",
        "javob",
        "togrijavob",
        "key",
        "정답",
        "cevap",
        "ответ",
    ],
    "explanation": [
        "explanation",
        "explanationuz",
        "izoh",
        "hint",
        "rule",
        "qoida",
        "해설",
        "açıklama",
        "объяснение",
    ],
    "error_word": ["errorword", "error", "xato", "xatosoz", "오류", "hata", "ошибка"],
    "level": ["level", "daraja", "cefr", "레벨", "seviye", "уровень"],
}
ALIASES["definition"] = [
    "definition",
    "definitions",
    "tarif",
    "izohi",
    "정의",
    "tanım",
    "tanim",
    "определение",
]
for i in range(1, 7):
    ALIASES[f"form{i}"] = [f"form{i}", f"v{i}", f"shakl{i}"]
OPTION_LETTERS = "abcdef"
for letter in OPTION_LETTERS:
    ALIASES[f"option_{letter}"] = [f"option{letter}", f"variant{letter}", letter]

_LOOKUP = {_key(alias): col for col, names in ALIASES.items() for alias in [col, *names]}

VOCAB_NEED = ["term"]  # and a translation or a definition (checked by the engine)
GRAMMAR_NEED = ["question", "answer"]


def map_headers(headers: list[str]) -> dict[str, str]:
    """{their header: our column} for every header we recognise."""
    out: dict[str, str] = {}
    for h in headers:
        col = _LOOKUP.get(_key(h))
        if col and col not in out.values():
            out[h] = col
    return out


async def ai_map_headers(
    headers: list[str], sample: list[dict[str, str]], wanted: list[str], settings: Settings
) -> dict[str, str]:
    """Ask the model which header is which column; only the mapping, never the content."""
    if not settings.groq_api_key:
        return {}
    from app.services.speaking_ai import GroqProvider

    prompt = (
        "A teacher uploaded a spreadsheet for a language-learning app. Map each header to one "
        f"of these columns or null: {', '.join(wanted)}. "
        "term = the word in the language being learned; translation = its meaning in the "
        'students\' language. Reply with JSON only: {"<header>": "<column or null>"}.\n'
        f"Headers: {json.dumps(headers, ensure_ascii=False)}\n"
        f"First rows: {json.dumps(sample[:3], ensure_ascii=False)}"
    )
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            _, reply = await GroqProvider().chat(
                client, settings, [{"role": "user", "content": prompt}]
            )
        raw = json.loads(reply[reply.find("{") : reply.rfind("}") + 1])
    except Exception as exc:  # the AI is only a helper: without it the teacher gets the hint
        log.warning("AI header mapping failed: %s", exc)
        return {}
    return {h: c for h, c in raw.items() if h in headers and c in wanted}


async def normalise(
    rows: list[dict[str, str]], need: list[str], wanted: list[str], settings: Settings
) -> tuple[list[dict[str, str]], bool]:
    """Rename the teacher's columns to ours. Returns (rows, whether the AI helped)."""
    headers = list(rows[0].keys()) if rows else []
    mapping = map_headers(headers)
    used_ai = False
    if not all(col in mapping.values() for col in need):
        rest = [h for h in headers if h not in mapping]
        extra = await ai_map_headers(
            rest, rows, [c for c in wanted if c not in mapping.values()], settings
        )
        if extra:
            mapping.update(extra)
            used_ai = True
    missing = [c for c in need if c not in mapping.values()]
    if missing:
        raise SheetError(
            "Ustunlarni taniy olmadim. Birinchi qatorda shu nomlar bo‘lsin: "
            + ", ".join(need)
            + f" (topilgani: {', '.join(headers)})"
        )
    return [{mapping[h]: v for h, v in row.items() if h in mapping} for row in rows], used_ai


# --- vocabulary --------------------------------------------------------------------------------

VOCAB_COLUMNS = [
    "unit",
    "day",
    "group",
    "term",
    "translation",
    "definition",
    "transcription",
    "example",
    "example_translation",
] + [f"form{i}" for i in range(1, 7)]


def vocab_needs(kind: str) -> list[str]:
    return ["form1", "form2", "translation"] if kind == "forms" else VOCAB_NEED


# --- grammar -----------------------------------------------------------------------------------

GRAMMAR_COLUMNS = [
    "unit",
    "topic",
    "type",
    "question",
    "options",
    "answer",
    "explanation",
    "error_word",
    "level",
    *[f"option_{x}" for x in OPTION_LETTERS],
]
TYPE_NAMES = {
    "mcq": "mcq",
    "test": "mcq",
    "choice": "mcq",
    "multiplechoice": "mcq",
    "gap": "gap_fill",
    "gapfill": "gap_fill",
    "fill": "gap_fill",
    "blank": "gap_fill",
    "gap_fill": "gap_fill",
    "error": "error_correction",
    "errorcorrection": "error_correction",
    "error_correction": "error_correction",
    "transformation": "transformation",
    "rewrite": "transformation",
    "transform": "transformation",
    "wordorder": "word_order",
    "word_order": "word_order",
    "order": "word_order",
    "gaptuzish": "word_order",
}
_GAP = re.compile(r"_{2,}|\.{3,}|…|\(\s*\)|\[\s*\]")


def _split(value: str) -> list[str]:
    parts = re.split(r"\s*\|\s*|\s*;\s*|\s*/\s*|\n", value) if value else []
    return [p.strip() for p in parts if p.strip()]


def question_from_row(row: dict[str, str]) -> dict[str, Any]:
    """One spreadsheet row → one question in the grammar JSON format."""
    text = row.get("question", "").strip()
    answer = row.get("answer", "").strip()
    options = _split(row.get("options", "")) or [
        row[f"option_{x}"].strip() for x in OPTION_LETTERS if row.get(f"option_{x}", "").strip()
    ]
    # "B" or "b)" as the answer means the second option.
    letter = re.fullmatch(r"([a-fA-F])\)?", answer)
    if options and letter and OPTION_LETTERS.index(letter.group(1).lower()) < len(options):
        answer = options[OPTION_LETTERS.index(letter.group(1).lower())]
    kind = TYPE_NAMES.get(_key(row.get("type", "")).replace("-", ""), "")
    if not kind:
        if row.get("error_word"):
            kind = "error_correction"
        elif options:
            kind = "mcq"
        elif _GAP.search(text):
            kind = "gap_fill"
        else:
            kind = "transformation"
    explanation = row.get("explanation", "")
    if kind == "mcq":
        return {
            "type": "mcq",
            "question": text,
            "options": options,
            "answer": answer,
            "explanation_uz": explanation,
        }
    if kind == "gap_fill":
        sentence = _GAP.sub("___", text) if _GAP.search(text) else f"{text} ___"
        return {
            "type": "gap_fill",
            "sentence": sentence,
            "answers": _split(answer),
            "explanation_uz": explanation,
        }
    if kind == "error_correction":
        return {
            "type": "error_correction",
            "sentence": text,
            "error_word": row.get("error_word", ""),
            "options": list(dict.fromkeys([answer, *options])),
            "answer": answer,
            "explanation_uz": explanation,
        }
    if kind == "word_order":
        words = _split(text) if re.search(r"[|;/]", text) else text.split()
        return {
            "type": "word_order",
            "words": words,
            "answers": [answer],
            "explanation_uz": explanation,
        }
    return {
        "type": "transformation",
        "instruction": "",
        "source": text,
        "answers": _split(answer) or [answer],
        "explanation_uz": explanation,
    }


def grammar_sets(rows: list[dict[str, str]], skill: str = "grammar") -> list[dict[str, Any]]:
    """Rows → practice sets: one per (unit, topic), plus a mixed test per unit with topics."""
    units: OrderedDict[str, OrderedDict[str, list[dict]]] = OrderedDict()
    level = ""
    current_unit, current_topic = "1", ""
    problems = []
    for n, row in enumerate(rows, start=2):
        if not row.get("question") and not row.get("answer"):
            continue
        # A blank unit/topic cell continues the one above (merged cells in Excel).
        current_unit = row.get("unit", "").strip() or current_unit
        current_topic = row.get("topic", "").strip() or current_topic
        level = level or row.get("level", "").strip()
        q = question_from_row(row)
        q["id"] = f"r{n}"
        try:
            grammar._check_item(q)
        except (grammar.GrammarError, KeyError, TypeError) as exc:
            problems.append(f"{n}-qator: {exc}")
            continue
        units.setdefault(current_unit, OrderedDict()).setdefault(current_topic, []).append(q)
    if problems and not units:
        raise SheetError("; ".join(problems[:5]))
    sets: list[dict[str, Any]] = []
    for unit, topics in units.items():
        group = unit if not unit.isdigit() else f"Unit {unit}"
        for topic, questions in topics.items():
            for part, start in enumerate(range(0, len(questions), 200), start=1):
                chunk = questions[start : start + 200]
                title = topic or group
                sets.append(
                    {
                        "title": title if len(questions) <= 200 else f"{title} ({part})",
                        "group": group,
                        "skill": skill,
                        "level": level[:8],
                        "description": "",
                        "questions": chunk,
                    }
                )
        if len(topics) > 1:
            mixed = [q for qs in topics.values() for q in qs][:200]
            sets.append(
                {
                    "title": f"{group} · Mixed",
                    "group": group,
                    "skill": skill,
                    "level": level[:8],
                    "description": "",
                    "questions": [{**q, "id": f"m{q['id']}"} for q in mixed],
                }
            )
    return [*sets, *([{"problems": problems}] if problems else [])]


GRAMMAR_TEMPLATE = (
    "unit,topic,type,question,options,answer,explanation\n"
    "1,Present Simple,mcq,She ___ to school every day.,go | goes | going,goes,He/she/it → -s\n"
    "1,Present Simple,gap,They ___ (not / like) coffee.,,don't like,Inkor: do not + fe'l\n"
    "1,Present Continuous,mcq,Look! It ___ .,rains | is raining | rain,is raining,Hozir bo'layotgan ish\n"
    "2,Past Simple,gap,I ___ (see) him yesterday.,,saw,Noto'g'ri fe'l: see → saw\n"
    "2,Past Simple,order,yesterday / went / we / home,,We went home yesterday,\n"
)

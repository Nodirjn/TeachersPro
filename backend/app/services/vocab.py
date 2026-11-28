"""Vocabulary lists for the word games, and each student's per-word progress."""

from __future__ import annotations

import csv
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time import utcnow
from app.models import User, VocabProgress, VocabWord

DECK_TITLES = {"enterprise3": "Enterprise 3", "beginner1000": "Beginner 1000"}
REQUIRED_COLUMNS = {"unit", "english", "uzbek", "pos", "definition", "example"}


class VocabError(ValueError):
    pass


@dataclass
class VocabLoadReport:
    deck: str
    created: int = 0
    updated: int = 0
    kept: int = 0  # rows no longer in the file; kept so progress isn't lost


def read_vocab_csv(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        missing = REQUIRED_COLUMNS - set(reader.fieldnames or [])
        if missing:
            raise VocabError(f"{path.name}: missing columns {sorted(missing)}")
        rows = [{k: (v or "").strip() for k, v in row.items() if k} for row in reader]
    for number, row in enumerate(rows, start=2):
        if not row["unit"].isdigit() or not row["english"] or not row["uzbek"]:
            raise VocabError(f"{path.name}, line {number}: unit, english and uzbek are required")
    return rows


async def load_deck(
    session: AsyncSession, deck: str, rows: list[dict[str, str]], teacher_id: int | None = None
) -> VocabLoadReport:
    """Upsert by (unit, english, pos), so re-importing an edited file keeps progress."""
    if teacher_id is None:
        from app.services.teachers import get_default

        teacher_id = (await get_default(session)).id
    existing = {
        (w.unit, w.english, w.pos): w
        for w in await session.scalars(
            select(VocabWord).where(VocabWord.deck == deck, VocabWord.teacher_id == teacher_id)
        )
    }
    report = VocabLoadReport(deck=deck)
    seen: set[tuple[int, str, str]] = set()
    for position, row in enumerate(rows):
        key = (int(row["unit"]), row["english"], row["pos"])
        seen.add(key)
        word = existing.get(key)
        if word is None:
            word = VocabWord(
                deck=deck, unit=key[0], english=key[1], pos=key[2], teacher_id=teacher_id
            )
            session.add(word)
            report.created += 1
        else:
            report.updated += 1
        word.uzbek = row["uzbek"]
        word.definition = row["definition"]
        word.example = row["example"]
        word.topic = row.get("topic", "")
        word.gap = row.get("gap", "")
        word.gap_wrong = row.get("gap_wrong", "")
        word.position = position
    report.kept = len(existing.keys() - seen)
    await session.commit()
    return report


async def deck_words(session: AsyncSession, deck: str, teacher_id: int | None) -> list[VocabWord]:
    rows = await session.scalars(
        select(VocabWord)
        .where(VocabWord.deck == deck, VocabWord.teacher_id == teacher_id)
        .order_by(VocabWord.position)
    )
    return list(rows)


async def user_progress(session: AsyncSession, user: User, deck: str) -> list[VocabProgress]:
    rows = await session.scalars(
        select(VocabProgress)
        .join(VocabWord, VocabWord.id == VocabProgress.word_id)
        .where(VocabProgress.user_id == user.id, VocabWord.deck == deck)
    )
    return list(rows)


async def record_answers(session: AsyncSession, user: User, answers: list[tuple[int, bool]]) -> int:
    """Apply a batch of answers. Unknown word ids are ignored. Returns how many were stored."""
    ids = {word_id for word_id, _ in answers}
    valid = set(await session.scalars(select(VocabWord.id).where(VocabWord.id.in_(ids))))
    progress = {
        p.word_id: p
        for p in await session.scalars(
            select(VocabProgress).where(
                VocabProgress.user_id == user.id, VocabProgress.word_id.in_(valid)
            )
        )
    }
    now = utcnow()
    stored = 0
    for word_id, correct in answers:
        if word_id not in valid:
            continue
        record = progress.get(word_id)
        if record is None:
            record = VocabProgress(
                user_id=user.id, word_id=word_id, seen=0, correct=0, wrong=0, streak=0
            )
            session.add(record)
            progress[word_id] = record
        record.seen += 1
        record.last_seen = now
        if correct:
            record.correct += 1
            record.streak += 1
        else:
            record.wrong += 1
            record.streak = 0
        stored += 1
    await session.commit()
    return stored


async def vocabulary_accuracy(session: AsyncSession, user: User) -> float | None:
    """Share of correct answers across all word games (feeds the Vocabulary skill)."""
    row = (
        await session.execute(
            select(func.sum(VocabProgress.correct), func.sum(VocabProgress.seen)).where(
                VocabProgress.user_id == user.id
            )
        )
    ).one()
    correct, seen = row
    return None if not seen else float(correct) / float(seen)


_ALIASES = {
    "unit": "unit",
    "day": "unit",
    "kun": "unit",
    "english": "english",
    "word": "english",
    "inglizcha": "english",
    "so'z": "english",
    "uzbek": "uzbek",
    "o'zbekcha": "uzbek",
    "tarjima": "uzbek",
    "translation": "uzbek",
    "pos": "pos",
    "turkum": "pos",
    "definition": "definition",
    "izoh": "definition",
    "ta'rif": "definition",
    "example": "example",
    "misol": "example",
    "topic": "topic",
    "gap": "gap",
    "gap_wrong": "gap_wrong",
}


def _column(name: object) -> str:
    key = str(name or "").strip().lower().replace("‘", "'").replace("’", "'").replace("ʻ", "'")
    return _ALIASES.get(key, key)


def read_vocab_table(filename: str, data: bytes) -> list[dict[str, str]]:
    """Rows of an uploaded Excel (.xlsx) or CSV file. Needs unit, english and uzbek;
    pos, definition, example (and topic, gap, gap_wrong) are optional."""
    import io

    raw: list[list[object]]
    if filename.lower().endswith((".xlsx", ".xlsm")):
        from openpyxl import load_workbook

        try:
            sheet = load_workbook(io.BytesIO(data), read_only=True, data_only=True).worksheets[0]
        except Exception as exc:
            raise VocabError("Excel faylni o'qib bo'lmadi") from exc
        raw = [list(r) for r in sheet.iter_rows(values_only=True)]
    elif filename.lower().endswith(".csv"):
        text = data.decode("utf-8-sig", errors="replace")
        raw = [list(r) for r in csv.reader(io.StringIO(text))]
    else:
        raise VocabError("Faqat .xlsx yoki .csv fayl")
    raw = [r for r in raw if any(str(c or "").strip() for c in r)]
    if not raw:
        raise VocabError("Fayl bo'sh")
    header = [_column(c) for c in raw[0]]
    missing = {"unit", "english", "uzbek"} - set(header)
    if missing:
        raise VocabError(f"Ustunlar yetishmaydi: {', '.join(sorted(missing))}")
    rows = []
    for number, values in enumerate(raw[1:], start=2):
        row = {
            h: ("" if v is None else str(v)).strip() for h, v in zip(header, values, strict=False)
        }
        unit = row.get("unit", "").removesuffix(".0")
        if not unit.isdigit() or not row.get("english") or not row.get("uzbek"):
            raise VocabError(f"{number}-qator: unit (raqam), english va uzbek to'ldirilishi kerak")
        rows.append(
            {
                "unit": unit,
                "english": row["english"],
                "uzbek": row["uzbek"],
                "pos": row.get("pos", ""),
                "definition": row.get("definition", ""),
                "example": row.get("example", ""),
                "topic": row.get("topic", ""),
                "gap": row.get("gap", ""),
                "gap_wrong": row.get("gap_wrong", ""),
            }
        )
    if len(rows) > 5000:
        raise VocabError("Bir faylda 5000 tadan ko'p so'z bo'lmasin")
    return rows

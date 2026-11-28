"""Extensive reading in the Mini App: streak, goal, calendar, badges, word look-up,
my vocabulary, notes and highlights, the reading journal, quizzes and page audio."""

from __future__ import annotations

import asyncio
import hashlib
import logging
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from app.api.deps import CurrentUser, SessionDep, SettingsDep
from app.models import (
    BankWord,
    ReadingAssignment,
    ReadingJournal,
    ReadingMaterial,
    ReadingNote,
    ReadingProgress,
    ReadingQuizResult,
    WordLookup,
)
from app.services import extensive, reading
from app.services.reading import display_title
from app.services.speaking import today

router = APIRouter(prefix="/extensive", tags=["extensive reading"])
log = logging.getLogger(__name__)


async def _material(session, user, material_id: int) -> ReadingMaterial:  # type: ignore[no-untyped-def]
    m = await session.get(ReadingMaterial, material_id)
    if m is None or m.teacher_id != user.teacher_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Book not found")
    return m


# --- home: today, streak, week, badges --------------------------------------------------------


@router.get("/stats")
async def stats(user: CurrentUser, session: SessionDep, settings: SettingsDep):
    data = await extensive.stats(session, user, settings)
    b = await extensive.badges(session, user, settings)
    words = await session.scalar(select(func.count(BankWord.id)).where(BankWord.user_id == user.id))
    due = await session.scalar(
        select(func.count(BankWord.id)).where(
            BankWord.user_id == user.id, BankWord.due <= today(settings)
        )
    )
    last = await session.execute(
        select(ReadingProgress, ReadingAssignment)
        .join(ReadingAssignment, ReadingAssignment.id == ReadingProgress.assignment_id)
        .where(
            ReadingProgress.user_id == user.id,
            ReadingProgress.last_activity_at.is_not(None),
            ReadingAssignment.active.is_(True),
        )
        .order_by(ReadingProgress.last_activity_at.desc())
        .limit(1)
    )
    row = last.first()
    continue_reading = None
    if row:
        progress, assignment = row
        continue_reading = {
            "assignment_id": assignment.id,
            "material_id": assignment.material_id,
            "title": display_title(assignment.material.title),
            "page": progress.current_page or assignment.start_page,
            "status": progress.status,
        }
    return {
        **data,
        "badges": b["badges"],
        "new_badges": b["new"],
        "totals": b["metrics"],
        "words": {"total": words or 0, "due": due or 0},
        "continue": continue_reading,
    }


@router.post("/badges/seen", status_code=status.HTTP_204_NO_CONTENT)
async def badges_seen(user: CurrentUser, session: SessionDep):
    await extensive.mark_badges_seen(session, user)


class GoalIn(BaseModel):
    minutes: int
    pages: int | None = Field(default=None, ge=1, le=200)


@router.put("/goal")
async def set_goal(body: GoalIn, user: CurrentUser, session: SessionDep, settings: SettingsDep):
    if body.minutes not in extensive.GOAL_MINUTES:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Choose 10, 15, 20 or 30")
    p = await extensive.prefs(session, user)
    p.goal_minutes = body.minutes
    p.goal_pages = body.pages
    await session.commit()
    return await extensive.stats(session, user, settings)


@router.get("/calendar")
async def calendar(
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
    month: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}$"),
):
    now = today(settings)
    year, number = (int(x) for x in month.split("-")) if month else (now.year, now.month)
    if not 1 <= number <= 12:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Bad month")
    data = await extensive.calendar(session, user, year, number)
    data["today"] = now.isoformat()
    return data


# --- tap to translate -----------------------------------------------------------------------


@router.get("/lookup")
async def lookup(
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
    word: str = Query(max_length=48),
    context: str = Query(default="", max_length=300),
):
    found = await extensive.lookup(session, settings, word, user, context)
    if found is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "not_found")
    return found


class PrefetchIn(BaseModel):
    words: list[str] = Field(max_length=400)


@router.post("/lookup/prefetch")
async def prefetch(
    body: PrefetchIn,
    background: BackgroundTasks,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
):
    """The words of the page on screen: known meanings now, the rest asked for in the
    background, so a tap on a word shows its meaning at once."""
    known, missing = await extensive.prefetch(session, settings, body.words, user)
    if missing:
        background.add_task(
            extensive.ai_batch, settings, missing, await extensive.target_of(session, user)
        )
    return {"words": known, "pending": len(missing)}


# --- my vocabulary --------------------------------------------------------------------------


@router.get("/words")
async def words(user: CurrentUser, session: SessionDep, settings: SettingsDep):
    rows = list(
        await session.scalars(
            select(BankWord).where(BankWord.user_id == user.id).order_by(BankWord.id.desc())
        )
    )
    now = today(settings)
    counts = {s: sum(1 for w in rows if w.status == s) for s in extensive.STATUSES}
    return {
        "words": [extensive.bank_out(w) for w in rows],
        "counts": counts,
        "due": sum(1 for w in rows if w.due and w.due <= now),
        "lists": sorted({w.list_name for w in rows if w.list_name}),
    }


class WordIn(BaseModel):
    lookup_id: int | None = None
    material_id: int | None = None
    word: str = Field(default="", max_length=64)
    uzbek: str = Field(default="", max_length=300)
    definition: str = Field(default="", max_length=500)
    example: str = Field(default="", max_length=500)
    pos: str = Field(default="", max_length=24)
    list_name: str = Field(default="", max_length=48)


@router.post("/words", status_code=status.HTTP_201_CREATED)
async def add_word(body: WordIn, user: CurrentUser, session: SessionDep, settings: SettingsDep):
    data: dict[str, Any] = body.model_dump(exclude={"lookup_id", "material_id"})
    if body.lookup_id:
        lk = await session.get(WordLookup, body.lookup_id)
        if lk is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Word not found")
        data |= {
            "word": lk.lemma or extensive.bare(lk.word),
            "uzbek": lk.uzbek,
            "definition": lk.definition,
            "example": lk.example,
            "pos": lk.pos,
            "phonetic": lk.phonetic,
        }
    lang = await extensive.target_of(session, user)
    word = (
        extensive.bare(extensive.word_key(data["word"], lang))
        if " " not in data["word"].strip()
        else data["word"].strip().lower()
    )
    if not word:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Write the word")
    existing = await session.scalar(
        select(BankWord).where(BankWord.user_id == user.id, BankWord.word == word)
    )
    if existing:
        return extensive.bank_out(existing)
    row = BankWord(
        user_id=user.id,
        **{**data, "word": word[:64]},
        lookup_id=body.lookup_id,
        material_id=body.material_id,
        status="new",
        box=0,
        due=today(settings),
        reviews=0,
        correct=0,
    )
    session.add(row)
    await session.commit()
    await session.refresh(row)
    return extensive.bank_out(row)


class WordUpdate(BaseModel):
    status: Literal["new", "learning", "familiar", "mastered"] | None = None
    uzbek: str | None = Field(default=None, max_length=300)
    definition: str | None = Field(default=None, max_length=500)
    example: str | None = Field(default=None, max_length=500)
    list_name: str | None = Field(default=None, max_length=48)


async def _word(session, user, word_id: int) -> BankWord:  # type: ignore[no-untyped-def]
    w = await session.get(BankWord, word_id)
    if w is None or w.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Word not found")
    return w


@router.patch("/words/{word_id}")
async def update_word(word_id: int, body: WordUpdate, user: CurrentUser, session: SessionDep):
    w = await _word(session, user, word_id)
    data = body.model_dump(exclude_none=True)
    if "status" in data:
        w.status = data.pop("status")
        w.box = {"new": 0, "learning": 1, "familiar": 3, "mastered": 5}[w.status]
    for key, value in data.items():
        setattr(w, key, value.strip())
    await session.commit()
    await session.refresh(w)
    return extensive.bank_out(w)


@router.delete("/words/{word_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_word(word_id: int, user: CurrentUser, session: SessionDep):
    await session.delete(await _word(session, user, word_id))
    await session.commit()


@router.get("/words/review")
async def due_words(user: CurrentUser, session: SessionDep, settings: SettingsDep):
    rows = await session.scalars(
        select(BankWord)
        .where(BankWord.user_id == user.id, BankWord.due <= today(settings))
        .order_by(BankWord.box, BankWord.due)
        .limit(30)
    )
    return [extensive.bank_out(w) for w in rows]


class ReviewIn(BaseModel):
    knew: bool


@router.post("/words/{word_id}/review")
async def review_word(
    word_id: int, body: ReviewIn, user: CurrentUser, session: SessionDep, settings: SettingsDep
):
    w = await _word(session, user, word_id)
    extensive.review(w, body.knew, today(settings))
    await session.commit()
    await session.refresh(w)
    return extensive.bank_out(w)


@router.get("/words/quiz")
async def word_quiz(user: CurrentUser, session: SessionDep):
    rows = list(await session.scalars(select(BankWord).where(BankWord.user_id == user.id)))
    return extensive.quiz_from_bank(rows)


class QuizAnswerIn(BaseModel):
    answer: str = Field(max_length=300)


@router.post("/words/{word_id}/quiz")
async def word_quiz_answer(
    word_id: int, body: QuizAnswerIn, user: CurrentUser, session: SessionDep, settings: SettingsDep
):
    w = await _word(session, user, word_id)
    correct = body.answer.strip() == w.uzbek.strip()
    extensive.review(w, correct, today(settings))
    await session.commit()
    await session.refresh(w)
    return {"correct": correct, "answer": w.uzbek, "word": extensive.bank_out(w)}


# --- bookmarks, highlights and notes -------------------------------------------------------


def _note_out(n: ReadingNote, titles: dict[int, str] | None = None) -> dict[str, Any]:
    return {
        "id": n.id,
        "material_id": n.material_id,
        "title": (titles or {}).get(n.material_id, ""),
        "page": n.page,
        "kind": n.kind,
        "quote": n.quote,
        "note": n.note,
        "span": n.span,
        "updated_at": n.updated_at.isoformat() if n.updated_at else None,
    }


@router.get("/notes")
async def notes(user: CurrentUser, session: SessionDep, material_id: int | None = None):
    query = select(ReadingNote).where(ReadingNote.user_id == user.id)
    if material_id:
        query = query.where(ReadingNote.material_id == material_id)
    rows = list(await session.scalars(query.order_by(ReadingNote.material_id, ReadingNote.page)))
    titles = {
        m.id: display_title(m.title)
        for m in await session.scalars(
            select(ReadingMaterial).where(
                ReadingMaterial.id.in_({n.material_id for n in rows} or {0})
            )
        )
    }
    return [_note_out(n, titles) for n in rows]


class NoteIn(BaseModel):
    material_id: int
    page: int = Field(ge=1, le=5000)
    kind: Literal["bookmark", "highlight"]
    quote: str = Field(default="", max_length=2000)
    note: str = Field(default="", max_length=2000)
    span: list[int] | None = Field(default=None, max_length=2)


@router.post("/notes", status_code=status.HTTP_201_CREATED)
async def add_note(body: NoteIn, user: CurrentUser, session: SessionDep):
    m = await _material(session, user, body.material_id)
    if body.page > m.total_pages:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Bad page")
    # The same bookmark or the same highlight twice is kept once (a note is added to it).
    same = [
        n
        for n in await session.scalars(
            select(ReadingNote).where(
                ReadingNote.user_id == user.id,
                ReadingNote.material_id == m.id,
                ReadingNote.page == body.page,
                ReadingNote.kind == body.kind,
            )
        )
        if body.kind == "bookmark" or n.span == body.span
    ]
    if same:
        if body.note.strip():
            same[0].note = body.note.strip()
            await session.commit()
            await session.refresh(same[0])
        return _note_out(same[0])
    n = ReadingNote(user_id=user.id, **body.model_dump())
    session.add(n)
    await session.commit()
    await session.refresh(n)
    return _note_out(n)


class NoteUpdate(BaseModel):
    note: str = Field(max_length=2000)


async def _note(session, user, note_id: int) -> ReadingNote:  # type: ignore[no-untyped-def]
    n = await session.get(ReadingNote, note_id)
    if n is None or n.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Note not found")
    return n


@router.patch("/notes/{note_id}")
async def edit_note(note_id: int, body: NoteUpdate, user: CurrentUser, session: SessionDep):
    n = await _note(session, user, note_id)
    n.note = body.note.strip()
    await session.commit()
    await session.refresh(n)
    return _note_out(n)


@router.delete("/notes/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_note(note_id: int, user: CurrentUser, session: SessionDep):
    await session.delete(await _note(session, user, note_id))
    await session.commit()


# --- after a book: journal and quiz ------------------------------------------------------------


async def _finished(session, user, material_id: int) -> bool:  # type: ignore[no-untyped-def]
    return bool(
        await session.scalar(
            select(func.count(ReadingProgress.id))
            .join(ReadingAssignment, ReadingAssignment.id == ReadingProgress.assignment_id)
            .where(
                ReadingProgress.user_id == user.id,
                ReadingAssignment.material_id == material_id,
                ReadingProgress.status == "completed",
            )
        )
    )


def _journal_out(j: ReadingJournal | None, m: ReadingMaterial) -> dict[str, Any]:
    return {
        "material_id": m.id,
        "title": display_title(m.title),
        "questions": list(extensive.JOURNAL_QUESTIONS),
        "answers": j.answers if j else {},
        "feedback": j.feedback if j else None,
        "updated_at": j.updated_at.isoformat() if j and j.updated_at else None,
    }


@router.get("/journal")
async def journal_list(user: CurrentUser, session: SessionDep):
    rows = await session.execute(
        select(ReadingJournal, ReadingMaterial)
        .join(ReadingMaterial, ReadingMaterial.id == ReadingJournal.material_id)
        .where(ReadingJournal.user_id == user.id)
        .order_by(ReadingJournal.updated_at.desc())
    )
    return [_journal_out(j, m) for j, m in rows.all()]


@router.get("/books/{material_id}/after")
async def after_book(material_id: int, user: CurrentUser, session: SessionDep):
    """What comes after finishing a book: the journal and the (optional) quiz."""
    m = await _material(session, user, material_id)
    j = await session.scalar(
        select(ReadingJournal).where(
            ReadingJournal.user_id == user.id, ReadingJournal.material_id == m.id
        )
    )
    result = await session.scalar(
        select(ReadingQuizResult).where(
            ReadingQuizResult.user_id == user.id, ReadingQuizResult.material_id == m.id
        )
    )
    return {
        "finished": await _finished(session, user, m.id),
        "journal": _journal_out(j, m),
        "quiz": extensive.quiz_public(m.quiz or []),
        "quiz_result": {"best": result.best, "last": result.last, "attempts": result.attempts}
        if result
        else None,
    }


class JournalIn(BaseModel):
    answers: dict[str, str] = Field(max_length=10)


@router.put("/books/{material_id}/journal")
async def save_journal(material_id: int, body: JournalIn, user: CurrentUser, session: SessionDep):
    m = await _material(session, user, material_id)
    answers = {
        q: body.answers.get(q, "").strip()[:3000]
        for q in extensive.JOURNAL_QUESTIONS
        if body.answers.get(q, "").strip()
    }
    if not answers:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Write at least one answer")
    j = await session.scalar(
        select(ReadingJournal).where(
            ReadingJournal.user_id == user.id, ReadingJournal.material_id == m.id
        )
    )
    if j is None:
        j = ReadingJournal(user_id=user.id, material_id=m.id)
        session.add(j)
    j.answers = answers
    j.feedback = None  # the old feedback was about other text
    await session.commit()
    await session.refresh(j)
    return _journal_out(j, m)


@router.post("/books/{material_id}/journal/feedback")
async def journal_feedback(
    material_id: int, user: CurrentUser, session: SessionDep, settings: SettingsDep
):
    m = await _material(session, user, material_id)
    j = await session.scalar(
        select(ReadingJournal).where(
            ReadingJournal.user_id == user.id, ReadingJournal.material_id == m.id
        )
    )
    if j is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Save your answers first")
    if j.feedback is None:
        feedback = await extensive.journal_feedback(
            settings, display_title(m.title), m.level, j.answers or {}
        )
        if feedback is None:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "ai_unavailable")
        j.feedback = feedback
        await session.commit()
    await session.refresh(j)
    return _journal_out(j, m)


class QuizCheckIn(BaseModel):
    id: str = Field(max_length=8)
    answer: Any = None


@router.post("/books/{material_id}/quiz/check")
async def quiz_check(material_id: int, body: QuizCheckIn, user: CurrentUser, session: SessionDep):
    m = await _material(session, user, material_id)
    q = next((q for q in m.quiz or [] if q["id"] == body.id), None)
    if q is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Question not found")
    return extensive.quiz_check(q, body.answer)


class QuizIn(BaseModel):
    answers: dict[str, Any] = Field(max_length=10)


@router.post("/books/{material_id}/quiz")
async def quiz_finish(material_id: int, body: QuizIn, user: CurrentUser, session: SessionDep):
    m = await _material(session, user, material_id)
    questions = m.quiz or []
    if not questions:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No quiz")
    results = [extensive.quiz_check(q, body.answers.get(q["id"])) for q in questions]
    score = round(100 * sum(r["correct"] for r in results) / len(results))
    row = await session.scalar(
        select(ReadingQuizResult).where(
            ReadingQuizResult.user_id == user.id, ReadingQuizResult.material_id == m.id
        )
    )
    if row is None:
        row = ReadingQuizResult(user_id=user.id, material_id=m.id, best=0, last=0, attempts=0)
        session.add(row)
    row.attempts += 1
    row.last = score
    row.best = max(row.best, score)
    await session.commit()
    return {"score": score, "best": row.best, "results": results}


# --- listening: the page read aloud ----------------------------------------------------------

VOICE = "en-US-JennyNeural"
MAX_PAGE_CHARS = 6000


@router.get("/audio/{assignment_id}/{page}.mp3")
async def page_audio(
    assignment_id: int, page: int, user: CurrentUser, session: SessionDep, settings: SettingsDep
):
    """A page of the book read aloud (made once from the PDF's own text, then cached)."""
    try:
        assignment = await reading.assignment_for(session, user, assignment_id)
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found") from exc
    if not assignment.start_page <= page <= assignment.end_page:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Page not in this task")
    path = reading.file_path(assignment.material)
    text = await asyncio.to_thread(extensive.page_text, str(path), page)
    if len(text) < 3:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "no_text")  # a scanned page
    text = text[:MAX_PAGE_CHARS]
    voice = await _voice(session, user)
    key = hashlib.sha1(f"{voice}|{text}".encode()).hexdigest()
    folder = Path(settings.tts_cache_dir)
    folder.mkdir(parents=True, exist_ok=True)  # noqa: ASYNC240
    target = folder / f"page-{key}.mp3"
    if not target.exists():
        try:
            import edge_tts

            tmp = target.with_suffix(".part")
            await edge_tts.Communicate(text, voice).save(str(tmp))
            tmp.replace(target)
        except Exception as exc:  # network or service error
            log.warning("Page audio failed: %s", exc)
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "audio_unavailable") from exc
    return FileResponse(target, media_type="audio/mpeg", headers={"Cache-Control": "private"})


# --- listening in short parts (starts at once, the next part is made while one plays) ----

_making: dict[str, asyncio.Task] = {}


async def _chunk_clip(settings, text: str, voice: str = VOICE) -> Path:  # type: ignore[no-untyped-def]
    from app.api.routes.tts import _synthesize, clip_path

    target = clip_path(settings, text, "+0%", voice)
    if target.exists():
        return target
    key = target.name
    task = _making.get(key)
    if task is None:  # one synthesis per clip, however many requests wait for it
        task = asyncio.create_task(_synthesize(text, target, "+0%", voice))
        _making[key] = task
        task.add_done_callback(lambda _t: _making.pop(key, None))
    await asyncio.shield(task)
    return target


def _warm_chunks(settings, chunks: list[str], voice: str = VOICE) -> None:  # type: ignore[no-untyped-def]
    for text in chunks:
        task = asyncio.create_task(_chunk_clip(settings, text, voice))
        task.add_done_callback(lambda t: t.exception())  # errors are retried on request


async def _voice(session, user) -> str:  # type: ignore[no-untyped-def]
    """Books are read aloud in the voice of the language the school teaches."""
    from app.services.languages import voice_for

    return voice_for(await extensive.target_of(session, user))


async def _page_parts(session, user, assignment_id: int, page: int) -> list[str]:  # type: ignore[no-untyped-def]
    try:
        assignment = await reading.assignment_for(session, user, assignment_id)
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found") from exc
    if not assignment.start_page <= page <= assignment.end_page:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Page not in this task")
    path = str(reading.file_path(assignment.material))
    return await asyncio.to_thread(extensive.page_chunks, path, page)


@router.get("/audio/{assignment_id}/{page}/parts")
async def audio_parts(
    assignment_id: int, page: int, user: CurrentUser, session: SessionDep, settings: SettingsDep
):
    """How many parts this page is read in; the first ones start being made right away."""
    parts = await _page_parts(session, user, assignment_id, page)
    _warm_chunks(settings, parts[:3], await _voice(session, user))
    return {"parts": len(parts), "texts": parts}


@router.get("/audio/{assignment_id}/{page}/{part}.mp3")
async def audio_part(
    assignment_id: int,
    page: int,
    part: int,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
):
    parts = await _page_parts(session, user, assignment_id, page)
    if not 0 <= part < len(parts):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "no_text")
    voice = await _voice(session, user)
    _warm_chunks(settings, parts[part + 1 : part + 3], voice)  # the next parts, while this plays
    try:
        target = await _chunk_clip(settings, parts[part], voice)
    except Exception as exc:  # network or service error
        log.warning("Page audio failed: %s", exc)
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "audio_unavailable") from exc
    return FileResponse(
        target, media_type="audio/mpeg", headers={"Cache-Control": "private, max-age=86400"}
    )

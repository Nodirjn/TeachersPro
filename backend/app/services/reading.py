"""Extensive reading: assignments, the PDF files and server-validated progress.

The reader in the Mini App sends a heartbeat about every 15 seconds while the student
is actively reading. Time is credited from the server's own clock, never from what
the app reports, and each heartbeat can add at most BEAT_CREDIT_MAX seconds. Pages
count as viewed after PAGE_VIEW_SECONDS of validated visibility, so pages can't be
"viewed" faster than real time passes. Only the server marks an assignment completed:
every assigned page viewed and the minimum active time reached.

This records page visibility and active reading time: indicators of reading
activity, not proof that a text was read or understood.
"""

from __future__ import annotations

import io
import logging
import re
import secrets
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from pypdf import PdfReader
from pypdf.errors import PdfReadError
from sqlalchemy import or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.time import as_utc, utcnow
from app.models import ReadingAssignment, ReadingMaterial, ReadingProgress, ReadingSession, User

log = logging.getLogger(__name__)

LEVELS = ("A1", "A2", "B1", "B2", "C1")
COVER_WIDTH = 360  # px; shown at about 64-120 px wide, sharp on phone screens
PAGE_VIEW_SECONDS = 5
BEAT_CREDIT_MAX = 20  # seconds one heartbeat can add at most
BEAT_GAP_MAX = 60  # a longer silence is an interruption: nothing is credited for it
VISIBLE_PAGES_MAX = 3  # pages that can be on screen at the same time


class ReadingError(ValueError):
    pass


# --- files ---------------------------------------------------------------------------


def file_path(material: ReadingMaterial, settings: Settings | None = None) -> Path:
    settings = settings or get_settings()
    return Path(settings.reading_dir) / f"{material.file_key}.pdf"


def cover_path(material: ReadingMaterial, settings: Settings | None = None) -> Path:
    settings = settings or get_settings()
    return Path(settings.reading_dir) / f"{material.file_key}.jpg"


def make_cover(material: ReadingMaterial, settings: Settings | None = None) -> Path | None:
    """The first page as a small JPEG (made once, then kept next to the PDF)."""
    target = cover_path(material, settings)
    if target.exists():
        return target
    source = file_path(material, settings)
    if not source.exists():
        return None
    try:
        import pypdfium2 as pdfium

        pdf = pdfium.PdfDocument(str(source))
        try:
            page = pdf[0]
            scale = COVER_WIDTH / max(1.0, page.get_width())
            image = page.render(scale=scale).to_pil().convert("RGB")
        finally:
            pdf.close()
        tmp = target.with_suffix(".tmp")
        image.save(tmp, "JPEG", quality=82, optimize=True)
        tmp.replace(target)
        return target
    except Exception:  # a broken PDF must never break the page
        log.exception("Could not make a cover for material %s", material.id)
        return None


_JUNK = re.compile(r"\b(compressed|final|copy|v\d+)\b", re.IGNORECASE)


def display_title(title: str) -> str:
    """'B1_Reader_2_the_island' → 'B1 Reader 2 the island' (file names used as titles)."""
    text = title.strip()
    if "_" in text or (" " not in text and "-" in text):
        text = re.sub(r"[_]+", " ", text)
        if " " not in title.strip().replace("_", " ") or ("-" in text and text.count("-") > 2):
            text = text.replace("-", " ")
        text = _JUNK.sub("", text)
        text = re.sub(r"\s+", " ", text).strip(" -·")
    return text or title


def store_pdf(data: bytes, settings: Settings | None = None) -> tuple[str, int]:
    """Check an uploaded PDF and save it privately. Returns (file key, page count)."""
    settings = settings or get_settings()
    if len(data) > settings.reading_max_mb * 1024 * 1024:
        raise ReadingError(f"The file is larger than {settings.reading_max_mb} MB")
    if not data.startswith(b"%PDF"):
        raise ReadingError("This is not a PDF file")
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted and not reader.decrypt(""):
            raise ReadingError("The PDF is password-protected")
        pages = len(reader.pages)
    except (PdfReadError, ValueError, KeyError, OSError) as exc:
        if isinstance(exc, ReadingError):
            raise
        raise ReadingError("The PDF can't be read") from exc
    if pages < 1:
        raise ReadingError("The PDF has no pages")
    key = secrets.token_hex(16)
    folder = Path(settings.reading_dir)
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{key}.pdf").write_bytes(data)
    return key, pages


# --- who gets what -----------------------------------------------------------------------


def _norm(group: str | None) -> str:
    return " ".join((group or "").split()).casefold()


def applies_to(assignment: ReadingAssignment, user: User) -> bool:
    if not assignment.active or not assignment.material.active:
        return False
    if assignment.teacher_id != user.teacher_id:
        return False
    if assignment.student_id is not None:
        return assignment.student_id == user.id
    return bool(assignment.group_name) and _norm(assignment.group_name) == _norm(user.group_name)


def total_pages(assignment: ReadingAssignment) -> int:
    return assignment.end_page - assignment.start_page + 1


def status_of(
    assignment: ReadingAssignment, progress: ReadingProgress | None, now: datetime | None = None
) -> str:
    """assigned | in_progress | completed | overdue (overdue = deadline passed, not done)."""
    if progress is not None and progress.status == "completed":
        return "completed"
    now = now or utcnow()
    if assignment.deadline is not None and as_utc(assignment.deadline) < now:
        return "overdue"
    if progress is None or (not progress.viewed_pages and not progress.active_seconds):
        return "assigned"
    return "in_progress"


async def student_assignments(
    session: AsyncSession, user: User
) -> list[tuple[ReadingAssignment, ReadingProgress | None]]:
    rows = await session.scalars(
        select(ReadingAssignment)
        .where(
            ReadingAssignment.teacher_id == user.teacher_id,
            ReadingAssignment.active.is_(True),
            or_(
                ReadingAssignment.student_id == user.id,
                ReadingAssignment.group_name.is_not(None),
            ),
        )
        .order_by(ReadingAssignment.id.desc())
    )
    mine = [a for a in rows.unique() if applies_to(a, user)]
    progress = {
        p.assignment_id: p
        for p in await session.scalars(
            select(ReadingProgress).where(
                ReadingProgress.user_id == user.id,
                ReadingProgress.assignment_id.in_([a.id for a in mine] or [0]),
            )
        )
    }
    return [(a, progress.get(a.id)) for a in mine]


async def assignment_for(
    session: AsyncSession, user: User, assignment_id: int
) -> ReadingAssignment:
    """An assignment this student may open; anything else looks like it doesn't exist."""
    assignment = await session.get(ReadingAssignment, assignment_id)
    if assignment is None or not applies_to(assignment, user):
        raise LookupError("Assignment not found")
    return assignment


async def progress_for(
    session: AsyncSession, assignment: ReadingAssignment, user: User
) -> ReadingProgress:
    # Read the ids now: after a rollback the ORM objects are expired, and reloading them
    # lazily is not possible in async code (two tabs opening the reader at once).
    assignment_id, user_id = assignment.id, user.id
    query = select(ReadingProgress).where(
        ReadingProgress.assignment_id == assignment_id, ReadingProgress.user_id == user_id
    )
    progress = await session.scalar(query)
    if progress is None:
        progress = ReadingProgress(
            assignment_id=assignment_id,
            user_id=user_id,
            page_seconds={},
            viewed_pages=[],
            active_seconds=0,
            status="assigned",
        )
        session.add(progress)
        try:
            await session.commit()
        except IntegrityError:  # created at the same moment by another request
            await session.rollback()
            # The rollback expired every loaded object: load the caller's ones again.
            await session.refresh(user)
            await session.refresh(assignment)
            await session.refresh(assignment, ["material"])
            progress = await session.scalar(query)
            assert progress is not None
    return progress


# --- the Library: every book of the school, read by choice ---------------------------------


async def library(session: AsyncSession, user: User) -> list[dict]:
    """All active books of the student's school, with the student's own reading of each."""
    materials = list(
        await session.scalars(
            select(ReadingMaterial)
            .where(ReadingMaterial.teacher_id == user.teacher_id, ReadingMaterial.active.is_(True))
            .order_by(ReadingMaterial.level, ReadingMaterial.title)
        )
    )
    mine = {
        a.material_id: a
        for a in (
            await session.scalars(
                select(ReadingAssignment).where(
                    ReadingAssignment.student_id == user.id,
                    ReadingAssignment.self_chosen.is_(True),
                )
            )
        ).unique()
    }
    progress = {
        p.assignment_id: p
        for p in await session.scalars(
            select(ReadingProgress).where(
                ReadingProgress.user_id == user.id,
                ReadingProgress.assignment_id.in_([a.id for a in mine.values()] or [0]),
            )
        )
    }
    out = []
    for m in materials:
        a = mine.get(m.id)
        out.append(
            {
                "material_id": m.id,
                "title": display_title(m.title),
                "author": m.author,
                "level": m.level,
                "total_pages": m.total_pages,
                "assignment_id": a.id if a else None,
                "progress": progress_out(a, progress.get(a.id)) if a else None,
            }
        )
    return out


async def open_from_library(
    session: AsyncSession, user: User, material_id: int
) -> ReadingAssignment:
    """The student's own reading of a book (the whole book, no minimum time)."""
    material = await session.get(ReadingMaterial, material_id)
    if material is None or not material.active or material.teacher_id != user.teacher_id:
        raise LookupError("Book not found")
    query = select(ReadingAssignment).where(
        ReadingAssignment.student_id == user.id,
        ReadingAssignment.material_id == material.id,
        ReadingAssignment.self_chosen.is_(True),
    )
    existing = (await session.scalars(query)).unique().first()
    if existing is not None:
        if not existing.active:
            existing.active = True
            await session.commit()
        return existing
    assignment = ReadingAssignment(
        teacher_id=material.teacher_id,
        material_id=material.id,
        student_id=user.id,
        start_page=1,
        end_page=material.total_pages,
        min_seconds=0,
        note="",
        active=True,
        self_chosen=True,
    )
    session.add(assignment)
    await session.commit()
    await session.refresh(assignment)
    return assignment


# --- sessions and heartbeats ----------------------------------------------------------------


async def start_session(
    session: AsyncSession, user: User, assignment: ReadingAssignment
) -> tuple[ReadingSession, ReadingProgress]:
    """Open the reader. Any other open sitting of this student is closed: time can be
    earned in one place at a time."""
    user_id = user.id
    progress = await progress_for(session, assignment, user)
    await session.execute(
        update(ReadingSession)
        .where(ReadingSession.user_id == user_id, ReadingSession.status == "active")
        .values(status="closed")
    )
    now = utcnow()
    sitting = ReadingSession(
        key=secrets.token_urlsafe(24),
        progress_id=progress.id,
        user_id=user_id,
        started_at=now,
        last_beat_at=now,
        last_seq=0,
        beats=0,
        active_seconds=0,
        status="active",
    )
    session.add(sitting)
    if progress.started_at is None:
        progress.started_at = now
    await session.commit()
    return sitting, progress


@dataclass
class Beat:
    seq: int
    page: int | None
    pages: dict[int, float]  # page -> seconds it was visible since the last beat
    active: bool  # the reader was active the whole time since the last beat


def apply_beat(
    assignment: ReadingAssignment,
    progress: ReadingProgress,
    sitting: ReadingSession,
    beat: Beat,
    now: datetime,
) -> bool:
    """Credit one heartbeat. Returns False for a repeated (already counted) beat."""
    if sitting.status != "active":
        raise ReadingError("session_closed")
    if beat.seq <= sitting.last_seq:
        return False  # a retry of a beat already counted
    gap = (now - as_utc(sitting.last_beat_at)).total_seconds()
    credit = (
        0 if not beat.active or gap < 0 or gap > BEAT_GAP_MAX else int(min(gap, BEAT_CREDIT_MAX))
    )
    sitting.last_beat_at = now
    sitting.last_seq = beat.seq
    sitting.beats += 1

    if credit:
        sitting.active_seconds += credit
        progress.active_seconds += credit
        # Visible pages inside the assignment; no more than fit on a screen, and never
        # more seconds than the server saw pass.
        pages = sorted(
            (
                (p, min(float(s), credit))
                for p, s in beat.pages.items()
                if assignment.start_page <= p <= assignment.end_page and s > 0
            ),
            key=lambda x: -x[1],
        )[:VISIBLE_PAGES_MAX]
        seconds = dict(progress.page_seconds or {})
        viewed = set(progress.viewed_pages or [])
        for page, value in pages:
            total = seconds.get(str(page), 0) + value
            seconds[str(page)] = round(total, 1)
            if total >= PAGE_VIEW_SECONDS:
                viewed.add(page)
        progress.page_seconds = seconds
        progress.viewed_pages = sorted(viewed)
        progress.last_activity_at = now
        if progress.status == "assigned":
            progress.status = "in_progress"

    if beat.page is not None and assignment.start_page <= beat.page <= assignment.end_page:
        progress.current_page = beat.page

    if (
        progress.status != "completed"
        and len(progress.viewed_pages or []) >= total_pages(assignment)
        and progress.active_seconds >= assignment.min_seconds
    ):
        progress.status = "completed"
        progress.completed_at = now
    return True


async def heartbeat(
    session: AsyncSession, user: User, key: str, beat: Beat
) -> tuple[ReadingAssignment, ReadingProgress, bool]:
    sitting = await session.scalar(
        select(ReadingSession).where(ReadingSession.key == key).with_for_update()
    )
    if sitting is None or sitting.user_id != user.id:
        raise LookupError("Session not found")
    progress = await session.get(ReadingProgress, sitting.progress_id, with_for_update=True)
    assert progress is not None
    assignment = await session.get(ReadingAssignment, progress.assignment_id)
    if assignment is None or not applies_to(assignment, user):
        raise LookupError("Assignment not found")
    seconds_before = sitting.active_seconds
    viewed_before = len(progress.viewed_pages or [])
    counted = apply_beat(assignment, progress, sitting, beat, utcnow())
    credit = sitting.active_seconds - seconds_before
    if credit > 0:
        from app.services.extensive import record_day

        await record_day(
            session,
            user.id,
            credit,
            len(progress.viewed_pages or []) - viewed_before,
            new_sitting=seconds_before == 0,
        )
    await session.commit()
    return assignment, progress, counted


def progress_out(assignment: ReadingAssignment, progress: ReadingProgress | None) -> dict:
    viewed = list(progress.viewed_pages or []) if progress else []
    return {
        "status": status_of(assignment, progress),
        "viewed_pages": viewed,
        "pages_viewed": len(viewed),
        "pages_total": total_pages(assignment),
        "active_seconds": progress.active_seconds if progress else 0,
        "min_seconds": assignment.min_seconds,
        "current_page": (progress.current_page if progress else None) or assignment.start_page,
        "completed_at": progress.completed_at.isoformat()
        if progress and progress.completed_at
        else None,
    }


def assignment_out(assignment: ReadingAssignment, progress: ReadingProgress | None) -> dict:
    m = assignment.material
    return {
        "id": assignment.id,
        "title": display_title(m.title),
        "author": m.author,
        "level": m.level,
        "material_id": m.id,
        "start_page": assignment.start_page,
        "end_page": assignment.end_page,
        "material_pages": m.total_pages,
        "deadline": assignment.deadline.isoformat() if assignment.deadline else None,
        "note": assignment.note,
        "self_chosen": assignment.self_chosen,
        "progress": progress_out(assignment, progress),
    }

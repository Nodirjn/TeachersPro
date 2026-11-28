"""Extensive reading for students: assigned PDFs, the file and the heartbeats."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, HTTPException, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from app.api.deps import CurrentUser, SessionDep
from app.services import reading

router = APIRouter(prefix="/reading", tags=["reading"])


@router.get("")
async def my_reading(user: CurrentUser, session: SessionDep):
    """Tasks the teacher gave (books chosen in the Library are listed there)."""
    rows = await reading.student_assignments(session, user)
    return [reading.assignment_out(a, p) for a, p in rows if not a.self_chosen]


@router.get("/library")
async def library(user: CurrentUser, session: SessionDep):
    return await reading.library(session, user)


@router.get("/covers/{material_id}")
async def cover(material_id: int, user: CurrentUser, session: SessionDep):
    """The book's first page as a small picture (books of the student's own school)."""
    from app.models import ReadingMaterial

    material = await session.get(ReadingMaterial, material_id)
    if material is None or material.teacher_id != user.teacher_id or not material.active:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Book not found")
    path = await asyncio.to_thread(reading.make_cover, material)
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No cover")
    return FileResponse(
        path, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=604800"}
    )


@router.post("/library/{material_id}/open")
async def open_book(material_id: int, user: CurrentUser, session: SessionDep):
    try:
        assignment = await reading.open_from_library(session, user, material_id)
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Book not found") from exc
    return {"assignment_id": assignment.id}


async def _assignment(session, user, assignment_id: int):  # type: ignore[no-untyped-def]
    try:
        return await reading.assignment_for(session, user, assignment_id)
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Assignment not found") from exc


@router.get("/assignments/{assignment_id}")
async def get_assignment(assignment_id: int, user: CurrentUser, session: SessionDep):
    assignment = await _assignment(session, user, assignment_id)
    progress = await reading.progress_for(session, assignment, user)
    return reading.assignment_out(assignment, progress)


@router.get("/assignments/{assignment_id}/file")
async def get_file(assignment_id: int, user: CurrentUser, session: SessionDep):
    """The PDF, only for a student it is assigned to (never a public link)."""
    assignment = await _assignment(session, user, assignment_id)
    path = reading.file_path(assignment.material)
    if not path.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File is missing")
    return FileResponse(
        path,
        media_type="application/pdf",
        headers={"Cache-Control": "private, no-store", "Content-Disposition": "inline"},
    )


@router.post("/assignments/{assignment_id}/sessions", status_code=status.HTTP_201_CREATED)
async def start_reading(assignment_id: int, user: CurrentUser, session: SessionDep):
    assignment = await _assignment(session, user, assignment_id)
    sitting, progress = await reading.start_session(session, user, assignment)
    return {"session": sitting.key, **reading.assignment_out(assignment, progress)}


class BeatIn(BaseModel):
    seq: int = Field(ge=1)
    page: int | None = None
    pages: dict[int, float] = Field(default_factory=dict, max_length=20)
    active: bool = True


@router.post("/sessions/{key}/beat")
async def beat(key: str, body: BeatIn, user: CurrentUser, session: SessionDep):
    try:
        assignment, progress, counted = await reading.heartbeat(
            session,
            user,
            key,
            reading.Beat(seq=body.seq, page=body.page, pages=body.pages, active=body.active),
        )
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc)) from exc
    except reading.ReadingError as exc:  # opened somewhere else: start a new sitting
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc
    return {"counted": counted, **reading.progress_out(assignment, progress)}

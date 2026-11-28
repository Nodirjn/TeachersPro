"""Admin panel: reading materials (PDFs), assignments and students' reading progress."""

from __future__ import annotations

import asyncio
import csv
import io
from datetime import datetime, time

from fastapi import APIRouter, File, Form, HTTPException, UploadFile, status
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import SessionDep, SettingsDep
from app.api.routes.admin import AdminDep
from app.core.time import as_utc
from app.models import (
    AccessStatus,
    ReadingAssignment,
    ReadingMaterial,
    ReadingProgress,
    Teacher,
    User,
    UserRole,
)
from app.services import audit, reading

router = APIRouter(prefix="/admin/schools/{school_id}/reading", tags=["admin panel"])


def _material_out(m: ReadingMaterial) -> dict:
    return {
        "id": m.id,
        "title": m.title,
        "author": m.author,
        "level": m.level,
        "total_pages": m.total_pages,
        "file_size": m.file_size,
        "active": m.active,
        "created_at": m.created_at.isoformat() if m.created_at else None,
        "quiz": m.quiz or [],
    }


async def _material(session: AsyncSession, school: Teacher, material_id: int) -> ReadingMaterial:
    m = await session.get(ReadingMaterial, material_id)
    if m is None or m.teacher_id != school.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Material not found")
    return m


@router.get("/materials")
async def materials(school_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    rows = list(
        await session.scalars(
            select(ReadingMaterial)
            .where(ReadingMaterial.teacher_id == school.id)
            .order_by(ReadingMaterial.active.desc(), ReadingMaterial.id.desc())
        )
    )
    # Library readers: students who opened the book themselves, and who finished it.
    readers: dict[int, list[int]] = {}
    own = (
        await session.execute(
            select(ReadingAssignment.material_id, ReadingProgress.status)
            .join(ReadingProgress, ReadingProgress.assignment_id == ReadingAssignment.id)
            .where(
                ReadingAssignment.teacher_id == school.id,
                ReadingAssignment.self_chosen.is_(True),
                ReadingProgress.status != "assigned",
            )
        )
    ).all()
    for material_id, state in own:
        counts = readers.setdefault(material_id, [0, 0])
        counts[0] += 1
        counts[1] += state == "completed"
    return [
        {
            **_material_out(m),
            "readers": readers.get(m.id, [0, 0])[0],
            "finished": readers.get(m.id, [0, 0])[1],
        }
        for m in rows
    ]


@router.post("/materials", status_code=status.HTTP_201_CREATED)
async def upload_material(
    school_id: int,
    admin: AdminDep,
    session: SessionDep,
    settings: SettingsDep,
    file: UploadFile = File(...),
    title: str = Form(..., min_length=1, max_length=200),
    author: str = Form("", max_length=200),
    level: str = Form(...),
):
    school = admin.school(school_id)
    if level not in reading.LEVELS:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Level must be A1-C1")
    data = await file.read(settings.reading_max_mb * 1024 * 1024 + 1)
    try:
        key, pages = reading.store_pdf(data, settings)
    except reading.ReadingError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    m = ReadingMaterial(
        teacher_id=school.id,
        title=title.strip(),
        author=author.strip(),
        level=level,
        file_key=key,
        file_size=len(data),
        total_pages=pages,
        active=True,
        created_by=admin.telegram_id,
    )
    session.add(m)
    await session.commit()
    await session.refresh(m)
    await asyncio.to_thread(reading.make_cover, m, settings)  # first page as the cover
    await audit.record(session, admin.telegram_id, school.id, "reading.material", f"+ {m.title}")
    return _material_out(m)


class MaterialUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    author: str | None = Field(default=None, max_length=200)
    level: str | None = None
    active: bool | None = None


@router.patch("/materials/{material_id}")
async def update_material(
    school_id: int, material_id: int, body: MaterialUpdate, admin: AdminDep, session: SessionDep
):
    m = await _material(session, admin.school(school_id), material_id)
    if body.level is not None and body.level not in reading.LEVELS:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Level must be A1-C1")
    for field in ("title", "author", "level", "active"):
        value = getattr(body, field)
        if value is not None:
            setattr(m, field, value.strip() if isinstance(value, str) else value)
    await session.commit()
    return _material_out(m)


@router.get("/materials/{material_id}/cover")
async def material_cover(school_id: int, material_id: int, admin: AdminDep, session: SessionDep):
    m = await _material(session, admin.school(school_id), material_id)
    path = await asyncio.to_thread(reading.make_cover, m)
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No cover")
    return FileResponse(
        path, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=604800"}
    )


class QuizIn(BaseModel):
    questions: list[dict] = Field(max_length=10)


@router.put("/materials/{material_id}/quiz")
async def set_quiz(
    school_id: int, material_id: int, body: QuizIn, admin: AdminDep, session: SessionDep
):
    """The book's optional comprehension quiz (3-5 questions suggested)."""
    from app.services.extensive import validate_quiz

    school = admin.school(school_id)
    m = await _material(session, school, material_id)
    try:
        m.quiz = validate_quiz(body.questions)
    except (ValueError, TypeError) as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    await session.commit()
    await audit.record(
        session, admin.telegram_id, school.id, "reading.material", f"Test: {m.title}"
    )
    return _material_out(m)


@router.get("/materials/{material_id}/file")
async def material_file(school_id: int, material_id: int, admin: AdminDep, session: SessionDep):
    m = await _material(session, admin.school(school_id), material_id)
    path = reading.file_path(m)
    if not path.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File is missing")
    return FileResponse(path, media_type="application/pdf", headers={"Cache-Control": "no-store"})


# --- assignments -------------------------------------------------------------------------------


async def _students(session: AsyncSession, school: Teacher) -> list[User]:
    return list(
        await session.scalars(
            select(User)
            .where(
                User.teacher_id == school.id,
                User.role != UserRole.ADMIN,
                User.access == AccessStatus.APPROVED,
            )
            .order_by(User.group_name, User.real_name, User.first_name)
        )
    )


def _targets(a: ReadingAssignment, students: list[User]) -> list[User]:
    return [s for s in students if reading.applies_to(a, s) or (a.student_id == s.id)]


async def _progress_map(
    session: AsyncSession, assignment_ids: list[int]
) -> dict[tuple[int, int], ReadingProgress]:
    rows = await session.scalars(
        select(ReadingProgress).where(ReadingProgress.assignment_id.in_(assignment_ids or [0]))
    )
    return {(p.assignment_id, p.user_id): p for p in rows}


def _assignment_out(a: ReadingAssignment, students: list[User], progress: dict) -> dict:
    targets = _targets(a, students)
    counts = {"assigned": 0, "in_progress": 0, "completed": 0, "overdue": 0}
    for s in targets:
        counts[reading.status_of(a, progress.get((a.id, s.id)))] += 1
    student = next((s for s in students if s.id == a.student_id), None)
    return {
        "id": a.id,
        "material": _material_out(a.material),
        "group": a.group_name,
        "student": {"id": student.id, "name": student.display_name} if student else None,
        "start_page": a.start_page,
        "end_page": a.end_page,
        "min_minutes": round(a.min_seconds / 60),
        "deadline": a.deadline.isoformat() if a.deadline else None,
        "note": a.note,
        "active": a.active,
        "created_at": a.created_at.isoformat() if a.created_at else None,
        "students": len(targets),
        "counts": counts,
    }


@router.get("/assignments")
async def assignments(school_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    rows = list(
        (
            await session.scalars(
                select(ReadingAssignment)
                .where(
                    ReadingAssignment.teacher_id == school.id,
                    ReadingAssignment.active.is_(True),
                    ReadingAssignment.self_chosen.is_(False),
                )
                .order_by(ReadingAssignment.id.desc())
            )
        ).unique()
    )
    students = await _students(session, school)
    progress = await _progress_map(session, [a.id for a in rows])
    groups = sorted({s.group_name for s in students if s.group_name})
    return {
        "assignments": [_assignment_out(a, students, progress) for a in rows],
        "groups": groups,
        "students": [{"id": s.id, "name": s.display_name, "group": s.group_name} for s in students],
    }


class AssignmentIn(BaseModel):
    material_id: int
    group: str | None = Field(default=None, max_length=32)
    student_id: int | None = None
    start_page: int = Field(ge=1)
    end_page: int = Field(ge=1)
    min_minutes: int = Field(ge=1, le=600)
    deadline: str | None = None  # YYYY-MM-DD (end of that day, Tashkent time)
    note: str = Field(default="", max_length=500)


def _deadline(value: str | None, tz: str) -> datetime | None:
    if not value:
        return None
    from zoneinfo import ZoneInfo

    try:
        day = datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Bad deadline") from exc
    return datetime.combine(day, time(23, 59, 59), ZoneInfo(tz))


@router.post("/assignments", status_code=status.HTTP_201_CREATED)
async def create_assignment(
    school_id: int, body: AssignmentIn, admin: AdminDep, session: SessionDep, settings: SettingsDep
):
    school = admin.school(school_id)
    m = await _material(session, school, body.material_id)
    if not m.active:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Material is archived")
    if not (1 <= body.start_page <= body.end_page <= m.total_pages):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, f"Pages must be within 1-{m.total_pages}"
        )
    if bool(body.group) == bool(body.student_id):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Choose a class or one student")
    if body.student_id:
        student = await session.get(User, body.student_id)
        if student is None or student.teacher_id != school.id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Student not found")
    a = ReadingAssignment(
        teacher_id=school.id,
        material_id=m.id,
        group_name=body.group.strip() if body.group else None,
        student_id=body.student_id,
        start_page=body.start_page,
        end_page=body.end_page,
        min_seconds=body.min_minutes * 60,
        deadline=_deadline(body.deadline, settings.timezone),
        note=body.note.strip(),
        active=True,
        assigned_by=admin.telegram_id,
    )
    session.add(a)
    await session.commit()
    await session.refresh(a)
    await audit.record(
        session,
        admin.telegram_id,
        school.id,
        "reading.assign",
        f"{m.title} · {a.start_page}–{a.end_page}-bet · {a.group_name or 'bitta o‘quvchi'}",
    )
    students = await _students(session, school)
    return _assignment_out(a, students, {})


@router.delete("/assignments/{assignment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_assignment(
    school_id: int, assignment_id: int, admin: AdminDep, session: SessionDep
):
    school = admin.school(school_id)
    a = await session.get(ReadingAssignment, assignment_id)
    if a is None or a.teacher_id != school.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Assignment not found")
    a.active = False  # progress is kept
    await session.commit()


def _row(a: ReadingAssignment, s: User, p: ReadingProgress | None) -> dict:
    out = reading.progress_out(a, p)
    return {
        "student": {"id": s.id, "name": s.display_name, "group": s.group_name},
        **out,
        "started_at": p.started_at.isoformat() if p and p.started_at else None,
        "last_activity_at": p.last_activity_at.isoformat() if p and p.last_activity_at else None,
    }


@router.get("/assignments/{assignment_id}")
async def assignment_detail(
    school_id: int, assignment_id: int, admin: AdminDep, session: SessionDep
):
    school = admin.school(school_id)
    a = await session.get(ReadingAssignment, assignment_id)
    if a is None or a.teacher_id != school.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Assignment not found")
    students = await _students(session, school)
    progress = await _progress_map(session, [a.id])
    order = {"completed": 0, "in_progress": 1, "overdue": 2, "assigned": 3}
    rows = [_row(a, s, progress.get((a.id, s.id))) for s in _targets(a, students)]
    rows.sort(key=lambda r: (order[r["status"]], r["student"]["name"].lower()))
    return {**_assignment_out(a, students, progress), "rows": rows}


@router.get("/export.csv")
async def export_csv(school_id: int, admin: AdminDep, session: SessionDep, settings: SettingsDep):
    from zoneinfo import ZoneInfo

    school = admin.school(school_id)
    tz = ZoneInfo(settings.timezone)
    rows = list(
        (
            await session.scalars(
                select(ReadingAssignment)
                .where(ReadingAssignment.teacher_id == school.id)
                .order_by(ReadingAssignment.id)
            )
        ).unique()
    )
    students = await _students(session, school)
    progress = await _progress_map(session, [a.id for a in rows])

    def local(value: datetime | None) -> str:
        return as_utc(value).astimezone(tz).strftime("%Y-%m-%d %H:%M") if value else ""

    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(
        [
            "Assignment ID",
            "Material",
            "Author",
            "Level",
            "Pages",
            "Class",
            "Student",
            "Student class",
            "Status",
            "Pages viewed",
            "Pages assigned",
            "Active minutes",
            "Minimum minutes",
            "Deadline",
            "Started",
            "Completed",
            "Last activity",
        ]
    )
    for a in rows:
        for s in _targets(a, students):
            p = progress.get((a.id, s.id))
            info = reading.progress_out(a, p)
            writer.writerow(
                [
                    a.id,
                    a.material.title,
                    a.material.author,
                    a.material.level,
                    f"{a.start_page}-{a.end_page}",
                    "Library (own choice)" if a.self_chosen else (a.group_name or ""),
                    s.display_name,
                    s.group_name,
                    info["status"] + ("" if a.active else " (removed)"),
                    info["pages_viewed"],
                    info["pages_total"],
                    round(info["active_seconds"] / 60, 1),
                    round(a.min_seconds / 60),
                    local(a.deadline),
                    local(p.started_at if p else None),
                    local(p.completed_at if p else None),
                    local(p.last_activity_at if p else None),
                ]
            )
    # A BOM so Excel opens Uzbek names correctly.
    return Response(
        "﻿" + out.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="reading-progress.csv"'},
    )

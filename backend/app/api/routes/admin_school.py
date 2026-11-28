"""Admin panel: classes, announcements, speaking answers and the review inbox."""

from __future__ import annotations

import asyncio
import io
from datetime import timedelta

from fastapi import APIRouter, HTTPException, Request, status
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import SessionDep, SettingsDep
from app.api.routes.admin import AdminDep
from app.bot.notify import notify_student
from app.bot.registry import bot_for
from app.core.time import utcnow
from app.db.session import SessionFactory
from app.models import (
    Announcement,
    GymAttempt,
    SchoolClass,
    SpeakingSubmission,
    SubmissionStatus,
    Teacher,
    User,
    UserRole,
)
from app.services import admin_stats, announcements, audit, classes, teachers

router = APIRouter(prefix="/admin/schools/{school_id}", tags=["admin panel"])


# --- classes --------------------------------------------------------------------------------


def _class_out(cls: SchoolClass, school: Teacher, counts: dict) -> dict:
    c = counts.get(cls.name, {})
    return {
        "id": cls.id,
        "name": cls.name,
        "auto_approve": cls.auto_approve,
        "invite_code": cls.invite_code,
        "invite_link": classes.invite_link(school, cls),
        "students": c.get("approved", 0),
        "pending": c.get("pending", 0),
    }


@router.get("/classes")
async def list_classes(school_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    counts = await classes.counts(session, school.id)
    rows = await classes.school_classes(session, school.id)
    known = {c.name for c in rows}
    return {
        "classes": [_class_out(c, school, counts) for c in rows],
        # Names students typed that are not a class yet (and students without a class).
        "other_groups": [
            {"name": name, "students": c["approved"], "pending": c["pending"]}
            for name, c in sorted(counts.items())
            if name not in known
        ],
    }


class ClassIn(BaseModel):
    name: str = Field(min_length=1, max_length=32)


class ClassUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=32)
    auto_approve: bool | None = None
    new_link: bool = False


async def _class(session: AsyncSession, school: Teacher, class_id: int) -> SchoolClass:
    cls = await session.get(SchoolClass, class_id)
    if cls is None or cls.teacher_id != school.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Class not found")
    return cls


@router.post("/classes", status_code=status.HTTP_201_CREATED)
async def create_class(school_id: int, body: ClassIn, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    try:
        cls = await classes.create(session, school.id, body.name)
    except classes.ClassError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc
    await audit.record(session, admin.telegram_id, school.id, "class.create", cls.name)
    return _class_out(cls, school, {})


@router.patch("/classes/{class_id}")
async def update_class(
    school_id: int, class_id: int, body: ClassUpdate, admin: AdminDep, session: SessionDep
):
    import secrets

    school = admin.school(school_id)
    cls = await _class(session, school, class_id)
    try:
        if body.name is not None and body.name.strip() != cls.name:
            await classes.rename(session, cls, body.name)
    except classes.ClassError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc
    if body.auto_approve is not None:
        cls.auto_approve = body.auto_approve
    if body.new_link:  # the old link stops working
        cls.invite_code = secrets.token_hex(5)
    await session.commit()
    await audit.record(session, admin.telegram_id, school.id, "class.update", cls.name)
    return _class_out(cls, school, await classes.counts(session, school.id))


@router.delete("/classes/{class_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_class(school_id: int, class_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    cls = await _class(session, school, class_id)
    c = (await classes.counts(session, school.id)).get(cls.name, {})
    if sum(c.values()):
        raise HTTPException(status.HTTP_409_CONFLICT, "Avval o'quvchilarni boshqa sinfga o'tkazing")
    name = cls.name
    await session.delete(cls)
    await session.commit()
    await audit.record(session, admin.telegram_id, school.id, "class.delete", name)


class MoveIn(BaseModel):
    user_ids: list[int] = Field(min_length=1, max_length=500)
    class_id: int | None = None  # None = no class
    group_name: str | None = None  # or an existing typed name (to turn into a class)


@router.post("/classes/move")
async def move_students(school_id: int, body: MoveIn, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    cls = await _class(session, school, body.class_id) if body.class_id else None
    moved = await classes.move(session, school.id, body.user_ids, cls)
    await audit.record(
        session,
        admin.telegram_id,
        school.id,
        "class.move",
        f"{moved} ta o‘quvchi → {cls.name if cls else 'sinfsiz'}",
    )
    return {"moved": moved}


@router.post("/classes/adopt", status_code=status.HTTP_201_CREATED)
async def adopt_group(school_id: int, body: ClassIn, admin: AdminDep, session: SessionDep):
    """Turn a name students typed into a real class (its students stay in it)."""
    school = admin.school(school_id)
    try:
        cls = await classes.create(session, school.id, body.name)
    except classes.ClassError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc
    return _class_out(cls, school, await classes.counts(session, school.id))


# --- announcements ---------------------------------------------------------------------------


class AnnouncementIn(BaseModel):
    text: str = Field(min_length=1, max_length=announcements.TEXT_MAX)
    target: str = "all"  # all | class | students
    group_name: str | None = None
    student_ids: list[int] = Field(default_factory=list, max_length=500)


def _announcement_out(a: Announcement) -> dict:
    return {
        "id": a.id,
        "text": a.text,
        "target": a.target,
        "group_name": a.group_name,
        "recipients": a.recipients,
        "delivered": a.delivered,
        "failed": a.failed,
        "status": a.status,
        "created_at": a.created_at.isoformat() if a.created_at else None,
    }


@router.get("/announcements")
async def list_announcements(school_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    rows = await session.scalars(
        select(Announcement)
        .where(Announcement.teacher_id == school.id)
        .order_by(Announcement.id.desc())
        .limit(50)
    )
    return [_announcement_out(a) for a in rows]


@router.post("/announcements", status_code=status.HTTP_201_CREATED)
async def send_announcement(
    school_id: int, body: AnnouncementIn, request: Request, admin: AdminDep, session: SessionDep
):
    school = admin.school(school_id)
    try:
        people = await announcements.recipients(
            session, school.id, body.target, body.group_name, body.student_ids
        )
    except announcements.AnnouncementError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    if not people:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Qabul qiluvchi o'quvchi yo'q")
    bot = bot_for(school.id)
    item = Announcement(
        teacher_id=school.id,
        text=body.text.strip(),
        target=body.target,
        group_name=body.group_name if body.target == "class" else None,
        student_ids=body.student_ids if body.target == "students" else [],
        recipients=len(people),
        delivered=0,
        failed=0,
        status="sending" if bot else "done",
        sent_by=admin.telegram_id,
    )
    session.add(item)
    await session.commit()
    await session.refresh(item)
    await audit.record(
        session,
        admin.telegram_id,
        school.id,
        "announcement.send",
        f"{len(people)} kishiga: {item.text[:80]}",
    )
    if bot is not None:
        task = asyncio.create_task(
            announcements.deliver(
                SessionFactory,
                bot,
                item.id,
                [p.telegram_id for p in people],
                announcements.message_text(item.text, school.name),
            )
        )
        background: set = request.app.state.background_tasks
        background.add(task)
        task.add_done_callback(background.discard)
    return _announcement_out(item)


# --- daily speaking: listen and review ----------------------------------------------------------


async def _submission(
    session: AsyncSession, school: Teacher, submission_id: int
) -> tuple[SpeakingSubmission, User]:
    sub = await session.get(SpeakingSubmission, submission_id)
    user = await session.get(User, sub.user_id) if sub else None
    if sub is None or user is None or user.teacher_id != school.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Answer not found")
    return sub, user


@router.get("/speaking/{submission_id}/audio")
async def speaking_audio(school_id: int, submission_id: int, admin: AdminDep, session: SessionDep):
    """The student's voice answer, fetched from Telegram by the school's bot."""
    school = admin.school(school_id)
    sub, _ = await _submission(session, school, submission_id)
    bot = bot_for(school.id)
    if bot is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Bot is not running")
    buffer = io.BytesIO()
    try:
        await bot.download(sub.telegram_file_id, destination=buffer)
    except Exception as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Audio is no longer available") from exc
    return Response(
        buffer.getvalue(),
        media_type="audio/ogg",
        headers={"Cache-Control": "private, max-age=86400"},
    )


class SpeakingReviewIn(BaseModel):
    score: float | None = Field(default=None, ge=0, le=10)
    comment: str = Field(default="", max_length=2000)
    notify: bool = True


def speaking_out(sub: SpeakingSubmission, user: User | None = None) -> dict:
    fb = sub.feedback or {}
    out = {
        "id": sub.id,
        "day": sub.day.isoformat(),
        "level": sub.level,
        "topic": sub.prompt_title,
        "prompt": sub.prompt_text,
        "status": str(sub.status),
        "score": sub.score,
        "duration": sub.duration_seconds,
        "transcript": sub.transcript,
        "feedback": fb,
        "teacher_score": sub.teacher_score,
        "teacher_comment": sub.teacher_comment,
        "reviewed": sub.reviewed_at is not None,
        "created_at": sub.created_at.isoformat() if sub.created_at else None,
    }
    if user is not None:
        out["student"] = {"id": user.id, "name": user.display_name, "group": user.group_name}
    return out


@router.post("/speaking/{submission_id}/review")
async def review_speaking(
    school_id: int,
    submission_id: int,
    body: SpeakingReviewIn,
    admin: AdminDep,
    session: SessionDep,
):
    import html

    school = admin.school(school_id)
    sub, user = await _submission(session, school, submission_id)
    sub.teacher_score = body.score
    sub.teacher_comment = body.comment.strip()
    sub.reviewed_at = utcnow()
    sub.reviewed_by = admin.telegram_id
    await session.commit()
    await audit.record(
        session,
        admin.telegram_id,
        school.id,
        "speaking.review",
        f"{admin_stats.person(user)['name']} · {sub.day:%d.%m}"
        + (f" · {sub.teacher_score:g}/10" if sub.teacher_score is not None else ""),
    )
    if body.notify and (sub.teacher_comment or sub.teacher_score is not None):
        lines = [
            "🎤 <b>Ustozingiz javobingizni tinglab chiqdi</b>",
            f"📌 {html.escape(sub.prompt_title)} · {sub.day:%d.%m}",
        ]
        if sub.teacher_score is not None:
            lines.append(f"⭐ Baho: <b>{sub.teacher_score:g}/10</b>")
        if sub.teacher_comment:
            lines += ["", html.escape(sub.teacher_comment)]
        await notify_student(bot_for(school.id), user, "\n".join(lines))
    return speaking_out(sub, user)


# --- the review inbox --------------------------------------------------------------------------


@router.get("/inbox")
async def inbox(school_id: int, admin: AdminDep, session: SessionDep, settings: SettingsDep):
    """Everything waiting for the teacher in one place."""
    from app.api.routes.gym import _attempt_out

    school = admin.school(school_id)
    overview = await admin_stats.school_overview(session, school.id)
    gym_rows = (
        await session.execute(
            select(GymAttempt, User)
            .join(User, User.id == GymAttempt.user_id)
            .where(
                User.teacher_id == school.id,
                GymAttempt.needs_review.is_(True),
                GymAttempt.reviewed_at.is_(None),
            )
            .order_by(GymAttempt.id.desc())
            .limit(50)
        )
    ).all()
    since = utcnow() - timedelta(days=14)
    speaking_rows = (
        await session.execute(
            select(SpeakingSubmission, User)
            .join(User, User.id == SpeakingSubmission.user_id)
            .where(
                User.teacher_id == school.id,
                User.role != UserRole.ADMIN,
                SpeakingSubmission.reviewed_at.is_(None),
                SpeakingSubmission.status.in_(
                    [SubmissionStatus.EVALUATED, SubmissionStatus.FAILED]
                ),
                SpeakingSubmission.created_at >= since,
            )
            .order_by(SpeakingSubmission.id.desc())
            .limit(100)
        )
    ).all()
    return {
        "access_pending": overview["pending"],
        "course_requests": overview["course_requests"],
        "gym": [
            {
                **_attempt_out(a),
                "student": {"id": u.id, "name": u.display_name, "group": u.group_name},
            }
            for a, u in gym_rows
        ],
        "speaking": [speaking_out(s, u) for s, u in speaking_rows],
        "bot_running": bot_for(school.id) is not None,
        "school": teachers.webapp_url(school, settings) and school.name,
    }


# --- school settings ----------------------------------------------------------------------------


class SchoolSettingsIn(BaseModel):
    reminders_enabled: bool | None = None
    weekly_report: bool | None = None


@router.patch("/settings")
async def school_settings(
    school_id: int, body: SchoolSettingsIn, admin: AdminDep, session: SessionDep
):
    school = admin.school(school_id)
    if body.reminders_enabled is not None:
        school.reminders_enabled = body.reminders_enabled
    if body.weekly_report is not None:
        school.weekly_report = body.weekly_report
    await session.commit()
    await audit.record(
        session,
        admin.telegram_id,
        school.id,
        "settings.update",
        f"Eslatmalar: {'yoq' if school.reminders_enabled else 'o‘chiq'}, "
        f"haftalik hisobot: {'yoq' if school.weekly_report else 'o‘chiq'}",
    )
    return {"reminders_enabled": school.reminders_enabled, "weekly_report": school.weekly_report}


# --- certificates --------------------------------------------------------------------------------


@router.get("/students/{user_id}/certificates/{course_id}")
async def student_certificate(
    school_id: int, user_id: int, course_id: int, admin: AdminDep, session: SessionDep
):
    """The certificate PDF of a finished course (issued now if it wasn't yet)."""
    from app.models import Course
    from app.services import certificates

    school = admin.school(school_id)
    user = await session.get(User, user_id)
    course = await session.get(Course, course_id)
    if (
        user is None
        or user.teacher_id != school.id
        or course is None
        or course.teacher_id != school.id
    ):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    try:
        cert = await certificates.issue(session, user, course)
    except certificates.NotFinished as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, "Kurs hali tugatilmagan") from exc
    return Response(
        certificates.render_pdf(cert),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="certificate-{cert.code}.pdf"'},
    )


# --- gradebook -----------------------------------------------------------------------------------


@router.get("/gradebook")
async def gradebook(
    school_id: int,
    admin: AdminDep,
    session: SessionDep,
    group: str = "",
    format: str = "json",
):
    """One class on one page: unit progress, reading tasks and the main numbers."""
    from app.services import gradebook as gb

    school = admin.school(school_id)
    data = await gb.build(session, school.id, group)
    if format == "csv":
        return Response(
            gb.to_csv(data),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="gradebook.csv"'},
        )
    return data

"""Admin panel: the teacher edits their own courses, word lists and speaking topics."""

from __future__ import annotations

import re
import secrets
from datetime import date, timedelta
from typing import Any, Literal

from fastapi import APIRouter, File, Form, HTTPException, UploadFile, status
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import SessionDep, SettingsDep
from app.api.routes.admin import AdminDep
from app.models import (
    Activity,
    ActivityKind,
    ActivityProgress,
    Course,
    CourseAccess,
    Enrollment,
    Lesson,
    SpeakingTopic,
    Teacher,
    Unit,
    VideoProvider,
    VocabWord,
)
from app.models.course import GRADED_KINDS
from app.services import audit, speaking, speaking_topics
from app.services.content import ContentError, _validate_activity, parse_duration
from app.services.vocab import DECK_TITLES, VocabError, load_deck, read_vocab_table

router = APIRouter(prefix="/admin/schools/{school_id}/content", tags=["admin panel"])

DECKS = {"enterprise3": "unit", "beginner1000": "kun"}


def _bad(message: str) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, message)


# --- loading rows that belong to the school --------------------------------------------------


async def _course(session: AsyncSession, school: Teacher, course_id: int) -> Course:
    course = await session.scalar(
        select(Course)
        .options(
            selectinload(Course.units).selectinload(Unit.lessons).selectinload(Lesson.activities)
        )
        .where(Course.id == course_id, Course.teacher_id == school.id)
        .execution_options(populate_existing=True)  # fresh after edits in this request
    )
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    return course


async def _unit(session: AsyncSession, school: Teacher, unit_id: int) -> Unit:
    unit = await session.get(Unit, unit_id)
    if unit is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unit not found")
    await _course(session, school, unit.course_id)  # 404 for another school's unit
    return unit


async def _lesson(session: AsyncSession, school: Teacher, lesson_id: int) -> Lesson:
    lesson = await session.get(Lesson, lesson_id)
    if lesson is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lesson not found")
    await _unit(session, school, lesson.unit_id)
    return lesson


async def _activity(session: AsyncSession, school: Teacher, activity_id: int) -> Activity:
    activity = await session.get(Activity, activity_id)
    if activity is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Activity not found")
    await _lesson(session, school, activity.lesson_id)
    return activity


async def _touch(session: AsyncSession, course_id: int) -> None:
    """Protect the course from the YAML loader on the next deploy."""
    course = await session.get(Course, course_id)
    if course is not None:
        course.edited_in_panel = True


async def _course_of_unit(session: AsyncSession, unit_id: int) -> int:
    return (await session.get(Unit, unit_id)).course_id  # type: ignore[union-attr]


async def _course_of_lesson(session: AsyncSession, lesson_id: int) -> int:
    lesson = await session.get(Lesson, lesson_id)
    return await _course_of_unit(session, lesson.unit_id)  # type: ignore[union-attr]


# --- output -----------------------------------------------------------------------------------


def _activity_out(a: Activity) -> dict[str, Any]:
    return {
        "id": a.id,
        "key": a.key,
        "kind": str(a.kind),
        "title": a.title,
        "payload": a.payload or {},
        "position": a.position,
    }


def _lesson_out(lesson: Lesson, full: bool) -> dict[str, Any]:
    out: dict[str, Any] = {
        "id": lesson.id,
        "number": lesson.number,
        "title": lesson.title,
        "description": lesson.description or "",
        "video_provider": str(lesson.video_provider or "none"),
        "video_id": lesson.video_id or "",
        "duration_seconds": lesson.duration_seconds,
        "published": lesson.is_published,
        "free_preview": lesson.is_free_preview,
        "activities_count": len(lesson.activities),
    }
    if full:
        out["activities"] = [_activity_out(a) for a in lesson.activities]
    return out


def _course_out(course: Course, full: bool = False, students: int = 0) -> dict[str, Any]:
    out: dict[str, Any] = {
        "id": course.id,
        "slug": course.slug,
        "title": course.title,
        "subtitle": course.subtitle or "",
        "description": course.description or "",
        "level": course.level or "",
        "access": str(course.access),
        "sequential": course.sequential,
        "published": course.is_published,
        "position": course.position,
        "edited_in_panel": course.edited_in_panel,
        "students": students,
    }
    if full:
        out["units"] = [
            {
                "id": u.id,
                "number": u.number,
                "title": u.title,
                "lessons": [_lesson_out(lesson, True) for lesson in u.lessons],
            }
            for u in course.units
        ]
    else:
        out["units_count"] = len(course.units)
        out["lessons_count"] = sum(len(u.lessons) for u in course.units)
    return out


# --- courses ------------------------------------------------------------------------------------


@router.get("/courses")
async def list_courses(school_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    rows = list(
        await session.scalars(
            select(Course)
            .options(selectinload(Course.units).selectinload(Unit.lessons))
            .where(Course.teacher_id == school.id)
            .order_by(Course.position, Course.id)
        )
    )
    students = dict(
        (
            await session.execute(
                select(Enrollment.course_id, func.count(Enrollment.id))
                .where(Enrollment.course_id.in_([c.id for c in rows] or [0]))
                .group_by(Enrollment.course_id)
            )
        ).all()
    )
    return [_course_out(c, students=students.get(c.id, 0)) for c in rows]


class CourseIn(BaseModel):
    title: str = Field(min_length=2, max_length=128)
    subtitle: str = Field(default="", max_length=256)
    description: str = Field(default="", max_length=4000)
    level: str = Field(default="", max_length=16)
    access: Literal["public", "private"] = "private"
    sequential: bool = True
    published: bool = False


class CourseUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=128)
    subtitle: str | None = Field(default=None, max_length=256)
    description: str | None = Field(default=None, max_length=4000)
    level: str | None = Field(default=None, max_length=16)
    access: Literal["public", "private"] | None = None
    sequential: bool | None = None
    published: bool | None = None
    position: int | None = Field(default=None, ge=0, le=1000)


def _slug(title: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:40] or "course"
    return f"{base}-{secrets.token_hex(2)}"


@router.post("/courses", status_code=status.HTTP_201_CREATED)
async def create_course(school_id: int, body: CourseIn, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    last = await session.scalar(
        select(func.max(Course.position)).where(Course.teacher_id == school.id)
    )
    course = Course(
        teacher_id=school.id,
        slug=_slug(body.title),
        title=body.title.strip(),
        subtitle=body.subtitle.strip() or None,
        description=body.description.strip() or None,
        level=body.level.strip() or None,
        access=CourseAccess(body.access),
        sequential=body.sequential,
        is_published=body.published,
        position=(last or 0) + 1,
        edited_in_panel=True,
        units=[],
    )
    session.add(course)
    await session.commit()
    await audit.record(session, admin.telegram_id, school.id, "content.course", f"+ {course.title}")
    return _course_out(await _course(session, school, course.id), full=True)


@router.get("/courses/{course_id}")
async def get_course(school_id: int, course_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    return _course_out(await _course(session, school, course_id), full=True)


@router.patch("/courses/{course_id}")
async def update_course(
    school_id: int, course_id: int, body: CourseUpdate, admin: AdminDep, session: SessionDep
):
    school = admin.school(school_id)
    course = await _course(session, school, course_id)
    data = body.model_dump(exclude_none=True)
    for field in ("title", "subtitle", "description", "level"):
        if field in data:
            value = data[field].strip()
            setattr(course, field, value or (None if field != "title" else course.title))
    if "access" in data:
        course.access = CourseAccess(data["access"])
    if "sequential" in data:
        course.sequential = data["sequential"]
    if "published" in data:
        course.is_published = data["published"]
    if "position" in data:
        course.position = data["position"]
    course.edited_in_panel = True
    await session.commit()
    await audit.record(session, admin.telegram_id, school.id, "content.course", course.title)
    return _course_out(await _course(session, school, course_id), full=True)


async def _has_progress(session: AsyncSession, activity_ids: list[int]) -> bool:
    if not activity_ids:
        return False
    return bool(
        await session.scalar(
            select(func.count(ActivityProgress.id)).where(
                ActivityProgress.activity_id.in_(activity_ids)
            )
        )
    )


@router.delete("/courses/{course_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_course(school_id: int, course_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    course = await _course(session, school, course_id)
    enrolled = await session.scalar(
        select(func.count(Enrollment.id)).where(Enrollment.course_id == course.id)
    )
    ids = [a.id for u in course.units for lesson in u.lessons for a in lesson.activities]
    if enrolled or await _has_progress(session, ids):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Kursda o‘quvchilar bor. O‘chirish o‘rniga uni yashiring (nashrdan oling).",
        )
    title = course.title
    await session.delete(course)
    await session.commit()
    await audit.record(session, admin.telegram_id, school.id, "content.course", f"− {title}")


# --- units --------------------------------------------------------------------------------------


class TitleIn(BaseModel):
    title: str = Field(min_length=1, max_length=128)


@router.post("/courses/{course_id}/units", status_code=status.HTTP_201_CREATED)
async def add_unit(
    school_id: int, course_id: int, body: TitleIn, admin: AdminDep, session: SessionDep
):
    school = admin.school(school_id)
    course = await _course(session, school, course_id)
    number = max((u.number for u in course.units), default=0) + 1
    position = max((u.position for u in course.units), default=-1) + 1
    session.add(
        Unit(course_id=course.id, number=number, title=body.title.strip(), position=position)
    )
    course.edited_in_panel = True
    await session.commit()
    await audit.record(
        session, admin.telegram_id, school.id, "content.unit", f"{course.title} · + Unit {number}"
    )
    return _course_out(await _course(session, school, course_id), full=True)


@router.patch("/units/{unit_id}")
async def rename_unit(
    school_id: int, unit_id: int, body: TitleIn, admin: AdminDep, session: SessionDep
):
    school = admin.school(school_id)
    unit = await _unit(session, school, unit_id)
    unit.title = body.title.strip()
    await _touch(session, unit.course_id)
    await session.commit()
    await audit.record(
        session, admin.telegram_id, school.id, "content.unit", f"Unit {unit.number}: {unit.title}"
    )
    return _course_out(await _course(session, school, unit.course_id), full=True)


@router.delete("/units/{unit_id}")
async def delete_unit(school_id: int, unit_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    unit = await _unit(session, school, unit_id)
    course = await _course(session, school, unit.course_id)
    target = next(u for u in course.units if u.id == unit.id)
    ids = [a.id for lesson in target.lessons for a in lesson.activities]
    if await _has_progress(session, ids):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Bu unitda o‘quvchilar natijasi bor. Darslarni yashirib qo‘yish mumkin.",
        )
    course.units.remove(target)
    course.edited_in_panel = True
    await session.commit()
    await audit.record(
        session, admin.telegram_id, school.id, "content.unit", f"− Unit {unit.number}"
    )
    return _course_out(await _course(session, school, course.id), full=True)


# --- lessons ------------------------------------------------------------------------------------


@router.post("/units/{unit_id}/lessons", status_code=status.HTTP_201_CREATED)
async def add_lesson(
    school_id: int, unit_id: int, body: TitleIn, admin: AdminDep, session: SessionDep
):
    school = admin.school(school_id)
    unit = await _unit(session, school, unit_id)
    course = await _course(session, school, unit.course_id)
    target = next(u for u in course.units if u.id == unit.id)
    # Lesson numbers run through the whole course in the YAML files; keep them unique per unit.
    number = max((lesson.number for lesson in target.lessons), default=0) + 1
    target.lessons.append(
        Lesson(
            number=number,
            title=body.title.strip(),
            position=len(target.lessons),
            video_provider=VideoProvider.NONE,
            duration_seconds=0,
            is_published=True,
            is_free_preview=False,
            activities=[],
        )
    )
    course.edited_in_panel = True
    await session.commit()
    await audit.record(
        session, admin.telegram_id, school.id, "content.lesson", f"+ {body.title.strip()}"
    )
    return _course_out(await _course(session, school, course.id), full=True)


class LessonUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=128)
    description: str | None = Field(default=None, max_length=4000)
    video: str | None = Field(default=None, max_length=256)  # YouTube link or id, "" = none
    duration: str | None = Field(default=None, max_length=12)  # "mm:ss"
    published: bool | None = None
    free_preview: bool | None = None


_YOUTUBE = re.compile(r"(?:v=|youtu\.be/|embed/|shorts/)([\w-]{11})")


def youtube_id(value: str) -> str | None:
    value = value.strip()
    if re.fullmatch(r"[\w-]{11}", value):
        return value
    match = _YOUTUBE.search(value)
    return match.group(1) if match else None


@router.patch("/lessons/{lesson_id}")
async def update_lesson(
    school_id: int, lesson_id: int, body: LessonUpdate, admin: AdminDep, session: SessionDep
):
    school = admin.school(school_id)
    lesson = await _lesson(session, school, lesson_id)
    if body.title is not None:
        lesson.title = body.title.strip()
    if body.description is not None:
        lesson.description = body.description.strip() or None
    if body.video is not None:
        if not body.video.strip():
            lesson.video_provider, lesson.video_id = VideoProvider.NONE, None
        else:
            vid = youtube_id(body.video)
            if vid is None:
                raise _bad("YouTube havolasini tushunmadim")
            lesson.video_provider, lesson.video_id = VideoProvider.YOUTUBE, vid
    if body.duration is not None:
        try:
            lesson.duration_seconds = parse_duration(body.duration.strip() or None)
        except (ValueError, ContentError) as exc:
            raise _bad("Davomiylik mm:ss ko‘rinishida bo‘lsin") from exc
    if body.published is not None:
        lesson.is_published = body.published
    if body.free_preview is not None:
        lesson.is_free_preview = body.free_preview
    course_id = await _course_of_lesson(session, lesson.id)
    await _touch(session, course_id)
    await session.commit()
    await audit.record(session, admin.telegram_id, school.id, "content.lesson", lesson.title)
    return _course_out(await _course(session, school, course_id), full=True)


@router.delete("/lessons/{lesson_id}")
async def delete_lesson(school_id: int, lesson_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    lesson = await _lesson(session, school, lesson_id)
    course_id = await _course_of_lesson(session, lesson.id)
    course = await _course(session, school, course_id)
    unit = next(u for u in course.units if u.id == lesson.unit_id)
    target = next(item for item in unit.lessons if item.id == lesson.id)
    if await _has_progress(session, [a.id for a in target.activities]):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Bu darsda o‘quvchilar natijasi bor. Uni yashirib qo‘ying (Ko‘rinmaydi).",
        )
    unit.lessons.remove(target)
    course.edited_in_panel = True
    await session.commit()
    await audit.record(session, admin.telegram_id, school.id, "content.lesson", f"− {lesson.title}")
    return _course_out(await _course(session, school, course_id), full=True)


# --- activities ---------------------------------------------------------------------------------


class QuestionIn(BaseModel):
    prompt: str = Field(min_length=1, max_length=1000)
    options: list[str] = Field(min_length=2, max_length=6)
    answer: int = Field(ge=0, le=5)
    explanation: str = Field(default="", max_length=1000)


class ActivityIn(BaseModel):
    kind: ActivityKind
    title: str = Field(min_length=1, max_length=128)
    text: str = Field(default="", max_length=20000)  # reading passage / listening transcript
    audio_url: str = Field(default="", max_length=512)
    prompt: str = Field(default="", max_length=4000)  # speaking / writing
    max_seconds: int = Field(default=120, ge=15, le=900)
    questions: list[QuestionIn] = Field(default_factory=list, max_length=60)


def _payload(body: ActivityIn) -> dict[str, Any]:
    if body.kind == ActivityKind.WORKSHEET:
        raise _bad("PDF ishchi varaqlar hozircha faqat fayl orqali qo‘shiladi")
    if body.kind in GRADED_KINDS:
        questions = [
            {
                "id": f"q{i + 1}",
                "prompt": q.prompt.strip(),
                "options": [o.strip() for o in q.options],
                "answer": q.answer,
                **({"explanation": q.explanation.strip()} if q.explanation.strip() else {}),
            }
            for i, q in enumerate(body.questions)
        ]
        payload: dict[str, Any] = {"questions": questions}
        if body.text.strip():
            payload["text"] = body.text.strip()
        if body.audio_url.strip():
            payload["audio_url"] = body.audio_url.strip()
        if body.prompt.strip():
            payload["prompt"] = body.prompt.strip()
    else:
        if not body.prompt.strip():
            raise _bad("Topshiriq matnini yozing")
        payload = {"prompt": body.prompt.strip()}
        if body.kind == ActivityKind.SPEAKING:
            payload["max_seconds"] = body.max_seconds
    try:
        _validate_activity(
            {"key": "x", "kind": str(body.kind), "title": body.title, **payload}, "Mashq"
        )
    except (ContentError, ValueError, TypeError) as exc:
        raise _bad(
            "Har bir savolda kamida 2 javob va to‘g‘ri javob belgilangan bo‘lsin"
            if body.kind in GRADED_KINDS
            else str(exc)
        ) from exc
    return payload


@router.post("/lessons/{lesson_id}/activities", status_code=status.HTTP_201_CREATED)
async def add_activity(
    school_id: int, lesson_id: int, body: ActivityIn, admin: AdminDep, session: SessionDep
):
    school = admin.school(school_id)
    lesson = await _lesson(session, school, lesson_id)
    payload = _payload(body)
    count = await session.scalar(
        select(func.count(Activity.id)).where(Activity.lesson_id == lesson.id)
    )
    session.add(
        Activity(
            lesson_id=lesson.id,
            key=f"{body.kind}-{secrets.token_hex(3)}",
            kind=body.kind,
            title=body.title.strip(),
            payload=payload,
            position=count or 0,
        )
    )
    course_id = await _course_of_lesson(session, lesson.id)
    await _touch(session, course_id)
    await session.commit()
    await audit.record(
        session,
        admin.telegram_id,
        school.id,
        "content.activity",
        f"{lesson.title} · + {body.title}",
    )
    return _course_out(await _course(session, school, course_id), full=True)


@router.put("/activities/{activity_id}")
async def update_activity(
    school_id: int, activity_id: int, body: ActivityIn, admin: AdminDep, session: SessionDep
):
    school = admin.school(school_id)
    activity = await _activity(session, school, activity_id)
    if body.kind != activity.kind:
        raise _bad("Mashq turini o‘zgartirib bo‘lmaydi — yangisini qo‘shing")
    activity.payload = _payload(body)
    activity.title = body.title.strip()
    course_id = await _course_of_lesson(session, activity.lesson_id)
    await _touch(session, course_id)
    await session.commit()
    await audit.record(session, admin.telegram_id, school.id, "content.activity", activity.title)
    return _course_out(await _course(session, school, course_id), full=True)


@router.delete("/activities/{activity_id}")
async def delete_activity(school_id: int, activity_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    activity = await _activity(session, school, activity_id)
    if await _has_progress(session, [activity.id]):
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Bu mashqni o‘quvchilar bajargan, o‘chirib bo‘lmaydi."
        )
    course_id = await _course_of_lesson(session, activity.lesson_id)
    title = activity.title
    await session.delete(activity)
    await _touch(session, course_id)
    await session.commit()
    await audit.record(session, admin.telegram_id, school.id, "content.activity", f"− {title}")
    return _course_out(await _course(session, school, course_id), full=True)


@router.post("/move/{kind}/{item_id}/{direction}")
async def move_item(
    school_id: int,
    kind: Literal["unit", "lesson", "activity"],
    item_id: int,
    direction: Literal["up", "down"],
    admin: AdminDep,
    session: SessionDep,
):
    """Swap an item with its neighbour (order inside its unit, lesson or course)."""
    school = admin.school(school_id)
    if kind == "unit":
        item: Any = await _unit(session, school, item_id)
        course_id = item.course_id
        siblings = list(await session.scalars(select(Unit).where(Unit.course_id == item.course_id)))
    elif kind == "lesson":
        item = await _lesson(session, school, item_id)
        course_id = await _course_of_lesson(session, item.id)
        siblings = list(await session.scalars(select(Lesson).where(Lesson.unit_id == item.unit_id)))
    else:
        item = await _activity(session, school, item_id)
        course_id = await _course_of_lesson(session, item.lesson_id)
        siblings = list(
            await session.scalars(select(Activity).where(Activity.lesson_id == item.lesson_id))
        )
    siblings.sort(key=lambda x: (x.position, x.id))
    for i, s in enumerate(siblings):
        s.position = i
    i = next(i for i, s in enumerate(siblings) if s.id == item.id)
    j = i - 1 if direction == "up" else i + 1
    if 0 <= j < len(siblings):
        siblings[i].position, siblings[j].position = j, i
    await _touch(session, course_id)
    await session.commit()
    session.expire_all()
    return _course_out(await _course(session, school, course_id), full=True)


# --- word lists ----------------------------------------------------------------------------------


@router.get("/vocab")
async def vocab_overview(school_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    rows = (
        await session.execute(
            select(VocabWord.deck, VocabWord.unit, func.count(VocabWord.id))
            .where(VocabWord.teacher_id == school.id)
            .group_by(VocabWord.deck, VocabWord.unit)
            .order_by(VocabWord.deck, VocabWord.unit)
        )
    ).all()
    decks = []
    for deck, label in DECKS.items():
        units = [{"unit": u, "words": n} for d, u, n in rows if d == deck]
        # The ready-made English decks belong to the main school; other schools build
        # their own word sections (Collections) unless they already filled these.
        if not school.is_default and not units:
            continue
        decks.append(
            {
                "deck": deck,
                "title": DECK_TITLES.get(deck, deck),
                "unit_label": label,
                "units": units,
                "words": sum(u["words"] for u in units),
                "from_panel": deck in (school.panel_decks or []),
            }
        )
    return decks


@router.get("/vocab/{deck}/{unit}")
async def vocab_unit(school_id: int, deck: str, unit: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    words = await session.scalars(
        select(VocabWord)
        .where(VocabWord.teacher_id == school.id, VocabWord.deck == deck, VocabWord.unit == unit)
        .order_by(VocabWord.position)
    )
    return [
        {
            "id": w.id,
            "english": w.english,
            "uzbek": w.uzbek,
            "pos": w.pos,
            "definition": w.definition,
            "example": w.example,
        }
        for w in words
    ]


@router.post("/vocab/{deck}")
async def import_vocab(
    school_id: int,
    deck: str,
    admin: AdminDep,
    session: SessionDep,
    file: UploadFile = File(...),
    dry_run: bool = Form(False),
):
    school = admin.school(school_id)
    if deck not in DECKS:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown list")
    data = await file.read(10 * 1024 * 1024 + 1)
    if len(data) > 10 * 1024 * 1024:
        raise _bad("Fayl 10 MB dan katta")
    try:
        rows = read_vocab_table(file.filename or "", data)
    except VocabError as exc:
        raise _bad(str(exc)) from exc
    units = sorted({int(r["unit"]) for r in rows})
    if dry_run:
        return {"rows": len(rows), "units": units, "sample": rows[:5]}
    # Existing words keep their place; new ones go to the end of the list.
    merged = await _existing_rows(session, school.id, deck)
    where = {(int(r["unit"]), r["english"], r["pos"]): i for i, r in enumerate(merged)}
    for row in rows:
        key = (int(row["unit"]), row["english"], row["pos"])
        if key in where:
            merged[where[key]] = row
        else:
            where[key] = len(merged)
            merged.append(row)
    report = await load_deck(session, deck, merged, school.id)
    from app.services import extensive

    extensive._LISTS = None  # look-ups in the reader see the new words at once
    if deck not in (school.panel_decks or []):
        school.panel_decks = [*(school.panel_decks or []), deck]
        await session.commit()
    await audit.record(
        session,
        admin.telegram_id,
        school.id,
        "content.vocab",
        f"{DECK_TITLES.get(deck, deck)}: {report.created} yangi, "
        f"{len(rows) - report.created} yangilandi",
    )
    return {"created": report.created, "updated": len(rows) - report.created, "units": units}


async def _existing_rows(session: AsyncSession, teacher_id: int, deck: str) -> list[dict]:
    words = await session.scalars(
        select(VocabWord)
        .where(VocabWord.teacher_id == teacher_id, VocabWord.deck == deck)
        .order_by(VocabWord.position)
    )
    return [
        {
            "unit": str(w.unit),
            "english": w.english,
            "uzbek": w.uzbek,
            "pos": w.pos,
            "definition": w.definition,
            "example": w.example,
            "topic": w.topic,
            "gap": w.gap,
            "gap_wrong": w.gap_wrong,
        }
        for w in words
    ]


@router.get("/vocab-template.csv")
async def vocab_template(school_id: int, admin: AdminDep):
    admin.school(school_id)
    body = (
        "unit,english,uzbek,pos,definition,example\n"
        "1,suit,kostyum,n,a jacket and trousers of the same material,He wore a dark suit.\n"
        "1,borrow,qarzga olmoq,v,to take something and give it back later,"
        "Can I borrow your pen?\n"
    )
    return Response(
        "﻿" + body,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="lugat-namuna.csv"'},
    )


@router.delete("/vocab/words/{word_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_word(school_id: int, word_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    word = await session.get(VocabWord, word_id)
    if word is None or word.teacher_id != school.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Word not found")
    await session.delete(word)  # its progress rows go with it (ON DELETE CASCADE)
    if word.deck not in (school.panel_decks or []):
        school.panel_decks = [*(school.panel_decks or []), word.deck]
    await session.commit()
    await audit.record(session, admin.telegram_id, school.id, "content.vocab", f"− {word.english}")


# --- daily speaking topics ----------------------------------------------------------------------


@router.get("/topics")
async def list_topics(school_id: int, admin: AdminDep, session: SessionDep, settings: SettingsDep):
    """The next 14 days: the teacher's own topic, or the shared one everyone gets."""
    school = admin.school(school_id)
    first = speaking.today(settings)
    last = first + timedelta(days=13)
    rows = list(
        await session.scalars(
            select(SpeakingTopic).where(SpeakingTopic.day >= first, SpeakingTopic.day <= last)
        )
    )
    shared_id = (await _shared(session)).id
    own = {(t.day, t.level): t for t in rows if t.own and t.teacher_id == school.id}
    shared = {(t.day, t.level): t for t in rows if not t.own and t.teacher_id == shared_id}
    days = []
    for i in range(14):
        day = first + timedelta(days=i)
        levels = {}
        for level in speaking.LEVELS:
            t = own.get((day, level)) or shared.get((day, level))
            levels[level] = (
                {
                    "title": t.title,
                    "prompt": t.prompt,
                    "questions": t.questions or [],
                    "own": t.own,
                }
                if t
                else None
            )
        days.append({"day": day.isoformat(), "levels": levels})
    return {"levels": list(speaking.LEVELS), "days": days}


async def _shared(session: AsyncSession) -> Teacher:
    from app.services.teachers import get_default

    return await get_default(session)


class TopicIn(BaseModel):
    day: date
    level: str
    title: str = Field(min_length=2, max_length=128)
    prompt: str = Field(default="", max_length=2000)
    questions: list[str] = Field(default_factory=list, max_length=6)


@router.put("/topics")
async def set_topic(
    school_id: int, body: TopicIn, admin: AdminDep, session: SessionDep, settings: SettingsDep
):
    school = admin.school(school_id)
    if body.level not in speaking.LEVELS:
        raise _bad("Daraja noto‘g‘ri")
    if body.day < speaking.today(settings):
        raise _bad("O‘tib ketgan kunni o‘zgartirib bo‘lmaydi")
    topic = await speaking_topics.own_topic(session, school.id, body.day, body.level)
    if topic is None:
        topic = SpeakingTopic(
            teacher_id=school.id, day=body.day, level=body.level, own=True, source="teacher"
        )
        session.add(topic)
    topic.title = body.title.strip()
    topic.prompt = body.prompt.strip() or body.title.strip()
    topic.questions = [q.strip() for q in body.questions if q.strip()]
    await session.commit()
    await audit.record(
        session,
        admin.telegram_id,
        school.id,
        "content.topic",
        f"{body.day:%d.%m} {body.level}: {topic.title}",
    )
    return {"ok": True}


@router.delete("/topics/{day}/{level}", status_code=status.HTTP_204_NO_CONTENT)
async def reset_topic(school_id: int, day: date, level: str, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    topic = await speaking_topics.own_topic(session, school.id, day, level)
    if topic is not None:
        await session.delete(topic)
        await session.commit()
        await audit.record(
            session, admin.telegram_id, school.id, "content.topic", f"{day:%d.%m} {level}: umumiy"
        )

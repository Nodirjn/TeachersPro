"""Load course content from YAML files (the MVP replacement for an admin panel).

The loader is idempotent: running it again updates existing rows matched by
course slug, unit number, lesson number and activity key, so student progress
is preserved. See docs/content-format.md for the file format.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import Activity, ActivityKind, Course, CourseAccess, Lesson, Unit, VideoProvider
from app.models.course import GRADED_KINDS

_ACTIVITY_FIELDS = {"key", "kind", "title"}


class ContentError(ValueError):
    pass


@dataclass
class LoadReport:
    course: str
    created: dict[str, int] = field(default_factory=lambda: {"unit": 0, "lesson": 0, "activity": 0})
    updated: dict[str, int] = field(default_factory=lambda: {"unit": 0, "lesson": 0, "activity": 0})
    orphans: list[str] = field(default_factory=list)
    skipped: bool = False  # edited in the admin panel


def parse_duration(value: Any) -> int:
    """Accepts seconds (int) or "mm:ss" / "hh:mm:ss"."""
    if value is None:
        return 0
    if isinstance(value, int):
        return value
    parts = [int(p) for p in str(value).split(":")]
    seconds = 0
    for part in parts:
        seconds = seconds * 60 + part
    return seconds


def _validate_activity(raw: dict[str, Any], where: str) -> None:
    missing = _ACTIVITY_FIELDS - raw.keys()
    if missing:
        raise ContentError(f"{where}: missing {sorted(missing)}")
    try:
        kind = ActivityKind(raw["kind"])
    except ValueError as exc:
        raise ContentError(f"{where}: unknown kind {raw['kind']!r}") from exc
    if kind in GRADED_KINDS:
        questions = raw.get("questions") or []
        if not questions:
            raise ContentError(f"{where}: graded activity needs questions")
        for q in questions:
            options = q.get("options") or []
            if not {"id", "prompt", "options", "answer"} <= q.keys():
                raise ContentError(f"{where}: question needs id, prompt, options, answer")
            if not 0 <= int(q["answer"]) < len(options):
                raise ContentError(f"{where}: answer index out of range in {q['id']!r}")


def read_course_file(path: Path) -> dict[str, Any]:
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or "slug" not in data or "title" not in data:
        raise ContentError(f"{path}: a course needs at least `slug` and `title`")
    return data


async def upsert_course(
    session: AsyncSession, data: dict[str, Any], teacher_id: int | None = None
) -> LoadReport:
    """Upsert one course from its parsed YAML representation (default teacher if not given)."""
    if teacher_id is None:
        from app.services.teachers import get_default

        teacher_id = (await get_default(session)).id

    course = await session.scalar(
        select(Course)
        .options(
            selectinload(Course.units).selectinload(Unit.lessons).selectinload(Lesson.activities)
        )
        .where(Course.slug == data["slug"], Course.teacher_id == teacher_id)
    )
    if course is not None and course.edited_in_panel:
        return LoadReport(course=course.slug, skipped=True)
    if course is None:
        course = Course(slug=data["slug"], teacher_id=teacher_id, units=[])
        session.add(course)

    course.title = data["title"]
    course.subtitle = data.get("subtitle")
    course.description = data.get("description")
    course.level = data.get("level")
    course.cover_url = data.get("cover_url")
    course.access = CourseAccess(data.get("access", "private"))
    course.duration_days = data.get("duration_days")
    course.sequential = bool(data.get("sequential", True))
    course.is_published = bool(data.get("published", False))
    course.position = int(data.get("position", 0))

    report = LoadReport(course=course.slug)
    units_by_number = {u.number: u for u in course.units}
    seen_units: set[int] = set()

    for u_index, raw_unit in enumerate(data.get("units") or []):
        number = int(raw_unit["number"])
        seen_units.add(number)
        unit = units_by_number.get(number)
        if unit is None:
            unit = Unit(number=number, lessons=[])
            course.units.append(unit)
            report.created["unit"] += 1
        else:
            report.updated["unit"] += 1
        unit.title = raw_unit["title"]
        unit.position = u_index

        lessons_by_number = {lesson.number: lesson for lesson in unit.lessons}
        seen_lessons: set[int] = set()
        for l_index, raw_lesson in enumerate(raw_unit.get("lessons") or []):
            l_number = int(raw_lesson["number"])
            seen_lessons.add(l_number)
            lesson = lessons_by_number.get(l_number)
            if lesson is None:
                lesson = Lesson(number=l_number, activities=[])
                unit.lessons.append(lesson)
                report.created["lesson"] += 1
            else:
                report.updated["lesson"] += 1
            lesson.title = raw_lesson["title"]
            lesson.description = raw_lesson.get("description")
            # Videos uploaded through the bot are not in the YAML file, so a lesson
            # without a `video` key keeps whatever video it already has.
            if "video" in raw_lesson:
                video = raw_lesson["video"] or {}
                lesson.video_provider = VideoProvider(video.get("provider", "none"))
                lesson.video_id = video.get("id") or None
                lesson.duration_seconds = parse_duration(video.get("duration"))
            elif lesson.video_provider is None:
                lesson.video_provider = VideoProvider.NONE
                lesson.duration_seconds = 0
            lesson.is_published = bool(raw_lesson.get("published", True))
            lesson.is_free_preview = bool(raw_lesson.get("free_preview", False))
            lesson.position = l_index

            activities_by_key = {a.key: a for a in lesson.activities}
            seen_keys: set[str] = set()
            for a_index, raw_activity in enumerate(raw_lesson.get("activities") or []):
                where = f"{course.slug} / unit {number} / lesson {l_number}"
                _validate_activity(raw_activity, where)
                key = str(raw_activity["key"])
                seen_keys.add(key)
                activity = activities_by_key.get(key)
                if activity is None:
                    activity = Activity(key=key)
                    lesson.activities.append(activity)
                    report.created["activity"] += 1
                else:
                    report.updated["activity"] += 1
                activity.kind = ActivityKind(raw_activity["kind"])
                activity.title = raw_activity["title"]
                activity.position = a_index
                activity.payload = {
                    k: v for k, v in raw_activity.items() if k not in _ACTIVITY_FIELDS
                }
            report.orphans += [
                f"activity {lesson.number}/{k}" for k in activities_by_key.keys() - seen_keys
            ]
        report.orphans += [f"lesson {number}.{n}" for n in lessons_by_number.keys() - seen_lessons]
    report.orphans += [f"unit {n}" for n in units_by_number.keys() - seen_units]

    await session.commit()
    return report

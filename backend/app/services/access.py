"""Access control: who can see which course, unit and lesson.

All checks run on the server. The Mini App only *displays* the result, it never decides.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from enum import StrEnum

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.time import as_utc, utcnow
from app.models import (
    Course,
    CourseAccess,
    Enrollment,
    EnrollmentRequest,
    EnrollmentStatus,
    Lesson,
    LessonProgress,
    RequestStatus,
    Unit,
    User,
    UserRole,
    UserStatus,
)


class AccessState(StrEnum):
    ADMIN = "admin"
    PUBLIC = "public"
    ENROLLED = "enrolled"
    EXPIRED = "expired"
    PENDING = "pending"
    NONE = "none"


CONTENT_STATES = {AccessState.ADMIN, AccessState.PUBLIC, AccessState.ENROLLED}


@dataclass(slots=True)
class CourseAccessInfo:
    state: AccessState
    enrollment: Enrollment | None = None

    @property
    def can_view_content(self) -> bool:
        return self.state in CONTENT_STATES


def enrollment_is_active(enrollment: Enrollment, now: datetime | None = None) -> bool:
    now = now or utcnow()
    if enrollment.status != EnrollmentStatus.ACTIVE:
        return False
    if as_utc(enrollment.starts_at) > now:
        return False
    return enrollment.expires_at is None or as_utc(enrollment.expires_at) > now


async def get_course_access(session: AsyncSession, user: User, course: Course) -> CourseAccessInfo:
    if user.status == UserStatus.BLOCKED:
        return CourseAccessInfo(AccessState.NONE)
    if user.role == UserRole.ADMIN:
        return CourseAccessInfo(AccessState.ADMIN)

    enrollment = await session.scalar(
        select(Enrollment).where(Enrollment.user_id == user.id, Enrollment.course_id == course.id)
    )
    if course.access == CourseAccess.PUBLIC:
        return CourseAccessInfo(AccessState.PUBLIC, enrollment)
    if enrollment is not None and enrollment_is_active(enrollment):
        return CourseAccessInfo(AccessState.ENROLLED, enrollment)

    pending = await session.scalar(
        select(EnrollmentRequest.id).where(
            EnrollmentRequest.user_id == user.id,
            EnrollmentRequest.course_id == course.id,
            EnrollmentRequest.status == RequestStatus.PENDING,
        )
    )
    if pending is not None:
        return CourseAccessInfo(AccessState.PENDING, enrollment)
    if enrollment is not None:
        return CourseAccessInfo(AccessState.EXPIRED, enrollment)
    return CourseAccessInfo(AccessState.NONE)


# ---------------------------------------------------------------------------
# Course outline with completion and lock state
# ---------------------------------------------------------------------------


@dataclass(slots=True)
class LessonState:
    lesson: Lesson
    completed: bool
    locked: bool


@dataclass(slots=True)
class UnitState:
    unit: Unit
    lessons: list[LessonState] = field(default_factory=list)

    @property
    def total(self) -> int:
        return len(self.lessons)

    @property
    def completed(self) -> int:
        return sum(1 for item in self.lessons if item.completed)

    @property
    def locked(self) -> bool:
        return bool(self.lessons) and all(item.locked for item in self.lessons)


@dataclass(slots=True)
class CourseOutline:
    course: Course
    access: CourseAccessInfo
    units: list[UnitState]

    @property
    def lessons(self) -> list[LessonState]:
        return [lesson for unit in self.units for lesson in unit.lessons]

    @property
    def total(self) -> int:
        return len(self.lessons)

    @property
    def completed(self) -> int:
        return sum(1 for item in self.lessons if item.completed)

    @property
    def percent(self) -> int:
        return round(100 * self.completed / self.total) if self.total else 0

    def find(self, lesson_id: int) -> LessonState | None:
        return next((item for item in self.lessons if item.lesson.id == lesson_id), None)

    def next_lesson(self) -> LessonState | None:
        return next((i for i in self.lessons if not i.completed and not i.locked), None)


async def load_course(
    session: AsyncSession,
    *,
    teacher_id: int | None,
    course_id: int | None = None,
    slug: str | None = None,
) -> Course | None:
    """A course of one teacher's school (students never see other schools' courses)."""
    stmt = (
        select(Course)
        .options(selectinload(Course.units).selectinload(Unit.lessons))
        .where(Course.teacher_id == teacher_id)
    )
    stmt = (
        stmt.where(Course.id == course_id)
        if course_id is not None
        else stmt.where(Course.slug == slug)
    )
    return await session.scalar(stmt)


async def build_outline(session: AsyncSession, user: User, course: Course) -> CourseOutline:
    """`course` must be loaded with units and lessons (see `load_course`)."""
    access = await get_course_access(session, user, course)
    lesson_ids = [lesson.id for unit in course.units for lesson in unit.lessons]
    completed_ids: set[int] = set()
    if lesson_ids:
        rows = await session.scalars(
            select(LessonProgress.lesson_id).where(
                LessonProgress.user_id == user.id,
                LessonProgress.lesson_id.in_(lesson_ids),
                LessonProgress.completed_at.is_not(None),
            )
        )
        completed_ids = set(rows)

    is_admin = access.state == AccessState.ADMIN
    previous_done = True
    units: list[UnitState] = []
    for unit in course.units:
        unit_state = UnitState(unit)
        for lesson in unit.lessons:
            if not lesson.is_published and not is_admin:
                continue
            completed = lesson.id in completed_ids
            if is_admin:
                locked = False
            elif not access.can_view_content:
                locked = not lesson.is_free_preview
            elif course.sequential:
                locked = not (previous_done or completed)
            else:
                locked = False
            unit_state.lessons.append(LessonState(lesson, completed, locked))
            previous_done = completed
        units.append(unit_state)
    return CourseOutline(course, access, units)

"""Turn domain objects into API schemas."""

from __future__ import annotations

import math

from app.core.time import as_utc, utcnow
from app.models import Enrollment, User
from app.schemas import CourseCard, CourseDetail, EnrollmentOut, UnitOut, UserOut
from app.services.access import CourseOutline


def enrollment_out(enrollment: Enrollment | None) -> EnrollmentOut | None:
    if enrollment is None:
        return None
    month_current = month_total = None
    if enrollment.expires_at is not None:
        starts, expires = as_utc(enrollment.starts_at), as_utc(enrollment.expires_at)
        month_total = max(1, math.ceil((expires - starts).days / 30))
        elapsed_days = max(0, (utcnow() - starts).days)
        month_current = min(month_total, elapsed_days // 30 + 1)
    return EnrollmentOut(
        status=str(enrollment.status),
        starts_at=enrollment.starts_at,
        expires_at=enrollment.expires_at,
        month_current=month_current,
        month_total=month_total,
    )


def course_card(outline: CourseOutline) -> CourseCard:
    course = outline.course
    next_lesson = outline.next_lesson() if outline.access.can_view_content else None
    return CourseCard(
        id=course.id,
        slug=course.slug,
        title=course.title,
        subtitle=course.subtitle,
        level=course.level,
        cover_url=course.cover_url,
        access=str(course.access),
        access_state=str(outline.access.state),
        total_lessons=outline.total,
        completed_lessons=outline.completed,
        percent=outline.percent,
        next_lesson_id=next_lesson.lesson.id if next_lesson else None,
        enrollment=enrollment_out(outline.access.enrollment),
    )


def course_detail(outline: CourseOutline) -> CourseDetail:
    card = course_card(outline)
    units = [
        UnitOut(
            id=u.unit.id,
            number=u.unit.number,
            title=u.unit.title,
            total_lessons=u.total,
            completed_lessons=u.completed,
            percent=round(100 * u.completed / u.total) if u.total else 0,
            locked=u.locked,
        )
        for u in outline.units
    ]
    return CourseDetail(**card.model_dump(), description=outline.course.description, units=units)


def user_out(user: User) -> UserOut:
    """The user as the Mini App sees it, including whether they may use the app."""
    from app.services.app_access import retry_in

    out = UserOut.model_validate(user)
    out.access = "approved" if user.is_approved else str(user.access)
    wait = retry_in(user)
    out.retry_in_seconds = int(wait.total_seconds()) if wait else None
    return out

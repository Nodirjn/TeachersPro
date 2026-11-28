"""Enrollment workflow: request -> admin review -> enrollment with expiry."""

from __future__ import annotations

from datetime import timedelta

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
    RequestStatus,
    User,
)
from app.services.access import enrollment_is_active


class EnrollmentError(Exception):
    """Business-rule violation; the message is safe to show to the user."""


async def create_request(session: AsyncSession, user: User, course: Course) -> EnrollmentRequest:
    if course.access != CourseAccess.PRIVATE:
        raise EnrollmentError("This course is open to everyone, no request is needed.")
    if not course.is_published:
        raise EnrollmentError("Course is not available.")

    existing = await session.scalar(
        select(EnrollmentRequest).where(
            EnrollmentRequest.user_id == user.id,
            EnrollmentRequest.course_id == course.id,
            EnrollmentRequest.status == RequestStatus.PENDING,
        )
    )
    if existing is not None:
        return existing

    request = EnrollmentRequest(user_id=user.id, course_id=course.id)
    session.add(request)
    await session.commit()
    await session.refresh(request)
    return request


async def get_request(session: AsyncSession, request_id: int) -> EnrollmentRequest | None:
    return await session.scalar(
        select(EnrollmentRequest)
        .options(selectinload(EnrollmentRequest.user), selectinload(EnrollmentRequest.course))
        .where(EnrollmentRequest.id == request_id)
    )


async def list_pending(session: AsyncSession, teacher_id: int) -> list[EnrollmentRequest]:
    rows = await session.scalars(
        select(EnrollmentRequest)
        .join(Course, Course.id == EnrollmentRequest.course_id)
        .options(selectinload(EnrollmentRequest.user), selectinload(EnrollmentRequest.course))
        .where(EnrollmentRequest.status == RequestStatus.PENDING, Course.teacher_id == teacher_id)
        .order_by(EnrollmentRequest.created_at)
    )
    return list(rows)


async def grant(
    session: AsyncSession,
    user: User,
    course: Course,
    days: int | None,
    granted_by: User | None = None,
) -> Enrollment:
    """Create or renew an enrollment. `days=None` means unlimited access.

    Renewing an active enrollment extends it from its current expiry, never shortens it.
    """
    now = utcnow()
    enrollment = await session.scalar(
        select(Enrollment).where(Enrollment.user_id == user.id, Enrollment.course_id == course.id)
    )
    if enrollment is None:
        enrollment = Enrollment(user_id=user.id, course_id=course.id, starts_at=now)
        session.add(enrollment)
    elif not enrollment_is_active(enrollment, now):
        enrollment.starts_at = now
        enrollment.expires_at = None

    current_expiry = as_utc(enrollment.expires_at) if enrollment.expires_at else None
    base = current_expiry if current_expiry and current_expiry > now else now
    enrollment.expires_at = None if days is None else base + timedelta(days=days)
    enrollment.status = EnrollmentStatus.ACTIVE
    enrollment.granted_by = granted_by.id if granted_by else None

    pending = await session.scalars(
        select(EnrollmentRequest).where(
            EnrollmentRequest.user_id == user.id,
            EnrollmentRequest.course_id == course.id,
            EnrollmentRequest.status == RequestStatus.PENDING,
        )
    )
    for request in pending:
        request.status = RequestStatus.APPROVED
        request.reviewed_at = now
        request.reviewed_by = granted_by.id if granted_by else None

    await session.commit()
    await session.refresh(enrollment)
    return enrollment


async def reject(session: AsyncSession, request: EnrollmentRequest, reviewer: User) -> None:
    if request.status != RequestStatus.PENDING:
        raise EnrollmentError("Request was already reviewed.")
    request.status = RequestStatus.REJECTED
    request.reviewed_at = utcnow()
    request.reviewed_by = reviewer.id
    await session.commit()


async def revoke(session: AsyncSession, user: User, course: Course) -> bool:
    enrollment = await session.scalar(
        select(Enrollment).where(Enrollment.user_id == user.id, Enrollment.course_id == course.id)
    )
    if enrollment is None or enrollment.status == EnrollmentStatus.REVOKED:
        return False
    enrollment.status = EnrollmentStatus.REVOKED
    await session.commit()
    return True

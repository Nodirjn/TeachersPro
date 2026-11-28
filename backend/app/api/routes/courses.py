from fastapi import APIRouter, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.api.deps import CurrentUser, SessionDep
from app.api.presenters import course_card, course_detail
from app.bot.notify import notify_admins_about_request
from app.bot.registry import bot_for
from app.models import Activity, ActivityKind, ActivityProgress, Course, Lesson, Unit
from app.schemas import (
    ActivityItem,
    CourseCard,
    CourseDetail,
    EnrollmentRequestOut,
    LessonItem,
    UnitDetail,
)
from app.services import enrollments
from app.services.access import build_outline, load_course

router = APIRouter(tags=["courses"])


@router.get("/courses", response_model=list[CourseCard])
async def list_courses(user: CurrentUser, session: SessionDep):
    """Catalog of published courses with the caller's access state for each."""
    courses = await session.scalars(
        select(Course)
        .options(selectinload(Course.units).selectinload(Unit.lessons))
        .where(Course.is_published.is_(True), Course.teacher_id == user.teacher_id)
        .order_by(Course.position, Course.id)
    )
    return [course_card(await build_outline(session, user, course)) for course in courses]


@router.get("/courses/{slug}", response_model=CourseDetail)
async def get_course(slug: str, user: CurrentUser, session: SessionDep):
    course = await load_course(session, teacher_id=user.teacher_id, slug=slug)
    if course is None or not course.is_published:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    return course_detail(await build_outline(session, user, course))


@router.post(
    "/courses/{slug}/enrollment-requests",
    response_model=EnrollmentRequestOut,
    status_code=status.HTTP_201_CREATED,
)
async def request_enrollment(slug: str, request: Request, user: CurrentUser, session: SessionDep):
    course = await load_course(session, teacher_id=user.teacher_id, slug=slug)
    if course is None or not course.is_published:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    try:
        enrollment_request = await enrollments.create_request(session, user, course)
    except enrollments.EnrollmentError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc

    await notify_admins_about_request(bot_for(user.teacher_id), enrollment_request.id)
    return EnrollmentRequestOut(
        id=enrollment_request.id,
        status=str(enrollment_request.status),
        created_at=enrollment_request.created_at,
    )


@router.get("/units/{unit_id}", response_model=UnitDetail)
async def get_unit(unit_id: int, user: CurrentUser, session: SessionDep):
    unit = await session.get(Unit, unit_id)
    course = (
        await load_course(session, teacher_id=user.teacher_id, course_id=unit.course_id)
        if unit
        else None
    )
    if unit is None or course is None or not course.is_published:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unit not found")

    outline = await build_outline(session, user, course)
    unit_state = next(u for u in outline.units if u.unit.id == unit_id)

    materials: list[ActivityItem] = []
    open_ids = [item.lesson.id for item in unit_state.lessons if not item.locked]
    if open_ids:
        rows = await session.execute(
            select(Activity, ActivityProgress)
            .join(Lesson, Lesson.id == Activity.lesson_id)
            .outerjoin(
                ActivityProgress,
                (ActivityProgress.activity_id == Activity.id)
                & (ActivityProgress.user_id == user.id),
            )
            .where(Activity.lesson_id.in_(open_ids), Activity.kind == ActivityKind.WORKSHEET)
            .order_by(Lesson.position, Activity.position)
        )
        materials = [
            ActivityItem(
                id=activity.id,
                kind=str(activity.kind),
                title=activity.title,
                completed=bool(progress and progress.completed_at),
                score=None,
            )
            for activity, progress in rows
        ]

    return UnitDetail(
        id=unit.id,
        number=unit.number,
        title=unit.title,
        course_slug=course.slug,
        course_title=course.title,
        lessons=[
            LessonItem(
                id=item.lesson.id,
                number=item.lesson.number,
                title=item.lesson.title,
                duration_seconds=item.lesson.duration_seconds,
                has_video=bool(item.lesson.video_id),
                completed=item.completed,
                locked=item.locked,
            )
            for item in unit_state.lessons
        ],
        materials=materials,
    )


# --- certificates ---------------------------------------------------------------------------


@router.get("/courses/{slug}/certificate")
async def certificate_state(slug: str, user: CurrentUser, session: SessionDep):
    """Whether the student has finished the course (and its certificate code)."""
    from app.models import Certificate
    from app.services import certificates

    course = await load_course(session, teacher_id=user.teacher_id, slug=slug)
    if course is None or not course.is_published:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    cert = await session.scalar(
        select(Certificate).where(
            Certificate.user_id == user.id, Certificate.course_id == course.id
        )
    )
    return {
        "available": cert is not None or await certificates.finished(session, user, course),
        "code": cert.code if cert else None,
    }


@router.post("/courses/{slug}/certificate")
async def send_certificate(slug: str, user: CurrentUser, session: SessionDep):
    """Make the certificate and send it to the student's chat as a PDF."""
    from aiogram.exceptions import TelegramAPIError
    from aiogram.types import BufferedInputFile

    from app.services import certificates

    course = await load_course(session, teacher_id=user.teacher_id, slug=slug)
    if course is None or not course.is_published:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    try:
        cert = await certificates.issue(session, user, course)
    except certificates.NotFinished as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, "course_not_finished") from exc
    bot = bot_for(user.teacher_id)
    sent = False
    if bot is not None:
        pdf = certificates.render_pdf(cert)
        try:
            await bot.send_document(
                user.telegram_id,
                BufferedInputFile(pdf, filename=f"certificate-{cert.code}.pdf"),
                caption=f"🎓 Tabriklaymiz! «{course.title}» kursini tugatdingiz.",
            )
            sent = True
        except TelegramAPIError:
            sent = False
    return {"code": cert.code, "sent": sent}


@router.get("/certificates/{code}", include_in_schema=False)
async def verify_certificate(code: str, session: SessionDep):
    """Public check: is this certificate real?"""
    from app.models import Certificate

    cert = await session.scalar(select(Certificate).where(Certificate.code == code.upper()))
    if cert is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Certificate not found")
    return {
        "valid": True,
        "student": cert.student_name,
        "course": cert.course_title,
        "school": cert.school_name,
        "date": cert.created_at.date().isoformat() if cert.created_at else None,
    }

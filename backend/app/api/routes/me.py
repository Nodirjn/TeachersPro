from fastapi import APIRouter, HTTPException, Request, status
from sqlalchemy import func, select

from app.api.deps import AnyUser, CurrentUser, SessionDep
from app.api.presenters import course_card, user_out
from app.bot.registry import bot_for
from app.models import (
    ActivityProgress,
    Course,
    Enrollment,
    Lesson,
    LessonProgress,
    Unit,
    VocabWord,
)
from app.schemas import AccessRequestIn, CourseCard, ProgressOverview, UserOut, UserUpdate
from app.services import app_access, billing, classes, languages, modules, teachers
from app.services.access import build_outline, load_course
from app.services.progress import skill_scores

router = APIRouter(prefix="/me", tags=["me"])


@router.get("", response_model=UserOut)
async def read_me(user: AnyUser):
    """Also works before approval, so the app can show the waiting screen."""
    return user_out(user)


@router.get("/school")
async def my_school(user: AnyUser, session: SessionDep):
    """The student's school (teacher) and which parts of the app have content there.

    The app hides sections that are empty in this school. Works before approval too,
    so the waiting screen can show the teacher's name.
    """
    teacher = await teachers.teacher_of(session, user)
    decks = dict(
        (
            await session.execute(
                select(VocabWord.deck, func.count(VocabWord.id))
                .where(VocabWord.teacher_id == teacher.id)
                .group_by(VocabWord.deck)
            )
        ).all()
    )
    courses = await session.scalar(
        select(func.count(Course.id)).where(
            Course.teacher_id == teacher.id, Course.is_published.is_(True)
        )
    )
    builtin = teacher.is_default
    from app.models import Collection, CollectionItem, PracticeSet, ReadingMaterial

    books = await session.scalar(
        select(func.count(ReadingMaterial.id)).where(
            ReadingMaterial.teacher_id == teacher.id, ReadingMaterial.active.is_(True)
        )
    )
    sets = await session.scalar(
        select(func.count(PracticeSet.id)).where(
            PracticeSet.teacher_id == teacher.id, PracticeSet.published.is_(True)
        )
    )
    word_collections = await session.scalar(
        select(func.count(Collection.id)).where(
            Collection.teacher_id == teacher.id,
            Collection.published.is_(True),
            Collection.kind != "embed",
        )
    )

    sized = (
        select(CollectionItem.collection_id)
        .group_by(CollectionItem.collection_id)
        .having(func.count(CollectionItem.id) >= 8)
    )
    word_sections = await session.scalar(
        select(func.count(Collection.id)).where(
            Collection.teacher_id == teacher.id,
            Collection.published.is_(True),
            Collection.kind.in_(("word_path", "word_units")),
            Collection.id.in_(sized),
        )
    )
    ui = languages.school_languages(teacher.ui_languages)
    ent = await billing.entitlements(session, teacher)
    await session.commit()
    return {
        "slug": teacher.slug,
        "name": teacher.name,
        "bot_username": teacher.bot_username,
        "is_default": teacher.is_default,
        **teachers.branding(teacher),
        # Languages: the interface ones the student may pick, and what the school teaches.
        "ui_languages": ui,
        "default_language": languages.pick_language(None, ui, teacher.default_language),
        "language": languages.pick_language(user.language, ui, teacher.default_language),
        "target_language": languages.target_info(teacher.target_language),
        # Home-screen sections the teacher switched on.
        "modules": modules.state(teacher),
        # What the subscription allows (the app shows a "closed" screen when not open).
        "billing": {
            "open": ent["platform"].usable,
            "state": ent["platform"].state,
            "ai": ent["ai"].usable,
        },
        "leaderboard_period": teacher.leaderboard_period,
        "features": {
            "courses": bool(courses),
            "beginner1000": decks.get("beginner1000", 0) > 0,
            "enterprise3": decks.get("enterprise3", 0) > 0,
            "speaking": True,
            "gym": builtin,
            "grammar": builtin,
            "verbs": True,
            # What the Extra Practice skills have (the student sees "soon" otherwise).
            "reading_books": books or 0,
            "practice_sets": sets or 0,
            "word_sections": word_collections or 0,
            "detective": builtin,
            "debate": builtin,
            "battle": builtin
            or bool(word_sections)
            or any(decks.get(d, 0) >= 8 for d in ("beginner1000", "enterprise3")),
        },
    }


@router.get("/classes")
async def my_school_classes(user: AnyUser, session: SessionDep):
    """Class names to choose from in the access request (empty = type freely)."""
    if not user.teacher_id:
        return []
    return [c.name for c in await classes.school_classes(session, user.teacher_id)]


@router.patch("", response_model=UserOut)
async def update_me(body: UserUpdate, user: AnyUser, session: SessionDep):
    teacher = await teachers.teacher_of(session, user)
    if body.language not in languages.school_languages(teacher.ui_languages):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "language_not_offered")
    user.language = body.language
    await session.commit()
    await session.refresh(user)
    return user_out(user)


@router.post("/access-request", response_model=UserOut)
async def request_access(
    body: AccessRequestIn, request: Request, user: AnyUser, session: SessionDep
):
    """Send the teachers a request to use the app (the same as answering the bot)."""
    group = body.group
    if user.teacher_id and await classes.school_classes(session, user.teacher_id):
        cls = await classes.find(session, user.teacher_id, group)
        if cls is None:  # the school keeps a list of classes: pick one of them
            raise HTTPException(status.HTTP_409_CONFLICT, "access_group")
        group = cls.name
    try:
        await app_access.submit_request(session, user, body.name, group, bot_for(user.teacher_id))
    except app_access.AccessError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, f"access_{exc}") from exc
    return user_out(user)


async def _my_course_cards(session: SessionDep, user: CurrentUser) -> list[CourseCard]:
    """Courses the user is enrolled in, plus public courses they have started."""
    enrolled = select(Enrollment.course_id).where(Enrollment.user_id == user.id)
    started = (
        select(Unit.course_id)
        .join(Lesson, Lesson.unit_id == Unit.id)
        .join(LessonProgress, LessonProgress.lesson_id == Lesson.id)
        .where(LessonProgress.user_id == user.id)
    )
    course_ids = set(await session.scalars(enrolled)) | set(await session.scalars(started))
    cards: list[CourseCard] = []
    for course_id in sorted(course_ids):
        course = await load_course(session, teacher_id=user.teacher_id, course_id=course_id)
        if course is None or not course.is_published:
            continue
        outline = await build_outline(session, user, course)
        cards.append(course_card(outline))
    return cards


@router.get("/courses", response_model=list[CourseCard])
async def my_courses(user: CurrentUser, session: SessionDep):
    return await _my_course_cards(session, user)


@router.get("/progress", response_model=ProgressOverview)
async def my_progress(user: CurrentUser, session: SessionDep):
    lessons_completed = await session.scalar(
        select(func.count()).where(
            LessonProgress.user_id == user.id, LessonProgress.completed_at.is_not(None)
        )
    )
    activities_completed = await session.scalar(
        select(func.count()).where(
            ActivityProgress.user_id == user.id, ActivityProgress.completed_at.is_not(None)
        )
    )
    return ProgressOverview(
        courses=await _my_course_cards(session, user),
        lessons_completed=lessons_completed or 0,
        activities_completed=activities_completed or 0,
        skills=await skill_scores(session, user),
    )

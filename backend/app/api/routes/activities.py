from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import CurrentUser, SessionDep, SettingsDep
from app.api.routes.lessons import resolve_lesson
from app.models import Activity, ActivityKind, ActivityProgress, User
from app.models.course import GRADED_KINDS
from app.schemas import (
    ActivityDetail,
    FileLinkOut,
    QuestionResultOut,
    SubmitAnswersIn,
    SubmitResultOut,
)
from app.services import progress as progress_service
from app.services.activities import grade, public_payload
from app.services.media import MediaNotConfigured, presigned_file_url

router = APIRouter(prefix="/activities", tags=["activities"])


async def resolve_activity(session: AsyncSession, user: User, activity_id: int) -> Activity:
    activity = await session.get(Activity, activity_id)
    if activity is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Activity not found")
    await resolve_lesson(session, user, activity.lesson_id)  # enforces course + lock rules
    return activity


@router.get("/{activity_id}", response_model=ActivityDetail)
async def get_activity(activity_id: int, user: CurrentUser, session: SessionDep):
    activity = await resolve_activity(session, user, activity_id)
    progress = await session.scalar(
        select(ActivityProgress).where(
            ActivityProgress.user_id == user.id, ActivityProgress.activity_id == activity.id
        )
    )
    done = bool(progress and progress.completed_at)
    return ActivityDetail(
        id=activity.id,
        lesson_id=activity.lesson_id,
        kind=str(activity.kind),
        title=activity.title,
        payload=public_payload(activity),
        completed=done,
        score=round(100 * progress.score) if progress and done else None,
    )


@router.post("/{activity_id}/submit", response_model=SubmitResultOut)
async def submit_answers(
    activity_id: int, body: SubmitAnswersIn, user: CurrentUser, session: SessionDep
):
    activity = await resolve_activity(session, user, activity_id)
    if activity.kind not in GRADED_KINDS:
        raise HTTPException(status.HTTP_409_CONFLICT, "This activity is not auto-graded")
    result = grade(activity, body.answers)
    await progress_service.record_activity(session, user, activity, result.score)
    return SubmitResultOut(
        score=round(100 * result.score),
        correct=result.correct,
        total=result.total,
        results=[
            QuestionResultOut(
                id=r.id, correct=r.correct, answer=r.answer, explanation=r.explanation
            )
            for r in result.results
        ],
    )


@router.post("/{activity_id}/complete", status_code=status.HTTP_204_NO_CONTENT)
async def complete_activity(activity_id: int, user: CurrentUser, session: SessionDep):
    """Mark a non-graded activity (worksheet, speaking, writing) as done."""
    activity = await resolve_activity(session, user, activity_id)
    if activity.kind in GRADED_KINDS:
        raise HTTPException(status.HTTP_409_CONFLICT, "Submit answers to complete this activity")
    await progress_service.record_activity(session, user, activity, 1.0)


@router.get("/{activity_id}/file", response_model=FileLinkOut)
async def get_worksheet_link(
    activity_id: int, user: CurrentUser, session: SessionDep, settings: SettingsDep
):
    """Short-lived download link. Files are never exposed through permanent URLs."""
    activity = await resolve_activity(session, user, activity_id)
    file_key = (activity.payload or {}).get("file_key")
    if activity.kind != ActivityKind.WORKSHEET or not file_key:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No file for this activity")
    try:
        return FileLinkOut(url=presigned_file_url(file_key, settings))
    except MediaNotConfigured as exc:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, "File storage unavailable"
        ) from exc

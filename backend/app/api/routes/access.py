"""Teacher controls for app access: requests to approve, students to remove."""

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select

from app.api.deps import SessionDep
from app.api.routes.gym import require_teacher
from app.bot.registry import bot_for
from app.models import AccessStatus, User, UserRole
from app.services import app_access

router = APIRouter(prefix="/access", tags=["access"])
Teacher = Depends(require_teacher)


def _row(user: User) -> dict:
    return {
        "id": user.id,
        "name": user.display_name or str(user.telegram_id),
        "telegram_name": user.full_name,
        "username": user.username,
        "group": user.group_name,
        "access": str(user.access),
        "requested_at": user.access_requested_at.isoformat() if user.access_requested_at else None,
        "reviewed_at": user.access_reviewed_at.isoformat() if user.access_reviewed_at else None,
    }


@router.get("")
async def list_access(session: SessionDep, teacher: User = Teacher):
    rows = await session.scalars(
        select(User)
        .where(User.role != UserRole.ADMIN, User.teacher_id == teacher.teacher_id)
        .order_by(User.group_name, User.real_name)
    )
    users = list(rows)
    return {
        "pending": [
            _row(u)
            for u in sorted(
                (u for u in users if u.access == AccessStatus.PENDING),
                key=lambda u: u.access_requested_at or u.created_at,
            )
        ],
        "approved": [_row(u) for u in users if u.access == AccessStatus.APPROVED],
        "rejected": [_row(u) for u in users if u.access == AccessStatus.REJECTED],
    }


@router.post("/{user_id}/{action}")
async def change_access(
    user_id: int, action: str, request: Request, session: SessionDep, teacher: User = Teacher
):
    student = await session.get(User, user_id)
    if (
        student is None
        or student.role == UserRole.ADMIN
        or student.teacher_id != teacher.teacher_id
    ):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Student not found")
    bot = bot_for(teacher.teacher_id)
    if action in ("approve", "reject"):
        if not await app_access.decide(session, student, teacher, action == "approve", bot):
            raise HTTPException(status.HTTP_409_CONFLICT, "already_decided")
    elif action == "revoke":
        await app_access.revoke(session, student, teacher, bot)
    else:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown action")
    return _row(student)

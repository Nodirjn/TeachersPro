"""Critical Thinking Gym: activities, submissions, progress and the teacher view."""

from __future__ import annotations

from collections import Counter, defaultdict
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import CurrentUser, SessionDep
from app.core.time import utcnow
from app.models import GymAssignment, GymAttempt, User, UserRole
from app.services import gym, teachers
from app.services import gym_text as tx

router = APIRouter(prefix="/gym", tags=["critical thinking gym"])

STRUGGLE_BELOW = 55  # a dimension average under this is flagged for the teacher
STRONG_FROM = 75


# --- helpers ---------------------------------------------------------------------------


def require_teacher(user: CurrentUser) -> User:
    if user.role != UserRole.ADMIN:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Teachers only")
    return user


async def _require_builtin(session: AsyncSession, user: User) -> None:
    if not await teachers.has_builtin_content(session, user):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not available in this school")


def _set_or_404(activity: str, set_id: str) -> dict:
    try:
        return gym.load_catalog().get(activity, set_id)
    except gym.GymError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc)) from exc


def _apply_overrides(feedback: list[dict], overrides: dict) -> list[dict]:
    out = []
    for item in feedback:
        new = overrides.get(item["key"]) if overrides else None
        out.append({**item, "status": new, "teacher": True} if new else item)
    return out


def _attempt_out(a: GymAttempt, include_answers: bool = True) -> dict:
    out = {
        "id": a.id,
        "activity": a.activity,
        "activity_title": gym.ACTIVITIES[a.activity]["title"],
        "set_id": a.set_id,
        "level": a.level,
        "score": a.score,
        "scores": a.scores,
        "needs_review": a.needs_review and a.reviewed_at is None,
        "reviewed": a.reviewed_at is not None,
        "teacher_comment": a.teacher_comment,
        "created_at": a.created_at.isoformat() if a.created_at else None,
    }
    if include_answers:
        out["answers"] = a.answers
        out["feedback"] = _apply_overrides(a.feedback, a.teacher_overrides or {})
    try:
        raw = gym.load_catalog().get(a.activity, a.set_id)
        out["set_title"] = raw.get("title", a.set_id)
    except gym.GymError:
        out["set_title"] = a.set_id
    return out


def _averages(attempts: list[GymAttempt]) -> dict[str, int]:
    sums: dict[str, list[int]] = defaultdict(list)
    for a in attempts:
        for dim, value in (a.scores or {}).items():
            sums[dim].append(value)
    return {d: round(sum(v) / len(v)) for d, v in sums.items()}


BADGES = (
    ("first_step", "🥾", "First step", "Finish your first activity"),
    ("ladder", "🪜", "Ladder climber", "Finish The Why Ladder"),
    ("five", "🖐️", "Five activities", "Finish 5 different activities"),
    ("all_nine", "🏋️", "Gym master", "Finish all 9 activities"),
    ("reasoner", "🧠", "Strong reasoner", "Average reasoning of 80+"),
    ("examples", "🔎", "Example expert", "Average example score of 80+"),
    ("advanced", "🚀", "Challenge mode", "Finish an advanced set"),
    ("improver", "📈", "Improver", "Improve a score on a second try"),
)


def _badges(attempts: list[GymAttempt], averages: dict[str, int]) -> list[dict]:
    done = {a.activity for a in attempts}
    by_set: dict[str, list[int]] = defaultdict(list)
    for a in sorted(attempts, key=lambda x: x.id):
        by_set[a.set_id].append(a.score)
    earned = {
        "first_step": bool(attempts),
        "ladder": "why_ladder" in done,
        "five": len(done) >= 5,
        "all_nine": len(done) == len(gym.ACTIVITIES),
        "reasoner": averages.get("reasoning", 0) >= 80,
        "examples": averages.get("example", 0) >= 80,
        "advanced": any(a.level == "advanced" for a in attempts),
        "improver": any(len(s) > 1 and max(s[1:]) > s[0] for s in by_set.values()),
    }
    return [
        {"key": k, "emoji": e, "title": t, "text": d, "earned": earned[k]} for k, e, t, d in BADGES
    ]


def _progress(attempts: list[GymAttempt]) -> dict:
    averages = _averages(attempts)
    reasoning_dims = {d: v for d, v in averages.items() if d in gym.DIMENSIONS}
    ranked = sorted(reasoning_dims.items(), key=lambda kv: kv[1], reverse=True)
    recent_levels = [a.level for a in sorted(attempts, key=lambda x: x.id)[-5:]]
    per_activity = {}
    for key in gym.ACTIVITIES:
        mine = [a for a in attempts if a.activity == key]
        per_activity[key] = {
            "attempts": len(mine),
            "best": max((a.score for a in mine), default=None),
            "sets_done": len({a.set_id for a in mine}),
        }
    return {
        "completed": sum(1 for v in per_activity.values() if v["attempts"]),
        "total_activities": len(gym.ACTIVITIES),
        "attempts": len(attempts),
        "average": round(sum(a.score for a in attempts) / len(attempts)) if attempts else None,
        "dimensions": averages,
        "strongest": [d for d, v in ranked[:2] if v >= STRONG_FROM],
        "improve": [d for d, v in ranked[::-1][:2] if v < STRONG_FROM],
        "level": Counter(recent_levels).most_common(1)[0][0] if recent_levels else "beginner",
        "badges": _badges(attempts, averages),
        "activities": per_activity,
    }


async def _user_attempts(session: AsyncSession, user_id: int) -> list[GymAttempt]:
    rows = await session.scalars(
        select(GymAttempt).where(GymAttempt.user_id == user_id).order_by(GymAttempt.id.desc())
    )
    return list(rows)


def _assignment_out(a: GymAssignment, done: bool | None = None) -> dict:
    out = {
        "id": a.id,
        "activity": a.activity,
        "activity_title": gym.ACTIVITIES.get(a.activity, {}).get("title", a.activity),
        "set_id": a.set_id,
        "level": a.level,
        "note": a.note,
        "due": a.due.isoformat() if a.due else None,
    }
    if done is not None:
        out["done"] = done
    return out


# --- student ------------------------------------------------------------------------------


@router.get("")
async def gym_home(user: CurrentUser, session: SessionDep):
    await _require_builtin(session, user)
    catalog = gym.load_catalog()
    attempts = await _user_attempts(session, user.id)
    progress = _progress(attempts)
    done_sets = {a.set_id for a in attempts}
    assignments = list(
        await session.scalars(
            select(GymAssignment)
            .where(GymAssignment.active.is_(True), GymAssignment.teacher_id == user.teacher_id)
            .order_by(GymAssignment.id.desc())
        )
    )
    return {
        "activities": [
            {
                "key": key,
                "number": meta["n"],
                "title": meta["title"],
                "dimensions": meta["dims"],
                "sets": [
                    {**gym.set_summary(raw), "done": raw["id"] in done_sets}
                    for raw in catalog.sets[key].values()
                ],
                **progress["activities"][key],
            }
            for key, meta in gym.ACTIVITIES.items()
        ],
        "assignments": [
            _assignment_out(
                a,
                done=any(
                    t.activity == a.activity and (a.set_id is None or t.set_id == a.set_id)
                    for t in attempts
                ),
            )
            for a in assignments
        ],
        "progress": {
            k: progress[k]
            for k in ("completed", "total_activities", "attempts", "average", "level")
        },
        "is_teacher": user.role == UserRole.ADMIN,
    }


@router.get("/progress")
async def my_progress(user: CurrentUser, session: SessionDep):
    attempts = await _user_attempts(session, user.id)
    return {
        **_progress(attempts),
        "history": [_attempt_out(a, include_answers=False) for a in attempts[:50]],
    }


@router.get("/sets/{activity}/{set_id}")
async def get_set(activity: str, set_id: str, user: CurrentUser, session: SessionDep):
    await _require_builtin(session, user)
    raw = _set_or_404(activity, set_id)
    last = (
        await session.scalars(
            select(GymAttempt)
            .where(GymAttempt.user_id == user.id, GymAttempt.set_id == set_id)
            .order_by(GymAttempt.id.desc())
        )
    ).first()
    return {**gym.public_set(activity, raw), "last_attempt_id": last.id if last else None}


class SubmitIn(BaseModel):
    answers: dict = Field(default_factory=dict)


@router.post("/sets/{activity}/{set_id}/attempts")
async def submit(
    activity: str, set_id: str, body: SubmitIn, user: CurrentUser, session: SessionDep
):
    await _require_builtin(session, user)
    raw = _set_or_404(activity, set_id)
    try:
        graded = gym.grade(activity, raw, body.answers)
    except gym.GymError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    attempt = GymAttempt(
        user_id=user.id,
        activity=activity,
        set_id=set_id,
        level=raw["level"],
        answers=body.answers,
        feedback=[c.as_dict() for c in graded.checks],
        scores=graded.dims,
        score=graded.score,
        needs_review=graded.needs_review,
        teacher_comment="",
        teacher_overrides={},
    )
    session.add(attempt)
    await session.commit()
    await session.refresh(attempt)
    return {**_attempt_out(attempt), "reveal": gym.reveal(activity, raw)}


async def _visible_attempt(attempt_id: int, user: User, session: AsyncSession) -> GymAttempt:
    attempt = await session.get(GymAttempt, attempt_id)
    # Students only ever see their own answers; teachers see their own students'.
    if attempt is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Attempt not found")
    if attempt.user_id != user.id:
        owner = await session.get(User, attempt.user_id)
        if user.role != UserRole.ADMIN or owner is None or owner.teacher_id != user.teacher_id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Attempt not found")
    return attempt


@router.get("/attempts/{attempt_id}")
async def get_attempt(attempt_id: int, user: CurrentUser, session: SessionDep):
    attempt = await _visible_attempt(attempt_id, user, session)
    out = _attempt_out(attempt)
    try:
        raw = gym.load_catalog().get(attempt.activity, attempt.set_id)
        out["set"] = gym.public_set(attempt.activity, raw)
        out["reveal"] = gym.reveal(attempt.activity, raw)
    except gym.GymError:
        out["set"] = None
        out["reveal"] = None
    return out


# --- teacher ----------------------------------------------------------------------------------

Teacher = Depends(require_teacher)


@router.get("/teacher/overview")
async def teacher_overview(session: SessionDep, teacher: User = Teacher):
    rows = (
        await session.execute(
            select(GymAttempt, User)
            .join(User, User.id == GymAttempt.user_id)
            .where(User.teacher_id == teacher.teacher_id)
            .order_by(GymAttempt.id.desc())
        )
    ).all()
    by_user: dict[int, list[GymAttempt]] = defaultdict(list)
    users: dict[int, User] = {}
    for attempt, person in rows:
        by_user[person.id].append(attempt)
        users[person.id] = person
    students = []
    for uid, attempts in by_user.items():
        averages = _averages(attempts)
        flags = []
        if (
            averages.get("explanation", 100) < STRUGGLE_BELOW
            or averages.get("reasoning", 100) < STRUGGLE_BELOW
        ):
            flags.append("justification")
        if averages.get("example", 100) < STRUGGLE_BELOW:
            flags.append("examples")
        if averages.get("evaluation", 100) < STRUGGLE_BELOW:
            flags.append("evaluation")
        person = users[uid]
        students.append(
            {
                "id": uid,
                "name": person.full_name
                or (f"@{person.username}" if person.username else str(person.telegram_id)),
                "attempts": len(attempts),
                "activities": len({a.activity for a in attempts}),
                "average": round(sum(a.score for a in attempts) / len(attempts)),
                "dimensions": averages,
                "flags": flags,
                "to_review": sum(1 for a in attempts if a.needs_review and a.reviewed_at is None),
                "last": attempts[0].created_at.isoformat() if attempts[0].created_at else None,
            }
        )
    students.sort(key=lambda s: (-s["to_review"], s["name"].lower()))  # type: ignore[attr-defined, operator]
    all_attempts = [a for a, _ in rows]
    per_activity = {
        key: {
            "title": meta["title"],
            "students": len({a.user_id for a in all_attempts if a.activity == key}),
            "attempts": sum(1 for a in all_attempts if a.activity == key),
            "average": (
                round(sum(a.score for a in all_attempts if a.activity == key) / n)
                if (n := sum(1 for a in all_attempts if a.activity == key))
                else None
            ),
        }
        for key, meta in gym.ACTIVITIES.items()
    }
    assignments = await session.scalars(
        select(GymAssignment)
        .where(GymAssignment.active.is_(True), GymAssignment.teacher_id == teacher.teacher_id)
        .order_by(GymAssignment.id.desc())
    )
    builtin = await teachers.has_builtin_content(session, teacher)
    return {
        "class": {
            "students": len(students),
            "attempts": len(all_attempts),
            "dimensions": _averages(all_attempts),
            "activities": per_activity,
            "struggling": {
                "justification": [s["name"] for s in students if "justification" in s["flags"]],  # type: ignore[operator]
                "examples": [s["name"] for s in students if "examples" in s["flags"]],  # type: ignore[operator]
                "evaluation": [s["name"] for s in students if "evaluation" in s["flags"]],  # type: ignore[operator]
            },
            "to_review": sum(s["to_review"] for s in students),
        },
        "students": students,
        "assignments": [_assignment_out(a) for a in assignments],
        "catalog": {
            key: [gym.set_summary(raw) for raw in gym.load_catalog().sets[key].values()]
            for key in gym.ACTIVITIES
        }
        if builtin
        else {},
    }


@router.get("/teacher/students/{user_id}")
async def teacher_student(user_id: int, session: SessionDep, teacher: User = Teacher):
    person = await session.get(User, user_id)
    if person is None or person.teacher_id != teacher.teacher_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Student not found")
    attempts = await _user_attempts(session, user_id)
    progress = _progress(attempts)
    # Development over time: scores in the order they were made.
    timeline = [
        {
            "id": a.id,
            "date": a.created_at.isoformat() if a.created_at else None,
            "score": a.score,
            "activity": a.activity,
        }
        for a in reversed(attempts)
    ]
    return {
        "student": {
            "id": person.id,
            "name": person.full_name or person.username or str(person.telegram_id),
        },
        "progress": progress,
        "timeline": timeline,
        "attempts": [_attempt_out(a) for a in attempts],
    }


class ReviewIn(BaseModel):
    comment: str = Field(default="", max_length=2000)
    overrides: dict[str, str] = Field(default_factory=dict)


@router.post("/teacher/attempts/{attempt_id}/review")
async def review_attempt(
    attempt_id: int, body: ReviewIn, session: SessionDep, teacher: User = Teacher
):
    attempt = await _visible_attempt(attempt_id, teacher, session)
    keys = {item["key"] for item in attempt.feedback}
    overrides = {k: v for k, v in body.overrides.items() if k in keys and v in tx.STATUS_SCORE}
    attempt.teacher_comment = body.comment.strip()
    attempt.teacher_overrides = overrides
    attempt.reviewed_at = utcnow()
    attempt.reviewed_by = teacher.id
    await session.commit()
    return _attempt_out(attempt)


class AssignmentIn(BaseModel):
    activity: str
    set_id: str | None = None
    note: str = Field(default="", max_length=500)
    due: date | None = None


@router.post("/teacher/assignments", status_code=status.HTTP_201_CREATED)
async def create_assignment(body: AssignmentIn, session: SessionDep, teacher: User = Teacher):
    await _require_builtin(session, teacher)
    if body.activity not in gym.ACTIVITIES:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Unknown activity")
    level = None
    if body.set_id:
        level = _set_or_404(body.activity, body.set_id)["level"]
    assignment = GymAssignment(
        teacher_id=teacher.teacher_id,
        activity=body.activity,
        set_id=body.set_id or None,
        level=level,
        note=body.note.strip(),
        due=body.due,
        created_by=teacher.id,
        active=True,
    )
    session.add(assignment)
    await session.commit()
    await session.refresh(assignment)
    return _assignment_out(assignment)


@router.delete("/teacher/assignments/{assignment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_assignment(assignment_id: int, session: SessionDep, teacher: User = Teacher):
    assignment = await session.get(GymAssignment, assignment_id)
    if assignment is None or assignment.teacher_id != teacher.teacher_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Assignment not found")
    assignment.active = False
    await session.commit()

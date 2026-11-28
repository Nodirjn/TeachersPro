"""Sections of the app (the home-screen tiles) that a school can switch on or off.

A switched-off section disappears from the Mini App and its API answers 404, so it
can't be reached with an old link either. Missing keys mean "on".
"""

from __future__ import annotations

from fastapi import Depends, HTTPException, status

from app.api.deps import CurrentUser, SessionDep
from app.models import Teacher

MODULES: dict[str, str] = {
    "courses": "Kurslar",
    "extra_practice": "Extra Practice",
    "daily_task": "Daily Task",
    "marathons": "Marafonlar",
    "games": "O‘yinlar",
    "progress": "Mening natijam",
    "leaderboard": "Reyting",
    "resources": "Resurslar",
    "reading": "Reading",
}
ALWAYS_ON = {"courses", "progress"}  # the core of the app


class ModuleError(ValueError):
    pass


def enabled(teacher: Teacher, key: str) -> bool:
    if key in ALWAYS_ON:
        return True
    return bool((teacher.modules or {}).get(key, True))


def state(teacher: Teacher) -> dict[str, bool]:
    return {key: enabled(teacher, key) for key in MODULES}


def update(teacher: Teacher, changes: dict[str, bool]) -> None:
    unknown = set(changes) - set(MODULES)
    if unknown:
        raise ModuleError(f"unknown sections: {', '.join(sorted(unknown))}")
    current = dict(teacher.modules or {})
    for key, on in changes.items():
        if key in ALWAYS_ON:
            continue
        current[key] = bool(on)
    teacher.modules = current  # a new dict so SQLAlchemy sees the change


def require(key: str):
    """A route dependency: 404 when the student's school switched this section off."""

    async def check(user: CurrentUser, session: SessionDep) -> None:
        from app.services import teachers

        teacher = await teachers.teacher_of(session, user)
        if not enabled(teacher, key):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "section_off")

    return Depends(check)

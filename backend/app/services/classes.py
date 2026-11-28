"""Classes of a school: names, invite links and moving students between them."""

from __future__ import annotations

import secrets

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AccessStatus, ReadingAssignment, SchoolClass, Teacher, User, UserRole

NAME_MAX = 32


class ClassError(ValueError):
    pass


def clean_name(name: str) -> str:
    name = " ".join((name or "").split())
    if not name or len(name) > NAME_MAX or name.startswith("/"):
        raise ClassError("Sinf nomi 1-32 belgidan iborat bo'lishi kerak")
    return name


def invite_link(teacher: Teacher, cls: SchoolClass) -> str:
    if not teacher.bot_username:
        return ""
    return f"https://t.me/{teacher.bot_username}?start=c_{cls.invite_code}"


async def school_classes(session: AsyncSession, teacher_id: int) -> list[SchoolClass]:
    return list(
        await session.scalars(
            select(SchoolClass)
            .where(SchoolClass.teacher_id == teacher_id)
            .order_by(SchoolClass.name)
        )
    )


async def find(session: AsyncSession, teacher_id: int, name: str) -> SchoolClass | None:
    """A class by name, ignoring case and extra spaces (what students type)."""
    wanted = " ".join((name or "").split()).casefold()
    for cls in await school_classes(session, teacher_id):
        if cls.name.casefold() == wanted:
            return cls
    return None


async def by_code(session: AsyncSession, code: str) -> SchoolClass | None:
    return await session.scalar(select(SchoolClass).where(SchoolClass.invite_code == code))


async def create(session: AsyncSession, teacher_id: int, name: str) -> SchoolClass:
    name = clean_name(name)
    if await find(session, teacher_id, name):
        raise ClassError("Bunday sinf bor")
    cls = SchoolClass(
        teacher_id=teacher_id, name=name, invite_code=secrets.token_hex(5), auto_approve=False
    )
    session.add(cls)
    await session.commit()
    await session.refresh(cls)
    return cls


async def rename(session: AsyncSession, cls: SchoolClass, name: str) -> SchoolClass:
    name = clean_name(name)
    other = await find(session, cls.teacher_id, name)
    if other is not None and other.id != cls.id:
        raise ClassError("Bunday sinf bor")
    old = cls.name
    cls.name = name
    # Students and reading tasks follow the class to its new name.
    await session.execute(
        update(User)
        .where(User.teacher_id == cls.teacher_id, User.group_name == old)
        .values(group_name=name)
    )
    await session.execute(
        update(ReadingAssignment)
        .where(ReadingAssignment.teacher_id == cls.teacher_id, ReadingAssignment.group_name == old)
        .values(group_name=name)
    )
    await session.commit()
    return cls


async def counts(session: AsyncSession, teacher_id: int) -> dict[str, dict[str, int]]:
    rows = await session.execute(
        select(User.group_name, User.access, func.count(User.id))
        .where(User.teacher_id == teacher_id, User.role != UserRole.ADMIN)
        .group_by(User.group_name, User.access)
    )
    out: dict[str, dict[str, int]] = {}
    for group, access, n in rows:
        item = out.setdefault(group or "", {"approved": 0, "pending": 0, "other": 0})
        key = (
            "approved"
            if access == AccessStatus.APPROVED
            else ("pending" if access == AccessStatus.PENDING else "other")
        )
        item[key] += n
    return out


async def move(
    session: AsyncSession, teacher_id: int, user_ids: list[int], cls: SchoolClass | None
) -> int:
    result = await session.execute(
        update(User)
        .where(User.teacher_id == teacher_id, User.id.in_(user_ids or [0]))
        .values(group_name=cls.name if cls else "")
    )
    await session.commit()
    return result.rowcount or 0  # type: ignore[attr-defined]

"""A short history of what admins did in the panel ("Faoliyat tarixi")."""

from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time import utcnow
from app.models import AuditLog

# Human-readable names of the actions, shown in the panel.
ACTIONS = {
    "access.approve": "Ilovaga kirish tasdiqlandi",
    "access.reject": "Ilovaga kirish rad etildi",
    "access.revoke": "Ilovadan chiqarildi",
    "course.grant": "Kursga kirish berildi",
    "course.revoke": "Kursdan olib tashlandi",
    "course_request.approve": "Kurs so‘rovi tasdiqlandi",
    "course_request.reject": "Kurs so‘rovi rad etildi",
    "class.create": "Sinf yaratildi",
    "class.update": "Sinf o‘zgartirildi",
    "class.delete": "Sinf o‘chirildi",
    "class.move": "O‘quvchi boshqa sinfga o‘tkazildi",
    "announcement.send": "E’lon yuborildi",
    "speaking.review": "Speaking baholandi",
    "gym.review": "Gym javobi tekshirildi",
    "settings.update": "Sozlamalar o‘zgartirildi",
    "branding.update": "Ilova ko‘rinishi o‘zgartirildi",
    "teacher.create": "Yangi ustoz qo‘shildi",
    "teacher.update": "Ustoz ma’lumoti o‘zgartirildi",
    "reading.material": "Reading kitobi o‘zgartirildi",
    "reading.assign": "Reading vazifasi berildi",
    "content.course": "Kurs tahrirlandi",
    "content.unit": "Unit tahrirlandi",
    "content.lesson": "Dars tahrirlandi",
    "content.activity": "Mashq tahrirlandi",
    "content.vocab": "Lug‘at yuklandi",
    "content.topic": "Speaking mavzusi o‘zgartirildi",
}


async def record(
    session: AsyncSession,
    actor_id: int,
    teacher_id: int | None,
    action: str,
    summary: str = "",
    **details: Any,
) -> None:
    session.add(
        AuditLog(
            teacher_id=teacher_id,
            actor_id=actor_id,
            action=action,
            summary=summary[:500],
            details={k: v for k, v in details.items() if v is not None},
            created_at=utcnow(),
        )
    )
    await session.commit()


async def recent(
    session: AsyncSession,
    teacher_ids: list[int] | None,
    limit: int = 200,
    before: int | None = None,
) -> list[AuditLog]:
    query = select(AuditLog).order_by(AuditLog.id.desc()).limit(limit)
    if teacher_ids is not None:
        query = query.where(AuditLog.teacher_id.in_(teacher_ids))
    if before:
        query = query.where(AuditLog.id < before)
    return list(await session.scalars(query))


def out(row: AuditLog, names: dict[int, str], schools: dict[int, str]) -> dict[str, Any]:
    return {
        "id": row.id,
        "at": row.created_at.isoformat(),
        "actor_id": row.actor_id,
        "actor": names.get(row.actor_id, str(row.actor_id)),
        "school": schools.get(row.teacher_id or 0, ""),
        "action": row.action,
        "label": ACTIONS.get(row.action, row.action),
        "summary": row.summary,
    }

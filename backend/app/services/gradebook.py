"""The gradebook: one row per student of a class, one column per unit / reading task."""

from __future__ import annotations

import csv
import io
from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Course,
    Lesson,
    LessonProgress,
    ReadingAssignment,
    ReadingProgress,
    Unit,
)
from app.services import admin_stats, reading


async def build(session: AsyncSession, teacher_id: int, group: str) -> dict:
    rows = [
        r
        for r in await admin_stats.school_students(session, teacher_id)
        if r["access"] == "approved" and (not group or r["group"] == group)
    ]
    ids = [r["id"] for r in rows]

    # Units of the courses this class works in, and lessons done per student and unit.
    done: dict[int, dict[int, int]] = defaultdict(dict)  # user -> unit -> lessons done
    for user_id, unit_id, n in (
        await session.execute(
            select(LessonProgress.user_id, Lesson.unit_id, LessonProgress.id)
            .join(Lesson, Lesson.id == LessonProgress.lesson_id)
            .where(LessonProgress.user_id.in_(ids or [0]), LessonProgress.completed_at.is_not(None))
        )
    ).all():
        done[user_id][unit_id] = done[user_id].get(unit_id, 0) + 1
        _ = n
    unit_ids = {u for per in done.values() for u in per}
    units = (
        await session.execute(
            select(Unit.id, Unit.number, Course.title, Course.id)
            .join(Course, Course.id == Unit.course_id)
            .where(Unit.id.in_(unit_ids or {0}), Course.teacher_id == teacher_id)
            .order_by(Course.position, Course.id, Unit.position, Unit.number)
        )
    ).all()
    lesson_counts: dict[int, int] = defaultdict(int)
    for unit_id in await session.scalars(
        select(Lesson.unit_id).where(Lesson.unit_id.in_(unit_ids or {0}))
    ):
        lesson_counts[unit_id] += 1

    # Reading tasks of this class (or of its students one by one).
    tasks = [
        a
        for a in (
            await session.scalars(
                select(ReadingAssignment)
                .where(
                    ReadingAssignment.teacher_id == teacher_id,
                    ReadingAssignment.active.is_(True),
                    ReadingAssignment.self_chosen.is_(False),
                )
                .order_by(ReadingAssignment.id)
            )
        ).unique()
        if (group and a.group_name == group) or (a.student_id in ids)
    ]
    progress = {
        (p.assignment_id, p.user_id): p
        for p in await session.scalars(
            select(ReadingProgress).where(
                ReadingProgress.assignment_id.in_([a.id for a in tasks] or [0])
            )
        )
    }

    columns = [
        {"key": f"u{uid}", "label": f"{course} · U{number}", "kind": "unit"}
        for uid, number, course, _ in units
    ] + [
        {
            "key": f"r{a.id}",
            "label": f"📖 {reading.display_title(a.material.title)} ({a.start_page}-{a.end_page})",
            "kind": "reading",
        }
        for a in tasks
    ]
    out_rows = []
    for r in rows:
        cells: dict[str, dict] = {}
        for uid, *_ in units:
            total = lesson_counts.get(uid, 0)
            d = done.get(r["id"], {}).get(uid, 0)
            cells[f"u{uid}"] = {
                "value": round(100 * d / total) if total else 0,
                "text": f"{d}/{total}",
            }
        for a in tasks:
            if a.student_id is not None and a.student_id != r["id"]:
                continue
            p = progress.get((a.id, r["id"]))
            info = reading.progress_out(a, p)
            cells[f"r{a.id}"] = {
                "status": info["status"],
                "text": f"{info['pages_viewed']}/{info['pages_total']}",
            }
        out_rows.append(
            {
                "student": {"id": r["id"], "name": r["name"], "group": r["group"]},
                "last_seen_at": r["last_seen_at"],
                "lessons_done": r["lessons_done"],
                "word_path_days": r["word_path_days"],
                "speaking_average": r["speaking_average"],
                "gym_average": r["gym_average"],
                "critical_stars": r["critical_stars"],
                "cells": cells,
            }
        )
    out_rows.sort(key=lambda x: x["student"]["name"].lower())
    return {"group": group, "columns": columns, "rows": out_rows}


STATUS_TEXT = {
    "completed": "bajardi",
    "in_progress": "o'qiyapti",
    "assigned": "boshlamagan",
    "overdue": "muddati o'tdi",
}


def to_csv(data: dict) -> str:
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(
        [
            "O'quvchi",
            "Sinf",
            *(c["label"] for c in data["columns"]),
            "Darslar",
            "Beginner 1000 kunlari",
            "Speaking o'rtacha",
            "Gym o'rtacha %",
            "Yulduzlar",
        ]
    )
    for r in data["rows"]:
        cells = []
        for c in data["columns"]:
            cell = r["cells"].get(c["key"])
            if cell is None:
                cells.append("")
            elif c["kind"] == "unit":
                cells.append(f"{cell['value']}% ({cell['text']})")
            else:
                cells.append(f"{STATUS_TEXT.get(cell['status'], cell['status'])} ({cell['text']})")
        w.writerow(
            [
                r["student"]["name"],
                r["student"]["group"],
                *cells,
                r["lessons_done"],
                r["word_path_days"],
                r["speaking_average"] if r["speaking_average"] is not None else "",
                r["gym_average"] if r["gym_average"] is not None else "",
                r["critical_stars"],
            ]
        )
    return "\ufeff" + out.getvalue()

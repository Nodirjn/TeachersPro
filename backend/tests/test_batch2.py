"""Reminders, the weekly report, certificates and the gradebook."""

from datetime import UTC, datetime, timedelta

from app.core.config import get_settings
from app.models import Course
from app.services import reminders
from app.services.users import get_by_telegram_id
from tests.conftest import login


async def lesson_ids(session, course_id: int) -> list[int]:
    from sqlalchemy import select

    from app.models import Lesson, Unit

    rows = await session.scalars(
        select(Lesson.id)
        .join(Unit, Unit.id == Lesson.unit_id)
        .where(Unit.course_id == course_id)
        .order_by(Unit.position, Unit.number, Lesson.position, Lesson.number)
    )
    return list(rows)


async def admin(client):
    res = await client.post("/api/v1/admin/auth/dev", json={"telegram_id": 999})
    client.headers["Authorization"] = f"Bearer {res.json()['access_token']}"
    return (await client.get("/api/v1/admin/me")).json()["schools"][0]["id"]


async def test_inactivity_nudges_and_weekly_report(client, session, session_factory):
    await login(client, telegram_id=9001, name="Sleepy")
    await login(client, telegram_id=9002, name="Busy")
    sleepy = await get_by_telegram_id(session, 9001)
    busy = await get_by_telegram_id(session, 9002)
    monday = datetime(2026, 11, 16, 6, 0, tzinfo=UTC)  # 11:00 in Tashkent
    sleepy.last_seen_at = monday - timedelta(days=4)
    busy.last_seen_at = monday - timedelta(hours=2)
    await session.commit()

    sent = []

    def sender_for(_):
        async def send(chat_id, text, markup):
            sent.append((chat_id, text))
            return True

        return send

    totals = await reminders.run_once(session_factory, get_settings(), sender_for, now=monday)
    assert totals["inactive"] == 1 and totals["weekly"] >= 1  # every admin of the school
    assert sent[0][0] == 9001 and "4 kundan" in sent[0][1]
    report = next(t for c, t in sent if c == 999)
    assert "Haftalik hisobot" in report and "Sleepy" in report

    # Nothing is sent twice.
    again = await reminders.run_once(session_factory, get_settings(), sender_for, now=monday)
    assert again == {"inactive": 0, "reading_due": 0, "weekly": 0, "billing": 0}

    # A school can switch them off.
    sid = await admin(client)
    await client.patch(
        f"/api/v1/admin/schools/{sid}/settings",
        json={"reminders_enabled": False, "weekly_report": False},
    )
    sleepy.last_seen_at = monday - timedelta(days=10)
    await session.commit()
    off = await reminders.run_once(
        session_factory, get_settings(), sender_for, now=monday + timedelta(days=7)
    )
    assert off == {"inactive": 0, "reading_due": 0, "weekly": 0, "billing": 0}


async def test_certificate_only_for_a_finished_course(client, session):
    from sqlalchemy import select

    await login(client, telegram_id=9101, name="Grad")
    res = await client.get("/api/v1/courses/grammar-essentials/certificate")
    assert res.status_code == 200 and res.json()["available"] is False
    assert (await client.post("/api/v1/courses/grammar-essentials/certificate")).status_code == 409

    # Finish every lesson of the free course.
    course = await session.scalar(select(Course).where(Course.slug == "grammar-essentials"))
    for lesson_id in await lesson_ids(session, course.id):
        await client.post(f"/api/v1/lessons/{lesson_id}/complete")
    assert (await client.get("/api/v1/courses/grammar-essentials/certificate")).json()["available"]
    issued = (await client.post("/api/v1/courses/grammar-essentials/certificate")).json()
    assert len(issued["code"]) == 8 and issued["sent"] is False  # no bot in tests
    check = (await client.get(f"/api/v1/certificates/{issued['code']}")).json()
    assert check["valid"] and check["student"] == "Grad"

    user = await get_by_telegram_id(session, 9101)
    sid = await admin(client)
    pdf = await client.get(
        f"/api/v1/admin/schools/{sid}/students/{user.id}/certificates/{course.id}"
    )
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")


async def test_gradebook_for_a_class(client, session):
    await login(client, telegram_id=9201, name="Ali")
    user = await get_by_telegram_id(session, 9201)
    user.group_name = "5-A"
    await session.commit()
    from sqlalchemy import select

    course = await session.scalar(select(Course).where(Course.slug == "grammar-essentials"))
    first = (await lesson_ids(session, course.id))[0]
    await client.post(f"/api/v1/lessons/{first}/complete")

    sid = await admin(client)
    data = (await client.get(f"/api/v1/admin/schools/{sid}/gradebook?group=5-A")).json()
    assert [r["student"]["name"] for r in data["rows"]] == ["Ali"]
    assert data["columns"] and data["columns"][0]["kind"] == "unit"
    cell = data["rows"][0]["cells"][data["columns"][0]["key"]]
    assert cell["value"] > 0
    csv = await client.get(f"/api/v1/admin/schools/{sid}/gradebook?group=5-A&format=csv")
    assert csv.text.startswith("﻿") and "Ali" in csv.text


async def test_unknown_last_visit_gets_no_nudge(client, session, session_factory):
    await login(client, telegram_id=9301, name="New")
    user = await get_by_telegram_id(session, 9301)
    user.last_seen_at = None
    user.created_at = datetime(2026, 10, 1, tzinfo=UTC)
    await session.commit()
    sent = []

    def sender_for(_):
        async def send(chat_id, text, markup):
            sent.append(chat_id)
            return True

        return send

    tuesday = datetime(2026, 11, 17, 6, 0, tzinfo=UTC)
    await reminders.run_once(session_factory, get_settings(), sender_for, now=tuesday)
    assert 9301 not in sent

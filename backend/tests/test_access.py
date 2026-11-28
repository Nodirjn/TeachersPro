"""End-to-end access rules through the public API."""

from datetime import timedelta

from sqlalchemy import select

from app.core.time import utcnow
from app.models import Course, Enrollment, User
from app.services import enrollments
from tests.conftest import login


async def _lessons(client, slug="enterprise-a2"):
    course = (await client.get(f"/api/v1/courses/{slug}")).json()
    lessons = []
    for unit in course["units"]:
        lessons += (await client.get(f"/api/v1/units/{unit['id']}")).json()["lessons"]
    return course, lessons


async def _grant(session, telegram_id: int, days: int | None = 90):
    user = await session.scalar(select(User).where(User.telegram_id == telegram_id))
    course = await session.scalar(select(Course).where(Course.slug == "enterprise-a2"))
    return await enrollments.grant(session, user, course, days)


async def test_requires_authentication(client):
    assert (await client.get("/api/v1/courses")).status_code == 401


async def test_catalog_shows_access_state(client):
    await login(client)
    courses = {c["slug"]: c for c in (await client.get("/api/v1/courses")).json()}
    assert courses["enterprise-a2"]["access_state"] == "none"
    assert courses["grammar-essentials"]["access_state"] == "public"


async def test_private_course_is_closed_except_free_preview(client):
    await login(client)
    _, lessons = await _lessons(client)
    preview, second = lessons[0], lessons[1]
    assert not preview["locked"]
    assert (await client.get(f"/api/v1/lessons/{preview['id']}")).status_code == 200

    response = await client.get(f"/api/v1/lessons/{second['id']}")
    assert response.status_code == 403
    assert response.json()["detail"] == "course_access_required"


async def test_enrollment_request_and_approval(client, session):
    await login(client)
    response = await client.post("/api/v1/courses/enterprise-a2/enrollment-requests")
    assert response.status_code == 201
    again = await client.post("/api/v1/courses/enterprise-a2/enrollment-requests")
    assert again.json()["id"] == response.json()["id"]  # no duplicates

    course = (await client.get("/api/v1/courses/enterprise-a2")).json()
    assert course["access_state"] == "pending"

    await _grant(session, 1001)
    course = (await client.get("/api/v1/courses/enterprise-a2")).json()
    assert course["access_state"] == "enrolled"
    assert course["enrollment"]["month_total"] == 3
    assert course["enrollment"]["month_current"] == 1


async def test_public_course_does_not_take_requests(client):
    await login(client)
    response = await client.post("/api/v1/courses/grammar-essentials/enrollment-requests")
    assert response.status_code == 409


async def test_sequential_lessons_unlock_in_order(client, session):
    await login(client)
    await _grant(session, 1001)
    _, lessons = await _lessons(client)
    first, second = lessons[0], lessons[1]
    assert not first["locked"] and second["locked"]

    blocked = await client.get(f"/api/v1/lessons/{second['id']}")
    assert blocked.json()["detail"] == "lesson_locked"

    done = await client.post(f"/api/v1/lessons/{first['id']}/complete")
    assert done.json()["completed"] is True

    _, lessons = await _lessons(client)
    assert not lessons[1]["locked"]
    course = (await client.get("/api/v1/courses/enterprise-a2")).json()
    assert course["completed_lessons"] == 1
    assert course["next_lesson_id"] == lessons[1]["id"]


async def test_expired_and_revoked_enrollments_lose_access(client, session):
    await login(client)
    enrollment = await _grant(session, 1001)
    _, lessons = await _lessons(client)
    lesson_id = lessons[1]["id"]
    await client.post(f"/api/v1/lessons/{lessons[0]['id']}/complete")
    assert (await client.get(f"/api/v1/lessons/{lesson_id}")).status_code == 200

    enrollment = await session.get(Enrollment, enrollment.id)
    enrollment.expires_at = utcnow() - timedelta(minutes=1)
    await session.commit()
    assert (await client.get(f"/api/v1/lessons/{lesson_id}")).status_code == 403
    course = (await client.get("/api/v1/courses/enterprise-a2")).json()
    assert course["access_state"] == "expired"

    await _grant(session, 1001, days=30)  # renewal restores access
    assert (await client.get(f"/api/v1/lessons/{lesson_id}")).status_code == 200

    user = await session.scalar(select(User).where(User.telegram_id == 1001))
    course_row = await session.scalar(select(Course).where(Course.slug == "enterprise-a2"))
    await enrollments.revoke(session, user, course_row)
    assert (await client.get(f"/api/v1/lessons/{lesson_id}")).status_code == 403


async def test_admin_from_config_sees_everything(client):
    await login(client, telegram_id=999, name="Laylo")
    me = (await client.get("/api/v1/me")).json()
    assert me["role"] == "admin"
    _, lessons = await _lessons(client)
    assert not any(lesson["locked"] for lesson in lessons)


async def test_quiz_hides_answers_and_grades_on_server(client):
    await login(client)
    _, lessons = await _lessons(client, "grammar-essentials")
    lesson = (await client.get(f"/api/v1/lessons/{lessons[0]['id']}")).json()
    activity_id = lesson["activities"][0]["id"]

    activity = (await client.get(f"/api/v1/activities/{activity_id}")).json()
    for question in activity["payload"]["questions"]:
        assert "answer" not in question and "explanation" not in question

    result = (
        await client.post(
            f"/api/v1/activities/{activity_id}/submit", json={"answers": {"q1": 1, "q2": 1}}
        )
    ).json()
    assert (result["correct"], result["total"], result["score"]) == (1, 2, 50)
    assert result["results"][1]["explanation"]

    progress = (await client.get("/api/v1/me/progress")).json()
    assert progress["skills"]["grammar"] == 50
    assert progress["activities_completed"] == 1


async def test_watch_progress_completes_lesson(client, session):
    lesson_row = None
    from app.models import Lesson  # local: only this test needs to tweak a lesson

    await login(client)
    _, lessons = await _lessons(client, "grammar-essentials")
    lesson_row = await session.get(Lesson, lessons[0]["id"])
    lesson_row.video_provider, lesson_row.video_id, lesson_row.duration_seconds = (
        "youtube",
        "abc",
        100,
    )
    await session.commit()

    url = f"/api/v1/lessons/{lesson_row.id}/progress"
    first = (await client.post(url, json={"position_seconds": 50, "watched_seconds": 50})).json()
    assert first["completed"] is False
    back = (await client.post(url, json={"position_seconds": 10, "watched_seconds": 20})).json()
    assert back["watched_seconds"] == 50  # never decreases
    done = (await client.post(url, json={"position_seconds": 95, "watched_seconds": 92})).json()
    assert done["completed"] is True

    detail = (await client.get(f"/api/v1/lessons/{lesson_row.id}")).json()
    assert detail["playback"] == {"provider": "youtube", "video_id": "abc"}

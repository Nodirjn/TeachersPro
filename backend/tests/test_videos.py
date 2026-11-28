"""Telegram-hosted lesson videos: attaching through the bot and sending to students."""

from dataclasses import dataclass, field
from typing import Any

import pytest
from sqlalchemy import select

from app.models import Course, Lesson, User, VideoProvider
from app.services import enrollments
from app.services.content import read_course_file, upsert_course
from app.services.videos import LessonAddress, attach_telegram_video, find_lesson, parse_caption
from tests.conftest import CONTENT_DIR, login, use_bot


@dataclass
class FakeBot:
    sent: list[dict[str, Any]] = field(default_factory=list)

    async def send_video(self, chat_id: int, video: str, **kwargs: Any) -> None:
        self.sent.append({"chat_id": chat_id, "video": video, **kwargs})


@pytest.mark.parametrize(
    "caption",
    ["enterprise-a2 3 3", "Enterprise-A2 3.3", "  enterprise-a2 3/3 ", "enterprise-a2 3-3"],
)
def test_parse_caption_variants(caption):
    assert parse_caption(caption) == LessonAddress("enterprise-a2", 3, 3)


@pytest.mark.parametrize("caption", [None, "", "travel plans", "enterprise-a2 3", "3 3"])
def test_parse_caption_rejects_garbage(caption):
    assert parse_caption(caption) is None


async def _attach(session, address=LessonAddress("enterprise-a2", 1, 1)) -> Lesson:
    lesson = await find_lesson(session, address)
    assert lesson is not None
    return await attach_telegram_video(session, lesson, "TG_FILE_ID", 600)


async def test_send_video_requires_access_and_protects_content(client, session):
    bot = FakeBot()
    use_bot(bot)
    lesson = await _attach(session, LessonAddress("enterprise-a2", 1, 2))  # not a free preview

    await login(client)
    url = f"/api/v1/lessons/{lesson.id}/send-video"
    denied = await client.post(url)
    assert denied.status_code == 403
    assert bot.sent == []

    user = await session.scalar(select(User).where(User.telegram_id == 1001))
    course = await session.scalar(select(Course).where(Course.slug == "enterprise-a2"))
    await enrollments.grant(session, user, course, 30)
    first = await find_lesson(session, LessonAddress("enterprise-a2", 1, 1))
    await client.post(f"/api/v1/lessons/{first.id}/complete")

    assert (await client.post(url)).status_code == 204
    assert bot.sent == [
        {
            "chat_id": 1001,
            "video": "TG_FILE_ID",
            "caption": "<b>Enterprise A2</b>\nDaily routines",
            "protect_content": True,
        }
    ]


async def test_file_id_is_never_exposed_and_lesson_completes_manually(client, session):
    lesson = await _attach(session)  # free preview lesson
    await login(client)
    detail = (await client.get(f"/api/v1/lessons/{lesson.id}")).json()
    assert detail["playback"] == {"provider": "telegram"}
    assert "TG_FILE_ID" not in str(detail)

    done = await client.post(f"/api/v1/lessons/{lesson.id}/complete")
    assert done.json()["completed"] is True


async def test_content_reload_keeps_videos_uploaded_through_the_bot(session):
    lesson = await _attach(session)
    await upsert_course(session, read_course_file(CONTENT_DIR / "enterprise-a2.yaml"))
    await session.refresh(lesson)
    assert lesson.video_provider == VideoProvider.TELEGRAM
    assert lesson.video_id == "TG_FILE_ID"

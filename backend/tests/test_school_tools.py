"""Classes, invite links, announcements, speaking review and the review inbox."""

import asyncio
from datetime import date
from types import SimpleNamespace

from app.models import AccessStatus, SpeakingSubmission, SubmissionStatus
from app.services import classes
from app.services.users import get_by_telegram_id
from tests.conftest import login, use_bot


async def admin(client):
    res = await client.post("/api/v1/admin/auth/dev", json={"telegram_id": 999})
    client.headers["Authorization"] = f"Bearer {res.json()['access_token']}"
    return (await client.get("/api/v1/admin/me")).json()["schools"][0]["id"]


class FakeBot:
    def __init__(self):
        self.sent = []

    async def send_message(self, chat_id, text, reply_markup=None, **_):
        self.sent.append((chat_id, text))
        return SimpleNamespace(message_id=len(self.sent), chat=SimpleNamespace(id=chat_id))

    async def edit_message_text(self, *a, **k):
        pass

    async def download(self, file_id, destination):
        destination.write(b"OggS-fake-audio")


async def test_classes_rename_move_and_typed_names(client, session):
    await login(client, telegram_id=8001, name="Ali")
    user = await get_by_telegram_id(session, 8001)
    user.group_name = "10a"
    await session.commit()
    sid = await admin(client)
    base = f"/api/v1/admin/schools/{sid}/classes"

    data = (await client.get(base)).json()
    assert data["classes"] == [] and data["other_groups"][0]["name"] == "10a"
    adopted = (await client.post(f"{base}/adopt", json={"name": "10a"})).json()
    assert adopted["students"] == 1
    assert (await client.post(base, json={"name": "10A"})).status_code == 409  # same name

    renamed = (await client.patch(f"{base}/{adopted['id']}", json={"name": "10-A"})).json()
    assert renamed["name"] == "10-A" and renamed["students"] == 1
    await session.refresh(user)
    assert user.group_name == "10-A"  # students follow the class

    other = (await client.post(base, json={"name": "11-B"})).json()
    moved = await client.post(f"{base}/move", json={"user_ids": [user.id], "class_id": other["id"]})
    assert moved.json()["moved"] == 1
    assert (await client.delete(f"{base}/{other['id']}")).status_code == 409  # not empty
    assert (await client.delete(f"{base}/{adopted['id']}")).status_code == 204

    link = (await client.patch(f"{base}/{other['id']}", json={"new_link": True})).json()
    assert link["invite_code"] != other["invite_code"]


async def test_invite_link_puts_students_in_the_class(client, session):
    from app.bot.handlers import start

    sid = await admin(client)
    cls = (
        await client.post(f"/api/v1/admin/schools/{sid}/classes", json={"name": "Kattalar"})
    ).json()
    await client.patch(
        f"/api/v1/admin/schools/{sid}/classes/{cls['id']}", json={"auto_approve": True}
    )
    replies = []

    def message(uid, text):
        async def answer(reply, reply_markup=None):
            replies.append(reply)

        return SimpleNamespace(
            from_user=SimpleNamespace(
                id=uid, first_name="Bek", last_name=None, username=None, language_code="uz"
            ),
            text=text,
            bot=FakeBot(),
            answer=answer,
        )

    await start.cmd_start(message(8101, f"/start c_{cls['invite_code']}"), session)
    user = await get_by_telegram_id(session, 8101)
    assert user.group_name == "Kattalar" and user.access == AccessStatus.APPROVED
    assert any("Kattalar" in r for r in replies)

    # Without auto-approve only the name is asked; the class is already known.
    await client.patch(
        f"/api/v1/admin/schools/{sid}/classes/{cls['id']}", json={"auto_approve": False}
    )
    await start.cmd_start(message(8102, f"/start c_{cls['invite_code']}"), session)
    user = await get_by_telegram_id(session, 8102)
    assert user.onboarding_step == "name_class"
    await start.on_onboarding_text(message(8102, "Bek Aliyev"), session, user)
    assert user.access == AccessStatus.PENDING and user.group_name == "Kattalar"

    # A student who typed a class must pick one of the school's classes.
    await start.cmd_start(message(8103, "/start"), session)
    user = await get_by_telegram_id(session, 8103)
    await start.on_onboarding_text(message(8103, "Dilnoza Karimova"), session, user)
    await start.on_onboarding_text(message(8103, "random"), session, user)
    assert user.access != AccessStatus.PENDING
    await start.on_onboarding_text(message(8103, "kattalar"), session, user)
    assert user.access == AccessStatus.PENDING and user.group_name == "Kattalar"


async def test_announcements_reach_the_chosen_students(client, session):
    for tid, name, group in ((8201, "A", "9-A"), (8202, "B", "9-A"), (8203, "C", "9-B")):
        await login(client, telegram_id=tid, name=name)
        user = await get_by_telegram_id(session, tid)
        user.group_name = group
    await session.commit()
    sid = await admin(client)
    url = f"/api/v1/admin/schools/{sid}/announcements"
    # Without a running bot the message is recorded but not sent.
    res = await client.post(url, json={"text": "Hi", "target": "class", "group_name": "9-A"})
    assert res.status_code == 201 and res.json()["recipients"] == 2

    bot = FakeBot()
    use_bot(bot)
    res = await client.post(url, json={"text": "Dars <b>ertaga</b>", "target": "all"})
    await asyncio.sleep(0.5)
    items = (await client.get(url)).json()
    assert items[0]["recipients"] == 3
    assert {chat for chat, _ in bot.sent} == {8201, 8202, 8203}
    assert "&lt;b&gt;" in bot.sent[0][1]  # the teacher's text is shown as typed
    assert (
        await client.post(url, json={"text": "x", "target": "class", "group_name": "none"})
    ).status_code == 422


async def test_teacher_listens_and_reviews_speaking(client, session):
    await login(client, telegram_id=8301, name="Madina")
    user = await get_by_telegram_id(session, 8301)
    sub = SpeakingSubmission(
        user_id=user.id,
        day=date(2026, 11, 13),
        level="B1",
        prompt_title="Weekend plans",
        prompt_text="Talk about your weekend",
        telegram_file_id="file-1",
        duration_seconds=40,
        status=SubmissionStatus.EVALUATED,
        score=6.5,
        transcript="I will go to the park",
        feedback={"summary": "Good"},
    )
    session.add(sub)
    await session.commit()
    sid = await admin(client)
    bot = FakeBot()
    use_bot(bot)

    inbox = (await client.get(f"/api/v1/admin/schools/{sid}/inbox")).json()
    assert [s["id"] for s in inbox["speaking"]] == [sub.id]
    audio = await client.get(f"/api/v1/admin/schools/{sid}/speaking/{sub.id}/audio")
    assert audio.status_code == 200 and audio.content.startswith(b"OggS")

    out = await client.post(
        f"/api/v1/admin/schools/{sid}/speaking/{sub.id}/review",
        json={"score": 7, "comment": "Use more past tense."},
    )
    assert out.json()["reviewed"] and out.json()["teacher_score"] == 7
    assert bot.sent and "7/10" in bot.sent[-1][1]
    inbox = (await client.get(f"/api/v1/admin/schools/{sid}/inbox")).json()
    assert inbox["speaking"] == []


async def test_access_request_uses_the_school_classes(client, session):
    sid = await admin(client)
    await client.post(f"/api/v1/admin/schools/{sid}/classes", json={"name": "7-A"})
    res = await client.post(
        "/api/v1/auth/dev", json={"telegram_id": 8401, "first_name": "X", "approved": False}
    )
    client.headers["Authorization"] = f"Bearer {res.json()['access_token']}"
    assert (await client.get("/api/v1/me/classes")).json() == ["7-A"]
    bad = await client.post("/api/v1/me/access-request", json={"name": "Ali Valiyev", "group": "8"})
    assert bad.status_code == 409 and bad.json()["detail"] == "access_group"
    ok = await client.post(
        "/api/v1/me/access-request", json={"name": "Ali Valiyev", "group": "7-a"}
    )
    assert ok.status_code == 200 and ok.json()["group_name"] == "7-A"
    _ = classes

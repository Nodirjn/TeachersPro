from datetime import timedelta

from app.models import AccessStatus, User
from app.services import app_access
from tests.conftest import login


async def login_unapproved(client, telegram_id: int, name: str = "Sardor"):
    r = await client.post(
        "/api/v1/auth/dev", json={"telegram_id": telegram_id, "first_name": name, "approved": False}
    )
    assert r.status_code == 200
    client.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    return r.json()["user"]


async def test_new_student_is_locked_out_until_approved(client):
    user = await login_unapproved(client, 5001)
    assert user["access"] == "new"
    # Everything except "who am I" is closed.
    assert (await client.get("/api/v1/me")).json()["access"] == "new"
    for path in (
        "/api/v1/courses",
        "/api/v1/gym",
        "/api/v1/path",
        "/api/v1/critical",
        "/api/v1/battle/stats",
    ):
        r = await client.get(path)
        assert r.status_code == 403 and r.json()["detail"] == "access_new", path

    # Request from the Mini App.
    bad = await client.post("/api/v1/me/access-request", json={"name": "Sa", "group": "10-A"})
    assert bad.status_code == 422
    r = await client.post(
        "/api/v1/me/access-request", json={"name": "Sardor Aliyev", "group": "10-A"}
    )
    assert r.status_code == 200 and r.json()["access"] == "pending"
    again = await client.post(
        "/api/v1/me/access-request", json={"name": "Sardor Aliyev", "group": "10-A"}
    )
    assert again.status_code == 409
    assert (await client.get("/api/v1/gym")).json()["detail"] == "access_pending"

    # A student can't approve anyone.
    assert (await client.get("/api/v1/access")).status_code == 403

    # The teacher sees and approves it.
    await login(client, telegram_id=999, name="Laylo")
    listing = (await client.get("/api/v1/access")).json()
    row = next(r for r in listing["pending"] if r["name"] == "Sardor Aliyev")
    assert row["group"] == "10-A"
    assert (await client.post(f"/api/v1/access/{row['id']}/approve")).status_code == 200
    # Deciding twice (e.g. Laylo and Nodir at once) is refused.
    assert (await client.post(f"/api/v1/access/{row['id']}/reject")).status_code == 409

    await login_unapproved(client, 5001)
    assert (await client.get("/api/v1/gym")).status_code == 200
    assert (await client.get("/api/v1/me")).json()["access"] == "approved"


async def test_rejected_student_can_ask_again_after_ten_minutes(client, session):
    await login_unapproved(client, 5002, "Ali")
    await client.post("/api/v1/me/access-request", json={"name": "Ali Valiyev", "group": "11-B"})
    await login(client, telegram_id=999, name="Laylo")
    row = (await client.get("/api/v1/access")).json()["pending"][0]
    await client.post(f"/api/v1/access/{row['id']}/reject")

    me = await login_unapproved(client, 5002, "Ali")
    assert me["access"] == "rejected" and 0 < me["retry_in_seconds"] <= 600
    r = await client.post(
        "/api/v1/me/access-request", json={"name": "Ali Valiyev", "group": "11-B"}
    )
    assert r.status_code == 409 and r.json()["detail"] == "access_not_allowed"

    # Ten minutes later the student may ask again.
    user = await session.get(User, row["id"])
    user.access_reviewed_at = user.access_reviewed_at - timedelta(minutes=11)
    await session.commit()
    r = await client.post(
        "/api/v1/me/access-request", json={"name": "Ali Valiyev", "group": "11-B"}
    )
    assert r.status_code == 200 and r.json()["access"] == "pending"


async def test_revoke_and_admins_always_pass(client, session):
    me = await login(client, telegram_id=999, name="Laylo")
    assert (await client.get("/api/v1/gym")).status_code == 200  # admin, never asked
    student = await login_unapproved(client, 5003, "Vali")
    user = await session.get(User, student["id"])
    user.access = AccessStatus.APPROVED
    await session.commit()
    assert (await client.get("/api/v1/gym")).status_code == 200
    await login(client, telegram_id=999, name="Laylo")
    assert (await client.post(f"/api/v1/access/{student['id']}/revoke")).status_code == 200
    await login_unapproved(client, 5003, "Vali")
    assert (await client.get("/api/v1/gym")).json()["detail"] == "access_rejected"
    assert me is not None


def test_name_and_group_rules():
    assert app_access.clean_name("  Aziza   Karimova ") == "Aziza Karimova"
    for bad in ("A", "/start", "x" * 70):
        try:
            app_access.clean_name(bad)
        except app_access.AccessError:
            continue
        raise AssertionError(bad)
    assert app_access.clean_group("10-A") == "10-A"


async def test_bot_asks_name_and_class_then_notifies_both_admins(session, monkeypatch):
    from types import SimpleNamespace

    from app.bot.handlers import start
    from app.core.config import get_settings

    sent: list[tuple[int, str]] = []
    edited: list[str] = []

    class Bot:
        async def send_message(self, chat_id, text, reply_markup=None):
            sent.append((chat_id, text))
            return SimpleNamespace(message_id=len(sent), chat=SimpleNamespace(id=chat_id))

        async def edit_message_text(self, text, chat_id, message_id):
            edited.append(text)

    bot = Bot()
    replies: list[str] = []

    def message(text: str):
        async def answer(reply, reply_markup=None):
            replies.append(reply)

        return SimpleNamespace(
            from_user=SimpleNamespace(
                id=6001, first_name="Tg", last_name=None, username="kid", language_code="uz"
            ),
            text=text,
            bot=bot,
            answer=answer,
        )

    monkeypatch.setattr(get_settings(), "admin_telegram_ids", [999, 998])
    await start.cmd_start(message("/start"), session)
    assert "1️⃣" in replies[-1]
    user = await start.get_by_telegram_id(session, 6001)
    assert user.onboarding_step == "name"
    await start.on_onboarding_text(message("A"), session, user)  # too short
    assert "to'liq" in replies[-1]
    await start.on_onboarding_text(message("Aziza Karimova"), session, user)
    assert "2️⃣" in replies[-1]
    await start.on_onboarding_text(message("10-A"), session, user)
    assert "yuborildi" in replies[-1]
    assert user.access == AccessStatus.PENDING and user.group_name == "10-A"
    assert [chat for chat, _ in sent] == [999, 998]
    assert "Aziza Karimova" in sent[0][1] and "10-A" in sent[0][1]

    # /start again while waiting: no new request.
    await start.cmd_start(message("/start"), session)
    assert "ko'rib chiqilmoqda" in replies[-1]

    admin = User(telegram_id=999, first_name="Laylo")
    session.add(admin)
    await session.commit()
    assert await app_access.decide(session, user, admin, True, bot)
    assert len(edited) == 2 and all("Laylo qabul qildi" in e for e in edited)
    assert "qabul qilindi" in sent[-1][1]
    assert not await app_access.decide(session, user, admin, False, bot)  # second click

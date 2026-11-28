"""Several teachers (schools) on one server: each sees only their own students and content."""

import asyncio
from types import SimpleNamespace

import pytest

from app.bot.filters import IsAdmin
from app.models import Teacher
from app.services import teachers
from app.services.vocab import load_deck
from tests.conftest import login, use_bot

TOKEN = "7000000001:AAH" + "x" * 32


async def make_school(session, slug="aziza", admins=(777,)) -> Teacher:
    return await teachers.create_teacher(session, slug, "Aziza", TOKEN, list(admins))


async def dev_login(client, telegram_id, name, teacher=None, approved=True):
    body = {"telegram_id": telegram_id, "first_name": name, "approved": approved}
    if teacher:
        body["teacher"] = teacher
    res = await client.post("/api/v1/auth/dev", json=body)
    if res.status_code == 200:
        client.headers["Authorization"] = f"Bearer {res.json()['access_token']}"
    return res


async def test_bot_tokens_are_stored_encrypted(session):
    school = await make_school(session)
    assert TOKEN not in (school.bot_token_enc or "")
    assert teachers.bot_token(school) == TOKEN
    assert school.webhook_secret and len(school.webhook_secret) > 30
    default = await teachers.get_default(session)
    assert teachers.bot_token(default) == "123456:TEST-TOKEN"  # BOT_TOKEN from the env
    assert teachers.webapp_url(school).endswith("?t=aziza") or not teachers.webapp_url(school)

    for slug, token, admins in (
        ("aziza", TOKEN, [1]),  # taken
        ("A b", TOKEN, [1]),  # bad slug
        ("nodira", "not-a-token", [1]),
        ("nodira", TOKEN, []),  # nobody to run it
    ):
        with pytest.raises(teachers.TeacherError):
            await teachers.create_teacher(session, slug, "X", token, admins)


async def test_one_student_one_teacher(client, session):
    await make_school(session)
    assert (await dev_login(client, 5001, "Laylo's student")).status_code == 200
    # The same person can't join another school.
    res = await dev_login(client, 5001, "Laylo's student", teacher="aziza")
    assert res.status_code == 403 and res.json()["detail"] == "other_teacher"
    assert (await dev_login(client, 5002, "X", teacher="nobody")).status_code == 404


async def test_schools_are_isolated(client, session):
    school = await make_school(session)
    await load_deck(
        session,
        "enterprise3",
        [
            {
                "unit": "1",
                "english": "kettle",
                "uzbek": "choynak",
                "pos": "n",
                "definition": "",
                "example": "",
            }
        ],
        school.id,
    )

    # Laylo's student: the original app, untouched.
    await login(client, telegram_id=5101, name="Malika")
    laylo_courses = (await client.get("/api/v1/courses")).json()
    assert laylo_courses
    school_info = (await client.get("/api/v1/me/school")).json()
    assert school_info["is_default"] and school_info["features"]["gym"]
    # Aziza's list is hers only (Laylo has not loaded this list in the tests).
    assert (await client.get("/api/v1/vocab/enterprise3")).status_code == 404

    # Aziza's student: her own (still empty) school.
    await dev_login(client, 5201, "Jasur", teacher="aziza")
    assert (await client.get("/api/v1/courses")).json() == []
    assert (await client.get(f"/api/v1/courses/{laylo_courses[0]['slug']}")).status_code == 404
    info = (await client.get("/api/v1/me/school")).json()
    assert info["slug"] == "aziza" and not info["features"]["gym"]
    assert not info["features"]["courses"] and info["features"]["enterprise3"]
    assert [
        w["english"] for w in (await client.get("/api/v1/vocab/enterprise3")).json()["words"]
    ] == ["kettle"]
    assert (await client.get("/api/v1/gym")).status_code == 404
    assert (await client.get("/api/v1/critical")).status_code == 404
    assert (await client.get("/api/v1/debate")).status_code == 404

    # A waiting student in each school.
    await dev_login(client, 5102, "Laylo waiting", approved=False)
    await client.post("/api/v1/me/access-request", json={"name": "Laylo Waiting", "group": "9"})
    await dev_login(client, 5202, "Aziza waiting", teacher="aziza", approved=False)
    await client.post("/api/v1/me/access-request", json={"name": "Aziza Waiting", "group": "7"})

    # Aziza (admin 777) sees and decides only for her students.
    await dev_login(client, 777, "Aziza", teacher="aziza")
    lists = (await client.get("/api/v1/access")).json()
    assert [r["name"] for r in lists["pending"]] == ["Aziza Waiting"]
    assert {r["name"] for r in lists["approved"]} == {"Jasur"}
    laylo_waiting = await teachers_user(session, 5102)
    assert (await client.post(f"/api/v1/access/{laylo_waiting}/approve")).status_code == 404
    overview = (await client.get("/api/v1/gym/teacher/overview")).json()
    assert overview["students"] == [] and overview["catalog"] == {}

    # Laylo (admin 999) doesn't see Aziza's students.
    await login(client, telegram_id=999, name="Laylo")
    lists = (await client.get("/api/v1/access")).json()
    assert [r["name"] for r in lists["pending"]] == ["Laylo Waiting"]
    assert "Jasur" not in {r["name"] for r in lists["approved"]}


async def teachers_user(session, telegram_id: int) -> int:
    from app.services.users import get_by_telegram_id

    user = await get_by_telegram_id(session, telegram_id)
    return user.id


async def test_bot_admins_belong_to_their_school(session):
    school = await make_school(session)
    default = await teachers.get_default(session)
    admin = IsAdmin()

    def msg(uid):
        return SimpleNamespace(from_user=SimpleNamespace(id=uid))

    assert await admin(msg(777), teacher=school)
    assert not await admin(msg(999), teacher=school)
    assert await admin(msg(999), teacher=default)
    assert not await admin(msg(777), teacher=default)


async def test_each_bot_has_its_own_webhook_secret(client, session):
    school = await make_school(session)
    app = client._transport.app  # type: ignore[attr-defined]

    fed: list = []

    class Dispatcher:
        async def feed_update(self, bot, update):
            fed.append((bot, update.update_id))

    use_bot("laylo-bot", 1)
    use_bot("aziza-bot", school.id, school.webhook_secret)
    app.state.dp = Dispatcher()
    update = {"update_id": 42}
    url = f"/bot/webhook/{school.id}"
    wrong = {"X-Telegram-Bot-Api-Secret-Token": "change-me"}  # the default secret
    assert (await client.post(url, json=update, headers=wrong)).status_code == 403
    right = {"X-Telegram-Bot-Api-Secret-Token": school.webhook_secret}
    assert (await client.post(url, json=update, headers=right)).status_code == 200
    # The default teacher's bot keeps the original URL; it can't be reached by id.
    assert (await client.post("/bot/webhook/1", json=update, headers=right)).status_code == 404
    await asyncio.sleep(0)
    assert fed == [("aziza-bot", 42)]


async def test_mini_app_login_with_a_teachers_own_bot(client, session):
    from tests.test_security import make_init_data

    await make_school(session)
    data = make_init_data({"id": 5301, "first_name": "Bek"}, token=TOKEN)
    # With `?t=aziza` and without it (the bot that signed the data is found).
    for body in ({"init_data": data, "teacher": "aziza"}, {"init_data": data}):
        res = await client.post("/api/v1/auth/telegram", json=body)
        assert res.status_code == 200, res.text
    client.headers["Authorization"] = f"Bearer {res.json()['access_token']}"
    assert (await client.get("/api/v1/me/school")).json()["slug"] == "aziza"
    # Data from Aziza's bot is not accepted as Laylo's.
    res = await client.post("/api/v1/auth/telegram", json={"init_data": data, "teacher": "laylo"})
    assert res.status_code == 401


def test_app_links_change_with_every_release(monkeypatch):
    from app.core.config import get_settings
    from app.models import Teacher

    settings = get_settings()
    monkeypatch.setattr(settings, "webapp_url", "https://teacherspro.uz")
    monkeypatch.setattr(settings, "app_release", "202611182230")
    default = Teacher(slug="laylo", name="Laylo", is_default=True)
    other = Teacher(slug="aziza", name="Aziza", is_default=False)
    assert teachers.webapp_url(default, settings) == "https://teacherspro.uz?v=202611182230"
    assert teachers.webapp_url(other, settings) == "https://teacherspro.uz?t=aziza&v=202611182230"
    monkeypatch.setattr(settings, "app_release", "")
    assert teachers.webapp_url(default, settings) == "https://teacherspro.uz"

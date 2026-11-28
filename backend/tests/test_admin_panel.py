"""The web admin panel: Telegram widget sign-in, schools, students and owners."""

import hashlib
import hmac
import time

from app.core.config import get_settings
from app.core.security import create_access_token
from app.services import teachers
from app.services.vocab import load_deck
from tests.conftest import login

BOT_TOKEN = "123456:TEST-TOKEN"
OTHER_TOKEN = "7000000001:AAH" + "x" * 32


def widget(user_id: int, token: str = BOT_TOKEN, **extra) -> dict:
    data = {"id": user_id, "first_name": "Laylo", "auth_date": int(time.time()), **extra}
    check = "\n".join(f"{k}={data[k]}" for k in sorted(data))
    secret = hashlib.sha256(token.encode()).digest()
    data["hash"] = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    return data


async def admin_login(client, telegram_id: int) -> dict:
    res = await client.post("/api/v1/admin/auth/dev", json={"telegram_id": telegram_id})
    assert res.status_code == 200, res.text
    client.headers["Authorization"] = f"Bearer {res.json()['access_token']}"
    return res.json()


async def test_widget_sign_in(client):
    ok = await client.post("/api/v1/admin/auth/telegram", json=widget(999))
    assert ok.status_code == 200 and ok.json()["access_token"]
    forged = widget(999)
    forged["id"] = 1000
    assert (await client.post("/api/v1/admin/auth/telegram", json=forged)).status_code == 401
    old = widget(999, auth_date=int(time.time()) - 3 * 86400)  # signed, but too old
    assert (await client.post("/api/v1/admin/auth/telegram", json=old)).status_code == 401
    # A student can sign in with Telegram, but is not an admin of any school.
    res = await client.post("/api/v1/admin/auth/telegram", json=widget(4242))
    assert res.status_code == 403 and res.json()["detail"] == "not_admin"


async def test_tokens_are_not_interchangeable(client, session):
    student = await login(client, telegram_id=5001, name="Ali")
    app_token = student.headers["Authorization"]
    client.headers["Authorization"] = app_token
    assert (await client.get("/api/v1/admin/me")).status_code == 401
    await admin_login(client, 999)
    assert (await client.get("/api/v1/me")).status_code == 401
    # Not even a hand-made Mini App token of a real user opens the panel.
    fake = create_access_token(999, get_settings().jwt_secret, 10)
    client.headers["Authorization"] = f"Bearer {fake}"
    assert (await client.get("/api/v1/admin/me")).status_code == 401


async def test_teacher_sees_students_with_progress_and_decides(client, session):
    await login(client, telegram_id=5101, name="Malika")
    await client.post(
        "/api/v1/gym/sets/why_ladder/wl-homework/attempts",
        json={"answers": {"opinion": "agree", "reason": "practise new words"}},
    )
    waiting = await client.post(
        "/api/v1/auth/dev", json={"telegram_id": 5102, "first_name": "W", "approved": False}
    )
    client.headers["Authorization"] = f"Bearer {waiting.json()['access_token']}"
    await client.post("/api/v1/me/access-request", json={"name": "Jasur Karimov", "group": "9-A"})

    me = await admin_login(client, 999)
    info = (await client.get("/api/v1/admin/me")).json()
    assert info["owner"] is True  # 999 is in OWNER_TELEGRAM_IDS
    school_id = info["schools"][0]["id"]
    assert me["name"] == "Developer"

    overview = (await client.get(f"/api/v1/admin/schools/{school_id}/overview")).json()
    assert overview["students"] == 1 and overview["pending"] == 1

    rows = (await client.get(f"/api/v1/admin/schools/{school_id}/students")).json()
    malika = next(r for r in rows if r["name"] == "Malika")
    assert malika["gym_attempts"] == 1 and malika["last_seen_at"]
    jasur = next(r for r in rows if r["name"] == "Jasur Karimov")
    assert jasur["access"] == "pending" and jasur["group"] == "9-A"

    report = (await client.get(f"/api/v1/admin/schools/{school_id}/students/{malika['id']}")).json()
    assert report["gym"]["attempts"][0]["answers"]["reason"] == "practise new words"
    assert "skills" in report and report["student"]["name"] == "Malika"

    url = f"/api/v1/admin/schools/{school_id}/students/{jasur['id']}/access"
    assert (await client.post(f"{url}/approve")).json()["access"] == "approved"
    assert (await client.post(f"{url}/approve")).status_code == 409

    courses = (await client.get(f"/api/v1/admin/schools/{school_id}/courses")).json()
    paid = next(c for c in courses if c["slug"] == "enterprise-a2")
    res = await client.post(
        f"/api/v1/admin/schools/{school_id}/students/{jasur['id']}/courses",
        json={"course_id": paid["id"], "days": 30},
    )
    assert res.status_code == 200 and res.json()["expires_at"]
    rows = (await client.get(f"/api/v1/admin/schools/{school_id}/students")).json()
    assert next(r for r in rows if r["id"] == jasur["id"])["courses"] == 1


async def test_owner_adds_a_teacher_who_sees_only_their_school(client, session):
    await admin_login(client, 999)
    created = await client.post(
        "/api/v1/admin/teachers",
        json={"slug": "aziza", "name": "Aziza", "bot_token": OTHER_TOKEN, "admin_ids": [777]},
    )
    assert created.status_code == 201, created.text
    aziza = created.json()
    assert aziza["app_url"] == "" or aziza["app_url"].endswith("?t=aziza")
    bad = await client.post(
        "/api/v1/admin/teachers",
        json={"slug": "aziza", "name": "Again", "bot_token": OTHER_TOKEN, "admin_ids": [1]},
    )
    assert bad.status_code == 422
    listed = (await client.get("/api/v1/admin/teachers")).json()
    assert {t["slug"] for t in listed} == {"laylo", "aziza"}

    # Aziza signs in with Telegram (her own bot's widget works too).
    res = await client.post("/api/v1/admin/auth/telegram", json=widget(777, OTHER_TOKEN))
    assert res.status_code == 200
    client.headers["Authorization"] = f"Bearer {res.json()['access_token']}"
    me = (await client.get("/api/v1/admin/me")).json()
    assert not me["owner"] and [s["slug"] for s in me["schools"]] == ["aziza"]
    laylo_id = next(t["id"] for t in listed if t["slug"] == "laylo")
    assert (await client.get(f"/api/v1/admin/schools/{laylo_id}/students")).status_code == 404
    assert (await client.get("/api/v1/admin/teachers")).status_code == 403

    # Switched off by the owner: Aziza can no longer use the panel.
    await admin_login(client, 999)
    off = await client.patch(f"/api/v1/admin/teachers/{aziza['id']}", json={"active": False})
    assert off.json()["active"] is False
    client.headers["Authorization"] = f"Bearer {res.json()['access_token']}"
    assert (await client.get("/api/v1/admin/me")).status_code == 403


async def test_a_school_admin_cannot_touch_other_schools_students(client, session):
    school = await teachers.create_teacher(session, "aziza", "Aziza", OTHER_TOKEN, [777])
    await load_deck(session, "enterprise3", [], school.id)
    await login(client, telegram_id=5301, name="Laylo student")
    await admin_login(client, 777)
    me = (await client.get("/api/v1/admin/me")).json()
    sid = me["schools"][0]["id"]
    assert (await client.get(f"/api/v1/admin/schools/{sid}/students")).json() == []
    from app.services.users import get_by_telegram_id

    other = await get_by_telegram_id(session, 5301)
    url = f"/api/v1/admin/schools/{sid}/students/{other.id}"
    assert (await client.get(url)).status_code == 404
    assert (await client.post(f"{url}/access/revoke")).status_code == 404


async def test_teacher_reviews_a_gym_answer_from_the_web(client, session):
    await login(client, telegram_id=5401, name="Kamola")
    res = await client.post(
        "/api/v1/gym/sets/example_hunter/eh-reading/attempts",
        json={"answers": {"best": 1, "why": "it is short", "own": "books"}},
    )
    attempt_id = res.json()["id"]
    await admin_login(client, 999)
    sid = (await client.get("/api/v1/admin/me")).json()["schools"][0]["id"]
    out = await client.post(
        f"/api/v1/admin/schools/{sid}/gym/attempts/{attempt_id}/review",
        json={"comment": "Give a real example.", "overrides": {"own": "reconsider"}},
    )
    assert out.status_code == 200 and out.json()["reviewed"]
    await login(client, telegram_id=5401, name="Kamola")
    mine = (await client.get(f"/api/v1/gym/attempts/{attempt_id}")).json()
    assert mine["teacher_comment"] == "Give a real example."


async def test_a_teachers_other_admin_is_not_an_owner(client):
    """998 runs Laylo's school (ADMIN_TELEGRAM_IDS) but is not a platform owner."""
    await admin_login(client, 998)
    me = (await client.get("/api/v1/admin/me")).json()
    assert me["owner"] is False and [s["slug"] for s in me["schools"]] == ["laylo"]
    assert (await client.get("/api/v1/admin/teachers")).status_code == 403
    res = await client.post(
        "/api/v1/admin/teachers",
        json={"slug": "x-school", "name": "X", "bot_token": OTHER_TOKEN, "admin_ids": [1]},
    )
    assert res.status_code == 403


async def test_skill_breakdown_lists_only_worked_units(client, session):
    from datetime import date

    from sqlalchemy import select

    from app.models import SpeakingSubmission, User, VocabProgress, VocabWord
    from app.services.progress import skill_breakdown

    await login(client, telegram_id=5301, name="Surayyo")
    user = await session.scalar(select(User).where(User.telegram_id == 5301))
    words = [
        VocabWord(
            deck="enterprise3",
            unit=u,
            english=f"w{u}{i}",
            uzbek="x",
            pos="n",
            teacher_id=user.teacher_id,
        )
        for u in (1, 2, 3)
        for i in range(4)
    ]
    session.add_all(words)
    await session.flush()
    # Unit 1 fully seen (3 of 4 answers right), unit 2 half seen, unit 3 untouched.
    for w in words[:4]:
        session.add(
            VocabProgress(
                user_id=user.id,
                word_id=w.id,
                seen=1,
                correct=0 if w is words[0] else 1,
                wrong=0,
                streak=0,
            )
        )
    for w in words[4:6]:
        session.add(
            VocabProgress(user_id=user.id, word_id=w.id, seen=2, correct=2, wrong=0, streak=2)
        )
    session.add(
        SpeakingSubmission(
            user_id=user.id,
            day=date(2026, 11, 13),
            prompt_title="My town",
            prompt_text="t",
            telegram_file_id="f",
            status="evaluated",
            score=7.0,
            teacher_score=8.0,
        )
    )
    await session.commit()

    out = await skill_breakdown(session, user)
    vocab = out["vocabulary"]["parts"]
    assert [p["label"] for p in vocab] == ["Unit 1", "Unit 2"]
    assert vocab[0]["percent"] == 75 and vocab[0]["finished"]
    assert vocab[1]["done"] == 2 and vocab[1]["total"] == 4 and not vocab[1]["finished"]
    assert vocab[0]["group"] == "Enterprise 3" and vocab[0]["unit"] == "so'z"
    speaking = out["speaking"]["parts"]
    assert speaking[0]["percent"] == 80 and "My town" in speaking[0]["label"]

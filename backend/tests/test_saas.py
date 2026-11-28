"""SaaS features: school languages and sections, billing with simulated payments,
and the sections each teacher builds (Extra Practice, Marathons, Resources, Leaderboard)."""

from datetime import timedelta

from httpx import AsyncClient

from app.core.time import utcnow
from app.models import MarathonEntry
from tests.test_admin_panel import admin_login

OWNER = 999  # OWNER_TELEGRAM_IDS in conftest
TEACHER = 7001  # the Korean school's teacher
OTHER_TEACHER = 7002
OK_CARD = "8600 0000 0000 0001"
DECLINED_CARD = "8600 0000 0000 0002"

QUESTIONS = [
    {
        "type": "mcq",
        "question": "저는 학생___.",
        "options": ["이에요", "예요", "이다", "있어요"],
        "answer": "이에요",
        "explanation_uz": "Undosh bilan tugagan so'zdan keyin 이에요.",
    },
    {"type": "gap_fill", "sentence": "안녕___!", "answers": ["하세요"], "explanation_uz": ""},
    {
        "type": "word_order",
        "words": ["저는", "학생이에요"],
        "answers": ["저는 학생이에요"],
        "explanation_uz": "",
    },
]


async def as_admin(client: AsyncClient, telegram_id: int) -> AsyncClient:
    await admin_login(client, telegram_id)
    return client


async def as_student(client: AsyncClient, telegram_id: int, slug: str) -> AsyncClient:
    res = await client.post(
        "/api/v1/auth/dev",
        json={"telegram_id": telegram_id, "first_name": f"S{telegram_id}", "teacher": slug},
    )
    assert res.status_code == 200, res.text
    client.headers["Authorization"] = f"Bearer {res.json()['access_token']}"
    return client


async def make_school(
    client: AsyncClient, slug: str = "hangeul", teacher: int = TEACHER, target: str = "ko"
) -> int:
    await as_admin(client, OWNER)
    res = await client.post(
        "/api/v1/admin/demo-schools",
        json={
            "slug": slug,
            "name": "Hangeul Academy",
            "admin_ids": [teacher],
            "target_language": target,
            "ui_languages": ["uz", target] if target != "en" else ["uz", "en"],
        },
    )
    assert res.status_code == 201, res.text
    return res.json()["id"]


async def set_clock(client: AsyncClient, days: int) -> None:
    await as_admin(client, OWNER)
    res = await client.post("/api/v1/admin/billing/clock", json={"offset_days": days})
    assert res.status_code == 200, res.text


# --- languages & sections ----------------------------------------------------------------------


async def test_school_languages_follow_the_teacher(client):
    school = await make_school(client)
    await as_admin(client, TEACHER)
    profile = (await client.get(f"/api/v1/admin/schools/{school}/profile")).json()
    assert profile["target_language"] == "ko" and profile["setup_done"] is False
    bad = await client.patch(
        f"/api/v1/admin/schools/{school}/profile", json={"ui_languages": ["uz", "xx"]}
    )
    assert bad.status_code == 422
    ok = await client.patch(
        f"/api/v1/admin/schools/{school}/profile",
        json={"ui_languages": ["ko", "uz"], "default_language": "ko", "setup_done": True},
    )
    assert ok.status_code == 200 and ok.json()["setup_done"] is True

    await as_student(client, 8001, "hangeul")
    me = (await client.get("/api/v1/me/school")).json()
    assert me["ui_languages"] == ["ko", "uz"]
    assert me["target_language"]["code"] == "ko" and me["target_language"]["tts"] == "ko-KR"
    # Only the school's interface languages can be chosen.
    assert (await client.patch("/api/v1/me", json={"language": "en"})).status_code == 422
    assert (await client.patch("/api/v1/me", json={"language": "ko"})).json()["language"] == "ko"


async def test_a_switched_off_section_disappears(client):
    school = await make_school(client)
    await as_admin(client, TEACHER)
    res = await client.patch(
        f"/api/v1/admin/schools/{school}/profile",
        json={"modules": {"marathons": False, "daily_task": False, "courses": False}},
    )
    assert res.json()["modules"]["marathons"] is False
    assert res.json()["modules"]["courses"] is True  # the core can't be switched off
    await as_student(client, 8002, "hangeul")
    assert (await client.get("/api/v1/me/school")).json()["modules"]["marathons"] is False
    assert (await client.get("/api/v1/marathons")).status_code == 404
    assert (await client.get("/api/v1/speaking/today")).status_code == 404
    assert (await client.get("/api/v1/resources")).status_code == 200


# --- billing -----------------------------------------------------------------------------------


async def test_trial_grace_suspension_and_reopening(client):
    school = await make_school(client)
    await as_student(client, 8003, "hangeul")
    assert (await client.get("/api/v1/me/courses")).status_code == 200  # trial: open

    await set_clock(client, 16)  # trial (14 days) over: grace days, still open
    await as_admin(client, TEACHER)
    bill = (await client.get(f"/api/v1/admin/schools/{school}/billing")).json()
    assert bill["platform"]["state"] == "grace"
    await as_student(client, 8003, "hangeul")
    assert (await client.get("/api/v1/me/courses")).status_code == 200

    await set_clock(client, 20)  # grace over: the app closes for students, data is kept
    await as_student(client, 8003, "hangeul")
    closed = await client.get("/api/v1/me/courses")
    assert closed.status_code == 402 and closed.json()["detail"] == "school_suspended"
    school_info = (await client.get("/api/v1/me/school")).json()
    assert school_info["billing"]["open"] is False

    # The teacher pays: a monthly plan needs the setup fee first.
    await as_admin(client, TEACHER)
    early = await client.post(
        f"/api/v1/admin/schools/{school}/billing/invoices", json={"product": "platform"}
    )
    assert early.status_code == 422
    setup = await client.post(
        f"/api/v1/admin/schools/{school}/billing/invoices", json={"product": "setup"}
    )
    assert setup.json()["amount"] == 250
    invoice = setup.json()["id"]
    declined = await client.post(
        f"/api/v1/admin/billing/invoices/{invoice}/pay", json={"card_number": DECLINED_CARD}
    )
    assert declined.status_code == 402 and declined.json()["detail"] == "insufficient_funds"
    paid = await client.post(
        f"/api/v1/admin/billing/invoices/{invoice}/pay", json={"card_number": OK_CARD}
    )
    assert paid.status_code == 200
    assert paid.json()["setup_paid"] and paid.json()["platform"]["state"] == "active"
    # Paying twice changes nothing.
    again = await client.post(
        f"/api/v1/admin/billing/invoices/{invoice}/pay", json={"card_number": OK_CARD}
    )
    assert again.status_code == 402

    await as_student(client, 8003, "hangeul")
    assert (await client.get("/api/v1/me/courses")).status_code == 200


async def test_ai_add_on_and_transfer_confirmation(client):
    school = await make_school(client)
    await as_admin(client, TEACHER)
    bill = (await client.get(f"/api/v1/admin/schools/{school}/billing")).json()
    assert bill["ai"]["state"] == "off"
    setup = await client.post(
        f"/api/v1/admin/schools/{school}/billing/invoices", json={"product": "setup"}
    )
    await client.post(
        f"/api/v1/admin/billing/invoices/{setup.json()['id']}/pay", json={"card_number": OK_CARD}
    )
    # AI for 6 months, paid by bank transfer: the owner confirms it.
    ai = await client.post(
        f"/api/v1/admin/schools/{school}/billing/invoices", json={"product": "ai", "months": 6}
    )
    assert ai.json()["amount"] == 108  # 6 x $20 with 10 % off
    inv = ai.json()["id"]
    sent = await client.post(
        f"/api/v1/admin/billing/invoices/{inv}/transfer",
        json={"note": "22.11, $108, karta *1234"},
    )
    assert sent.json()["invoices"][0]["status"] == "pending_review"
    # A teacher can't confirm their own payment.
    assert (
        await client.post(f"/api/v1/admin/billing/invoices/{inv}/confirm", json={})
    ).status_code == 403

    await as_admin(client, OWNER)
    console = (await client.get("/api/v1/admin/billing")).json()
    assert [p["id"] for p in console["pending"]] == [inv]
    rejected = await client.post(
        f"/api/v1/admin/billing/invoices/{inv}/reject", json={"reason": "not received"}
    )
    assert rejected.json()["status"] == "open"
    await as_admin(client, TEACHER)
    await client.post(
        f"/api/v1/admin/billing/invoices/{inv}/transfer", json={"note": "sent again today"}
    )
    await as_admin(client, OWNER)
    confirmed = await client.post(f"/api/v1/admin/billing/invoices/{inv}/confirm", json={})
    assert confirmed.json()["status"] == "paid"

    await as_admin(client, TEACHER)
    bill = (await client.get(f"/api/v1/admin/schools/{school}/billing")).json()
    assert bill["ai"]["state"] == "active" and bill["ai"]["days_left"] >= 170

    # The platform lapses: AI stops with it, even though AI itself is paid.
    # Trial (14 days) + 1 paid month = 44 days; +5 grace days.
    await set_clock(client, 52)
    await as_admin(client, TEACHER)
    bill = (await client.get(f"/api/v1/admin/schools/{school}/billing")).json()
    assert bill["platform"]["state"] == "suspended" and bill["ai"]["usable"] is False


async def test_schools_cannot_touch_each_others_billing(client):
    first = await make_school(client, "hangeul", TEACHER)
    second = await make_school(client, "turkce", OTHER_TEACHER, "tr")
    await as_admin(client, OTHER_TEACHER)
    inv = await client.post(
        f"/api/v1/admin/schools/{second}/billing/invoices", json={"product": "setup"}
    )
    await as_admin(client, TEACHER)
    assert (await client.get(f"/api/v1/admin/schools/{second}/billing")).status_code == 404
    pay = await client.post(
        f"/api/v1/admin/billing/invoices/{inv.json()['id']}/pay", json={"card_number": OK_CARD}
    )
    assert pay.status_code == 404
    assert (await client.get(f"/api/v1/admin/schools/{first}/billing")).status_code == 200
    # The owner's console and test clock are for owners only.
    assert (await client.get("/api/v1/admin/billing")).status_code == 403
    assert (
        await client.post("/api/v1/admin/billing/clock", json={"offset_days": 5})
    ).status_code == 403


async def test_the_default_school_is_never_billed(client):
    await as_admin(client, OWNER)
    await set_clock(client, 365)
    await as_admin(client, OWNER)
    bill = (await client.get("/api/v1/admin/schools/1/billing")).json()
    assert bill["exempt"] and bill["platform"]["usable"]
    await as_student(client, 8010, "laylo")
    assert (await client.get("/api/v1/me/courses")).status_code == 200


# --- teacher-built sections --------------------------------------------------------------------


async def test_practice_sets_are_graded_on_the_server(client):
    school = await make_school(client)
    await as_admin(client, TEACHER)
    bad = await client.post(
        f"/api/v1/admin/schools/{school}/practice-sets",
        json={
            "title": "x",
            "questions": [{"type": "mcq", "question": "?", "options": ["a"], "answer": "b"}],
        },
    )
    assert bad.status_code == 422
    made = await client.post(
        f"/api/v1/admin/schools/{school}/practice-sets",
        json={"title": "이에요 / 예요", "skill": "grammar", "questions": QUESTIONS},
    )
    assert made.status_code == 201 and made.json()["count"] == 3
    set_id = made.json()["id"]

    await as_student(client, 8020, "hangeul")
    listing = (await client.get("/api/v1/practice/sets")).json()
    assert listing[0]["questions"] == 3 and listing[0]["best"] is None
    detail = (await client.get(f"/api/v1/practice/sets/{set_id}")).json()
    assert all("answer" not in q and "answers" not in q for q in detail["questions"])
    ids = [q["id"] for q in detail["questions"]]
    result = await client.post(
        f"/api/v1/practice/sets/{set_id}/submit",
        json={"answers": {ids[0]: "이에요", ids[1]: "하세요", ids[2]: ["저는", "학생이에요"]}},
    )
    assert result.json()["score"] == 1.0
    board = (await client.get("/api/v1/leaderboard")).json()
    assert board["me"]["points"] == 20


async def test_import_a_grammar_book_as_practice_sets(client):
    school = await make_school(client)
    await as_admin(client, TEACHER)
    book = {
        "level": "A2",
        "units": [
            {
                "unit": 1,
                "topics": [
                    {"id": "t1", "title": "Topic one", "exercises": QUESTIONS},
                    {"id": "t2", "title": "Empty", "exercises": []},
                ],
            }
        ],
    }
    import json

    res = await client.post(
        f"/api/v1/admin/schools/{school}/practice-sets/import",
        files={"file": ("book.json", json.dumps(book), "application/json")},
    )
    assert res.status_code == 201 and res.json()["created"] == 1
    sets = (await client.get(f"/api/v1/admin/schools/{school}/practice-sets")).json()
    assert sets[0]["group"] == "Unit 1" and sets[0]["count"] == 3


async def test_marathon_days_unlock_one_per_day(client, session):
    school = await make_school(client)
    await as_admin(client, TEACHER)
    tpl = await client.post(
        f"/api/v1/admin/schools/{school}/templates/marathon", json={"template": "7"}
    )
    assert tpl.status_code == 201 and len(tpl.json()["days"]) == 7
    marathon = tpl.json()
    marathon["published"] = True
    await client.put(f"/api/v1/admin/schools/{school}/marathons/{marathon['id']}", json=marathon)

    await as_student(client, 8030, "hangeul")
    joined = (await client.post(f"/api/v1/marathons/{marathon['id']}/join")).json()
    assert joined["joined"] and not joined["days"][0]["locked"] and joined["days"][1]["locked"]
    assert joined["days"][1]["tasks"] == []  # tomorrow's tasks stay hidden
    early = await client.post(f"/api/v1/marathons/{marathon['id']}/days/2/done")
    assert early.status_code == 409
    done = (await client.post(f"/api/v1/marathons/{marathon['id']}/days/1/done")).json()
    assert done["completed"] == 1
    # Twice changes nothing; the points are given once.
    await client.post(f"/api/v1/marathons/{marathon['id']}/days/1/done")
    assert (await client.get("/api/v1/leaderboard")).json()["me"]["points"] == 10

    # Two days later, days 2 and 3 are open.
    entry = await session.scalar(
        MarathonEntry.__table__.select().where(MarathonEntry.marathon_id == marathon["id"])
    )
    from sqlalchemy import update

    await session.execute(
        update(MarathonEntry)
        .where(MarathonEntry.id == entry)
        .values(joined_on=(utcnow() - timedelta(days=2)).date())
    )
    await session.commit()
    view = (await client.get(f"/api/v1/marathons/{marathon['id']}")).json()
    assert [d["locked"] for d in view["days"][:4]] == [False, False, False, True]


async def test_resources_belong_to_one_school(client):
    first = await make_school(client, "hangeul", TEACHER)
    await make_school(client, "turkce", OTHER_TEACHER, "tr")
    await as_admin(client, TEACHER)
    bad = await client.post(
        f"/api/v1/admin/schools/{first}/resources",
        json={"title": "x", "kind": "link", "url": "ftp://x"},
    )
    assert bad.status_code == 422
    made = await client.post(
        f"/api/v1/admin/schools/{first}/resources",
        json={"title": "TTMIK", "kind": "link", "url": "https://talktomeinkorean.com"},
    )
    assert made.status_code == 201
    await as_student(client, 8040, "hangeul")
    assert [r["title"] for r in (await client.get("/api/v1/resources")).json()] == ["TTMIK"]
    await as_student(client, 8041, "turkce")
    assert (await client.get("/api/v1/resources")).json() == []
    await as_admin(client, OTHER_TEACHER)
    steal = await client.delete(f"/api/v1/admin/schools/{first}/resources/{made.json()['id']}")
    assert steal.status_code == 404


async def test_course_from_a_template(client):
    school = await make_school(client)
    await as_admin(client, TEACHER)
    templates = (await client.get("/api/v1/admin/templates")).json()
    assert {t["key"] for t in templates["courses"]} >= {"beginner", "grammar", "exam"}
    res = await client.post(
        f"/api/v1/admin/schools/{school}/templates/course",
        json={"template": "beginner", "title": "Korean A1", "level": "A1"},
    )
    assert res.status_code == 201
    course = (
        await client.get(f"/api/v1/admin/schools/{school}/content/courses/{res.json()['id']}")
    ).json()
    assert len(course["units"]) == 12 and len(course["units"][0]["lessons"]) == 4


async def test_teachers_are_reminded_before_the_plan_ends(client, session_factory):
    from app.core.config import get_settings
    from app.services import reminders

    await make_school(client)
    sent: list[tuple[int, str]] = []

    def sender_for(teacher_id):
        async def send(chat_id, text, markup):
            sent.append((chat_id, text))
            return True

        return send

    await set_clock(client, 12)  # 2 days of the 14-day trial left
    totals = await reminders.run_once(session_factory, get_settings(), sender_for)
    assert totals["billing"] == 1 and sent[-1][0] == TEACHER and "2 kundan" in sent[-1][1]
    again = await reminders.run_once(session_factory, get_settings(), sender_for)
    assert again["billing"] == 0  # once per day of the countdown
    await set_clock(client, 16)  # overdue, in the grace days
    totals = await reminders.run_once(session_factory, get_settings(), sender_for)
    assert totals["billing"] == 1 and "muddati o\u2018tdi" in sent[-1][1]

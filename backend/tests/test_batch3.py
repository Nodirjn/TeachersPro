"""Batch 3: school branding, owner numbers, the activity history and content editors."""

import io

from openpyxl import Workbook
from PIL import Image

from app.core.config import get_settings
from app.services import teachers
from app.services.content import upsert_course
from tests.conftest import login
from tests.test_admin_panel import OTHER_TOKEN, admin_login
from tests.test_teachers import dev_login


def _png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (400, 300), (200, 30, 90)).save(buf, "PNG")
    return buf.getvalue()


async def test_branding_reaches_the_mini_app(client, session, tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "reading_dir", str(tmp_path))
    school = await teachers.create_teacher(session, "aziza", "Aziza", OTHER_TOKEN, [777])
    await admin_login(client, 777)
    base = f"/api/v1/admin/schools/{school.id}"
    res = await client.patch(
        f"{base}/branding",
        json={"app_title": "Aziza English", "tagline": "IELTS 7+", "brand_color": "teal"},
    )
    assert res.status_code == 200 and res.json()["brand_color"] == "teal"
    assert (await client.patch(f"{base}/branding", json={"brand_color": "gold"})).status_code == 422
    bad = await client.post(f"{base}/logo", files={"file": ("x.png", b"not an image")})
    assert bad.status_code == 422
    logo = await client.post(f"{base}/logo", files={"file": ("logo.png", _png(), "image/png")})
    url = logo.json()["logo_url"]
    assert url.startswith("/api/v1/schools/aziza/logo?v=")

    await dev_login(client, 5401, "Jasur", teacher="aziza")
    info = (await client.get("/api/v1/me/school")).json()
    assert info["app_title"] == "Aziza English" and info["logo_url"] == url
    image = await client.get(url)
    assert image.status_code == 200 and Image.open(io.BytesIO(image.content)).size == (256, 256)

    # Another school's admin cannot change it, and the history shows only Aziza's actions.
    await admin_login(client, 999)
    log = (await client.get("/api/v1/admin/audit")).json()["items"]
    assert {i["action"] for i in log} == {"branding.update"}
    await admin_login(client, 777)
    me = (await client.get("/api/v1/admin/me")).json()
    assert [s["id"] for s in me["schools"]] == [school.id]
    assert (await client.patch("/api/v1/admin/schools/1/branding", json={})).status_code == 404
    assert (await client.get("/api/v1/admin/platform")).status_code == 403


async def test_owner_sees_platform_numbers(client, session):
    await login(client, telegram_id=5501, name="Ali")
    await admin_login(client, 999)
    data = (await client.get("/api/v1/admin/platform")).json()
    assert len(data["days"]) == 30 and len(data["series"]["new"]) == 30
    assert data["totals"]["students"] >= 1 and data["series"]["new"][-1] >= 1
    assert data["schools"][0]["name"]


async def test_teacher_builds_a_course_and_a_student_takes_it(client, session):
    await admin_login(client, 999)
    base = "/api/v1/admin/schools/1/content"
    course = (
        await client.post(
            f"{base}/courses", json={"title": "IELTS Writing", "level": "B2", "access": "public"}
        )
    ).json()
    course = (
        await client.post(f"{base}/courses/{course['id']}/units", json={"title": "Task 1"})
    ).json()
    unit = course["units"][0]
    course = (
        await client.post(f"{base}/units/{unit['id']}/lessons", json={"title": "Graphs"})
    ).json()
    lesson = course["units"][0]["lessons"][0]
    res = await client.patch(
        f"{base}/lessons/{lesson['id']}",
        json={"video": "https://youtu.be/dQw4w9WgXcQ", "duration": "4:10"},
    )
    assert res.json()["units"][0]["lessons"][0]["video_id"] == "dQw4w9WgXcQ"
    bad = await client.post(
        f"{base}/lessons/{lesson['id']}/activities",
        json={
            "kind": "quiz",
            "title": "Q",
            "questions": [{"prompt": "?", "options": ["a", "b"], "answer": 3}],
        },
    )
    assert bad.status_code == 422
    quiz = {
        "kind": "quiz",
        "title": "Graph words",
        "text": "Sales rose sharply in May.",
        "questions": [
            {"prompt": "Sales ___ in May.", "options": ["rose", "rise"], "answer": 0},
            {"prompt": "sharply = ?", "options": ["slowly", "quickly"], "answer": 1},
        ],
    }
    course = (await client.post(f"{base}/lessons/{lesson['id']}/activities", json=quiz)).json()
    activity = course["units"][0]["lessons"][0]["activities"][0]
    assert activity["payload"]["questions"][1]["answer"] == 1
    await client.patch(f"{base}/courses/{course['id']}", json={"published": True})

    # The student opens it in the Mini App and answers.
    await login(client, telegram_id=5601, name="Nodira")
    slugs = [c["slug"] for c in (await client.get("/api/v1/courses")).json()]
    assert course["slug"] in slugs
    shown = (await client.get(f"/api/v1/activities/{activity['id']}")).json()
    assert shown["payload"]["text"] and "answer" not in shown["payload"]["questions"][0]
    res = await client.post(
        f"/api/v1/activities/{activity['id']}/submit", json={"answers": {"q1": 0, "q2": 1}}
    )
    assert res.status_code == 200, res.text

    # Now it has results: the lesson and activity cannot be deleted, only hidden.
    await admin_login(client, 999)
    assert (await client.delete(f"{base}/activities/{activity['id']}")).status_code == 409
    assert (await client.delete(f"{base}/courses/{course['id']}")).status_code == 409
    log = (await client.get("/api/v1/admin/audit?school_id=1")).json()["items"]
    assert any(i["action"] == "content.activity" for i in log)


async def test_yaml_loader_keeps_panel_edits(client, session):
    await admin_login(client, 999)
    base = "/api/v1/admin/schools/1/content"
    courses = (await client.get(f"{base}/courses")).json()
    first = courses[0]
    await client.patch(f"{base}/courses/{first['id']}", json={"title": "Renamed in panel"})
    report = await upsert_course(session, {"slug": first["slug"], "title": "From YAML"}, 1)
    assert report.skipped
    again = (await client.get(f"{base}/courses/{first['id']}")).json()
    assert again["title"] == "Renamed in panel"


async def test_vocab_import_from_excel(client, session):
    school = await teachers.create_teacher(session, "aziza", "Aziza", OTHER_TOKEN, [777])
    book = Workbook()
    sheet = book.active
    sheet.append(["Unit", "English", "O\u2018zbekcha", "Misol"])
    sheet.append([1, "kettle", "choynak", "Put the kettle on."])
    sheet.append([1, "cup", "piyola", ""])
    sheet.append([2, "spoon", "qoshiq", ""])
    buf = io.BytesIO()
    book.save(buf)
    await admin_login(client, 777)
    base = f"/api/v1/admin/schools/{school.id}/content"
    files = {"file": ("words.xlsx", buf.getvalue())}
    preview = (
        await client.post(f"{base}/vocab/enterprise3", files=files, data={"dry_run": "true"})
    ).json()
    assert preview["rows"] == 3 and preview["units"] == [1, 2]
    done = (await client.post(f"{base}/vocab/enterprise3", files=files)).json()
    assert done["created"] == 3
    again = (await client.post(f"{base}/vocab/enterprise3", files=files)).json()
    assert again["created"] == 0 and again["updated"] == 3
    decks = (await client.get(f"{base}/vocab")).json()
    e3 = next(d for d in decks if d["deck"] == "enterprise3")
    assert e3["words"] == 3 and e3["from_panel"]
    bad = await client.post(f"{base}/vocab/enterprise3", files={"file": ("w.csv", b"a,b\n1,2\n")})
    assert bad.status_code == 422

    await dev_login(client, 5701, "Jasur", teacher="aziza")
    assert (await client.get("/api/v1/me/school")).json()["features"]["enterprise3"]


async def test_teacher_sets_own_speaking_topic(client, session):
    from app.services.speaking import today

    school = await teachers.create_teacher(session, "aziza", "Aziza", OTHER_TOKEN, [777])
    day = today(get_settings()).isoformat()
    await admin_login(client, 777)
    base = f"/api/v1/admin/schools/{school.id}/content"
    res = await client.put(
        f"{base}/topics",
        json={"day": day, "level": "A2", "title": "My school", "questions": ["Where is it?"]},
    )
    assert res.status_code == 200
    topics = (await client.get(f"{base}/topics")).json()
    assert topics["days"][0]["levels"]["A2"]["own"] is True

    await dev_login(client, 5801, "Jasur", teacher="aziza")
    assert (await client.get("/api/v1/speaking/today")).json()["title"] == "My school"
    # Laylo's students still get the shared topic.
    await login(client, telegram_id=5802, name="Malika")
    assert (await client.get("/api/v1/speaking/today")).json()["title"] != "My school"

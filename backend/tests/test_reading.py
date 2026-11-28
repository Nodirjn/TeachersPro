"""Extensive reading: PDFs, server-validated time and pages, completion, permissions."""

import io
from datetime import UTC, datetime, timedelta

import pytest
from pypdf import PdfWriter

from app.core.config import get_settings
from app.services import reading
from tests.conftest import login


def make_pdf(pages: int = 12) -> bytes:
    writer = PdfWriter()
    for _ in range(pages):
        writer.add_blank_page(width=300, height=400)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


class Clock:
    """Stands in for the server clock, so tests can let time pass."""

    def __init__(self) -> None:
        self.now = datetime(2026, 11, 13, 10, 0, tzinfo=UTC)

    def __call__(self) -> datetime:
        return self.now

    def tick(self, seconds: float) -> None:
        self.now += timedelta(seconds=seconds)


@pytest.fixture
def clock(monkeypatch, tmp_path):
    c = Clock()
    monkeypatch.setattr(reading, "utcnow", c)
    monkeypatch.setattr(get_settings(), "reading_dir", str(tmp_path))
    return c


async def admin(client):
    res = await client.post("/api/v1/admin/auth/dev", json={"telegram_id": 999})
    client.headers["Authorization"] = f"Bearer {res.json()['access_token']}"
    me = (await client.get("/api/v1/admin/me")).json()
    return me["schools"][0]["id"]


async def setup_assignment(client, *, pages=(1, 3), minutes=1, group="10-A", deadline=None):
    """A Laylo student in class 10-A and an assignment for that class."""
    await login(client, telegram_id=7001, name="Malika")
    student_token = client.headers["Authorization"]
    sid = await admin(client)
    up = await client.post(
        f"/api/v1/admin/schools/{sid}/reading/materials",
        files={"file": ("leaf.pdf", make_pdf(12), "application/pdf")},
        data={"title": "The Last Leaf", "author": "O. Henry", "level": "B1"},
    )
    assert up.status_code == 201, up.text
    assert up.json()["total_pages"] == 12
    body = {
        "material_id": up.json()["id"],
        "group": group,
        "start_page": pages[0],
        "end_page": pages[1],
        "min_minutes": minutes,
        "deadline": deadline,
    }
    created = await client.post(f"/api/v1/admin/schools/{sid}/reading/assignments", json=body)
    assert created.status_code == 201, created.text
    return sid, created.json()["id"], student_token


async def set_group(session, telegram_id: int, group: str) -> None:
    from app.services.users import get_by_telegram_id

    user = await get_by_telegram_id(session, telegram_id)
    user.group_name = group
    await session.commit()


async def test_upload_rejects_non_pdfs(client, clock):
    sid = await admin(client)
    bad = await client.post(
        f"/api/v1/admin/schools/{sid}/reading/materials",
        files={"file": ("x.pdf", b"hello", "application/pdf")},
        data={"title": "X", "level": "B1"},
    )
    assert bad.status_code == 422


async def test_reading_flow_is_validated_by_the_server(client, session, clock):
    sid, aid, student = await setup_assignment(client)
    await set_group(session, 7001, "10-A")
    client.headers["Authorization"] = student

    # 1. The student sees the task and can open the PDF.
    mine = (await client.get("/api/v1/reading")).json()
    assert [a["id"] for a in mine] == [aid] and mine[0]["progress"]["status"] == "assigned"
    pdf = await client.get(f"/api/v1/reading/assignments/{aid}/file")
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")

    start = (await client.post(f"/api/v1/reading/assignments/{aid}/sessions")).json()
    key = start["session"]
    url = f"/api/v1/reading/sessions/{key}/beat"

    async def beat(seq, pages, active=True, page=None, wait=15):
        clock.tick(wait)
        res = await client.post(
            url,
            json={"seq": seq, "page": page, "pages": pages, "active": active},
        )
        assert res.status_code == 200, res.text
        return res.json()

    # 9. Fake time: claiming an hour in one beat only counts the seconds that passed.
    out = await beat(1, {"1": 3600, "2": 3600, "3": 3600, "9": 3600}, wait=2)
    assert out["active_seconds"] == 2 and out["pages_viewed"] == 0  # 2 s < 5 s per page

    # A repeated beat (network retry) is not counted twice.
    again = await client.post(url, json={"seq": 1, "pages": {"1": 10}, "active": True})
    assert again.json()["counted"] is False and again.json()["active_seconds"] == 2

    # 2. Reading page 1, then 2: each needs 5 validated seconds.
    out = await beat(2, {"1": 15}, page=1)
    assert out["viewed_pages"] == [1] and out["active_seconds"] == 17

    # 7/8. Paused or in another app: the silence is not counted...
    out = await beat(3, {}, active=False, wait=300)
    assert out["active_seconds"] == 17
    # ...and a long gap without a pause (closed app, lost network) isn't either.
    out = await beat(4, {"2": 15}, wait=600)
    assert out["active_seconds"] == 17 and out["viewed_pages"] == [1]

    # 3. Skipping: pages outside the assignment never count.
    out = await beat(5, {"2": 15, "9": 15}, page=2)
    assert out["viewed_pages"] == [1, 2] and out["status"] == "in_progress"

    # 5. Close and resume: a new sitting starts where the student stopped.
    resumed = (await client.post(f"/api/v1/reading/assignments/{aid}/sessions")).json()
    assert resumed["progress"]["current_page"] == 2
    old = await client.post(url, json={"seq": 6, "pages": {"3": 10}, "active": True})
    assert old.status_code == 409  # the old sitting is closed
    url = f"/api/v1/reading/sessions/{resumed['session']}/beat"

    # 11. All pages viewed but not yet the minimum time: still in progress.
    out = await beat(1, {}, active=False, wait=1)  # resync after opening
    out = await beat(2, {"3": 15}, page=3)
    assert out["pages_viewed"] == 3 and out["status"] == "in_progress"
    while out["active_seconds"] < 60:
        out = await beat(out["active_seconds"] + 100, {"3": 15}, page=3)
    assert out["status"] == "completed" and out["completed_at"]

    # 12. The teacher sees the result and can export it.
    sid = await admin(client)
    detail = (await client.get(f"/api/v1/admin/schools/{sid}/reading/assignments/{aid}")).json()
    row = detail["rows"][0]
    assert row["status"] == "completed" and row["pages_viewed"] == 3
    assert detail["counts"]["completed"] == 1
    csv = await client.get(f"/api/v1/admin/schools/{sid}/reading/export.csv")
    assert "The Last Leaf" in csv.text and "completed" in csv.text


async def test_students_only_get_their_own_assignments(client, session, clock):
    sid, aid, _ = await setup_assignment(client, group="10-A")
    # 10. A student of another class can't see, open or read it.
    await login(client, telegram_id=7002, name="Jasur")
    await set_group(session, 7002, "11-B")
    assert (await client.get("/api/v1/reading")).json() == []
    assert (await client.get(f"/api/v1/reading/assignments/{aid}")).status_code == 404
    assert (await client.get(f"/api/v1/reading/assignments/{aid}/file")).status_code == 404
    assert (await client.post(f"/api/v1/reading/assignments/{aid}/sessions")).status_code == 404

    # Nor use someone else's sitting.
    await login(client, telegram_id=7001, name="Malika")
    await set_group(session, 7001, "10-A")
    key = (await client.post(f"/api/v1/reading/assignments/{aid}/sessions")).json()["session"]
    await login(client, telegram_id=7002, name="Jasur")
    res = await client.post(
        f"/api/v1/reading/sessions/{key}/beat", json={"seq": 1, "pages": {}, "active": True}
    )
    assert res.status_code == 404

    # Students can't use the teacher's endpoints.
    assert (await client.get(f"/api/v1/admin/schools/{sid}/reading/assignments")).status_code == 401


async def test_overdue_and_one_student_assignments(client, session, clock):
    sid = await admin(client)
    await login(client, telegram_id=7003, name="Kamola")
    from app.services.users import get_by_telegram_id

    kamola = await get_by_telegram_id(session, 7003)
    await admin(client)
    up = await client.post(
        f"/api/v1/admin/schools/{sid}/reading/materials",
        files={"file": ("a.pdf", make_pdf(5), "application/pdf")},
        data={"title": "Short story", "level": "A2"},
    )
    mid = up.json()["id"]
    url = f"/api/v1/admin/schools/{sid}/reading/assignments"
    body = {"material_id": mid, "start_page": 1, "end_page": 5, "min_minutes": 5}
    # Pages outside the PDF, or neither class nor student, are refused.
    assert (
        await client.post(url, json={**body, "end_page": 6, "student_id": kamola.id})
    ).status_code == 422
    assert (await client.post(url, json=body)).status_code == 422
    created = await client.post(
        url, json={**body, "student_id": kamola.id, "deadline": "2020-01-01"}
    )
    assert created.json()["counts"]["overdue"] == 1
    await login(client, telegram_id=7003, name="Kamola")
    mine = (await client.get("/api/v1/reading")).json()
    assert mine[0]["progress"]["status"] == "overdue"


async def test_library_lets_students_read_any_book(client, session, clock):
    sid = await admin(client)
    up = await client.post(
        f"/api/v1/admin/schools/{sid}/reading/materials",
        files={"file": ("b.pdf", make_pdf(2), "application/pdf")},
        data={"title": "Free Book", "level": "A2"},
    )
    mid = up.json()["id"]
    await login(client, telegram_id=7010, name="Aziz")

    books = (await client.get("/api/v1/reading/library")).json()
    assert [b["title"] for b in books] == ["Free Book"] and books[0]["progress"] is None
    opened = (await client.post(f"/api/v1/reading/library/{mid}/open")).json()
    again = (await client.post(f"/api/v1/reading/library/{mid}/open")).json()
    assert opened == again  # one own reading per book
    aid = opened["assignment_id"]
    assert (await client.get("/api/v1/reading")).json() == []  # not a teacher's task

    key = (await client.post(f"/api/v1/reading/assignments/{aid}/sessions")).json()["session"]
    url = f"/api/v1/reading/sessions/{key}/beat"
    for seq, page in ((1, "1"), (2, "2")):
        clock.tick(10)
        out = (await client.post(url, json={"seq": seq, "pages": {page: 10}})).json()
    assert out["status"] == "completed"  # whole book viewed, no minimum time
    books = (await client.get("/api/v1/reading/library")).json()
    assert books[0]["progress"]["status"] == "completed"

    # The teacher sees it on the book, not among the class tasks.
    await admin(client)
    mats = (await client.get(f"/api/v1/admin/schools/{sid}/reading/materials")).json()
    assert mats[0]["readers"] == 1 and mats[0]["finished"] == 1
    tasks = (await client.get(f"/api/v1/admin/schools/{sid}/reading/assignments")).json()
    assert tasks["assignments"] == []
    csv = await client.get(f"/api/v1/admin/schools/{sid}/reading/export.csv")
    assert "Library (own choice)" in csv.text

    # An archived book disappears from the Library.
    await client.patch(
        f"/api/v1/admin/schools/{sid}/reading/materials/{mid}", json={"active": False}
    )
    await login(client, telegram_id=7010, name="Aziz")
    assert (await client.get("/api/v1/reading/library")).json() == []


async def test_covers_and_clean_titles(client, session, clock):
    sid = await admin(client)
    up = await client.post(
        f"/api/v1/admin/schools/{sid}/reading/materials",
        files={"file": ("x.pdf", make_pdf(3), "application/pdf")},
        data={"title": "B1_Reader_3_the_borrowed_life", "level": "B1"},
    )
    mid = up.json()["id"]
    cover = await client.get(f"/api/v1/admin/schools/{sid}/reading/materials/{mid}/cover")
    assert cover.status_code == 200 and cover.content[:2] == b"\xff\xd8"  # a JPEG
    await login(client, telegram_id=7020, name="Ali")
    books = (await client.get("/api/v1/reading/library")).json()
    assert books[0]["title"] == "B1 Reader 3 the borrowed life"
    assert (await client.get(f"/api/v1/reading/covers/{mid}")).status_code == 200
    assert (await client.get("/api/v1/reading/covers/999")).status_code == 404

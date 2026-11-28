"""Enterprise 3 Grammar: answers stay on the server, practice checks, mini tests, skills."""

from app.services import grammar
from tests.conftest import login
from tests.test_admin_panel import OTHER_TOKEN
from tests.test_teachers import dev_login

BOOK = grammar.load()


def _right(item: dict):  # type: ignore[no-untyped-def]
    kind = item["type"]
    if kind == "mcq":
        return item["answer"]
    if kind == "error_correction":
        return {"word": grammar.error_span(item)[0], "option": item["answer"]}
    if kind in grammar.TEXT_TYPES:
        return {str(g["n"]): g["answers"][0] for g in item["gaps"]}
    return item["answers"][0]


def test_whole_book_is_valid_and_every_right_answer_passes():
    assert len(BOOK.units) == 25 and len(BOOK.topics) == 77
    for item in BOOK.items.values():
        assert grammar.check(item, _right(item))["correct"], item["id"]


def test_answer_comparison_is_forgiving_but_not_too_much():
    item = BOOK.items["u1_t1_e6"]  # Does he speak three languages?
    assert grammar.check(item, "  does he SPEAK three languages ")["correct"]
    assert not grammar.check(item, "Do he speak three languages?")["correct"]
    ec = BOOK.items["u1_t3_e5"]  # "are needing" -> two words
    assert grammar.check(ec, {"word": 2, "option": ec["answer"]})["correct"]
    assert not grammar.check(ec, {"word": 0, "option": ec["answer"]})["correct"]
    up = BOOK.unit(1)["unit_practice"][0]
    half = {str(g["n"]): g["answers"][-1] for g in up["gaps"][:3]}
    assert 0 < grammar.check(up, half)["score"] < 1


async def test_student_practises_and_takes_mini_tests(client, session):
    await login(client, telegram_id=6101, name="Malika")
    data = (await client.get("/api/v1/grammar")).json()
    assert len(data["units"]) == 25 and data["units"][0]["topics"][0]["id"] == "u1_t1"

    topic = (await client.get("/api/v1/grammar/topics/u1_t1")).json()
    assert topic["lesson"]["formula"] and topic["next"] == "u1_t2"
    for e in topic["exercises"]:
        assert "answer" not in e and "answers" not in e and "explanation_uz" not in e
    res = (
        await client.post("/api/v1/grammar/check", json={"id": "u1_t1_e1", "answer": "go"})
    ).json()
    assert not res["correct"] and res["feedback"] and res["solution"] == "goes"

    test = (
        await client.get("/api/v1/grammar/test", params={"kind": "topic", "ref": "u1_t1"})
    ).json()
    ids = [q["id"] for q in test["questions"]]
    assert len(ids) == 6
    # Leaving questions out is not allowed; a test of someone else's topic neither.
    short = {"kind": "topic", "ref": "u1_t1", "answers": {ids[0]: "x"}}
    assert (await client.post("/api/v1/grammar/test", json=short)).status_code == 422
    alien = {"kind": "topic", "ref": "u1_t1", "answers": {"u2_t1_e1": "x", **{i: "" for i in ids}}}
    assert (await client.post("/api/v1/grammar/test", json=alien)).status_code == 422
    answers = {i: _right(BOOK.items[i]) for i in ids}
    answers[ids[0]] = "wrong"
    done = (
        await client.post(
            "/api/v1/grammar/test", json={"kind": "topic", "ref": "u1_t1", "answers": answers}
        )
    ).json()
    assert done["score"] == 83 and done["passed"] and done["correct"] == 5

    mixed = (
        await client.get(
            "/api/v1/grammar/test", params={"kind": "mixed", "ref": "1-3", "count": 12}
        )
    ).json()
    assert len(mixed["questions"]) == 12
    assert {BOOK.item_scope[q["id"]][0] for q in mixed["questions"]} <= {1, 2, 3}

    data = (await client.get("/api/v1/grammar")).json()
    assert data["units"][0]["topics"][0]["test"]["best"] == 83
    progress = (await client.get("/api/v1/me/progress")).json()
    assert progress["skills"]["grammar"] == 83


async def test_other_schools_do_not_get_the_book(client, session):
    from app.services import teachers

    await teachers.create_teacher(session, "aziza", "Aziza", OTHER_TOKEN, [777])
    await dev_login(client, 6201, "Jasur", teacher="aziza")
    assert (await client.get("/api/v1/grammar")).status_code == 404
    assert (await client.get("/api/v1/me/school")).json()["features"]["grammar"] is False

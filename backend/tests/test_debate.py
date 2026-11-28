from app.services import debate
from tests.conftest import login


def test_ten_debates_with_valid_content():
    debates = debate.load_debates()
    assert [d.id for d in debates] == list(range(1, 11))
    for d in debates:
        assert len(d.statements) == 6
        assert {s.side for s in d.statements} == set(debate.SIDES)
        assert len(d.evidence.options) == 3 and len(d.conclusion.options) == 3
        assert all(d.evidence.whys) and all(d.conclusion.whys)
    assert debate.MAX_SCORE == 10


def test_stars():
    assert [debate.stars_for(s) for s in (10, 9, 8, 7, 6, 5, 4)] == [3, 3, 2, 2, 1, 1, 0]


def _perfect(d: debate.Debate, wrong_sorts: int = 0) -> dict:
    sort = {}
    for i, s in enumerate(d.statements):
        side = s.side
        if i < wrong_sorts:
            side = next(x for x in debate.SIDES if x != s.side)
        sort[s.n] = side
    return {"sort": sort, "evidence": d.evidence.answer, "conclusion": d.conclusion.answer}


async def test_list_check_finish_and_unlock(client):
    await login(client)
    data = (await client.get("/api/v1/debate")).json()
    assert len(data["debates"]) == 10 and data["max_stars"] == 30
    assert [d["unlocked"] for d in data["debates"]] == [True] + [False] * 9
    first = data["debates"][0]
    assert "side" not in first["statements"][0] and "answer" not in first["evidence"]
    assert (
        await client.post("/api/v1/debate/2/check", json={"stage": "evidence", "choice": 0})
    ).status_code == 403

    d = debate.get_debate(1)
    s = d.statements[0]
    res = (
        await client.post(
            "/api/v1/debate/1/check", json={"stage": "sort", "n": s.n, "side": s.side}
        )
    ).json()
    assert res["correct"] and res["answer"] == s.side and res["why"] == s.why
    wrong = (d.evidence.answer + 1) % 3
    res = (
        await client.post("/api/v1/debate/1/check", json={"stage": "evidence", "choice": wrong})
    ).json()
    assert not res["correct"] and res["answer"] == d.evidence.answer and res["why_picked"]

    low = {"sort": {}, "evidence": None, "conclusion": None}
    out = (await client.post("/api/v1/debate/1/finish", json=low)).json()
    assert out["score"] == 0 and out["stars"] == 0 and not out["next_unlocked"]

    out = (await client.post("/api/v1/debate/1/finish", json=_perfect(d, wrong_sorts=2))).json()
    assert out["score"] == 8 and out["stars"] == 2
    assert out["parts"] == {"sort": [4, 6], "evidence": [2, 2], "conclusion": [2, 2]}
    assert out["next_unlocked"] and out["is_best"]

    data = (await client.get("/api/v1/debate")).json()
    assert data["debates"][1]["unlocked"] and data["total_stars"] == 2


async def test_debate_results_are_separate_from_detective(client):
    await login(client, telegram_id=3001, name="Dilnoza")
    for d in debate.load_debates():
        out = (await client.post(f"/api/v1/debate/{d.id}/finish", json=_perfect(d))).json()
    assert out["all_done"] and out["stars"] == 3
    detective = (await client.get("/api/v1/critical")).json()
    assert detective["total_stars"] == 0
    board = (await client.get("/api/v1/critical/leaderboard?mode=debate")).json()
    assert board["me"]["score"] == 100 and board["me"]["stars"] == 30
    assert (await client.get("/api/v1/critical/leaderboard")).json()["me"] is None

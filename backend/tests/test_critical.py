from app.services import critical
from tests.conftest import login


def test_catalog_has_nine_cases_with_balanced_components():
    catalog = critical.load_catalog()
    assert [g.id for g in catalog.games] == list(range(1, 10))
    for game in catalog.games:
        assert len(game.questions) == 8
        for component in critical.COMPONENTS:
            assert sum(q.component == component for q in game.questions) == 2
        for q in game.questions:
            assert len(set(q.options)) == 4
    assert set(catalog.instructions) == set(critical.COMPONENTS)


def test_scoring_rules():
    assert critical.speed_bonus(3_000) == 5
    assert critical.speed_bonus(45_000) == 0
    assert 0 < critical.speed_bonus(30_000) < 5
    assert [critical.stars_for(c, 8) for c in (8, 7, 6, 5, 4, 3)] == [3, 2, 2, 1, 1, 0]


def _answers(game: critical.Game, right: int, ms: int = 5_000) -> list[dict]:
    out = []
    for i, q in enumerate(game.questions):
        choice = q.answer if i < right else (q.answer + 1) % 4
        out.append({"n": q.n, "choice": choice, "ms": ms})
    return out


async def test_list_hides_answers_and_locks_later_cases(client):
    await login(client)
    data = (await client.get("/api/v1/critical")).json()
    assert len(data["games"]) == 9 and data["max_stars"] == 27
    assert [g["unlocked"] for g in data["games"]] == [True] + [False] * 8
    question = data["games"][0]["questions"][0]
    assert "answer" not in question and len(question["options"]) == 4
    assert (
        await client.post("/api/v1/critical/2/check", json={"n": 1, "choice": 0})
    ).status_code == 403


async def test_check_and_finish_unlocks_next_case(client):
    await login(client)
    game = critical.load_catalog().get(1)
    q = game.questions[0]
    check = (
        await client.post("/api/v1/critical/1/check", json={"n": 1, "choice": q.answer})
    ).json()
    assert check == {"correct": True, "answer": q.answer, "explanation": q.explanation}

    low = (
        await client.post("/api/v1/critical/1/finish", json={"answers": _answers(game, 3)})
    ).json()
    assert low["stars"] == 0 and not low["next_unlocked"]

    res = (
        await client.post("/api/v1/critical/1/finish", json={"answers": _answers(game, 8)})
    ).json()
    assert res["correct"] == 8 and res["stars"] == 3 and res["score"] == 8 * 15
    assert res["components"] == {c: [2, 2] for c in critical.COMPONENTS}
    assert res["is_best"] and res["next_unlocked"] and not res["badge"]
    assert res["best"]["attempts"] == 2

    # A worse later run doesn't lower the best result or the stars.
    await client.post("/api/v1/critical/1/finish", json={"answers": _answers(game, 4)})
    data = (await client.get("/api/v1/critical")).json()
    assert data["games"][0]["best"]["stars"] == 3 and data["games"][0]["best"]["score"] == 120
    assert data["games"][1]["unlocked"]


async def test_badge_and_leaderboard(client):
    catalog = critical.load_catalog()
    await login(client, telegram_id=2001, name="Bobur")
    await client.post("/api/v1/critical/1/finish", json={"answers": _answers(catalog.get(1), 5)})

    await login(client, telegram_id=2002, name="Zarina")
    for game in catalog.games:
        res = (
            await client.post(
                f"/api/v1/critical/{game.id}/finish", json={"answers": _answers(game, 8)}
            )
        ).json()
    assert res["badge"]
    board = (await client.get("/api/v1/critical/leaderboard")).json()
    assert [r["name"] for r in board["rows"]] == ["Zarina", "Bobur"]
    assert board["me"]["rank"] == 1 and board["me"]["me"]

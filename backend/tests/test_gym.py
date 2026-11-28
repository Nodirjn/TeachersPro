import pytest

from app.services import gym
from app.services import gym_text as tx
from tests.conftest import login


def raw(activity: str, set_id: str) -> dict:
    return gym.load_catalog().get(activity, set_id)


def by_key(graded: gym.Graded) -> dict[str, tx.Check]:
    return {c.key: c for c in graded.checks}


def test_catalog_has_three_levels_for_every_activity():
    catalog = gym.load_catalog()
    for activity in gym.ACTIVITIES:
        levels = sorted(r["level"] for r in catalog.sets[activity].values())
        assert levels == sorted(gym.LEVELS), activity


def test_public_sets_hide_answer_keys():
    import json

    catalog = gym.load_catalog()
    for activity, sets in catalog.sets.items():
        for r in sets.values():
            text = json.dumps(gym.public_set(activity, r))
            for secret in ('"verdict"', '"quality"', '"stronger"', '"model"', '"answer"', '"why"'):
                assert secret not in text, (activity, secret)


def test_why_ladder_accepts_notes_and_original_ideas():
    r = raw("why_ladder", "wl-homework")
    good = gym.grade(
        "why_ladder",
        r,
        {
            "opinion": "agree",
            "reason": "practise new words",  # notes are fine
            "explanation": "This happens because repeating words at home helps us remember them in class.",
            "example": "For example, my teacher gives us 10 words every evening and I remember them on Friday.",
            "final": "I agree that homework is useful. The main reason is practice. This happens because we repeat new words at home. For example, I learned 10 words a day last month.",
        },
    )
    checks = by_key(good)
    assert checks["reason"].status == tx.RELEVANT and not checks["reason"].original
    assert checks["explanation"].status == tx.RELEVANT
    assert checks["example"].status == tx.RELEVANT
    assert checks["final"].status == tx.RELEVANT
    assert good.score >= 80

    # An original, on-topic reason that is not in the bank is NOT rejected.
    original = gym.grade(
        "why_ladder",
        r,
        {"opinion": "disagree", "reason": "homework can be done together with classmates online"},
    )
    c = by_key(original)["reason"]
    assert c.status == tx.RELEVANT and c.original
    assert original.needs_review

    # Repeating the statement is "reconsider", with an explanation.
    copy = gym.grade("why_ladder", r, {"reason": "Students should get homework every day"})
    assert by_key(copy)["reason"].status == tx.RECONSIDER


def test_argument_builder_order_and_own_peel():
    r = raw("argument_builder", "ab-breakfast")
    perfect = ["point", "explanation", "example", "link"]
    g = gym.grade(
        "argument_builder",
        r,
        {
            "orders": [perfect, ["example", "point", "explanation", "link"]],
            "own": {
                "point": "Sport keeps teenagers healthy and fit.",
                "explanation": "This is because exercise makes the heart strong and reduces stress.",
                "example": "For example, my friend Aziz plays football twice a week and sleeps much better.",
                "link": "Therefore, weekly sport is good for every teenager's health.",
            },
        },
    )
    checks = by_key(g)
    assert checks["order0"].status == tx.RELEVANT
    assert checks["order1"].status == tx.RECONSIDER  # only "link" in place
    assert checks["own_link"].status == tx.RELEVANT


def test_three_reasons_rejects_the_same_idea_twice():
    r = raw("three_reasons", "tr-free-university")
    g = gym.grade(
        "three_reasons",
        r,
        {
            "reasons": [
                "poor families can't afford fees",
                "it costs too much money for families",
                "more doctors and engineers",
            ],
            "strongest": 2,
            "develop": "The country would have more educated workers because talented students could study. As a result, hospitals get more doctors. For example, my cousin could not pay fees.",
        },
    )
    checks = by_key(g)
    assert checks["reason0"].status == tx.RELEVANT
    assert checks["reason1"].status == tx.RECONSIDER and "same idea" in checks["reason1"].message
    assert checks["reason2"].status == tx.RELEVANT
    assert checks["reason0"].extra["dimension"] == "economic"


def test_reason_ranking_gives_partial_credit():
    r = raw("reason_ranking", "rr-uniforms")
    exact = gym.grade("reason_ranking", r, {"order": [0, 1, 2, 3, 4]})
    near = gym.grade("reason_ranking", r, {"order": [1, 0, 2, 3, 4]})
    assert exact.dims["evaluation"] == 100
    assert near.dims["evaluation"] == 80  # two neighbours swapped: half points each


def test_missing_link_levels():
    beginner = raw("missing_link", "ml-guided")
    g = gym.grade(
        "missing_link", beginner, {"items": [{"choice": 0}, {"choice": 1}, {"choice": 0}]}
    )
    assert [c.status for c in g.checks] == [tx.RELEVANT] * 3
    advanced = raw("missing_link", "ml-open")
    g = gym.grade(
        "missing_link",
        advanced,
        {
            "items": [
                {
                    "text": "Because students focus better, they remember lessons and do well in exams."
                }
            ]
        },
    )
    assert g.checks[0].status == tx.RELEVANT
    assert all(not c.key.startswith("choice") for c in g.checks)


def test_auction_scores_investment_and_refuses_overspending():
    r = raw("argument_auction", "aa-school-start")
    strong = next(i for i, c in enumerate(r["cards"]) if c["quality"] == "strong")
    weak = next(i for i, c in enumerate(r["cards"]) if c["quality"] == "weak")
    g = gym.grade(
        "argument_auction",
        r,
        {
            "bids": {str(strong): 80, str(weak): 20},
            "reflection": "I invested in the body clock card because it explains the cause.",
        },
    )
    assert g.dims["evaluation"] == 80
    with pytest.raises(gym.GymError):
        gym.grade("argument_auction", r, {"bids": {str(strong): 90, str(weak): 20}})


def test_weak_argument_and_rewrite():
    r = raw("weak_argument", "wa-social-media")
    answers = {
        "pairs": [{"stronger": p["stronger"], "weakness": p["weakness"]} for p in r["pairs"]],
        "rewrite": "Playing games for many hours can be harmful because it may reduce sleep before school.",
    }
    g = gym.grade("weak_argument", r, answers)
    assert all(c.status == tx.RELEVANT for c in g.checks)
    lazy = gym.grade("weak_argument", r, {"rewrite": "All gamers are lazy and games are bad."})
    assert by_key(lazy)["rewrite"].status in (tx.NEEDS_DEVELOPMENT, tx.RECONSIDER)


def test_language_is_scored_separately():
    r = raw("why_ladder", "wl-homework")
    sloppy = gym.grade(
        "why_ladder",
        r,
        {
            "reason": "i think practise helps",
            "explanation": "because we remember words better at home and in class",
        },
    )
    neat = gym.grade(
        "why_ladder",
        r,
        {
            "reason": "Practice helps.",
            "explanation": "Because we remember words better at home and in class.",
        },
    )
    assert sloppy.dims["language"] < neat.dims["language"]
    assert sloppy.dims["explanation"] == neat.dims["explanation"]  # grammar never lowers reasoning


async def test_student_flow_progress_and_privacy(client):
    await login(client, telegram_id=4001, name="Malika")
    home = (await client.get("/api/v1/gym")).json()
    assert len(home["activities"]) == 9 and home["is_teacher"] is False
    s = (await client.get("/api/v1/gym/sets/why_ladder/wl-homework")).json()
    assert s["statement"] and "reasons" not in s
    res = await client.post(
        "/api/v1/gym/sets/why_ladder/wl-homework/attempts",
        json={
            "answers": {
                "opinion": "agree",
                "reason": "practise new words",
                "explanation": "because we remember them",
            }
        },
    )
    assert res.status_code == 200, res.text
    attempt = res.json()
    assert attempt["reveal"]["model"] and attempt["feedback"][0]["key"] == "opinion"
    progress = (await client.get("/api/v1/gym/progress")).json()
    assert progress["completed"] == 1 and progress["attempts"] == 1
    assert any(b["key"] == "first_step" and b["earned"] for b in progress["badges"])

    # Teacher-only routes are closed to students.
    assert (await client.get("/api/v1/gym/teacher/overview")).status_code == 403

    # Another student can't see Malika's answers.
    await login(client, telegram_id=4002, name="Jasur")
    assert (await client.get(f"/api/v1/gym/attempts/{attempt['id']}")).status_code == 404


async def test_teacher_review_and_assignments(client):
    await login(client, telegram_id=4003, name="Kamola")
    res = await client.post(
        "/api/v1/gym/sets/example_hunter/eh-reading/attempts",
        json={"answers": {"best": 1, "why": "it is short", "own": "books"}},
    )
    attempt_id = res.json()["id"]

    await login(client, telegram_id=999, name="Laylo")  # admin = teacher
    overview = (await client.get("/api/v1/gym/teacher/overview")).json()
    student = next(s for s in overview["students"] if s["name"] == "Kamola")
    assert student["to_review"] == 1 and "examples" in student["flags"]
    assert "Kamola" in overview["class"]["struggling"]["examples"]

    detail = (await client.get(f"/api/v1/gym/teacher/students/{student['id']}")).json()
    assert detail["attempts"][0]["answers"]["own"] == "books"

    reviewed = await client.post(
        f"/api/v1/gym/teacher/attempts/{attempt_id}/review",
        json={
            "comment": "Give a real example with a name or a number.",
            "overrides": {"own": "reconsider", "nope": "relevant"},
        },
    )
    out = reviewed.json()
    assert out["reviewed"] and out["teacher_comment"].startswith("Give")
    assert next(f for f in out["feedback"] if f["key"] == "own")["status"] == "reconsider"

    created = await client.post(
        "/api/v1/gym/teacher/assignments",
        json={"activity": "why_ladder", "set_id": "wl-phones", "note": "Homework for Friday"},
    )
    assert created.status_code == 201 and created.json()["level"] == "intermediate"
    assignment_id = created.json()["id"]

    await login(client, telegram_id=4003, name="Kamola")
    home = (await client.get("/api/v1/gym")).json()
    assert (
        home["assignments"][0]["note"] == "Homework for Friday"
        and home["assignments"][0]["done"] is False
    )
    mine = (await client.get(f"/api/v1/gym/attempts/{attempt_id}")).json()
    assert mine["teacher_comment"] and mine["reviewed"]

    await login(client, telegram_id=999, name="Laylo")
    assert (
        await client.delete(f"/api/v1/gym/teacher/assignments/{assignment_id}")
    ).status_code == 204

from datetime import date
from pathlib import Path

import pytest

from app.services import wordpath
from app.services.vocab import load_deck, read_vocab_csv
from tests.conftest import login

CSV = Path(__file__).resolve().parents[2] / "content" / "vocab" / "beginner1000.csv"


@pytest.fixture
async def deck(session):
    await load_deck(session, wordpath.DECK, read_vocab_csv(CSV))


def test_csv_has_100_days_of_10_words():
    rows = read_vocab_csv(CSV)
    assert len(rows) == 1000
    days = {int(r["unit"]) for r in rows}
    assert days == set(range(1, 101))
    for row in rows:
        assert row["topic"] and row["example"]
        assert "___" in row["gap"], row
        assert len(row["gap_wrong"].split("|")) == 3


def test_streak_counts_back_from_today_or_yesterday():
    d = date(2026, 11, 11)
    days = {date(2026, 11, 9), date(2026, 11, 10)}
    assert wordpath.streak_from(days, d) == 2  # today not played yet: streak still alive
    assert wordpath.streak_from(days | {d}, d) == 3
    assert wordpath.streak_from({date(2026, 11, 8)}, d) == 0


async def test_free_student_gets_one_new_day_per_date(client, deck):
    await login(client)
    state = (await client.get("/api/v1/path")).json()
    assert state["total_days"] == 100 and state["current_day"] == 1
    assert state["can_start_new"] and not state["premium"]

    day1 = (await client.get("/api/v1/path/days/1")).json()
    assert len(day1["word_ids"]) == 10 and day1["review_ids"] == []

    assert (await client.get("/api/v1/path/days/2")).status_code == 403
    done = await client.post("/api/v1/path/days/1/complete", json={"correct": 40, "total": 50})
    assert done.status_code == 200
    state = done.json()
    assert state["learned"] == 10 and state["current_day"] == 2 and state["streak"] == 1
    assert not state["can_start_new"]  # free version: tomorrow
    assert (await client.get("/api/v1/path/days/2")).status_code == 403
    # Replaying a finished day is always allowed, and keeps the better score.
    assert (await client.get("/api/v1/path/days/1")).status_code == 200
    await client.post("/api/v1/path/days/1/complete", json={"correct": 10, "total": 50})
    state = (await client.get("/api/v1/path")).json()
    assert state["completed"] == [{"day": 1, "correct": 40, "total": 50}]


async def test_admin_reviews_1_3_7_and_mistakes(client, deck, session):
    await login(client, telegram_id=999, name="Laylo")  # admin = premium
    for day in range(1, 8):
        assert (
            await client.post(f"/api/v1/path/days/{day}/complete", json={"correct": 1, "total": 1})
        ).status_code == 200

    words = (await client.get("/api/v1/vocab/beginner1000")).json()["words"]
    by_day: dict[int, list[int]] = {}
    for w in words:
        by_day.setdefault(w["unit"], []).append(w["id"])
    # A word from day 2 the student keeps missing.
    missed = by_day[2][0]
    await client.post(
        "/api/v1/vocab/answers", json={"answers": [{"word_id": missed, "correct": False}]}
    )

    session8 = (await client.get("/api/v1/path/days/8")).json()
    assert session8["premium"] and session8["word_ids"] == by_day[8]
    expected = by_day[7] + by_day[5] + by_day[1]
    assert session8["review_ids"][: len(expected)] == expected
    assert missed in session8["review_ids"]
    gap_word = next(w for w in words if w["id"] == by_day[8][0])
    assert gap_word["topic"] and "___" in gap_word["gap"] and len(gap_word["gap_wrong"]) == 3

"""Vocabulary list import, word games progress and the Vocabulary skill."""

from pathlib import Path

import pytest
from sqlalchemy import select

from app.models import VocabWord
from app.services.vocab import VocabError, load_deck, read_vocab_csv
from tests.conftest import login

CSV = Path(__file__).resolve().parents[2] / "content" / "vocab" / "enterprise3.csv"


@pytest.fixture
async def deck(session):
    await load_deck(session, "enterprise3", read_vocab_csv(CSV))


def test_the_enterprise3_list_is_complete():
    rows = read_vocab_csv(CSV)
    assert len(rows) == 2258
    assert {int(r["unit"]) for r in rows} == set(range(1, 23))
    assert all(r["example"] for r in rows)


def test_broken_csv_is_rejected(tmp_path):
    bad = tmp_path / "bad.csv"
    bad.write_text("unit,english\n1,cat\n")
    with pytest.raises(VocabError, match="missing columns"):
        read_vocab_csv(bad)


async def test_reimport_keeps_word_ids(session, deck):
    first = {w.english: w.id for w in await session.scalars(select(VocabWord))}
    rows = read_vocab_csv(CSV)
    rows[0]["uzbek"] = "faol (yangilangan)"
    report = await load_deck(session, "enterprise3", rows)
    assert (report.created, report.updated) == (0, 2258)
    again = {w.english: w.id for w in await session.scalars(select(VocabWord))}
    assert again == first


async def test_answers_update_progress_and_skill(client, session, deck):
    await login(client)
    data = (await client.get("/api/v1/vocab/enterprise3")).json()
    assert data["title"] == "Enterprise 3" and len(data["words"]) == 2258
    a, b = data["words"][0]["id"], data["words"][1]["id"]

    answers = [
        {"word_id": a, "correct": True},
        {"word_id": a, "correct": True},
        {"word_id": b, "correct": False},
        {"word_id": 999999, "correct": True},  # unknown ids are ignored
    ]
    response = await client.post("/api/v1/vocab/answers", json={"answers": answers})
    assert response.status_code == 204

    progress = (await client.get("/api/v1/vocab/enterprise3/progress")).json()["words"]
    assert progress[str(a)] == [2, 2, 0, 2]
    assert progress[str(b)] == [1, 0, 1, 0]

    skills = (await client.get("/api/v1/me/progress")).json()["skills"]
    assert skills["vocabulary"] == 67  # 2 of 3 answers correct


async def test_unknown_deck(client):
    await login(client)
    assert (await client.get("/api/v1/vocab/nope")).status_code == 404

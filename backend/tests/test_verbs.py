"""Irregular verbs: the list is valid, spaced repetition, XP, streak, badges, review order."""

import re
from datetime import date, timedelta

from sqlalchemy import select

from app.core.config import get_settings
from app.models import User, VerbDay
from app.services import verbs
from tests.conftest import login

API = "/api/v1/verbs"


def test_every_verb_is_complete():
    data = verbs.load()
    assert len(data["verbs"]) >= 100
    for v in data["verbs"]:
        assert v["uz"] and v["level"] in ("A1", "A2", "B1") and v["group"] in data["groups"]
        assert all(v["ipa"][f].startswith("/") for f in ("v1", "v2", "v3"))
        assert [e["form"] for e in v["examples"]] == ["v1", "v2", "v3"]
        for e in v["examples"]:
            form = v[e["form"]]
            assert e["word"].lower() in {form, *v["alt"].get(e["form"], [])}, (v["id"], e)
            assert re.search(rf"\b{re.escape(e['word'])}\b", e["text"])


def test_spaced_repetition_rules():
    p = verbs.VerbProgress(user_id=1, verb="go", correct=0, wrong=0, box=0, mastery=0)
    d = date(2026, 11, 18)
    for _ in range(6):
        verbs.apply_answer(p, True, d)
    assert verbs.status_of(p) == "mastered" and p.next_review == d + timedelta(days=30)
    verbs.apply_answer(p, False, d)
    assert p.box == 0 and p.next_review == d and verbs.status_of(p) == "familiar"
    assert p.mastered_at is None


async def test_answers_build_progress_streak_and_badges(client, session):
    await login(client, telegram_id=8101, name="Madina")
    assert len((await client.get(API)).json()["verbs"]) >= 100
    body = {
        "answers": [{"verb": "go", "correct": True, "mode": "timed"}]
        + [{"verb": "see", "correct": False, "mode": "mcq"}]
        + [{"verb": "eat", "correct": True, "mode": "gap"} for _ in range(10)]
        + [{"verb": "nonsense", "correct": True, "mode": "mcq"}],
        "timed_score": 21,
    }
    res = (await client.post(f"{API}/answers", json=body)).json()
    assert res["xp"] == 15 + 100 and res["correct"] == 11

    d = (await client.get(f"{API}/dashboard")).json()
    assert d["counts"]["mastered"] == 1  # "eat": 10 right answers
    assert d["progress"]["see"]["status"] == "learning" and d["difficult"][0]["verb"] == "see"
    assert d["streak"]["current"] == 1 and d["xp"]["today"] == 115
    earned = {b["code"] for b in d["badges"] if b["earned_at"]}
    assert {"first_answer", "timed_20"} <= earned
    assert d["new_badges"]
    await client.post(f"{API}/badges/seen")
    assert (await client.get(f"{API}/dashboard")).json()["new_badges"] == []

    # The verb answered wrong comes first in revision.
    review = (await client.get(f"{API}/review")).json()["verbs"]
    assert review[0] == "see" and "eat" not in review

    # Two earlier days make a 3-day streak.
    user = await session.scalar(select(User).where(User.telegram_id == 8101))
    today = verbs.today(get_settings())
    for i in (1, 2):
        session.add(
            VerbDay(
                user_id=user.id,
                day=today - timedelta(days=i),
                xp=50,
                answers=12,
                correct=8,
                best_timed=0,
            )
        )
    await session.commit()
    d = (await client.get(f"{API}/dashboard")).json()
    assert d["streak"]["current"] == 3
    assert (await client.put(f"{API}/goal", json={"xp": 70})).status_code == 422
    assert (await client.put(f"{API}/goal", json={"xp": 100})).status_code == 204


async def test_audio_is_made_ahead_of_time(monkeypatch, tmp_path, session_factory):
    from app.api.routes import tts
    from app.services import audio_warm

    monkeypatch.setattr(get_settings(), "tts_cache_dir", str(tmp_path))
    monkeypatch.setattr(audio_warm, "SessionFactory", session_factory)
    made = []

    async def fake(text, target, rate):  # type: ignore[no-untyped-def]
        made.append(text)
        target.write_bytes(b"mp3")

    monkeypatch.setattr(tts, "_synthesize", fake)
    await audio_warm.warm(get_settings(), delay=0)
    assert {"went", "gone", "I want to be a doctor one day."} <= set(made)
    assert tts.clip_path(get_settings(), "went").exists()
    before = len(made)
    await audio_warm.warm(get_settings(), delay=0)  # nothing left to make
    assert len(made) == before

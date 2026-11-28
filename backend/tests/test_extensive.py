"""Extensive reading: days, streaks, goals, badges, look-up, word bank, notes, journal, quiz."""

from datetime import date, timedelta

from sqlalchemy import select

from app.models import ReadingDay, User, VocabWord
from app.services import extensive, speaking_ai
from tests.conftest import login
from tests.test_reading import clock, set_group, setup_assignment  # noqa: F401 (fixture)

API = "/api/v1/extensive"


def test_streaks_count_back_from_today_or_yesterday():
    d = date(2026, 11, 17)
    days = {d - timedelta(days=i) for i in (1, 2, 3)} | {d - timedelta(days=10)}
    assert extensive.streaks(days, d) == (3, 3)  # today not read yet: the streak is alive
    assert extensive.streaks(days | {d}, d) == (4, 4)
    assert extensive.streaks({d - timedelta(days=2)}, d) == (0, 1)  # a day was missed


def test_word_forms():
    assert "study" in extensive.candidates("studied")
    assert "run" in extensive.candidates("running")
    assert "book" in extensive.candidates("books")
    assert extensive.clean_word("“Hello,”") == "hello"


async def test_reading_time_fills_the_day_streak_and_badges(client, session, clock):  # noqa: F811
    _sid, aid, student = await setup_assignment(client, pages=(1, 2), minutes=1)
    await set_group(session, 7001, "10-A")
    client.headers["Authorization"] = student
    key = (await client.post(f"/api/v1/reading/assignments/{aid}/sessions")).json()["session"]
    for seq in range(1, 42):  # ~41 beats x 15 s = 10+ minutes
        clock.tick(15)
        res = await client.post(
            f"/api/v1/reading/sessions/{key}/beat",
            json={"seq": seq, "page": 1, "pages": {"1": 7, "2": 7}, "active": True},
        )
        assert res.status_code == 200
    stats = (await client.get(f"{API}/stats")).json()
    assert stats["today"]["seconds"] >= 600 and stats["today"]["done"] is False  # goal 15 min
    assert stats["streak"]["current"] == 1 and stats["streak"]["today_counted"]
    assert stats["today"]["pages"] == 2
    earned = {b["code"] for b in stats["badges"] if b["earned_at"]}
    assert "books_1" in earned and "streak_3" not in earned
    assert {b["code"] for b in stats["new_badges"]} >= {"books_1"}
    assert stats["continue"]["assignment_id"] == aid

    await client.post(f"{API}/badges/seen")
    assert (await client.get(f"{API}/stats")).json()["new_badges"] == []
    goal = (await client.put(f"{API}/goal", json={"minutes": 10})).json()
    assert goal["today"]["done"] is True and goal["today"]["percent"] == 100
    assert (await client.put(f"{API}/goal", json={"minutes": 12})).status_code == 422

    month = (await client.get(f"{API}/calendar")).json()
    assert month["active_days"] == 1 and month["sessions"] == 1

    # Older days make a streak.
    user = await session.scalar(select(User).where(User.telegram_id == 7001))
    now = date.fromisoformat(month["today"])
    for i in (1, 2):
        session.add(
            ReadingDay(
                user_id=user.id, day=now - timedelta(days=i), seconds=900, pages=3, sessions=1
            )
        )
    await session.commit()
    stats = (await client.get(f"{API}/stats")).json()
    assert stats["streak"]["current"] == 3
    assert "streak_3" in {b["code"] for b in stats["new_badges"]}


async def test_lookup_uses_word_lists_then_ai_and_remembers(client, session, monkeypatch):
    monkeypatch.setattr(extensive, "_LISTS", None)
    await login(client, telegram_id=7101, name="Ali")
    session.add(
        VocabWord(
            deck="enterprise3",
            unit=1,
            english="borrow",
            uzbek="qarzga olmoq",
            pos="v",
            definition="to take and give back later",
            example="Can I borrow your pen?",
            teacher_id=1,
        )
    )
    await session.commit()
    calls = []

    async def fake_ai(settings, prompt, **kw):  # type: ignore[no-untyped-def]
        calls.append(prompt)
        return {
            "lemma": "glimpse",
            "pos": "noun",
            "phonetic": "/glimps/",
            "definition": "a quick look",
            "uzbek": "ko'z qirini tashlash",
            "example": "I caught a glimpse of her.",
        }

    monkeypatch.setattr(speaking_ai, "ask_json", fake_ai)
    listed = (await client.get(f"{API}/lookup", params={"word": "Borrowed,"})).json()
    assert listed["word"] == "borrow" and listed["uzbek"] == "qarzga olmoq" and not calls
    ai = (await client.get(f"{API}/lookup", params={"word": "glimpses"})).json()
    assert ai["uzbek"].startswith("ko'z") and ai["source"] == "ai" and len(calls) == 1
    again = (await client.get(f"{API}/lookup", params={"word": "glimpses"})).json()
    assert again["id"] == ai["id"] and len(calls) == 1  # saved: no second AI call

    # Save it, review it (Leitner), and it shows as saved in the next look-up.
    saved = (await client.post(f"{API}/words", json={"lookup_id": ai["id"]})).json()
    assert saved["word"] == "glimpse" and saved["status"] == "new"
    assert (await client.get(f"{API}/lookup", params={"word": "glimpse"})).json()["saved"]
    r = (await client.post(f"{API}/words/{saved['id']}/review", json={"knew": True})).json()
    assert r["box"] == 1 and r["status"] == "learning"
    for _ in range(4):
        r = (await client.post(f"{API}/words/{saved['id']}/review", json={"knew": True})).json()
    assert r["status"] == "mastered"
    r = (await client.post(f"{API}/words/{saved['id']}/review", json={"knew": False})).json()
    assert r["box"] == 1
    manual = await client.post(f"{API}/words", json={"word": "kettle", "uzbek": "choynak"})
    assert manual.status_code == 201
    bank = (await client.get(f"{API}/words")).json()
    assert len(bank["words"]) == 2

    # Another student cannot touch these words.
    await login(client, telegram_id=7102, name="Vali")
    assert (await client.delete(f"{API}/words/{saved['id']}")).status_code == 404


async def test_notes_journal_and_quiz(client, session, clock, monkeypatch):  # noqa: F811
    sid, _aid, student = await setup_assignment(client, pages=(1, 2), minutes=1)
    material_id = (await client.get(f"/api/v1/admin/schools/{sid}/reading/materials")).json()[0][
        "id"
    ]
    bad = await client.put(
        f"/api/v1/admin/schools/{sid}/reading/materials/{material_id}/quiz",
        json={"questions": [{"type": "mcq", "prompt": "?", "options": ["a"], "answer": 0}]},
    )
    assert bad.status_code == 422
    quiz = [
        {
            "type": "mcq",
            "prompt": "Who painted the leaf?",
            "options": ["Sue", "Behrman"],
            "answer": 1,
        },
        {"type": "true_false", "prompt": "Johnsy died.", "answer": False},
        {"type": "short", "prompt": "What season was it?", "answers": ["autumn", "fall"]},
    ]
    ok = await client.put(
        f"/api/v1/admin/schools/{sid}/reading/materials/{material_id}/quiz",
        json={"questions": quiz},
    )
    assert ok.status_code == 200 and len(ok.json()["quiz"]) == 3
    await set_group(session, 7001, "10-A")
    client.headers["Authorization"] = student

    note = (
        await client.post(
            f"{API}/notes",
            json={
                "material_id": material_id,
                "page": 2,
                "kind": "highlight",
                "quote": "the last leaf",
                "span": [3, 5],
            },
        )
    ).json()
    await client.patch(f"{API}/notes/{note['id']}", json={"note": "Beautiful ending"})
    mark = {"material_id": material_id, "page": 1, "kind": "bookmark"}
    first = (await client.post(f"{API}/notes", json=mark)).json()
    assert (await client.post(f"{API}/notes", json=mark)).json()["id"] == first["id"]
    notes = (await client.get(f"{API}/notes", params={"material_id": material_id})).json()
    assert [n["kind"] for n in notes] == ["bookmark", "highlight"] and notes[1]["note"]
    assert notes[0]["title"] == "The Last Leaf"

    after = (await client.get(f"{API}/books/{material_id}/after")).json()
    assert len(after["quiz"]) == 3 and "answer" not in after["quiz"][0]
    check = (
        await client.post(
            f"{API}/books/{material_id}/quiz/check", json={"id": "q3", "answer": "Fall."}
        )
    ).json()
    assert check["correct"]
    done = (
        await client.post(
            f"{API}/books/{material_id}/quiz",
            json={"answers": {"q1": 1, "q2": False, "q3": "autumn"}},
        )
    ).json()
    assert done["score"] == 100

    q = extensive.JOURNAL_QUESTIONS[0]
    saved = (
        await client.put(
            f"{API}/books/{material_id}/journal", json={"answers": {q: "I enjoy the end."}}
        )
    ).json()
    assert saved["answers"][q]

    async def fake_ai(settings, prompt, **kw):  # type: ignore[no-untyped-def]
        return {
            "summary_uz": "Zo'r!",
            "grammar": [{"wrong": "I enjoy", "right": "I enjoyed", "why_uz": "o'tgan zamon"}],
        }

    monkeypatch.setattr(speaking_ai, "ask_json", fake_ai)
    fb = (await client.post(f"{API}/books/{material_id}/journal/feedback")).json()
    assert fb["feedback"]["grammar"][0]["right"] == "I enjoyed"
    earned = {
        b["code"] for b in (await client.get(f"{API}/stats")).json()["badges"] if b["earned_at"]
    }
    assert {"journal_1", "quiz_100"} <= earned
    assert len((await client.get(f"{API}/journal")).json()) == 1


async def test_page_words_are_prefetched(client, session, session_factory, monkeypatch):
    from app.db import session as db

    monkeypatch.setattr(extensive, "_LISTS", None)
    monkeypatch.setattr(db, "SessionFactory", session_factory)
    await login(client, telegram_id=7201, name="Ali")
    session.add(
        VocabWord(
            deck="enterprise3",
            unit=1,
            english="castle (n)",
            uzbek="qal'a",
            pos="n",
            definition="a large strong building",
            example="",
            teacher_id=1,
        )
    )
    await session.commit()
    asked = []

    async def fake_ai(settings, prompt, **kw):  # type: ignore[no-untyped-def]
        asked.append(prompt)
        return {"words": [{"word": "glimmer", "lemma": "glimmer", "uzbek": "milt-milt"}]}

    monkeypatch.setattr(speaking_ai, "ask_json", fake_ai)
    words = ["The", "castles", "glimmer", "of", "castles"]
    res = (await client.post(f"{API}/lookup/prefetch", json={"words": words})).json()
    # The word list answers at once; only the unknown word goes to the AI, in one request.
    assert res["words"]["castles"]["uzbek"] == "qal'a" and res["pending"] == 1
    assert len(asked) == 1 and "glimmer" in asked[0] and "castles" not in asked[0]
    again = (await client.post(f"{API}/lookup/prefetch", json={"words": words})).json()
    assert again["words"]["glimmer"]["uzbek"] == "milt-milt" and again["pending"] == 0
    tap = (await client.get(f"{API}/lookup", params={"word": "glimmer"})).json()
    assert tap["uzbek"] == "milt-milt" and len(asked) == 1


def test_page_is_read_in_short_parts(monkeypatch):
    import os

    text = "First short one. " + "Then a longer sentence follows here. " * 30
    monkeypatch.setattr(extensive, "_page_text_cached", lambda path, mtime, page: text)
    monkeypatch.setattr(os.path, "getmtime", lambda path: 0.0)
    parts = extensive.page_chunks("book.pdf", 1)
    assert len(parts[0]) <= extensive.FIRST_CHUNK
    assert all(len(p) <= extensive.CHUNK * 2 for p in parts) and len(parts) > 3
    assert " ".join(parts).split() == text.split()

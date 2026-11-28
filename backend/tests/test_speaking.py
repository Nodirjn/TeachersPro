"""Daily speaking task: topics, streaks, AI provider fallback and the API."""

import json
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import select

from app.bot.handlers.speaking import format_feedback
from app.core.config import Settings, get_settings
from app.models import User
from app.services import speaking
from app.services.speaking_ai import (
    AllProvidersFailed,
    EvaluationError,
    GeminiProvider,
    GroqProvider,
    build_instructions,
    choose_llm,
    choose_stt,
    evaluate_speech,
    parse_evaluation,
    parse_topic,
)
from app.services.speaking_topics import get_topic
from tests.conftest import login, use_bot

PROMPT = speaking.SpeakingPrompt("A memorable trip", "Talk about a trip.")
GOOD_REPLY = {
    "transcript": "Last summer I go to Samarkand with my family.",
    "score": 7,
    "level": "A2",
    "summary": "Yaxshi javob!",
    "strengths": ["Clear ideas"],
    "corrections": [
        {"original": "I go", "corrected": "I went", "explanation": "Past simple"},
        {"original": "", "corrected": ""},
    ],
    "pronunciation_tips": ["Stress the first syllable of 'family'"],
    "improved_answer": "Last summer I went to Samarkand with my family.",
}


def settings(**overrides: Any) -> Settings:
    return get_settings().model_copy(update=overrides)


# --- Topics and streaks --------------------------------------------------------


def test_prompts_rotate_daily_and_repeat():
    book = speaking.load_prompts(get_settings().speaking_prompts_path)
    first = book.for_day(book.start_date)
    assert first.title == "A memorable trip"
    assert book.for_day(book.start_date + timedelta(days=1)) != first
    assert book.for_day(book.start_date + timedelta(days=len(book.prompts))) == first


def test_streak_counts_back_from_today_or_yesterday():
    today = date(2026, 11, 11)
    days = {today - timedelta(days=i) for i in (1, 2, 3)}
    assert speaking.streak_from(days, today) == 3  # today not done yet: streak still alive
    assert speaking.streak_from(days | {today}, today) == 4
    assert speaking.streak_from({today - timedelta(days=2)}, today) == 0


# --- Parsing the model's reply ----------------------------------------------------


def test_parse_evaluation_handles_code_fences_and_clamps():
    raw = "```json\n" + json.dumps({**GOOD_REPLY, "score": 14}) + "\n```"
    evaluation = parse_evaluation(raw, "gemini")
    assert evaluation.score == 10
    assert evaluation.corrections[0].corrected == "I went"
    assert len(evaluation.corrections) == 1  # empty correction dropped


def test_feedback_json_is_serialisable():
    evaluation = parse_evaluation(json.dumps(GOOD_REPLY), "gemini")
    data = json.loads(json.dumps(evaluation.feedback_json()))
    assert data["corrections"][0] == {
        "original": "I go",
        "corrected": "I went",
        "explanation": "Past simple",
    }


def test_parse_evaluation_rejects_garbage():
    with pytest.raises(EvaluationError):
        parse_evaluation("Sorry, I can't help with that.", "groq")


# --- Provider chain -----------------------------------------------------------


async def test_falls_back_to_groq_when_gemini_fails():
    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request.url.host + request.url.path)
        if request.url.path.endswith("/models"):
            ids = ["whisper-large-v3-turbo", "llama-guard-4", "openai/gpt-oss-120b"]
            return httpx.Response(200, json={"data": [{"id": i} for i in ids]})
        if "generativelanguage" in request.url.host:
            assert request.headers["x-goog-api-key"] == "g-key"
            body = json.loads(request.content)
            assert body["contents"][0]["parts"][1]["inline_data"]["mime_type"] == "audio/ogg"
            return httpx.Response(429, json={"error": "quota"})
        if request.url.path.endswith("/audio/transcriptions"):
            assert request.headers["authorization"] == "Bearer q-key"
            assert b"whisper-large-v3-turbo" in request.content
            return httpx.Response(200, json={"text": "Last summer I go to Samarkand."})
        assert json.loads(request.content)["model"] == "openai/gpt-oss-120b"
        reply = {**GOOD_REPLY, "transcript": "ignored"}
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(reply)}}]})

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    GeminiProvider.retry_delay = 0
    GroqProvider._models_cache = None
    evaluation = await evaluate_speech(
        settings(gemini_api_key="g-key", groq_api_key="q-key"), b"OggS", PROMPT, "uz", client
    )
    assert evaluation.provider == "groq"
    assert evaluation.transcript == "Last summer I go to Samarkand."  # Whisper's, not the LLM's
    # Both Gemini models were tried twice (busy), then Groq: models list, speech, text.
    gemini_calls = [u for u in seen if u.startswith("generativelanguage")]
    assert len(gemini_calls) == 4
    assert len(seen) == 7


def test_groq_model_choice_survives_retired_models():
    available = ["whisper-large-v3", "llama-guard-4-12b", "qwen/qwen3-32b"]
    assert choose_llm(available, "llama-3.3-70b-versatile") == "qwen/qwen3-32b"
    assert choose_stt(available, "") == "whisper-large-v3"
    assert choose_llm(["some-new-model", "whisper-x"], "") == "some-new-model"


async def test_gemini_skips_busy_model_and_uses_the_next():
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.path)
        if "gemini-flash-latest" in request.url.path:
            return httpx.Response(503, json={"error": "busy"})
        text = json.dumps(GOOD_REPLY)
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": text}]}}]})

    GeminiProvider.retry_delay = 0
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    evaluation = await evaluate_speech(settings(gemini_api_key="k"), b"OggS", PROMPT, "uz", client)
    assert evaluation.provider == "gemini"
    assert calls[-1].endswith("gemini-flash-lite-latest:generateContent")


async def test_gemini_success():
    def handler(request: httpx.Request) -> httpx.Response:
        text = json.dumps(GOOD_REPLY)
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": text}]}}]})

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    evaluation = await evaluate_speech(settings(gemini_api_key="k"), b"OggS", PROMPT, "en", client)
    assert (evaluation.provider, evaluation.score) == ("gemini", 7)


async def test_no_keys_means_no_providers():
    with pytest.raises(AllProvidersFailed):
        await evaluate_speech(settings(gemini_api_key="", groq_api_key=""), b"", PROMPT, "uz")


def test_feedback_message_is_escaped_html():
    evaluation = parse_evaluation(
        json.dumps({**GOOD_REPLY, "summary": "Use <b> carefully & well"}), "gemini"
    )
    text = format_feedback(evaluation, "Trip", "en", attempts_left=2)
    assert "&lt;b&gt; carefully &amp; well" in text
    assert "<s>I go</s> → <b>I went</b>" in text
    assert "2 more attempt" in text


# --- API ------------------------------------------------------------------------


@dataclass
class FakeBot:
    messages: list[tuple[int, str]] = field(default_factory=list)

    async def send_message(self, chat_id: int, text: str, **_: Any) -> None:
        self.messages.append((chat_id, text))


async def test_today_endpoint_tracks_attempts_streak_and_skill(client, session):
    await login(client)
    empty = (await client.get("/api/v1/speaking/today")).json()
    assert empty["attempts_used"] == 0 and empty["streak"] == 0
    assert len(empty["week"]) == 7 and sum(d["is_today"] for d in empty["week"]) == 1

    user = await session.scalar(select(User).where(User.telegram_id == 1001))
    cfg = get_settings()
    day = speaking.today(cfg)
    prompt = await get_topic(session, cfg, day, "A2")
    assert prompt == speaking.bank_prompt(cfg, day, "A2")  # no AI keys in tests: bank topic
    sub = await speaking.create_submission(session, user, day, prompt, "file", 40)
    await speaking.save_evaluation(
        session, sub, provider="gemini", score=8, transcript="hi", feedback={"summary": "Good"}
    )
    failed = await speaking.create_submission(session, user, day, prompt, "file2", 40)
    await speaking.mark_failed(session, failed)

    today = (await client.get("/api/v1/speaking/today")).json()
    assert today["title"] == prompt.title
    assert today["attempts_used"] == 1  # the failed attempt doesn't count
    assert today["best_score"] == 8
    assert today["streak"] == 1
    assert today["latest"]["summary"] == "Good"
    assert next(d for d in today["week"] if d["is_today"])["done"] is True

    progress = (await client.get("/api/v1/me/progress")).json()
    assert progress["skills"]["speaking"] == 80


async def test_ask_sends_todays_topic_to_the_chat(client):
    bot = FakeBot()
    use_bot(bot)
    await login(client)
    assert (await client.post("/api/v1/speaking/today/ask")).status_code == 204
    chat_id, text = bot.messages[0]
    assert chat_id == 1001
    cfg = get_settings()
    assert speaking.bank_prompt(cfg, speaking.today(cfg)).title in text
    assert "· A2" in text


async def test_stuck_and_repeated_answers_do_not_use_attempts(session):
    from datetime import timedelta as td

    from app.core.time import utcnow

    user = await session.scalar(select(User))
    if user is None:
        user = User(telegram_id=5, first_name="S")
        session.add(user)
        await session.commit()
    cfg = get_settings()
    day = speaking.today(cfg)
    prompt = speaking.bank_prompt(cfg, day)

    fresh = await speaking.create_submission(session, user, day, prompt, "voice-1", 30)
    assert await speaking.attempts_on(session, user, day) == 1
    assert await speaking.already_received(session, user, "voice-1")

    fresh.created_at = utcnow() - td(minutes=10)  # the check never finished
    await session.commit()
    assert await speaking.attempts_on(session, user, day) == 0


async def test_webhook_answers_at_once_and_ignores_repeats(client):
    import asyncio

    app = client._transport.app  # type: ignore[attr-defined]
    handled: list[int] = []
    release = asyncio.Event()

    class SlowDispatcher:
        async def feed_update(self, bot, update):
            handled.append(update.update_id)
            await release.wait()

    use_bot(object())
    app.state.dp = SlowDispatcher()
    headers = {"X-Telegram-Bot-Api-Secret-Token": get_settings().webhook_secret}
    update = {"update_id": 77}
    first = await client.post("/bot/webhook", json=update, headers=headers)
    repeat = await client.post("/bot/webhook", json=update, headers=headers)
    assert first.status_code == repeat.status_code == 200
    await asyncio.sleep(0)
    assert handled == [77]  # processed once, in the background, while still running
    release.set()
    await asyncio.sleep(0)


async def test_voice_answer_end_to_end(session, monkeypatch):
    """Voice message in → AI feedback saved and shown, attempt counted once."""
    from types import SimpleNamespace

    from app.bot.handlers import speaking as handler
    from app.models import SpeakingSubmission

    edits: list[str] = []

    class Status:
        async def edit_text(self, text: str) -> None:
            edits.append(text)

    class Message:
        from_user = SimpleNamespace(
            id=4242, first_name="Ali", last_name=None, username=None, language_code="uz"
        )
        voice = SimpleNamespace(file_id="voice-abc", duration=25)
        chat = SimpleNamespace(id=4242)

        async def reply(self, text: str) -> Status:
            return Status()

    class Bot:
        async def download(self, file_id, destination):
            destination.write(b"OggS")

        async def send_chat_action(self, *args):
            pass

    async def fake_evaluate(settings, audio, prompt, language):
        assert audio == b"OggS"
        return parse_evaluation(json.dumps(GOOD_REPLY), "gemini")

    monkeypatch.setattr(handler, "evaluate_speech", fake_evaluate)
    # Only students approved by the teacher can use the speaking task.
    from app.models import AccessStatus, User

    session.add(User(telegram_id=4242, first_name="Ali", access=AccessStatus.APPROVED))
    await session.commit()
    await handler.on_voice_answer(Message(), session, Bot())  # type: ignore[arg-type]
    await handler.on_voice_answer(Message(), session, Bot())  # repeated delivery: ignored

    rows = list(await session.scalars(select(SpeakingSubmission)))
    assert len(rows) == 1
    assert rows[0].status == "evaluated" and rows[0].score == 7
    assert rows[0].feedback["corrections"][0]["corrected"] == "I went"
    assert "7/10" in edits[-1] and "I went" in edits[-1]


def test_instructions_follow_the_learners_level():
    a2 = build_instructions(PROMPT.with_level("A2"), "uz", hears_audio=True)
    c1 = build_instructions(PROMPT.with_level("C1"), "uz", hears_audio=True)
    assert "level A2" in a2 and "Do not expect complex grammar" in a2
    assert "level C1" in c1 and "Be strict" in c1


def test_topic_reply_parsing():
    raw = json.dumps(
        {"title": "City or village?", "prompt": "Compare life.", "questions": ["a", "b", "c"]}
    )
    topic = parse_topic(raw, "B2")
    assert (topic.title, topic.level, topic.questions) == (
        "City or village?",
        "B2",
        ("a", "b", "c"),
    )


async def test_ai_topic_is_generated_once_per_day_and_level(session, monkeypatch):
    from app.models import SpeakingTopic
    from app.services import speaking_topics

    calls: list[tuple[str, list[str]]] = []

    async def fake_generate(settings, level, day, avoid):
        calls.append((level, avoid))
        prompt = speaking.SpeakingPrompt(f"{level} topic", "Talk.", ("Why?",), level)
        return prompt, "gemini"

    monkeypatch.setattr(speaking_topics, "generate_topic", fake_generate)
    cfg = get_settings()
    day = date(2026, 11, 11)
    first = await get_topic(session, cfg, day, "B1")
    again = await get_topic(session, cfg, day, "B1")
    other = await get_topic(session, cfg, day, "C1")
    assert first == again and first.title == "B1 topic" and first.questions == ("Why?",)
    assert other.level == "C1"
    assert [c[0] for c in calls] == ["B1", "C1"]  # cached after the first request

    next_day = await get_topic(session, cfg, day + timedelta(days=1), "B1")
    assert next_day.title == "B1 topic"
    assert calls[-1][1] == ["B1 topic"]  # recent titles are passed so topics don't repeat
    stored = list(await session.scalars(select(SpeakingTopic.source)))
    assert set(stored) == {"ai:gemini"}


async def test_student_can_change_level(client):
    await login(client)
    assert (await client.get("/api/v1/speaking/today")).json()["level"] == "A2"
    assert (await client.put("/api/v1/speaking/level", json={"level": "B2"})).status_code == 204
    today = (await client.get("/api/v1/speaking/today")).json()
    assert today["level"] == "B2"
    assert today["levels"] == ["A2", "B1", "B2", "C1"]
    bad = await client.put("/api/v1/speaking/level", json={"level": "Z9"})
    assert bad.status_code == 422


async def test_slow_ai_falls_back_to_the_topic_bank(session, monkeypatch):
    import asyncio

    from app.services import speaking_topics

    async def never_answers(*args, **kwargs):
        await asyncio.sleep(10)

    monkeypatch.setattr(speaking_topics, "generate_topic", never_answers)
    cfg = get_settings().model_copy(update={"topic_timeout_seconds": 0.05})
    day = date(2026, 11, 12)
    topic = await get_topic(session, cfg, day, "B2")
    assert topic == speaking.bank_prompt(cfg, day, "B2")


async def test_topics_are_prepared_for_every_level(session_factory, monkeypatch):
    from app.models import SpeakingTopic
    from app.services import speaking_topics

    async def fake_generate(settings, level, day, avoid):
        return speaking.SpeakingPrompt(f"{level} {day}", "Talk.", (), level), "groq"

    monkeypatch.setattr(speaking_topics, "generate_topic", fake_generate)
    monkeypatch.setattr(speaking_topics, "SessionFactory", session_factory)
    await speaking_topics.prepare_topics(get_settings())
    async with session_factory() as session:
        rows = list(await session.scalars(select(SpeakingTopic)))
    assert len(rows) == 8  # 4 levels x today and tomorrow
    assert {r.level for r in rows} == {"A2", "B1", "B2", "C1"}

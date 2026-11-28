"""AI feedback for spoken answers.

Providers are tried in the order given by ``SPEAKING_AI_PROVIDERS``; a provider
without an API key is skipped, and a failing one (quota, outage, bad reply)
hands over to the next:

* ``gemini`` listens to the audio itself, so it can also comment on pronunciation.
* ``groq`` transcribes with Whisper, then a text model grades the transcript.
"""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import re
import time
from dataclasses import asdict, dataclass, field
from typing import Any, Protocol

import httpx

from app.core.config import Settings
from app.services.speaking import SpeakingPrompt

log = logging.getLogger(__name__)

LANGUAGE_NAMES = {"uz": "Uzbek (Latin script)", "en": "English"}


class EvaluationError(Exception):
    pass


class AllProvidersFailed(EvaluationError):
    pass


@dataclass(slots=True)
class Correction:
    original: str
    corrected: str
    explanation: str


@dataclass(slots=True)
class Evaluation:
    provider: str
    score: float  # 0..10
    transcript: str
    summary: str
    level: str | None = None
    strengths: list[str] = field(default_factory=list)
    corrections: list[Correction] = field(default_factory=list)
    pronunciation_tips: list[str] = field(default_factory=list)
    improved_answer: str = ""

    def feedback_json(self) -> dict[str, Any]:
        return {
            "summary": self.summary,
            "level": self.level,
            "strengths": self.strengths,
            "corrections": [asdict(c) for c in self.corrections],
            "pronunciation_tips": self.pronunciation_tips,
            "improved_answer": self.improved_answer,
        }


# --- Prompting -----------------------------------------------------------------


# What a good answer looks like at each level, so scores and corrections are fair.
LEVEL_GUIDE = {
    "A2": (
        "Expect short, simple sentences about familiar topics, basic present and past "
        "tenses and everyday words. Do not expect complex grammar or rich vocabulary. "
        "Correct only basic, important errors. The improved answer must stay simple (A2-B1)."
    ),
    "B1": (
        "Expect connected sentences, past, present and future forms, simple linking words "
        "(because, so, but, then) and reasons for opinions. Correct tense, article and word "
        "order errors. The improved answer should be B1-B2."
    ),
    "B2": (
        "Expect fluent, organised speech, a range of structures (conditionals, passive, "
        "relative clauses), precise vocabulary and clear arguments with examples. Be "
        "stricter with grammar and word choice. The improved answer should be B2-C1."
    ),
    "C1": (
        "Expect natural, well-structured speech with complex and varied grammar, idiomatic "
        "and precise vocabulary, nuance and hedging. Be strict: point out unnatural "
        "phrasing and weak collocations, not only errors. The improved answer should be C1-C2."
    ),
}


def build_instructions(prompt: SpeakingPrompt, language: str, *, hears_audio: bool) -> str:
    lang = LANGUAGE_NAMES.get(language, LANGUAGE_NAMES["uz"])
    level = prompt.level if prompt.level in LEVEL_GUIDE else "A2"
    source = (
        "You will hear the learner's voice recording."
        if hears_audio
        else "You will read an automatic transcript of the learner's recording. You cannot "
        "hear it, so return an empty pronunciation_tips list."
    )
    questions = "\n".join(f"- {q}" for q in prompt.questions)
    return f"""You are an experienced, encouraging English teacher assessing a learner's
spoken answer to a daily speaking task. The learner chose level {level} (CEFR).

Task title: {prompt.title}
Task: {prompt.text}
{("Guiding questions:" + chr(10) + questions) if questions else ""}

{source}

What to expect at {level}: {LEVEL_GUIDE[level]}

Assess task achievement, grammar, vocabulary, fluency and pronunciation against what is
expected at {level}, and give one overall score from 0 to 10, where 10 means an excellent
answer for a {level} learner. If the recording is silent, not in English or unrelated to
the task, give a low score and say so kindly.

Write summary, strengths, explanations and pronunciation tips in {lang}.
Write transcript, original, corrected and improved_answer in English.

Reply with JSON only, exactly in this shape:
{{
  "transcript": "what the learner said",
  "score": 7,
  "level": "the level the answer actually shows, e.g. A2",
  "summary": "2-3 sentences of overall feedback",
  "strengths": ["up to 3 short points"],
  "corrections": [{{"original": "...", "corrected": "...", "explanation": "..."}}],
  "pronunciation_tips": ["up to 3 short tips"],
  "improved_answer": "a natural improved version of the answer, at most 100 words"
}}
Give at most 5 corrections, choosing the most useful ones for a {level} learner."""


def _strings(value: Any, limit: int) -> list[str]:
    if not isinstance(value, list):
        return []
    return [str(item).strip() for item in value if str(item).strip()][:limit]


def parse_evaluation(raw: str, provider: str, transcript: str | None = None) -> Evaluation:
    """Turn the model's JSON reply into an Evaluation, tolerating code fences and drift."""
    text = raw.strip()
    fenced = re.search(r"```(?:json)?\s*(.*?)```", text, re.DOTALL)
    if fenced:
        text = fenced.group(1)
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end == -1:
        raise EvaluationError(f"{provider}: reply is not JSON")
    try:
        data = json.loads(text[start : end + 1])
    except json.JSONDecodeError as exc:
        raise EvaluationError(f"{provider}: invalid JSON") from exc

    try:
        score = float(data.get("score", 0))
    except (TypeError, ValueError):
        score = 0.0
    corrections = [
        Correction(
            original=str(c.get("original", "")).strip(),
            corrected=str(c.get("corrected", "")).strip(),
            explanation=str(c.get("explanation", "")).strip(),
        )
        for c in (data.get("corrections") or [])
        if isinstance(c, dict) and c.get("corrected")
    ][:5]
    summary = str(data.get("summary", "")).strip()
    if not summary:
        raise EvaluationError(f"{provider}: empty feedback")
    return Evaluation(
        provider=provider,
        score=max(0.0, min(10.0, round(score, 1))),
        transcript=(
            transcript if transcript is not None else str(data.get("transcript", ""))
        ).strip(),
        summary=summary,
        level=str(data["level"]).strip() if data.get("level") else None,
        strengths=_strings(data.get("strengths"), 3),
        corrections=corrections,
        pronunciation_tips=_strings(data.get("pronunciation_tips"), 3),
        improved_answer=str(data.get("improved_answer", "")).strip(),
    )


# --- Providers -------------------------------------------------------------------


class Provider(Protocol):
    name: str

    def available(self, settings: Settings) -> bool: ...

    async def evaluate(
        self,
        client: httpx.AsyncClient,
        settings: Settings,
        audio: bytes,
        prompt: SpeakingPrompt,
        language: str,
    ) -> Evaluation: ...


RETRY_STATUSES = {429, 500, 502, 503, 504}


class GeminiProvider:
    name = "gemini"
    url = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    retry_delay = 2.0

    def available(self, settings: Settings) -> bool:
        return bool(settings.gemini_api_key and settings.gemini_models)

    async def generate(
        self,
        client: httpx.AsyncClient,
        settings: Settings,
        parts: list[dict[str, Any]],
        fast: bool = False,
    ) -> tuple[str, str]:
        """Return (model, text). Busy models are retried once, then the next model is used.

        fast: a short answer is wanted quickly (word look-ups): the "lite" model first and
        no "thinking" step, which otherwise adds several seconds."""
        config: dict[str, Any] = {"responseMimeType": "application/json", "temperature": 0.3}
        models = list(settings.gemini_models)
        if fast:
            config["thinkingConfig"] = {"thinkingBudget": 0}
            models.sort(key=lambda m: "lite" not in m)
        body = {"contents": [{"parts": parts}], "generationConfig": config}
        last_error = "no model configured"
        for model in models:
            for attempt in range(2):
                response = await client.post(
                    self.url.format(model=model),
                    headers={"x-goog-api-key": settings.gemini_api_key},
                    json=body,
                )
                if response.status_code in RETRY_STATUSES:
                    last_error = f"{model}: HTTP {response.status_code}"
                    if attempt == 0:
                        await asyncio.sleep(self.retry_delay)
                    continue
                if response.status_code == 404:
                    last_error = f"{model}: not found"
                    break
                response.raise_for_status()
                candidate_parts = response.json()["candidates"][0]["content"]["parts"]
                return model, "".join(p.get("text", "") for p in candidate_parts)
        raise EvaluationError(f"gemini: {last_error}")

    async def evaluate(self, client, settings, audio, prompt, language):  # type: ignore[no-untyped-def]
        parts: list[dict[str, Any]] = [
            {"text": build_instructions(prompt, language, hears_audio=True)},
            {"inline_data": {"mime_type": "audio/ogg", "data": base64.b64encode(audio).decode()}},
        ]
        _, text = await self.generate(client, settings, parts)
        return parse_evaluation(text, self.name)


# Groq retires models regularly, so the model is chosen from what the account can use.
PREFERRED_LLMS = (
    "openai/gpt-oss-120b",
    "llama-3.3-70b-versatile",
    "openai/gpt-oss-20b",
    "meta-llama/llama-4-maverick-17b-128e-instruct",
    "meta-llama/llama-4-scout-17b-16e-instruct",
    "qwen/qwen3-32b",
    "llama-3.1-8b-instant",
)
PREFERRED_STT = ("whisper-large-v3-turbo", "whisper-large-v3")
_NOT_CHAT = ("whisper", "guard", "tts", "orpheus", "distil", "playai", "compound", "prompt")


def choose_llm(available: list[str], configured: str) -> str:
    if configured and configured in available:
        return configured
    for model in PREFERRED_LLMS:
        if model in available:
            return model
    chat = [m for m in available if not any(word in m for word in _NOT_CHAT)]
    if not chat:
        raise EvaluationError("groq: no chat model available")
    return chat[0]


def choose_stt(available: list[str], configured: str) -> str:
    if configured and configured in available:
        return configured
    for model in PREFERRED_STT:
        if model in available:
            return model
    whisper = [m for m in available if "whisper" in m]
    if not whisper:
        raise EvaluationError("groq: no speech-to-text model available")
    return whisper[0]


class GroqProvider:
    name = "groq"
    base = "https://api.groq.com/openai/v1"
    _models_cache: tuple[float, list[str]] | None = None
    MODELS_TTL = 3600

    def available(self, settings: Settings) -> bool:
        return bool(settings.groq_api_key)

    def _headers(self, settings: Settings) -> dict[str, str]:
        return {"Authorization": f"Bearer {settings.groq_api_key}"}

    async def models(self, client: httpx.AsyncClient, settings: Settings) -> list[str]:
        cached = GroqProvider._models_cache
        if cached and time.monotonic() - cached[0] < self.MODELS_TTL:
            return cached[1]
        response = await client.get(f"{self.base}/models", headers=self._headers(settings))
        response.raise_for_status()
        ids = [m["id"] for m in response.json().get("data", []) if m.get("active", True)]
        GroqProvider._models_cache = (time.monotonic(), ids)
        return ids

    async def chat(
        self, client: httpx.AsyncClient, settings: Settings, messages: list[dict[str, str]]
    ) -> tuple[str, str]:
        """Return (model, reply). Falls back to plain text if JSON mode isn't supported."""
        model = choose_llm(await self.models(client, settings), settings.groq_llm_model)
        body: dict[str, Any] = {
            "model": model,
            "temperature": 0.3,
            "response_format": {"type": "json_object"},
            "messages": messages,
        }
        response = await client.post(
            f"{self.base}/chat/completions", headers=self._headers(settings), json=body
        )
        if response.status_code == 400 and "response_format" in response.text:
            body.pop("response_format")
            response = await client.post(
                f"{self.base}/chat/completions", headers=self._headers(settings), json=body
            )
        response.raise_for_status()
        return model, response.json()["choices"][0]["message"]["content"]

    async def transcribe(self, client: httpx.AsyncClient, settings: Settings, audio: bytes) -> str:
        model = choose_stt(await self.models(client, settings), settings.groq_stt_model)
        response = await client.post(
            f"{self.base}/audio/transcriptions",
            headers=self._headers(settings),
            files={"file": ("voice.ogg", audio, "audio/ogg")},
            data={"model": model, "language": "en", "response_format": "json"},
        )
        response.raise_for_status()
        return str(response.json().get("text", "")).strip()

    async def evaluate(self, client, settings, audio, prompt, language):  # type: ignore[no-untyped-def]
        transcript = await self.transcribe(client, settings, audio)
        _, content = await self.chat(
            client,
            settings,
            [
                {
                    "role": "system",
                    "content": build_instructions(prompt, language, hears_audio=False),
                },
                {"role": "user", "content": f"Transcript:\n{transcript or '(silence)'}"},
            ],
        )
        return parse_evaluation(content, self.name, transcript=transcript)


PROVIDERS: dict[str, Provider] = {p.name: p for p in (GeminiProvider(), GroqProvider())}


def configured_providers(settings: Settings) -> list[Provider]:
    return [
        PROVIDERS[name]
        for name in settings.speaking_ai_providers
        if name in PROVIDERS and PROVIDERS[name].available(settings)
    ]


async def evaluate_speech(
    settings: Settings,
    audio: bytes,
    prompt: SpeakingPrompt,
    language: str,
    client: httpx.AsyncClient | None = None,
) -> Evaluation:
    providers = configured_providers(settings)
    if not providers:
        raise AllProvidersFailed(
            "No AI provider is configured (set GEMINI_API_KEY or GROQ_API_KEY)"
        )

    owns_client = client is None
    client = client or httpx.AsyncClient(timeout=settings.ai_timeout_seconds)
    try:
        for provider in providers:
            try:
                return await provider.evaluate(client, settings, audio, prompt, language)
            except (httpx.HTTPError, EvaluationError, KeyError, IndexError, ValueError) as exc:
                log.warning("Speaking evaluation with %s failed: %s", provider.name, exc)
        raise AllProvidersFailed("Every AI provider failed")
    finally:
        if owns_client:
            await client.aclose()


async def check_providers(settings: Settings) -> list[str]:
    """Human-readable health report for each configured provider (used by the CLI)."""
    report: list[str] = []
    async with httpx.AsyncClient(timeout=settings.ai_timeout_seconds) as client:
        gemini = GeminiProvider()
        if gemini.available(settings):
            try:
                model, _ = await gemini.generate(client, settings, [{"text": 'Reply {"ok": true}'}])
                report.append(f"✓ gemini works ({model})")
            except (httpx.HTTPError, EvaluationError, KeyError, IndexError) as exc:
                report.append(f"✗ gemini: {exc}")
        else:
            report.append("- gemini: no key")

        groq = GroqProvider()
        if groq.available(settings):
            try:
                ids = await groq.models(client, settings)
                stt = choose_stt(ids, settings.groq_stt_model)
                model, _ = await groq.chat(
                    client, settings, [{"role": "user", "content": 'Reply {"ok": true}'}]
                )
                report.append(f"✓ groq works (speech: {stt}, text: {model})")
            except (httpx.HTTPError, EvaluationError, KeyError, IndexError) as exc:
                report.append(f"✗ groq: {exc}")
        else:
            report.append("- groq: no key")
    return report


# --- Daily topic generation --------------------------------------------------------

TOPIC_GUIDE = {
    "A2": "familiar everyday topics (family, food, routine, hobbies, shopping, travel); "
    "simple words and short sentences; questions answerable with simple past/present",
    "B1": "personal experiences, plans, opinions with reasons, describing events and "
    "people; clear everyday language",
    "B2": "comparing options, advantages and disadvantages, explaining a point of view "
    "on social, study or work topics, with examples",
    "C1": "abstract or complex issues, hypothetical situations, evaluating ideas, "
    "nuanced opinions on society, technology, education or culture",
}


def build_topic_request(level: str, day: str, avoid: list[str]) -> str:
    recent = "; ".join(avoid) if avoid else "none"
    return f"""Create one daily speaking task for an English learner at CEFR level {level}.
The learner answers with a 1-3 minute voice message.

Suitable themes and language for {level}: {TOPIC_GUIDE[level]}.
The audience is teenagers and adults in Uzbekistan. Keep it friendly and culturally
appropriate; avoid politics, religion and sensitive personal topics.
Date: {day}. Do not repeat or closely resemble these recent topics: {recent}.

Write everything in English, with language difficulty matching {level}.
Reply with JSON only:
{{
  "title": "a short title, at most 6 words",
  "prompt": "the task in 1-2 sentences",
  "questions": ["3 or 4 guiding questions that help the learner speak for 1-2 minutes"]
}}"""


def parse_topic(raw: str, level: str) -> SpeakingPrompt:
    text = raw.strip()
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end == -1:
        raise EvaluationError("topic reply is not JSON")
    try:
        data = json.loads(text[start : end + 1])
    except json.JSONDecodeError as exc:
        raise EvaluationError("topic reply is invalid JSON") from exc
    title = str(data.get("title", "")).strip()[:120]
    prompt = str(data.get("prompt", "")).strip()
    questions = tuple(_strings(data.get("questions"), 4))
    if not title or not prompt:
        raise EvaluationError("topic reply is missing title or prompt")
    return SpeakingPrompt(title=title, text=prompt, questions=questions, level=level)


async def generate_topic(
    settings: Settings,
    level: str,
    day: str,
    avoid: list[str],
    client: httpx.AsyncClient | None = None,
) -> tuple[SpeakingPrompt, str]:
    """Return (topic, provider). Raises AllProvidersFailed if no provider succeeds."""
    request = build_topic_request(level, day, avoid)
    owns_client = client is None
    client = client or httpx.AsyncClient(timeout=settings.ai_timeout_seconds)
    try:
        for provider in configured_providers(settings):
            try:
                if isinstance(provider, GeminiProvider):
                    _, raw = await provider.generate(client, settings, [{"text": request}])
                elif isinstance(provider, GroqProvider):
                    _, raw = await provider.chat(
                        client, settings, [{"role": "user", "content": request}]
                    )
                else:
                    continue
                return parse_topic(raw, level), provider.name
            except (httpx.HTTPError, EvaluationError, KeyError, IndexError, ValueError) as exc:
                log.warning("Topic generation with %s failed: %s", provider.name, exc)
        raise AllProvidersFailed("No provider could generate a topic")
    finally:
        if owns_client:
            await client.aclose()


FAST_TIMEOUT = 12  # seconds; a look-up the student is waiting for


async def ask_json(settings: Settings, request: str, fast: bool = False) -> dict[str, Any] | None:
    """One short JSON answer from the first AI provider that works (None if none does).

    fast: for answers a student waits for (word meanings): Groq first (it answers in
    well under a second), then Gemini without its thinking step, with a short timeout."""
    providers = configured_providers(settings)
    if fast:
        providers.sort(key=lambda p: not isinstance(p, GroqProvider))
    timeout = FAST_TIMEOUT if fast else settings.ai_timeout_seconds
    async with httpx.AsyncClient(timeout=timeout) as client:
        for provider in providers:
            try:
                if isinstance(provider, GeminiProvider):
                    _, raw = await provider.generate(
                        client, settings, [{"text": request}], fast=fast
                    )
                elif isinstance(provider, GroqProvider):
                    _, raw = await provider.chat(
                        client, settings, [{"role": "user", "content": request}]
                    )
                else:
                    continue
                text = raw.strip().removeprefix("```json").removeprefix("```").removesuffix("```")
                data = json.loads(text)
                if isinstance(data, dict):
                    return data
            except (httpx.HTTPError, EvaluationError, KeyError, IndexError, ValueError) as exc:
                log.warning("AI request with %s failed: %s", provider.name, exc)
    return None

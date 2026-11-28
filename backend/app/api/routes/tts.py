"""Pronunciation audio for word-list entries.

Audio is made once with the free Microsoft Edge voices (edge-tts) and cached on disk.
Only text that is already in a word list can be spoken, so the endpoint cannot be used
as a general TTS service. It needs no token because an <audio> tag cannot send one.
"""

import hashlib
import logging
from pathlib import Path

from fastapi import APIRouter, HTTPException, Query, status
from fastapi.responses import FileResponse

from app.api.deps import SessionDep, SettingsDep
from app.models import Teacher, VocabWord, WordLookup
from app.services import languages

router = APIRouter(prefix="/tts", tags=["audio"])
log = logging.getLogger(__name__)

VOICE = "en-US-JennyNeural"
SLOW_RATE = "-25%"


def _strip_note(text: str) -> str:
    """Drop a note in brackets: 'second (time)' → 'second'."""
    return text.split("(")[0].strip() or text


async def _synthesize(text: str, target: Path, rate: str, voice: str = VOICE) -> None:
    import edge_tts

    tmp = target.with_suffix(".part")
    await edge_tts.Communicate(text, voice, rate=rate).save(str(tmp))
    tmp.replace(target)


def clip_path(settings, text: str, rate: str = "+0%", voice: str = VOICE) -> Path:  # type: ignore[no-untyped-def]
    """Where the cached audio of this text lives (the same name everywhere)."""
    key = hashlib.sha1(f"{voice}|{rate}|{text}".encode()).hexdigest()
    folder = Path(settings.tts_cache_dir)
    folder.mkdir(parents=True, exist_ok=True)
    return folder / f"{key}.mp3"


@router.get("/word/{word_id}.mp3", response_class=FileResponse)
async def word_audio(
    word_id: int,
    session: SessionDep,
    settings: SettingsDep,
    part: str = Query("word", pattern="^(word|example)$"),
    slow: bool = False,
):
    word = await session.get(VocabWord, word_id)
    if word is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    text = _strip_note(word.english) if part == "word" else word.example
    if not text:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    # The voice of the language this school teaches (Korean words get a Korean voice).
    school = await session.get(Teacher, word.teacher_id) if word.teacher_id else None
    return await _clip(settings, text, school, slow, f"word {word_id}")


async def _clip(settings, text: str, school: Teacher | None, slow: bool, what: str) -> FileResponse:  # type: ignore[no-untyped-def]
    voice = languages.voice_for(school.target_language if school else "en")
    rate = SLOW_RATE if slow else "+0%"
    key = hashlib.sha1(f"{voice}|{rate}|{text}".encode()).hexdigest()
    folder = Path(settings.tts_cache_dir)
    folder.mkdir(parents=True, exist_ok=True)  # noqa: ASYNC240 (instant, local disk)
    target = folder / f"{key}.mp3"
    if not target.exists():
        try:
            await _synthesize(text, target, rate, voice)
        except Exception as exc:  # network or service error: the app falls back to the phone
            log.warning("TTS failed for %s: %s", what, exc)
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Audio unavailable") from exc
    return FileResponse(
        target, media_type="audio/mpeg", headers={"Cache-Control": "public, max-age=31536000"}
    )


@router.get("/item/{item_id}.mp3", response_class=FileResponse)
async def item_audio(
    item_id: int,
    session: SessionDep,
    settings: SettingsDep,
    part: str = Query("word", pattern="^(word|example|forms)$"),
    slow: bool = False,
):
    """A word of a teacher-built section, in the voice of the language the school teaches."""
    from app.models import Collection, CollectionItem

    item = await session.get(CollectionItem, item_id)
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    data = item.data
    if part == "forms":
        text = ", ".join(data.get("forms", []))
    elif part == "example":
        text = data.get("example", "")
    else:
        text = _strip_note(data.get("term", ""))
    if not text:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    collection = await session.get(Collection, item.collection_id)
    school = await session.get(Teacher, collection.teacher_id) if collection else None
    return await _clip(settings, text, school, slow, f"item {item_id}")


@router.get("/lookup/{lookup_id}.mp3", response_class=FileResponse)
async def lookup_audio(lookup_id: int, session: SessionDep, settings: SettingsDep):
    """A word a student looked up while reading (only words already in the look-up table)."""
    found = await session.get(WordLookup, lookup_id)
    if found is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    text = found.lemma or found.word.split(":", 1)[-1]
    # Words of books in other languages are kept as "<language>:<word>".
    lang = found.word.split(":", 1)[0] if ":" in found.word else "en"
    voice = languages.voice_for(lang)
    target = clip_path(settings, text, "+0%", voice)
    if not target.exists():
        try:
            await _synthesize(text, target, "+0%", voice)
        except Exception as exc:
            log.warning("TTS failed for look-up %s: %s", lookup_id, exc)
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Audio unavailable") from exc
    return FileResponse(
        target, media_type="audio/mpeg", headers={"Cache-Control": "public, max-age=31536000"}
    )


@router.get("/verb/{verb}/{part}.mp3", response_class=FileResponse)
async def verb_audio(verb: str, part: str, settings: SettingsDep, slow: bool = False):
    """A form (v1/v2/v3) or an example sentence (ex0-ex2) of an irregular verb."""
    from app.services import verbs

    item = verbs.load()["by_id"].get(verb)
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    if part in ("v1", "v2", "v3"):
        text = item[part]
    elif part in ("ex0", "ex1", "ex2") and int(part[2]) < len(item["examples"]):
        text = item["examples"][int(part[2])]["text"]
    else:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    rate = SLOW_RATE if slow else "+0%"
    key = hashlib.sha1(f"{VOICE}|{rate}|{text}".encode()).hexdigest()
    folder = Path(settings.tts_cache_dir)
    folder.mkdir(parents=True, exist_ok=True)  # noqa: ASYNC240 (instant, local disk)
    target = folder / f"{key}.mp3"
    if not target.exists():
        try:
            await _synthesize(text, target, rate)
        except Exception as exc:
            log.warning("TTS failed for verb %s %s: %s", verb, part, exc)
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Audio unavailable") from exc
    return FileResponse(
        target, media_type="audio/mpeg", headers={"Cache-Control": "public, max-age=31536000"}
    )

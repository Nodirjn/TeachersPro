"""Make pronunciation audio ahead of time, so a tap in the app plays at once.

Clips are made on the first request otherwise, which takes 1-3 seconds (the text goes
to the speech service). After a deploy this runs once in the background and makes
every clip that is still missing: irregular verbs (forms and examples) and the word
lists (word and example). Existing clips are skipped, so later runs are quick.
"""

from __future__ import annotations

import asyncio
import logging

from sqlalchemy import select

from app.core.config import Settings
from app.db.session import SessionFactory
from app.models import VocabWord

log = logging.getLogger(__name__)
PARALLEL = 3


async def _texts() -> list[str]:
    from app.api.routes.tts import _strip_note
    from app.services import verbs

    texts: list[str] = []
    for v in verbs.load()["verbs"]:
        texts += [v["v1"], v["v2"], v["v3"], *(e["text"] for e in v["examples"])]
    async with SessionFactory() as session:
        for english, example in await session.execute(select(VocabWord.english, VocabWord.example)):
            texts.append(_strip_note(english))
            if example:
                texts.append(example)
    return list(dict.fromkeys(t for t in texts if t))


async def warm(settings: Settings, delay: float = 60) -> None:
    from app.api.routes.tts import _synthesize, clip_path

    await asyncio.sleep(delay)  # let the app start first
    try:
        texts = await _texts()
    except Exception as exc:
        log.warning("Audio warm-up skipped: %s", exc)
        return
    missing = [t for t in texts if not clip_path(settings, t).exists()]
    if not missing:
        return
    log.info("Audio warm-up: making %s of %s clips", len(missing), len(texts))
    gate = asyncio.Semaphore(PARALLEL)
    failures = 0

    async def one(text: str) -> None:
        nonlocal failures
        async with gate:
            target = clip_path(settings, text)
            if target.exists():
                return
            try:
                await _synthesize(text, target, "+0%")
            except Exception:
                failures += 1

    for start in range(0, len(missing), 200):
        await asyncio.gather(*(one(t) for t in missing[start : start + 200]))
        if failures > 50:
            log.warning("Audio warm-up stopped: the speech service is not answering")
            return
    log.info("Audio warm-up finished (%s failed)", failures)

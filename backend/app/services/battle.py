"""Battle: live 1-vs-1 vocabulary and grammar duels over a WebSocket.

Ported from the standalone Node.js battle server so it runs inside the API process:
one online lobby, matchmaking by source and type, invites, the same timed questions for
both players, and the winner rules. A Robot joins when nobody else does.

Words come from the vocabulary decks already in the database (Beginner 1000 for "a1",
Enterprise 3 for "enterprise"); grammar questions from content/battle/grammar.json.
State lives in memory, which is fine for the single API process this app runs.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import random
import re
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from functools import lru_cache
from itertools import count
from pathlib import Path
from typing import Any

from sqlalchemy import select

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Config:
    questions: int = 10  # questions per battle
    question_time: int = 15  # seconds to answer each question
    afk_limit: int = 2  # unanswered questions in a row = the player loses
    reveal_ms: int = 1800  # pause to show the right answer
    countdown_ms: int = 3000  # 3-2-1 before the first question
    search_seconds: float = 60  # look for a classmate this long, then offer the Robot
    bot_accuracy: float = 0.65
    bot_min_ms: int = 3000  # the Robot answers between 3 and 11 seconds
    bot_spread_ms: int = 8000


SOURCES = {"a1": ("A1 Words", "beginner1000"), "enterprise": ("Enterprise", "enterprise3")}
MODES = ("mixed", "vocab", "grammar")

_GRAMMAR_FILES = (
    Path("/content/battle/grammar.json"),
    Path(__file__).resolve().parents[3] / "content" / "battle" / "grammar.json",
)


@lru_cache
def load_grammar() -> dict[str, list[dict]]:
    file = next((p for p in _GRAMMAR_FILES if p.exists()), _GRAMMAR_FILES[-1])
    data = json.loads(file.read_text(encoding="utf-8"))
    return {key: data.get(key, []) for key in SOURCES}


_BRACKETS = re.compile(r"\s*\([^)]*\)")
_PLACEHOLDERS = re.compile(r"\b(?:sth/doing sth|sb/sth|doing sth|do sth|sb|sth)\b")


def clean_english(text: str) -> str:
    """'tear (tore - torn)' → 'tear'; 'look after sb' → 'look after'."""
    text = _BRACKETS.sub("", text)
    text = _PLACEHOLDERS.sub("", text)
    return re.sub(r"\s+", " ", text).strip(" /")


async def load_words(
    session_factory: Callable[[], Any], teacher_id: int | None = None
) -> dict[str, list[dict]]:
    from app.models import VocabWord

    words: dict[str, list[dict]] = {}
    async with session_factory() as session:
        for key, (_, deck) in SOURCES.items():
            query = select(VocabWord).where(VocabWord.deck == deck)
            if teacher_id is not None:
                query = query.where(VocabWord.teacher_id == teacher_id)
            rows = await session.scalars(query)
            seen: set[str] = set()
            items = []
            for w in rows:
                en = clean_english(w.english)
                if not en or not w.uzbek or en.lower() in seen:
                    continue
                seen.add(en.lower())
                items.append({"en": en, "uz": w.uzbek.strip(), "topic": w.topic or f"u{w.unit}"})
            words[key] = items
        # Every published collection a teacher allowed for Battle is a source too: "c<id>".
        from app.models import Collection, CollectionItem

        if teacher_id is not None:
            cols = await session.scalars(
                select(Collection).where(
                    Collection.teacher_id == teacher_id,
                    Collection.published.is_(True),
                    Collection.kind.in_(("word_path", "word_units", "forms")),
                )
            )
            for col in cols:
                if not (col.config or {}).get("battle", col.kind != "forms"):
                    continue
                items = []
                seen = set()
                for item in await session.scalars(
                    select(CollectionItem).where(CollectionItem.collection_id == col.id)
                ):
                    term = str(item.data.get("term", "")).strip()
                    meaning = str(item.data.get("translation", "")).strip()
                    if term and meaning and term.lower() not in seen:
                        seen.add(term.lower())
                        items.append({"en": term, "uz": meaning, "topic": f"g{item.group}"})
                key = f"c{col.id}"
                words[key] = items
                LABELS[key] = col.title
    return words


LABELS: dict[str, str] = {key: label for key, (label, _) in SOURCES.items()}


def label_of(key: str) -> str:
    return LABELS.get(key, key)


# --- Questions ---------------------------------------------------------------------


def vocab_question(words: list[dict], rng: random.Random) -> dict:
    word = rng.choice(words)
    # Never offer a word that means the same: "hamma" is both "all" and "everybody".
    others = [
        x
        for x in words
        if x is not word
        and x["uz"].lower() != word["uz"].lower()
        and x["en"].lower() != word["en"].lower()
    ]
    same = [x for x in others if x["topic"] == word["topic"]]
    pool = same if len(same) >= 3 else others
    to_uz = rng.random() < 0.5
    key = "uz" if to_uz else "en"
    wrong: list[str] = []
    for other in rng.sample(pool, len(pool)):
        value = other[key]
        if value.lower() != word[key].lower() and value.lower() not in (w.lower() for w in wrong):
            wrong.append(value)
        if len(wrong) == 3:
            break
    options = [word[key], *wrong]
    rng.shuffle(options)
    return {
        "kind": "vocab",
        "prompt": "meaning" if to_uz else "english",
        "text": word["en"] if to_uz else word["uz"],
        "options": options,
        "answer": options.index(word[key]),
    }


def grammar_question(item: dict, rng: random.Random) -> dict:
    options = [item["a"], *item["w"]]
    rng.shuffle(options)
    return {
        "kind": "grammar",
        "prompt": "grammar",
        "text": item["q"],
        "options": options,
        "answer": options.index(item["a"]),
    }


def make_questions(
    words: list[dict], grammar: list[dict], mode: str, n: int, rng: random.Random
) -> list[dict]:
    if len(words) < 8:
        mode = "grammar"

    def vocab(k: int) -> list[dict]:
        out, seen = [], set()  # type: ignore[var-annotated]
        while len(out) < k:
            q = vocab_question(words, rng)
            if q["text"] not in seen or len(seen) > len(words) - 2:
                seen.add(q["text"])
                out.append(q)
        return out

    def gram(k: int) -> list[dict]:
        return [grammar_question(g, rng) for g in rng.sample(grammar, min(k, len(grammar)))]

    if mode == "vocab":
        return vocab(n)
    if mode == "grammar":
        return gram(n)
    half = n // 2
    qs = vocab(n - half) + gram(half)
    rng.shuffle(qs)
    return qs


# --- Players, lobby and battles ---------------------------------------------------------

Sender = Callable[[dict], Awaitable[None]]
_ids = count(1)


@dataclass(eq=False)
class Player:
    user_id: int
    name: str
    send: Sender | None = None  # None for the Robot
    is_bot: bool = False
    id: str = field(default_factory=lambda: f"p{next(_ids)}")
    state: str = "lobby"  # lobby | queue | battle
    mode: str = "mixed"
    source: str = "a1"
    battle: Battle | None = None
    bot_task: asyncio.Task | None = None


@dataclass(eq=False)
class Side:
    player: Player
    score: int = 0
    correct: int = 0
    time_ms: int = 0
    afk: int = 0
    choice: int | None = None
    answered_ms: int | None = None
    log: list[dict] = field(default_factory=list)


ResultSaver = Callable[["Battle", str, "Side | None"], Awaitable[None]]


class Lobby:
    def __init__(
        self,
        words: Callable[[], Awaitable[dict[str, list[dict]]]],
        config: Config | None = None,
        on_finish: ResultSaver | None = None,
        rng: random.Random | None = None,
        grammar: Callable[[], dict[str, list[dict]]] = load_grammar,
    ) -> None:
        self.config = config or Config()
        self._grammar = grammar
        self.players: list[Player] = []
        self.queue: list[Player] = []
        self._words = words
        self.on_finish = on_finish
        self.rng = rng or random.Random()
        self._pending: set[asyncio.Future] = set()

    # -- helpers
    async def send(self, player: Player, message: dict) -> None:
        if player.send is None:
            return
        with contextlib.suppress(Exception):  # a closed socket must never break a battle
            await player.send(message)

    async def source_info(self) -> dict:
        words = await self._words()
        grammar = self._grammar()
        keys = [k for k in SOURCES if words.get(k) or grammar.get(k)]
        keys += [k for k in words if k not in SOURCES and len(words[k]) >= 8]
        return {
            key: {
                "label": label_of(key),
                "vocab": len(words.get(key, [])) >= 8,
                "words": len(words.get(key, [])),
                "grammar": len(grammar.get(key, [])),
            }
            for key in keys
        }

    def online(self) -> int:
        return len(self.players)

    async def broadcast_online(self) -> None:
        message = {
            "type": "online",
            "count": self.online(),
            "waiting": [
                {"id": q.id, "name": q.name, "mode": q.mode, "source": q.source} for q in self.queue
            ],
        }
        for p in list(self.players):
            if p.state != "battle":
                await self.send(p, message)

    def remove_from_queue(self, player: Player) -> None:
        if player in self.queue:
            self.queue.remove(player)
            # Invites from this player are no longer valid anywhere.
            for other in self.players:
                if other is not player and other.send is not None:
                    task = asyncio.ensure_future(
                        self.send(other, {"type": "invite_gone", "id": player.id})
                    )
                    self._pending.add(task)
                    task.add_done_callback(self._pending.discard)
        if player.bot_task is not None:
            player.bot_task.cancel()
            player.bot_task = None

    # -- connection life cycle
    async def connect(self, player: Player) -> None:
        self.players.append(player)
        await self.send(
            player,
            {
                "type": "welcome",
                "id": player.id,
                "name": player.name,
                "sources": await self.source_info(),
                "config": {
                    "questions": self.config.questions,
                    "time": self.config.question_time,
                    "afk": self.config.afk_limit,
                },
            },
        )
        # Someone opening the app while a classmate is searching gets the notification too.
        for host in list(self.queue):
            if host.user_id != player.user_id:
                await self.send(
                    player,
                    {
                        "type": "invite",
                        "from": {
                            "id": host.id,
                            "name": host.name,
                            "mode": host.mode,
                            "source": host.source,
                        },
                    },
                )
        await self.broadcast_online()

    async def disconnect(self, player: Player) -> None:
        self.remove_from_queue(player)
        if player.battle is not None:
            await player.battle.leave(player, "disconnected")
        if player in self.players:
            self.players.remove(player)
        await self.broadcast_online()

    async def handle(self, player: Player, message: dict) -> None:
        kind = message.get("type")
        if kind == "find":
            await self.find(player, str(message.get("mode", "")), str(message.get("source", "")))
        elif kind == "join" and player.state != "battle":
            await self.join(player, str(message.get("id", "")))
        elif kind == "cancel" and player.state == "queue":
            self.remove_from_queue(player)
            player.state = "lobby"
            await self.send(player, {"type": "cancelled"})
            await self.broadcast_online()
        elif kind == "robot" and player.state == "queue":
            # The student agreed to play the Robot after nobody joined.
            self.remove_from_queue(player)
            robot = Player(user_id=0, name="Robot", is_bot=True, id="bot")
            robot.mode, robot.source = player.mode, player.source
            await self.start(player, robot)
        elif kind == "wait" and player.state == "queue":
            await self._search(player, invite=False)
        elif kind == "answer" and player.battle is not None:
            n, choice = message.get("n"), message.get("choice")
            if isinstance(n, int) and isinstance(choice, int):
                await player.battle.answer(player, n, choice)
        elif kind == "leave" and player.battle is not None:
            await player.battle.leave(player, "left")

    # -- matchmaking
    async def find(self, player: Player, mode: str, source: str) -> None:
        if player.state == "battle":
            return
        self.remove_from_queue(player)
        words = await self._words()
        player.source = source if source in SOURCES or source in words else "a1"
        player.mode = mode if mode in MODES else "mixed"
        if len(words.get(player.source, [])) < 8:
            player.mode = "grammar"
        rival = next(
            (
                q
                for q in self.queue
                if q is not player
                and q.mode == player.mode
                and q.source == player.source
                and q.user_id != player.user_id
            ),
            None,
        )
        if rival is not None:
            self.remove_from_queue(rival)
            await self.start(rival, player)
            return
        player.state = "queue"
        self.queue.append(player)
        await self._search(player, invite=True)
        await self.broadcast_online()

    def _others(self, player: Player) -> list[Player]:
        return [
            o
            for o in self.players
            if o is not player and o.user_id != player.user_id and o.state != "battle"
        ]

    async def _search(self, player: Player, invite: bool) -> None:
        """(Re)start the search timer; after it the student is asked about the Robot."""
        if player.bot_task is not None:
            player.bot_task.cancel()
        others = self._others(player)
        await self.send(
            player,
            {
                "type": "searching",
                "mode": player.mode,
                "source": player.source,
                "seconds": self.config.search_seconds,
                "alone": not others,
            },
        )
        if invite:
            # Everyone with the app open gets a notification, wherever they are in it.
            for other in others:
                if other.state == "lobby":
                    await self.send(
                        other,
                        {
                            "type": "invite",
                            "from": {
                                "id": player.id,
                                "name": player.name,
                                "mode": player.mode,
                                "source": player.source,
                            },
                        },
                    )
        player.bot_task = asyncio.create_task(self._no_opponent_after(player))

    async def _no_opponent_after(self, player: Player) -> None:
        await asyncio.sleep(self.config.search_seconds)
        if player.state != "queue":
            return
        player.bot_task = None
        # Stay in the queue (classmates can still join) and ask about the Robot.
        await self.send(player, {"type": "no_opponent", "online": len(self._others(player))})

    async def join(self, player: Player, host_id: str) -> None:
        host = next((q for q in self.queue if q.id == host_id), None)
        if host is None or host is player or host.user_id == player.user_id:
            await self.send(player, {"type": "invite_gone"})
            return
        self.remove_from_queue(host)
        self.remove_from_queue(player)
        player.mode, player.source = host.mode, host.source
        await self.start(host, player)

    async def start(self, a: Player, b: Player) -> Battle:
        words = (await self._words()).get(a.source, [])
        grammar = self._grammar().get(a.source, [])
        questions = make_questions(words, grammar, a.mode, self.config.questions, self.rng)
        battle = Battle(self, a, b, questions)
        await battle.begin()
        return battle


class Battle:
    def __init__(self, lobby: Lobby, a: Player, b: Player, questions: list[dict]) -> None:
        self.lobby = lobby
        self.config = lobby.config
        self.mode, self.source = a.mode, a.source
        self.questions = questions
        self.i = -1
        self.over = False
        self.closed = False
        self.started = 0.0
        self.sides = [Side(a), Side(b)]
        self.timer: asyncio.Task | None = None
        self.bot_task: asyncio.Task | None = None
        for side in self.sides:
            side.player.state = "battle"
            side.player.battle = self

    @property
    def has_bot(self) -> bool:
        return any(s.player.is_bot for s in self.sides)

    def side_of(self, player: Player) -> Side | None:
        return next((s for s in self.sides if s.player is player), None)

    def other(self, side: Side) -> Side:
        return self.sides[1] if self.sides[0] is side else self.sides[0]

    def _later(self, delay_ms: float, action: Callable[[], Awaitable[None]]) -> asyncio.Task:
        async def run() -> None:
            await asyncio.sleep(delay_ms / 1000)
            await action()

        return asyncio.create_task(run())

    def _set_timer(self, delay_ms: float, action: Callable[[], Awaitable[None]]) -> None:
        current = asyncio.current_task()
        if self.timer is not None and self.timer is not current:
            self.timer.cancel()
        self.timer = self._later(delay_ms, action)

    def _cancel_timers(self) -> None:
        current = asyncio.current_task()
        for task in (self.timer, self.bot_task):
            if task is not None and task is not current:
                task.cancel()

    async def begin(self) -> None:
        label = label_of(self.source)
        for me, op in ((0, 1), (1, 0)):
            mine, theirs = self.sides[me].player, self.sides[op].player
            await self.lobby.send(
                mine,
                {
                    "type": "start",
                    "mode": self.mode,
                    "source": self.source,
                    "sourceLabel": label,
                    "total": len(self.questions),
                    "time": self.config.question_time,
                    "countdown": self.config.countdown_ms,
                    "you": {"name": mine.name},
                    "opponent": {"name": theirs.name, "bot": theirs.is_bot},
                },
            )
        await self.lobby.broadcast_online()
        self._set_timer(self.config.countdown_ms, self.next)

    async def next(self) -> None:
        if self.over:
            return
        self.i += 1
        if self.i >= len(self.questions):
            await self.finish("completed")
            return
        q = self.questions[self.i]
        self.started = time.monotonic()
        self.closed = False
        for side in self.sides:
            side.choice = None
            side.answered_ms = None
        for side in self.sides:
            await self.lobby.send(
                side.player,
                {
                    "type": "question",
                    "n": self.i + 1,
                    "total": len(self.questions),
                    "kind": q["kind"],
                    "prompt": q["prompt"],
                    "text": q["text"],
                    "options": q["options"],
                    "time": self.config.question_time,
                },
            )
        self._set_timer(self.config.question_time * 1000 + 250, self.close)
        bot = next((s for s in self.sides if s.player.is_bot), None)
        if bot is not None:
            # The Robot answers in 3-11 s and is right about 65% of the time.
            limit = self.config.question_time * 1000
            spread = min(self.config.bot_spread_ms, max(0, limit - self.config.bot_min_ms - 500))
            delay = self.config.bot_min_ms + self.lobby.rng.random() * spread
            n = self.i
            right = self.lobby.rng.random() < self.config.bot_accuracy
            wrong = [k for k in range(len(q["options"])) if k != q["answer"]]
            choice = q["answer"] if right else self.lobby.rng.choice(wrong)

            async def robot_answers() -> None:
                if not self.over and self.i == n:
                    await self.answer(bot.player, n + 1, choice)

            self.bot_task = self._later(delay, robot_answers)

    async def answer(self, player: Player, n: int, choice: int) -> None:
        side = self.side_of(player)
        if self.over or self.closed or side is None or n != self.i + 1 or side.choice is not None:
            return
        if not 0 <= choice < len(self.questions[self.i]["options"]):
            return
        limit = self.config.question_time * 1000
        side.choice = choice
        side.answered_ms = min(int((time.monotonic() - self.started) * 1000), limit)
        side.afk = 0
        await self.lobby.send(self.other(side).player, {"type": "opponent_answered", "n": n})
        if all(s.choice is not None for s in self.sides):
            await self.close()

    async def close(self) -> None:
        if self.over or self.closed:
            return
        self.closed = True
        q = self.questions[self.i]
        limit = self.config.question_time * 1000
        for side in self.sides:
            ok = side.choice == q["answer"]
            if side.choice is None:
                side.afk += 1
                side.time_ms += limit
            else:
                side.time_ms += side.answered_ms or 0
            if ok:
                side.correct += 1
                side.score += 100 + round(50 * (limit - (side.answered_ms or 0)) / limit)
            side.log.append(
                {
                    "text": q["text"],
                    "answer": q["options"][q["answer"]],
                    "yours": None if side.choice is None else q["options"][side.choice],
                    "ok": ok,
                }
            )
        for side in self.sides:
            other = self.other(side)
            await self.lobby.send(
                side.player,
                {
                    "type": "reveal",
                    "n": self.i + 1,
                    "answer": q["answer"],
                    "you": {
                        "choice": side.choice,
                        "ok": side.choice == q["answer"],
                        "score": side.score,
                    },
                    "opponent": {
                        "choice": other.choice,
                        "ok": other.choice == q["answer"],
                        "score": other.score,
                    },
                },
            )
        afk = [s for s in self.sides if s.afk >= self.config.afk_limit]
        if len(afk) == 2:
            self._set_timer(self.config.reveal_ms, lambda: self.finish("both_afk"))
        elif len(afk) == 1:
            winner = self.other(afk[0])
            self._set_timer(self.config.reveal_ms, lambda: self.finish("afk", winner))
        else:
            self._set_timer(self.config.reveal_ms, self.next)

    async def leave(self, player: Player, reason: str) -> None:
        side = self.side_of(player)
        if self.over or side is None:
            return
        await self.finish(reason, self.other(side))

    async def finish(self, reason: str, winner: Side | None = None) -> None:
        if self.over:
            return
        self.over = True
        self._cancel_timers()
        a, b = self.sides
        if reason == "completed":
            if a.score != b.score:
                winner = a if a.score > b.score else b
            elif a.correct > 0 and a.time_ms != b.time_ms:
                winner = a if a.time_ms < b.time_ms else b
                reason = "faster"
        for side in self.sides:
            other = self.other(side)
            result = "draw" if winner is None else "win" if winner is side else "lose"
            await self.lobby.send(
                side.player,
                {
                    "type": "end",
                    "reason": reason,
                    "result": result,
                    "you": _summary(side),
                    "opponent": _summary(other),
                    "review": side.log,
                },
            )
            side.player.state = "lobby"
            side.player.battle = None
        if self.lobby.on_finish is not None:
            try:
                await self.lobby.on_finish(self, reason, winner)
            except Exception:  # saving stats must never break the game
                log.exception("Could not save battle result")
        await self.lobby.broadcast_online()


def _summary(side: Side) -> dict:
    return {
        "name": side.player.name,
        "bot": side.player.is_bot,
        "score": side.score,
        "correct": side.correct,
        "time": round(side.time_ms / 100) / 10,
    }

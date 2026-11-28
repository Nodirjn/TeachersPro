import asyncio
import random

from app.services import battle as svc
from tests.conftest import login

WORDS = {
    "a1": [{"en": f"word{i}", "uz": f"so'z{i}", "topic": "t" + str(i % 3)} for i in range(30)],
    "enterprise": [],
}
FAST = svc.Config(
    questions=4,
    question_time=1,
    afk_limit=2,
    reveal_ms=10,
    countdown_ms=10,
    search_seconds=0.1,
    bot_min_ms=200,
    bot_spread_ms=300,
)


async def words():
    return WORDS


class Client:
    """A fake phone: collects messages and can answer questions."""

    def __init__(self, lobby: svc.Lobby, user_id: int, name: str, answer_right: bool | None = True):
        self.lobby = lobby
        self.messages: list[dict] = []
        self.answer_right = answer_right
        self.player = svc.Player(user_id=user_id, name=name, send=self.receive)
        self.tasks: list[asyncio.Future] = []

    async def receive(self, message: dict) -> None:
        self.messages.append(message)
        if message["type"] == "question" and self.answer_right is not None:
            asyncio.get_running_loop().call_later(0.02, self._answer, message)

    def _answer(self, message: dict) -> None:
        battle = self.player.battle
        if battle is None:
            return
        right = battle.questions[message["n"] - 1]["answer"]
        choice = right if self.answer_right else (right + 1) % 4
        self.tasks.append(
            asyncio.ensure_future(
                self.lobby.handle(
                    self.player, {"type": "answer", "n": message["n"], "choice": choice}
                )
            )
        )

    def last(self, kind: str) -> dict | None:
        return next((m for m in reversed(self.messages) if m["type"] == kind), None)


async def wait_for(predicate, limit: float = 5.0) -> None:
    end = asyncio.get_running_loop().time() + limit
    while not predicate():
        assert asyncio.get_running_loop().time() < end, "timed out"
        await asyncio.sleep(0.01)


def test_questions_have_four_unique_options_and_right_answer():
    rng = random.Random(1)
    grammar = svc.load_grammar()
    assert len(grammar["a1"]) == 44 and len(grammar["enterprise"]) == 58
    for mode in svc.MODES:
        qs = svc.make_questions(WORDS["a1"], grammar["a1"], mode, 10, rng)
        assert len(qs) == 10
        for q in qs:
            assert len(set(q["options"])) == 4 and 0 <= q["answer"] < 4
    mixed = svc.make_questions(WORDS["a1"], grammar["a1"], "mixed", 10, rng)
    assert sum(q["kind"] == "grammar" for q in mixed) == 5
    # Without words only grammar is possible.
    only = svc.make_questions([], grammar["enterprise"], "vocab", 10, rng)
    assert {q["kind"] for q in only} == {"grammar"}


def test_no_option_shares_the_meaning():
    words = [
        {"en": "all", "uz": "hamma", "topic": "x"},
        {"en": "everybody", "uz": "hamma", "topic": "x"},
        *({"en": f"w{i}", "uz": f"s{i}", "topic": "x"} for i in range(6)),
    ]
    rng = random.Random(2)
    for _ in range(200):
        q = svc.vocab_question(words, rng)
        if q["text"] == "hamma":
            assert not {"all", "everybody"} <= set(q["options"])
        if q["text"] in ("all", "everybody"):
            assert q["options"].count("hamma") == 1


def test_clean_english():
    assert svc.clean_english("tear (tore - torn)") == "tear"
    assert svc.clean_english("look after sb") == "look after"
    assert svc.clean_english("second (time)") == "second"


async def test_robot_joins_when_alone_and_battle_finishes():
    results = []

    async def saver(battle, reason, winner):
        results.append((reason, winner))

    lobby = svc.Lobby(words=words, config=FAST, on_finish=saver, rng=random.Random(3))
    alice = Client(lobby, 1, "Alice")
    await lobby.connect(alice.player)
    assert alice.last("welcome")["sources"]["enterprise"]["vocab"] is False
    await lobby.handle(alice.player, {"type": "find", "mode": "vocab", "source": "a1"})
    assert alice.last("searching")["alone"] is True
    # Nobody joined: the student is asked first, the Robot never starts on its own.
    await wait_for(lambda: alice.last("no_opponent") is not None)
    await asyncio.sleep(0.2)
    assert alice.last("start") is None and alice.player.state == "queue"
    # "Keep waiting" restarts the search; then the student agrees to the Robot.
    await lobby.handle(alice.player, {"type": "wait"})
    assert sum(m["type"] == "searching" for m in alice.messages) == 2
    await lobby.handle(alice.player, {"type": "robot"})
    await wait_for(lambda: alice.last("end") is not None)
    start = alice.last("start")
    assert start["opponent"] == {"name": "Robot", "bot": True}
    end = alice.last("end")
    assert end["result"] == "win" and end["you"]["correct"] == 4  # always right and faster
    assert len(end["review"]) == 4
    assert results and results[0][0] == "completed"
    assert alice.player.state == "lobby"


async def test_two_students_invite_join_and_leaving_player_loses():
    lobby = svc.Lobby(words=words, config=FAST, rng=random.Random(4))
    alice, bobur = Client(lobby, 1, "Alice", None), Client(lobby, 2, "Bobur", None)
    await lobby.connect(alice.player)
    await lobby.connect(bobur.player)
    await lobby.handle(alice.player, {"type": "find", "mode": "grammar", "source": "enterprise"})
    invite = bobur.last("invite")
    assert invite["from"]["name"] == "Alice" and invite["from"]["source"] == "enterprise"
    await lobby.handle(bobur.player, {"type": "join", "id": invite["from"]["id"]})
    await asyncio.sleep(0.01)
    # The invite disappears for everyone once it is taken.
    assert any(
        m["type"] == "invite_gone" and m["id"] == invite["from"]["id"] for m in bobur.messages
    )
    assert bobur.last("start")["opponent"] == {"name": "Alice", "bot": False}
    await wait_for(lambda: bobur.last("question") is not None)
    await lobby.handle(alice.player, {"type": "leave"})
    end = bobur.last("end")
    assert end["result"] == "win" and end["reason"] == "left"
    assert alice.last("end")["result"] == "lose"


async def test_same_choice_players_are_matched_and_afk_loses():
    lobby = svc.Lobby(words=words, config=FAST, rng=random.Random(5))
    alice, bobur = Client(lobby, 1, "Alice", True), Client(lobby, 2, "Bobur", None)
    await lobby.connect(alice.player)
    await lobby.connect(bobur.player)
    await lobby.handle(alice.player, {"type": "find", "mode": "mixed", "source": "a1"})
    await lobby.handle(bobur.player, {"type": "find", "mode": "mixed", "source": "a1"})
    assert alice.last("start") is not None and bobur.last("start") is not None
    await wait_for(lambda: alice.last("end") is not None)
    assert alice.last("end")["reason"] == "afk" and alice.last("end")["result"] == "win"


async def test_classmate_can_still_join_while_robot_question_is_shown():
    lobby = svc.Lobby(words=words, config=FAST, rng=random.Random(6))
    alice, bobur = Client(lobby, 1, "Alice", None), Client(lobby, 2, "Bobur", None)
    await lobby.connect(alice.player)
    await lobby.handle(alice.player, {"type": "find", "mode": "vocab", "source": "a1"})
    await wait_for(lambda: alice.last("no_opponent") is not None)
    await lobby.connect(bobur.player)
    assert bobur.last("invite")["from"]["name"] == "Alice"  # notified on opening the app
    waiting = bobur.last("online")["waiting"]
    assert [w["name"] for w in waiting] == ["Alice"]
    await lobby.handle(bobur.player, {"type": "join", "id": waiting[0]["id"]})
    assert alice.last("start")["opponent"]["name"] == "Bobur"


async def test_disconnect_in_queue_cancels_robot():
    lobby = svc.Lobby(words=words, config=FAST)
    alice = Client(lobby, 1, "Alice")
    await lobby.connect(alice.player)
    await lobby.handle(alice.player, {"type": "find", "mode": "vocab", "source": "a1"})
    await lobby.disconnect(alice.player)
    await asyncio.sleep(0.15)
    assert alice.last("start") is None and lobby.online() == 0


async def test_stats_endpoint(client):
    await login(client)
    data = (await client.get("/api/v1/battle/stats")).json()
    assert data["rows"] == [] and data["me"] is None and data["online"] == 0

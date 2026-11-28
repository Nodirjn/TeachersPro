"""Battle: the live duel WebSocket and the Battle leaderboard."""

from __future__ import annotations

import asyncio
import contextlib
import time

import jwt
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import BaseModel
from sqlalchemy import select

from app.api.deps import CurrentUser, SessionDep
from app.core.config import get_settings
from app.core.security import decode_access_token
from app.db.session import SessionFactory
from app.models import BattleStat, User, UserStatus
from app.services import battle as svc
from app.services import teachers

router = APIRouter(prefix="/battle", tags=["battle"])

WORDS_TTL_S = 600
_words: dict[int, tuple[float, dict]] = {}  # teacher id -> (loaded at, words)
_words_lock = asyncio.Lock()


async def cached_words(teacher_id: int) -> dict[str, list[dict]]:
    """A school's word lists from the database, refreshed every 10 minutes."""
    async with _words_lock:
        at, data = _words.get(teacher_id, (0.0, None))
        if data is None or time.monotonic() - at > WORDS_TTL_S:
            data = await svc.load_words(SessionFactory, teacher_id)
            _words[teacher_id] = (time.monotonic(), data)
        return data


async def save_result(battle: svc.Battle, reason: str, winner: svc.Side | None) -> None:
    async with SessionFactory() as session:
        for side in battle.sides:
            if side.player.is_bot:
                continue
            stat = (
                await session.scalars(
                    select(BattleStat).where(BattleStat.user_id == side.player.user_id)
                )
            ).first()
            if stat is None:
                stat = BattleStat(
                    user_id=side.player.user_id,
                    battles=0,
                    wins=0,
                    robot_wins=0,
                    losses=0,
                    draws=0,
                    points=0,
                    best_score=0,
                )
                session.add(stat)
            stat.battles += 1
            stat.points += side.score
            stat.best_score = max(stat.best_score, side.score)
            if winner is None:
                stat.draws += 1
            elif winner is side:
                if battle.has_bot:
                    stat.robot_wins += 1
                else:
                    stat.wins += 1
            else:
                stat.losses += 1
        await session.commit()


# Every school has its own lobby: students only ever meet their own classmates.
_lobbies: dict[int, svc.Lobby] = {}


def _no_grammar() -> dict[str, list[dict]]:
    return {}


def lobby_for(teacher_id: int, builtin: bool) -> svc.Lobby:
    lobby = _lobbies.get(teacher_id)
    if lobby is None:
        lobby = svc.Lobby(
            words=lambda: cached_words(teacher_id),
            on_finish=save_result,
            grammar=svc.load_grammar if builtin else _no_grammar,
        )
        _lobbies[teacher_id] = lobby
    return lobby


async def _teacher_id(user: User) -> int:
    if user.teacher_id is not None:
        return user.teacher_id
    async with SessionFactory() as session:
        return (await teachers.get_default(session)).id


def _display_name(user: User) -> str:
    return (
        user.real_name or user.first_name or (f"@{user.username}" if user.username else "Student")
    )


@router.websocket("/ws")
async def battle_socket(websocket: WebSocket, token: str = ""):
    """Messages follow the original battle server: find, join, cancel, answer, leave."""
    settings = get_settings()
    try:
        user_id = decode_access_token(token, settings.jwt_secret)
    except jwt.PyJWTError:
        await websocket.close(code=4401)
        return
    async with SessionFactory() as session:
        user = await session.get(User, user_id)
        builtin = user is not None and await teachers.has_builtin_content(session, user)
    if user is None or user.status == UserStatus.BLOCKED or not user.is_approved:
        await websocket.close(code=4403)
        return
    teacher_id = await _teacher_id(user)
    lobby = lobby_for(teacher_id, builtin)

    await websocket.accept()
    send_lock = asyncio.Lock()

    async def send(message: dict) -> None:
        async with send_lock:
            await websocket.send_json(message)

    player = svc.Player(user_id=user.id, name=_display_name(user), send=send)
    await lobby.connect(player)
    try:
        while True:
            try:
                message = await asyncio.wait_for(websocket.receive_json(), timeout=60)
            except TimeoutError:
                break  # the app pings every 20 s; silence means the phone is gone
            if isinstance(message, dict) and message.get("type") != "ping":
                await lobby.handle(player, message)
    except (WebSocketDisconnect, RuntimeError, ValueError):
        pass
    finally:
        await lobby.disconnect(player)
        with contextlib.suppress(Exception):
            await websocket.close()


class BattleRowOut(BaseModel):
    rank: int
    name: str
    wins: int
    robot_wins: int
    battles: int
    points: int
    me: bool


class BattleStatsOut(BaseModel):
    online: int
    me: BattleRowOut | None
    rows: list[BattleRowOut]


@router.get("/stats", response_model=BattleStatsOut)
async def battle_stats(user: CurrentUser, session: SessionDep):
    """Leaderboard: wins against classmates first, then points."""
    rows = (
        await session.execute(
            select(BattleStat, User)
            .join(User, User.id == BattleStat.user_id)
            .where(User.teacher_id == user.teacher_id)
            .order_by(
                BattleStat.wins.desc(),
                BattleStat.points.desc(),
                BattleStat.robot_wins.desc(),
                User.id,
            )
        )
    ).all()
    ranked = [
        BattleRowOut(
            rank=i + 1,
            name=_display_name(u) + (f" {u.last_name[:1]}." if u.last_name else ""),
            wins=s.wins,
            robot_wins=s.robot_wins,
            battles=s.battles,
            points=s.points,
            me=u.id == user.id,
        )
        for i, (s, u) in enumerate(rows)
    ]
    lobby = _lobbies.get(user.teacher_id) if user.teacher_id is not None else None
    return BattleStatsOut(
        online=lobby.online() if lobby else 0,
        me=next((r for r in ranked if r.me), None),
        rows=ranked[:20],
    )

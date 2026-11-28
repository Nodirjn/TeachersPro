"""All running bots: one per teacher, sharing a single dispatcher."""

from __future__ import annotations

import contextlib

from aiogram import Bot


class BotRegistry:
    def __init__(self) -> None:
        self.bots: dict[int, Bot] = {}  # teacher id -> bot
        self._teacher_by_bot: dict[int, int] = {}  # bot (Telegram) id -> teacher id
        self.secrets: dict[int, str] = {}  # teacher id -> webhook secret
        self.default_teacher_id: int | None = None

    def add(self, teacher_id: int, bot: Bot, default: bool = False, secret: str = "") -> None:
        self.bots[teacher_id] = bot
        if secret:
            self.secrets[teacher_id] = secret
        with contextlib.suppress(ValueError, AttributeError):  # a stand-in bot in tests
            self._teacher_by_bot[bot.id] = teacher_id
        if default:
            self.default_teacher_id = teacher_id

    def for_teacher(self, teacher_id: int | None) -> Bot | None:
        if teacher_id is None:
            teacher_id = self.default_teacher_id
        return self.bots.get(teacher_id) if teacher_id is not None else None

    def teacher_id_for(self, bot: Bot | None) -> int | None:
        if bot is None:
            return None
        try:
            return self._teacher_by_bot.get(bot.id)
        except (ValueError, AttributeError):  # a stand-in bot without a real token
            return None

    def remove(self, teacher_id: int) -> Bot | None:
        bot = self.bots.pop(teacher_id, None)
        self.secrets.pop(teacher_id, None)
        self._teacher_by_bot = {k: v for k, v in self._teacher_by_bot.items() if v != teacher_id}
        return bot

    @property
    def default(self) -> Bot | None:
        return self.for_teacher(None)

    def clear(self) -> None:
        self.bots.clear()
        self._teacher_by_bot.clear()
        self.secrets.clear()
        self.default_teacher_id = None


registry = BotRegistry()


def bot_for(teacher_id: int | None) -> Bot | None:
    """The bot that talks to a teacher's students (None when bots are off, e.g. in tests)."""
    return registry.for_teacher(teacher_id)

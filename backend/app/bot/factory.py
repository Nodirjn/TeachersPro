import logging

from aiogram import Bot, Dispatcher
from aiogram.client.default import DefaultBotProperties
from aiogram.enums import ParseMode
from aiogram.exceptions import TelegramAPIError
from aiogram.types import BotCommand, BotCommandScopeChat, MenuButtonWebApp, WebAppInfo

from app.bot.handlers import admin, speaking, start
from app.bot.middlewares import DbSessionMiddleware
from app.core.config import Settings
from app.models import Teacher
from app.services import teachers

log = logging.getLogger(__name__)


def create_bot(token: str) -> Bot:
    return Bot(token, default=DefaultBotProperties(parse_mode=ParseMode.HTML))


def create_dispatcher() -> Dispatcher:
    dp = Dispatcher()
    dp.update.outer_middleware(DbSessionMiddleware())
    dp.include_routers(admin.router, start.router, speaking.router)
    return dp


async def configure_bot(bot: Bot, teacher: Teacher, settings: Settings) -> None:
    """Commands and the persistent "open app" menu button of one teacher's bot."""
    await bot.set_my_commands([BotCommand(command="start", description="Boshlash / Start")])
    admin_commands = [
        BotCommand(command="requests", description="Kutilayotgan so'rovlar"),
        BotCommand(command="remove", description="O'quvchi uchun ilovani yopish"),
        BotCommand(command="grant", description="Kursga kirish berish"),
        BotCommand(command="revoke", description="Kirishni yopish"),
        BotCommand(command="student", description="O'quvchi haqida"),
        BotCommand(command="courses", description="Kurslar"),
        BotCommand(command="stats", description="Statistika"),
        BotCommand(command="removevideo", description="Darsdan videoni olib tashlash"),
        BotCommand(command="help", description="Yordam: video qo'shish va buyruqlar"),
    ]
    for admin_id in teachers.admin_ids(teacher, settings):
        try:
            await bot.set_my_commands(admin_commands, scope=BotCommandScopeChat(chat_id=admin_id))
        except TelegramAPIError:  # the admin hasn't opened the bot yet
            log.warning("Could not set admin commands for %s", admin_id)
    url = teachers.webapp_url(teacher, settings)
    if url:
        await bot.set_chat_menu_button(
            menu_button=MenuButtonWebApp(text="Ustozpro", web_app=WebAppInfo(url=url))
        )

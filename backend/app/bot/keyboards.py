from aiogram.filters.callback_data import CallbackData
from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup, WebAppInfo

from app.bot.texts import t

REVIEW_DURATIONS = (30, 90, 180)


class ReviewCallback(CallbackData, prefix="review"):
    action: str  # "approve" | "reject"
    request_id: int
    days: int = 0  # 0 = unlimited


def open_app_keyboard(webapp_url: str, lang: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [InlineKeyboardButton(text=t("open_app", lang), web_app=WebAppInfo(url=webapp_url))]
        ]
    )


def review_keyboard(request_id: int) -> InlineKeyboardMarkup:
    approve = [
        InlineKeyboardButton(
            text=f"✅ {days} kun",
            callback_data=ReviewCallback(action="approve", request_id=request_id, days=days).pack(),
        )
        for days in REVIEW_DURATIONS
    ]
    return InlineKeyboardMarkup(
        inline_keyboard=[
            approve,
            [
                InlineKeyboardButton(
                    text="♾ Cheksiz",
                    callback_data=ReviewCallback(
                        action="approve", request_id=request_id, days=0
                    ).pack(),
                ),
                InlineKeyboardButton(
                    text="❌ Rad etish",
                    callback_data=ReviewCallback(action="reject", request_id=request_id).pack(),
                ),
            ],
        ]
    )

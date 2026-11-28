from sqlalchemy import JSON, Boolean, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


class Teacher(TimestampMixin, Base):
    """One teacher's "school" (the tenant): their own bot, students and content.

    The default teacher (Laylo) uses BOT_TOKEN and ADMIN_TELEGRAM_IDS from the
    environment; other teachers keep an encrypted token here.
    """

    __tablename__ = "teachers"

    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(128))
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    bot_token_enc: Mapped[str | None] = mapped_column(Text)  # Fernet-encrypted bot token
    bot_username: Mapped[str] = mapped_column(String(64), default="", server_default="")
    webhook_secret: Mapped[str] = mapped_column(String(64), default="", server_default="")
    # Telegram IDs of this school's admins (the teacher and any assistants).
    admin_ids: Mapped[list] = mapped_column(JSON, default=list)
    # Automatic messages from the bot.
    reminders_enabled: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    weekly_report: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    # Branding shown in the Mini App (empty = defaults).
    app_title: Mapped[str] = mapped_column(String(64), default="", server_default="")
    tagline: Mapped[str] = mapped_column(String(128), default="", server_default="")
    brand_color: Mapped[str] = mapped_column(String(16), default="violet", server_default="violet")
    # Word lists imported in the admin panel: the CSV loader leaves them alone.
    panel_decks: Mapped[list] = mapped_column(JSON, default=list, server_default="[]")
    logo_key: Mapped[str] = mapped_column(String(64), default="", server_default="")
    # Languages: what the school teaches, and the languages of the app's interface.
    target_language: Mapped[str] = mapped_column(String(8), default="en", server_default="en")
    ui_languages: Mapped[list] = mapped_column(JSON, default=lambda: ["uz", "en"])
    default_language: Mapped[str] = mapped_column(String(8), default="uz", server_default="uz")
    # Sections switched off by the teacher: {"marathons": false, ...} (missing = on).
    modules: Mapped[dict] = mapped_column(JSON, default=dict)
    leaderboard_period: Mapped[str] = mapped_column(
        String(8), default="week", server_default="week"
    )
    # A new school sees the setup wizard until the teacher finishes it.
    setup_done: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    # The platform's own school (Laylo) is never billed.
    billing_exempt: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")

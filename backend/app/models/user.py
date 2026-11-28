from datetime import datetime
from enum import StrEnum

from sqlalchemy import JSON, BigInteger, DateTime, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


class UserRole(StrEnum):
    STUDENT = "student"
    ADMIN = "admin"


class AccessStatus(StrEnum):
    """Whether a teacher has let this person into the app (admins always get in)."""

    NEW = "new"  # opened the bot, hasn't sent a request yet
    PENDING = "pending"  # waiting for Laylo or Nodir
    APPROVED = "approved"
    REJECTED = "rejected"


class UserStatus(StrEnum):
    ACTIVE = "active"
    BLOCKED = "blocked"


class User(TimestampMixin, Base):
    """Anyone who opened the bot or the Mini App. One Telegram account = one user."""

    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    telegram_id: Mapped[int] = mapped_column(BigInteger, unique=True, index=True)
    # The school (teacher) this person belongs to: one student, one teacher.
    teacher_id: Mapped[int | None] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), index=True
    )
    first_name: Mapped[str] = mapped_column(String(128), default="")
    last_name: Mapped[str | None] = mapped_column(String(128))
    username: Mapped[str | None] = mapped_column(String(64))
    phone: Mapped[str | None] = mapped_column(String(32))
    photo_url: Mapped[str | None] = mapped_column(String(512))
    language: Mapped[str] = mapped_column(String(2), default="uz")
    # CEFR level for the daily speaking task: A2, B1, B2 or C1.
    speaking_level: Mapped[str] = mapped_column(String(2), default="A2", server_default="A2")
    role: Mapped[UserRole] = mapped_column(String(16), default=UserRole.STUDENT)
    status: Mapped[UserStatus] = mapped_column(String(16), default=UserStatus.ACTIVE)
    # App access: every student is approved by a teacher before using the app.
    access: Mapped[AccessStatus] = mapped_column(
        String(16), default=AccessStatus.NEW, server_default=AccessStatus.NEW
    )
    real_name: Mapped[str] = mapped_column(String(128), default="", server_default="")
    group_name: Mapped[str] = mapped_column(String(32), default="", server_default="")
    onboarding_step: Mapped[str | None] = mapped_column(String(16))  # "name" | "group"
    access_requested_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    access_reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    access_reviewed_by: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL", use_alter=True)
    )
    # The request messages sent to admins: [[chat_id, message_id], …], edited when decided.
    access_messages: Mapped[list | None] = mapped_column(JSON)
    # When the person last used the app (updated at most every few minutes).
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    @property
    def full_name(self) -> str:
        return " ".join(part for part in (self.first_name, self.last_name) if part).strip()

    @property
    def display_name(self) -> str:
        """The name the student gave in the request, else their Telegram name."""
        return self.real_name or self.full_name or (f"@{self.username}" if self.username else "")

    @property
    def is_approved(self) -> bool:
        return self.role == UserRole.ADMIN or self.access == AccessStatus.APPROVED

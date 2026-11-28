"""Irregular verbs: each student's progress per verb, per day, and their badges."""

from datetime import date, datetime

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


class VerbProgress(TimestampMixin, Base):
    """Spaced repetition state of one verb for one student."""

    __tablename__ = "verb_progress"
    __table_args__ = (UniqueConstraint("user_id", "verb"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    verb: Mapped[str] = mapped_column(String(32))  # V1, the id in content/verbs/irregular.json
    correct: Mapped[int] = mapped_column(Integer, default=0)
    wrong: Mapped[int] = mapped_column(Integer, default=0)
    box: Mapped[int] = mapped_column(Integer, default=0)
    mastery: Mapped[int] = mapped_column(Integer, default=0)  # 0..100
    last_correct: Mapped[bool | None] = mapped_column(Boolean)
    last_reviewed: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    next_review: Mapped[date | None] = mapped_column(Date)
    mastered_at: Mapped[date | None] = mapped_column(Date)


class VerbDay(TimestampMixin, Base):
    __tablename__ = "verb_days"
    __table_args__ = (UniqueConstraint("user_id", "day"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    day: Mapped[date] = mapped_column(Date)
    xp: Mapped[int] = mapped_column(Integer, default=0)
    answers: Mapped[int] = mapped_column(Integer, default=0)
    correct: Mapped[int] = mapped_column(Integer, default=0)
    best_timed: Mapped[int] = mapped_column(Integer, default=0)


class VerbPrefs(TimestampMixin, Base):
    __tablename__ = "verb_prefs"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), unique=True, index=True
    )
    goal_xp: Mapped[int] = mapped_column(Integer, default=50)


class VerbBadge(Base):
    __tablename__ = "verb_badges"
    __table_args__ = (UniqueConstraint("user_id", "code"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    code: Mapped[str] = mapped_column(String(32))
    earned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    seen: Mapped[bool] = mapped_column(Boolean, default=False)

from datetime import date, datetime

from sqlalchemy import Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


class VocabWord(TimestampMixin, Base):
    """One row of a vocabulary list (e.g. content/vocab/enterprise3.csv)."""

    __tablename__ = "vocab_words"
    __table_args__ = (UniqueConstraint("teacher_id", "deck", "unit", "english", "pos"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    teacher_id: Mapped[int | None] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), index=True
    )
    deck: Mapped[str] = mapped_column(String(32), index=True)
    unit: Mapped[int] = mapped_column(Integer)
    english: Mapped[str] = mapped_column(String(128))
    uzbek: Mapped[str] = mapped_column(String(256))
    pos: Mapped[str] = mapped_column(String(16))
    definition: Mapped[str] = mapped_column(Text, default="")
    example: Mapped[str] = mapped_column(Text, default="")
    position: Mapped[int] = mapped_column(Integer, default=0)
    # Optional columns used by the Beginner 1000 word path.
    topic: Mapped[str] = mapped_column(String(64), default="", server_default="")
    gap: Mapped[str] = mapped_column(Text, default="", server_default="")  # sentence with ___
    gap_wrong: Mapped[str] = mapped_column(Text, default="", server_default="")  # "a|b|c"


class VocabProgress(TimestampMixin, Base):
    """A student's record for one word, updated by every game."""

    __tablename__ = "vocab_progress"
    __table_args__ = (UniqueConstraint("user_id", "word_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    word_id: Mapped[int] = mapped_column(ForeignKey("vocab_words.id", ondelete="CASCADE"))
    seen: Mapped[int] = mapped_column(Integer, default=0)
    correct: Mapped[int] = mapped_column(Integer, default=0)
    wrong: Mapped[int] = mapped_column(Integer, default=0)
    streak: Mapped[int] = mapped_column(Integer, default=0)  # correct answers in a row
    last_seen: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class WordPathDay(TimestampMixin, Base):
    """One finished day of the Beginner 1000 path (10 new words + review)."""

    __tablename__ = "word_path_days"
    __table_args__ = (UniqueConstraint("user_id", "deck", "day"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    deck: Mapped[str] = mapped_column(String(32))
    day: Mapped[int] = mapped_column(Integer)
    correct: Mapped[int] = mapped_column(Integer, default=0)
    total: Mapped[int] = mapped_column(Integer, default=0)
    # Local (Asia/Tashkent) date when the day was first finished; drives streaks and the
    # "one new day per date" rule of the free version.
    local_date: Mapped[date] = mapped_column(Date)

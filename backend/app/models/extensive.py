"""Extensive reading: daily activity, goals, badges, notes, journal, word bank, quizzes."""

from datetime import date, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


class ReadingDay(TimestampMixin, Base):
    """Reading done on one local day (filled from the reader's server-checked heartbeats)."""

    __tablename__ = "reading_days"
    __table_args__ = (UniqueConstraint("user_id", "day"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    day: Mapped[date] = mapped_column(Date)
    seconds: Mapped[int] = mapped_column(Integer, default=0)
    pages: Mapped[int] = mapped_column(Integer, default=0)  # pages newly viewed that day
    sessions: Mapped[int] = mapped_column(Integer, default=0)


class ReadingPrefs(TimestampMixin, Base):
    """A student's daily reading goal."""

    __tablename__ = "reading_prefs"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), unique=True, index=True
    )
    goal_minutes: Mapped[int] = mapped_column(Integer, default=15)
    goal_pages: Mapped[int | None] = mapped_column(Integer)


class ReadingBadge(Base):
    __tablename__ = "reading_badges"
    __table_args__ = (UniqueConstraint("user_id", "code"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    code: Mapped[str] = mapped_column(String(32))
    earned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    seen: Mapped[bool] = mapped_column(Boolean, default=False)  # the student was told


class ReadingNote(TimestampMixin, Base):
    """A bookmark, a highlight or a note on a page of a book."""

    __tablename__ = "reading_notes"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    material_id: Mapped[int] = mapped_column(
        ForeignKey("reading_materials.id", ondelete="CASCADE"), index=True
    )
    page: Mapped[int] = mapped_column(Integer)
    kind: Mapped[str] = mapped_column(String(16))  # bookmark | highlight
    quote: Mapped[str] = mapped_column(Text, default="")
    note: Mapped[str] = mapped_column(Text, default="")
    # Text-layer items the highlight covers on that page: [first, last].
    span: Mapped[list | None] = mapped_column(JSON)


class WordLookup(TimestampMixin, Base):
    """A looked-up word (from the word lists or written by the AI), shared by everyone."""

    __tablename__ = "word_lookups"

    id: Mapped[int] = mapped_column(primary_key=True)
    word: Mapped[str] = mapped_column(String(64), unique=True, index=True)  # lower case
    lemma: Mapped[str] = mapped_column(String(64), default="")
    pos: Mapped[str] = mapped_column(String(24), default="")
    phonetic: Mapped[str] = mapped_column(String(64), default="")
    definition: Mapped[str] = mapped_column(Text, default="")
    uzbek: Mapped[str] = mapped_column(Text, default="")
    example: Mapped[str] = mapped_column(Text, default="")
    source: Mapped[str] = mapped_column(String(16), default="ai")  # ai | list


class BankWord(TimestampMixin, Base):
    """A word in a student's own vocabulary bank (Leitner boxes for review)."""

    __tablename__ = "bank_words"
    __table_args__ = (UniqueConstraint("user_id", "word"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    word: Mapped[str] = mapped_column(String(64))
    pos: Mapped[str] = mapped_column(String(24), default="")
    phonetic: Mapped[str] = mapped_column(String(64), default="")
    definition: Mapped[str] = mapped_column(Text, default="")
    uzbek: Mapped[str] = mapped_column(Text, default="")
    example: Mapped[str] = mapped_column(Text, default="")
    list_name: Mapped[str] = mapped_column(String(48), default="")
    lookup_id: Mapped[int | None] = mapped_column(Integer)
    material_id: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(16), default="new")  # new|learning|familiar|mastered
    box: Mapped[int] = mapped_column(Integer, default=0)
    due: Mapped[date | None] = mapped_column(Date)
    reviews: Mapped[int] = mapped_column(Integer, default=0)
    correct: Mapped[int] = mapped_column(Integer, default=0)


class ReadingJournal(TimestampMixin, Base):
    """A student's reflection after finishing a book."""

    __tablename__ = "reading_journals"
    __table_args__ = (UniqueConstraint("user_id", "material_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    material_id: Mapped[int] = mapped_column(
        ForeignKey("reading_materials.id", ondelete="CASCADE"), index=True
    )
    answers: Mapped[dict] = mapped_column(JSON, default=dict)  # question -> answer
    feedback: Mapped[dict | None] = mapped_column(JSON)


class ReadingQuizResult(TimestampMixin, Base):
    """The best result of a book's optional quiz."""

    __tablename__ = "reading_quiz_results"
    __table_args__ = (UniqueConstraint("user_id", "material_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    material_id: Mapped[int] = mapped_column(
        ForeignKey("reading_materials.id", ondelete="CASCADE"), index=True
    )
    best: Mapped[int] = mapped_column(Integer, default=0)
    last: Mapped[int] = mapped_column(Integer, default=0)
    attempts: Mapped[int] = mapped_column(Integer, default=0)

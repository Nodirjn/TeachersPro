"""Multi-school SaaS: billing, and the sections every teacher builds in the admin panel.

Billing: each school has a subscription row per product (`platform`, `ai`) holding
`paid_until`; invoices record every charge (setup fee, months of platform or AI).
Access is never stored as a flag that can drift: it is computed from `paid_until`
and the clock (see `services/billing.py`).

Teacher-built sections: Resources, Marathons, Extra Practice sets and the points
that feed the school leaderboard. Every row carries `teacher_id` (the tenant key).
"""

from datetime import date, datetime

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin

# --- billing ---------------------------------------------------------------------------------


class Subscription(TimestampMixin, Base):
    """One billable product of one school. `paid_until` is the only source of truth."""

    __tablename__ = "subscriptions"
    __table_args__ = (UniqueConstraint("teacher_id", "product"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    teacher_id: Mapped[int] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), index=True
    )
    product: Mapped[str] = mapped_column(String(16))  # platform | ai
    # The school wants this product (AI is an add-on the teacher switches on).
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    paid_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Invoice(TimestampMixin, Base):
    """A charge: the one-time setup fee or N months of a product."""

    __tablename__ = "invoices"

    id: Mapped[int] = mapped_column(primary_key=True)
    number: Mapped[str] = mapped_column(String(24), unique=True, index=True)
    teacher_id: Mapped[int] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), index=True
    )
    product: Mapped[str] = mapped_column(String(16))  # setup | platform | ai
    months: Mapped[int] = mapped_column(Integer, default=0)
    amount_cents: Mapped[int] = mapped_column(Integer)
    currency: Mapped[str] = mapped_column(String(3), default="USD")
    # open → paid (card) | open → pending_review → paid / rejected (bank transfer) | void
    status: Mapped[str] = mapped_column(String(16), default="open", index=True)
    method: Mapped[str] = mapped_column(String(16), default="")  # mock_card | transfer | manual
    receipt_note: Mapped[str] = mapped_column(Text, default="")
    provider_ref: Mapped[str] = mapped_column(String(64), default="")
    failure: Mapped[str] = mapped_column(String(128), default="")
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    decided_by: Mapped[int | None] = mapped_column(Integer)  # owner's Telegram ID


class PlatformSetting(Base):
    """Platform-wide values the owner changes in the panel (e.g. the test clock)."""

    __tablename__ = "platform_settings"

    key: Mapped[str] = mapped_column(String(48), primary_key=True)
    value: Mapped[dict] = mapped_column(JSON, default=dict)


# --- teacher-built sections ------------------------------------------------------------------


class Resource(TimestampMixin, Base):
    """A file link, website or note in the school's Resources library."""

    __tablename__ = "resources"

    id: Mapped[int] = mapped_column(primary_key=True)
    teacher_id: Mapped[int] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(160))
    description: Mapped[str] = mapped_column(Text, default="")
    kind: Mapped[str] = mapped_column(
        String(16), default="link"
    )  # link | video | audio | pdf | note
    url: Mapped[str] = mapped_column(String(1024), default="")
    body: Mapped[str] = mapped_column(Text, default="")
    tag: Mapped[str] = mapped_column(String(48), default="")
    published: Mapped[bool] = mapped_column(Boolean, default=True)
    position: Mapped[int] = mapped_column(Integer, default=0)


class PracticeSet(TimestampMixin, Base):
    """An Extra Practice question set. Questions use the grammar JSON format."""

    __tablename__ = "practice_sets"

    id: Mapped[int] = mapped_column(primary_key=True)
    teacher_id: Mapped[int] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(160))
    description: Mapped[str] = mapped_column(Text, default="")
    skill: Mapped[str] = mapped_column(String(16), default="grammar")
    level: Mapped[str] = mapped_column(String(8), default="")
    group: Mapped[str] = mapped_column(String(80), default="")  # e.g. "Unit 3"
    questions: Mapped[list] = mapped_column(JSON, default=list)
    published: Mapped[bool] = mapped_column(Boolean, default=True)
    position: Mapped[int] = mapped_column(Integer, default=0)


class PracticeResult(TimestampMixin, Base):
    __tablename__ = "practice_results"
    __table_args__ = (UniqueConstraint("user_id", "set_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    set_id: Mapped[int] = mapped_column(
        ForeignKey("practice_sets.id", ondelete="CASCADE"), index=True
    )
    best_score: Mapped[float] = mapped_column(Float, default=0)
    last_score: Mapped[float] = mapped_column(Float, default=0)
    attempts: Mapped[int] = mapped_column(Integer, default=0)


class Marathon(TimestampMixin, Base):
    """A N-day challenge: one day unlocks per calendar day after the student joins."""

    __tablename__ = "marathons"

    id: Mapped[int] = mapped_column(primary_key=True)
    teacher_id: Mapped[int] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(160))
    description: Mapped[str] = mapped_column(Text, default="")
    prize: Mapped[str] = mapped_column(String(160), default="")
    day_points: Mapped[int] = mapped_column(Integer, default=10)
    # tasks (daily tasks) | streak (practise N days) | points (most points wins)
    # | collection (finish a collection's days)
    kind: Mapped[str] = mapped_column(String(16), default="tasks", server_default="tasks")
    # streak: {"days": 21}; points: {"days": 14}; collection: {"collection_id": 3, "days": 30}
    rules: Mapped[dict] = mapped_column(JSON, default=dict)
    published: Mapped[bool] = mapped_column(Boolean, default=True)
    position: Mapped[int] = mapped_column(Integer, default=0)


class MarathonDay(Base):
    __tablename__ = "marathon_days"
    __table_args__ = (UniqueConstraint("marathon_id", "day"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    marathon_id: Mapped[int] = mapped_column(
        ForeignKey("marathons.id", ondelete="CASCADE"), index=True
    )
    day: Mapped[int] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(String(160), default="")
    # [{"kind": "text"|"link"|"practice", "label": str, "url"?: str, "set_id"?: int}]
    tasks: Mapped[list] = mapped_column(JSON, default=list)


class MarathonEntry(Base):
    __tablename__ = "marathon_entries"
    __table_args__ = (UniqueConstraint("user_id", "marathon_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    marathon_id: Mapped[int] = mapped_column(
        ForeignKey("marathons.id", ondelete="CASCADE"), index=True
    )
    joined_on: Mapped[date] = mapped_column(Date)
    # Days completed: {"1": "2026-11-20", ...}
    done: Mapped[dict] = mapped_column(JSON, default=dict)


class PointsEvent(Base):
    """Leaderboard points. (user, source, ref) is unique, so awarding is idempotent."""

    __tablename__ = "points_events"
    __table_args__ = (UniqueConstraint("user_id", "source", "ref"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    teacher_id: Mapped[int] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    source: Mapped[str] = mapped_column(String(16))  # practice | marathon
    ref: Mapped[str] = mapped_column(String(48))
    points: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


# --- Collections: teacher-built sections on top of the platform's engines --------------------


class Collection(TimestampMixin, Base):
    """A section the teacher builds: an engine (how it plays) + the teacher's content.

    kind: word_path (days) | word_units (units + games) | forms (a forms table such as
    irregular verbs) | embed (an outside activity: H5P, Wordwall, Quizlet, YouTube…).
    """

    __tablename__ = "collections"

    id: Mapped[int] = mapped_column(primary_key=True)
    teacher_id: Mapped[int] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), index=True
    )
    kind: Mapped[str] = mapped_column(String(16))
    title: Mapped[str] = mapped_column(String(160))
    subtitle: Mapped[str] = mapped_column(String(200), default="")
    description: Mapped[str] = mapped_column(Text, default="")
    icon: Mapped[str] = mapped_column(String(16), default="📘")
    color: Mapped[str] = mapped_column(String(16), default="violet")
    skill: Mapped[str] = mapped_column(String(16), default="vocabulary")
    # Where students find it: practice (Extra Practice) | games | both
    placement: Mapped[str] = mapped_column(String(16), default="practice")
    # Optional: shown on this course's page as course material.
    course_id: Mapped[int | None] = mapped_column(
        ForeignKey("courses.id", ondelete="SET NULL"), index=True
    )
    # Engine settings: per_day, form_names, games (enabled), embed url, battle on/off …
    config: Mapped[dict] = mapped_column(JSON, default=dict)
    published: Mapped[bool] = mapped_column(Boolean, default=True)
    position: Mapped[int] = mapped_column(Integer, default=0)


class CollectionItem(Base):
    """One word / one row of a forms table. `group` is the unit or day number."""

    __tablename__ = "collection_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    collection_id: Mapped[int] = mapped_column(
        ForeignKey("collections.id", ondelete="CASCADE"), index=True
    )
    group: Mapped[int] = mapped_column(Integer, default=1)
    position: Mapped[int] = mapped_column(Integer, default=0)
    # term, translation, transcription, example, example_translation, note, forms[]
    data: Mapped[dict] = mapped_column(JSON, default=dict)


class ItemProgress(Base):
    """A student's memory of one item (Leitner box: wrong answers come back sooner)."""

    __tablename__ = "item_progress"
    __table_args__ = (UniqueConstraint("user_id", "item_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    item_id: Mapped[int] = mapped_column(
        ForeignKey("collection_items.id", ondelete="CASCADE"), index=True
    )
    collection_id: Mapped[int] = mapped_column(Integer, index=True)
    correct: Mapped[int] = mapped_column(Integer, default=0)
    wrong: Mapped[int] = mapped_column(Integer, default=0)
    box: Mapped[int] = mapped_column(Integer, default=0)  # 0..5
    last_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Lead(TimestampMixin, Base):
    """Someone who signed up (or asked) on the public /start page."""

    __tablename__ = "leads"

    id: Mapped[int] = mapped_column(primary_key=True)
    audience: Mapped[str] = mapped_column(String(16))  # tutor | center | university
    name: Mapped[str] = mapped_column(String(160))
    organisation: Mapped[str] = mapped_column(String(160), default="")
    contact: Mapped[str] = mapped_column(String(160), default="")
    telegram_id: Mapped[int | None] = mapped_column(BigInteger)
    language: Mapped[str] = mapped_column(String(8), default="en")
    students: Mapped[str] = mapped_column(String(16), default="")
    note: Mapped[str] = mapped_column(Text, default="")
    teacher_id: Mapped[int | None] = mapped_column(
        ForeignKey("teachers.id", ondelete="SET NULL"), index=True
    )  # the school created for them (self-serve)

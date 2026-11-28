"""Extensive reading: PDFs that teachers assign and students read inside the Mini App.

What is recorded is verified page visibility and active reading time. These are
indicators of reading activity; they do not prove that a text was understood.
"""

from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin


class ReadingMaterial(TimestampMixin, Base):
    __tablename__ = "reading_materials"

    id: Mapped[int] = mapped_column(primary_key=True)
    teacher_id: Mapped[int] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(200))
    author: Mapped[str] = mapped_column(String(200), default="", server_default="")
    level: Mapped[str] = mapped_column(String(2))  # A1..C1
    file_key: Mapped[str] = mapped_column(String(64), unique=True)  # name on the server disk
    file_size: Mapped[int] = mapped_column(Integer, default=0)
    total_pages: Mapped[int] = mapped_column(Integer)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_by: Mapped[int | None] = mapped_column(Integer)  # Telegram ID of the uploader
    # Optional comprehension questions the teacher wrote (see services/extensive.py).
    quiz: Mapped[list] = mapped_column(JSON, default=list, server_default="[]")


class ReadingAssignment(TimestampMixin, Base):
    """Pages of a material for one class (group) or one student."""

    __tablename__ = "reading_assignments"

    id: Mapped[int] = mapped_column(primary_key=True)
    teacher_id: Mapped[int] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), index=True
    )
    material_id: Mapped[int] = mapped_column(
        ForeignKey("reading_materials.id", ondelete="CASCADE"), index=True
    )
    group_name: Mapped[str | None] = mapped_column(String(32))
    student_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    start_page: Mapped[int] = mapped_column(Integer)
    end_page: Mapped[int] = mapped_column(Integer)
    min_seconds: Mapped[int] = mapped_column(Integer)
    deadline: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    note: Mapped[str] = mapped_column(Text, default="", server_default="")
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    assigned_by: Mapped[int | None] = mapped_column(Integer)  # Telegram ID
    # A book the student chose in the Library (not given by the teacher).
    self_chosen: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")

    material: Mapped[ReadingMaterial] = relationship(lazy="joined")


class ReadingProgress(TimestampMixin, Base):
    """One student's progress on one assignment. Written only by the server."""

    __tablename__ = "reading_progress"
    __table_args__ = (UniqueConstraint("assignment_id", "user_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    assignment_id: Mapped[int] = mapped_column(
        ForeignKey("reading_assignments.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    # Validated seconds each page was visible, {"3": 7, …}; viewed = at least 5 seconds.
    page_seconds: Mapped[dict] = mapped_column(JSON, default=dict)
    viewed_pages: Mapped[list] = mapped_column(JSON, default=list)
    active_seconds: Mapped[int] = mapped_column(Integer, default=0)
    current_page: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(16), default="assigned")  # in_progress, completed
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_activity_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ReadingSession(TimestampMixin, Base):
    """One sitting with the reader. Time is credited from the server's clock."""

    __tablename__ = "reading_sessions"

    id: Mapped[int] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String(48), unique=True, index=True)
    progress_id: Mapped[int] = mapped_column(
        ForeignKey("reading_progress.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    last_beat_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    last_seq: Mapped[int] = mapped_column(Integer, default=0)
    beats: Mapped[int] = mapped_column(Integer, default=0)
    active_seconds: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(16), default="active")  # active | closed

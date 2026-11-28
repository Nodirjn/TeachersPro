"""Classes (groups) of a school and the teacher's announcements."""

from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


class SchoolClass(TimestampMixin, Base):
    """A class of one school. Students' `group_name` holds the class name."""

    __tablename__ = "school_classes"
    __table_args__ = (UniqueConstraint("teacher_id", "name"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    teacher_id: Mapped[int] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(32))
    invite_code: Mapped[str] = mapped_column(String(16), unique=True, index=True)
    # Students who join through the class link are approved at once.
    auto_approve: Mapped[bool] = mapped_column(Boolean, default=False)


class Announcement(TimestampMixin, Base):
    """A message the teacher sent to students through the school's bot."""

    __tablename__ = "announcements"

    id: Mapped[int] = mapped_column(primary_key=True)
    teacher_id: Mapped[int] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), index=True
    )
    text: Mapped[str] = mapped_column(Text)
    target: Mapped[str] = mapped_column(String(16))  # all | class | students
    group_name: Mapped[str | None] = mapped_column(String(32))
    student_ids: Mapped[list] = mapped_column(JSON, default=list)
    recipients: Mapped[int] = mapped_column(Integer, default=0)
    delivered: Mapped[int] = mapped_column(Integer, default=0)
    failed: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(16), default="sending")  # sending | done
    sent_by: Mapped[int | None] = mapped_column(Integer)  # Telegram ID
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class SentReminder(Base):
    """An automatic message that was sent once (its key stops it being sent again)."""

    __tablename__ = "sent_reminders"

    id: Mapped[int] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String(96), unique=True, index=True)
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Certificate(TimestampMixin, Base):
    """A course certificate: issued once per student and course, checkable by its code."""

    __tablename__ = "certificates"
    __table_args__ = (UniqueConstraint("user_id", "course_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"))
    code: Mapped[str] = mapped_column(String(16), unique=True, index=True)
    student_name: Mapped[str] = mapped_column(String(128))
    course_title: Mapped[str] = mapped_column(String(128))
    school_name: Mapped[str] = mapped_column(String(128))


class AuditLog(Base):
    """Who did what in the admin panel."""

    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(primary_key=True)
    teacher_id: Mapped[int | None] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), index=True
    )
    actor_id: Mapped[int] = mapped_column(Integer)  # Telegram ID
    action: Mapped[str] = mapped_column(String(48))
    summary: Mapped[str] = mapped_column(Text, default="")
    details: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)

from enum import StrEnum
from typing import Any

from sqlalchemy import JSON, Boolean, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin


class CourseAccess(StrEnum):
    PUBLIC = "public"  # open to everyone who opens the Mini App
    PRIVATE = "private"  # admin-approved enrollment required


class VideoProvider(StrEnum):
    NONE = "none"
    YOUTUBE = "youtube"  # public videos only: an unlisted link is NOT protection
    MUX = "mux"  # private videos with signed playback
    TELEGRAM = "telegram"  # file stored by Telegram, sent by the bot with forwarding disabled


class ActivityKind(StrEnum):
    VOCABULARY = "vocabulary"
    GRAMMAR = "grammar"
    READING = "reading"
    LISTENING = "listening"
    SPEAKING = "speaking"
    WRITING = "writing"
    QUIZ = "quiz"
    WORKSHEET = "worksheet"


# Activities with auto-graded multiple-choice questions.
GRADED_KINDS = {
    ActivityKind.VOCABULARY,
    ActivityKind.GRAMMAR,
    ActivityKind.READING,
    ActivityKind.LISTENING,
    ActivityKind.QUIZ,
}


class Course(TimestampMixin, Base):
    __tablename__ = "courses"
    __table_args__ = (UniqueConstraint("teacher_id", "slug"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(64), index=True)
    teacher_id: Mapped[int | None] = mapped_column(
        ForeignKey("teachers.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(128))
    subtitle: Mapped[str | None] = mapped_column(String(256))
    description: Mapped[str | None] = mapped_column(Text)
    level: Mapped[str | None] = mapped_column(String(16))
    cover_url: Mapped[str | None] = mapped_column(String(512))
    access: Mapped[CourseAccess] = mapped_column(String(16), default=CourseAccess.PRIVATE)
    duration_days: Mapped[int | None] = mapped_column(Integer)
    sequential: Mapped[bool] = mapped_column(Boolean, default=True)
    is_published: Mapped[bool] = mapped_column(Boolean, default=False)
    position: Mapped[int] = mapped_column(Integer, default=0)
    # Changed in the admin panel: the YAML loader leaves it alone from then on.
    edited_in_panel: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")

    units: Mapped[list["Unit"]] = relationship(
        back_populates="course", order_by="Unit.position", cascade="all, delete-orphan"
    )


class Unit(TimestampMixin, Base):
    __tablename__ = "units"
    __table_args__ = (UniqueConstraint("course_id", "number"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    number: Mapped[int] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(String(128))
    position: Mapped[int] = mapped_column(Integer, default=0)

    course: Mapped[Course] = relationship(back_populates="units")
    lessons: Mapped[list["Lesson"]] = relationship(
        back_populates="unit", order_by="Lesson.position", cascade="all, delete-orphan"
    )


class Lesson(TimestampMixin, Base):
    __tablename__ = "lessons"
    __table_args__ = (UniqueConstraint("unit_id", "number"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    unit_id: Mapped[int] = mapped_column(ForeignKey("units.id", ondelete="CASCADE"), index=True)
    number: Mapped[int] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(String(128))
    description: Mapped[str | None] = mapped_column(Text)
    video_provider: Mapped[VideoProvider] = mapped_column(String(16), default=VideoProvider.NONE)
    # Mux playback ID, YouTube video ID or Telegram file_id.
    # Never a permanent public URL for private videos.
    video_id: Mapped[str | None] = mapped_column(String(256))
    duration_seconds: Mapped[int] = mapped_column(Integer, default=0)
    is_published: Mapped[bool] = mapped_column(Boolean, default=True)
    is_free_preview: Mapped[bool] = mapped_column(Boolean, default=False)
    position: Mapped[int] = mapped_column(Integer, default=0)

    unit: Mapped[Unit] = relationship(back_populates="lessons")
    activities: Mapped[list["Activity"]] = relationship(
        back_populates="lesson", order_by="Activity.position", cascade="all, delete-orphan"
    )


class Activity(TimestampMixin, Base):
    """A task shown after a lesson video: quiz, worksheet, speaking prompt, etc.

    `payload` shape depends on `kind`; see docs/content-format.md.
    """

    __tablename__ = "activities"
    __table_args__ = (UniqueConstraint("lesson_id", "key"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    lesson_id: Mapped[int] = mapped_column(ForeignKey("lessons.id", ondelete="CASCADE"), index=True)
    key: Mapped[str] = mapped_column(String(64))  # stable identifier inside a lesson
    kind: Mapped[ActivityKind] = mapped_column(String(16))
    title: Mapped[str] = mapped_column(String(128))
    payload: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    position: Mapped[int] = mapped_column(Integer, default=0)

    lesson: Mapped[Lesson] = relationship(back_populates="activities")

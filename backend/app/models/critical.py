from sqlalchemy import ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


class CriticalResult(TimestampMixin, Base):
    """A student's best run of one Critical Thinking level."""

    __tablename__ = "critical_results"
    __table_args__ = (UniqueConstraint("user_id", "mode", "game"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    # "detective" (content/critical/games.yaml) or "debate" (content/critical/debates.yaml)
    mode: Mapped[str] = mapped_column(String(16), default="detective", server_default="detective")
    game: Mapped[int] = mapped_column(Integer)
    best_score: Mapped[int] = mapped_column(Integer, default=0)
    best_correct: Mapped[int] = mapped_column(Integer, default=0)
    stars: Mapped[int] = mapped_column(Integer, default=0)
    attempts: Mapped[int] = mapped_column(Integer, default=0)

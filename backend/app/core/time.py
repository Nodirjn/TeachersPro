from datetime import UTC, datetime


def utcnow() -> datetime:
    return datetime.now(UTC)


def as_utc(value: datetime) -> datetime:
    """Normalise datetimes read back from drivers that drop tzinfo (e.g. SQLite in tests)."""
    return value if value.tzinfo else value.replace(tzinfo=UTC)

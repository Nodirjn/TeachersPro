import os

os.environ.update(
    ENVIRONMENT="test",
    BOT_MODE="disabled",
    BOT_TOKEN="123456:TEST-TOKEN",
    DEV_AUTH_ENABLED="true",
    ADMIN_TELEGRAM_IDS="999,998",
    OWNER_TELEGRAM_IDS="999",
    JWT_SECRET="test-secret-that-is-at-least-32-bytes-long",
    DATABASE_URL="sqlite+aiosqlite:///:memory:",
    # Never call real AI services from tests, even if a local .env has keys.
    GEMINI_API_KEY="",
    GROQ_API_KEY="",
)

from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.bot.registry import registry
from app.core.config import get_settings
from app.db.base import Base
from app.db.session import get_session
from app.main import create_app
from app.services.content import read_course_file, upsert_course

CONTENT_DIR = Path(__file__).resolve().parents[2] / "content" / "courses"


@pytest.fixture
async def session_factory() -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as session:
        for file in sorted(CONTENT_DIR.glob("*.yaml")):
            await upsert_course(session, read_course_file(file))
    yield factory
    await engine.dispose()


@pytest.fixture
async def session(session_factory) -> AsyncIterator[AsyncSession]:
    async with session_factory() as session:
        yield session


@pytest.fixture
async def client(session_factory) -> AsyncIterator[AsyncClient]:
    get_settings.cache_clear()
    app = create_app(get_settings())

    async def override_session() -> AsyncIterator[AsyncSession]:
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_session] = override_session
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c
    registry.clear()


def use_bot(bot: object, teacher_id: int = 1, secret: str = "") -> None:
    """Make `bot` the running bot of a school (the default one is id 1)."""
    registry.add(teacher_id, bot, default=teacher_id == 1, secret=secret)  # type: ignore[arg-type]


async def login(client: AsyncClient, telegram_id: int = 1001, name: str = "Aziza") -> AsyncClient:
    response = await client.post(
        "/api/v1/auth/dev", json={"telegram_id": telegram_id, "first_name": name}
    )
    assert response.status_code == 200, response.text
    client.headers["Authorization"] = f"Bearer {response.json()['access_token']}"
    return client

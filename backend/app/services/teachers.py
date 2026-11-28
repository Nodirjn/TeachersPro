"""Teachers ("schools"): each English teacher has their own bot, students and content.

The default teacher (Laylo) keeps using BOT_TOKEN and ADMIN_TELEGRAM_IDS from the
environment, so the existing app works exactly as before. Other teachers store an
encrypted bot token in the database.
"""

from __future__ import annotations

import base64
import hashlib
import re
import secrets

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.models import Teacher, User, UserRole

DEFAULT_SLUG = "laylo"
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$")


class TeacherError(ValueError):
    pass


class WrongTeacher(Exception):
    """The person already studies with another teacher (one student, one teacher)."""


# --- bot token encryption -------------------------------------------------------------


def _fernet(settings: Settings | None = None) -> Fernet:
    settings = settings or get_settings()
    secret = settings.token_encryption_key or settings.jwt_secret
    key = base64.urlsafe_b64encode(hashlib.sha256(f"teacher-token:{secret}".encode()).digest())
    return Fernet(key)


def encrypt_token(token: str) -> str:
    return _fernet().encrypt(token.encode()).decode()


def decrypt_token(value: str) -> str:
    try:
        return _fernet().decrypt(value.encode()).decode()
    except InvalidToken as exc:
        raise TeacherError("bot token can't be decrypted (was the key changed?)") from exc


def bot_token(teacher: Teacher, settings: Settings | None = None) -> str:
    settings = settings or get_settings()
    if teacher.bot_token_enc:
        return decrypt_token(teacher.bot_token_enc)
    return settings.bot_token if teacher.is_default else ""


def webhook_secret(teacher: Teacher, settings: Settings | None = None) -> str:
    settings = settings or get_settings()
    return teacher.webhook_secret or settings.webhook_secret


def admin_ids(teacher: Teacher | None, settings: Settings | None = None) -> list[int]:
    """Telegram IDs that run this school (the teacher and assistants)."""
    settings = settings or get_settings()
    ids = list(teacher.admin_ids or []) if teacher else []
    if teacher is None or teacher.is_default:
        ids = [*settings.admin_telegram_ids, *ids]
    return list(dict.fromkeys(ids))


def is_teacher_admin(user: User, teacher: Teacher | None) -> bool:
    return user.telegram_id in admin_ids(teacher)


def webapp_url(teacher: Teacher, settings: Settings | None = None) -> str:
    """The Mini App link for this school; the default one keeps the plain URL."""
    settings = settings or get_settings()
    url = settings.webapp_url
    if not url:
        return url
    # A new address after every deploy, so Telegram can't open an old saved copy.
    params = [] if teacher.is_default else [f"t={teacher.slug}"]
    if settings.app_release:
        params.append(f"v={settings.app_release}")
    if not params:
        return url
    return f"{url}{'&' if '?' in url else '?'}{'&'.join(params)}"


# --- lookups --------------------------------------------------------------------------


async def get_default(session: AsyncSession) -> Teacher:
    teacher = await session.scalar(select(Teacher).where(Teacher.is_default.is_(True)))
    if teacher is None:  # fresh database (tests): create the default school
        teacher = Teacher(
            slug=DEFAULT_SLUG, name="Laylo", is_default=True, active=True, billing_exempt=True
        )
        teacher.admin_ids = []
        session.add(teacher)
        try:
            await session.commit()
        except IntegrityError:  # created at the same moment by another request
            await session.rollback()
            return await session.scalar(select(Teacher).where(Teacher.is_default.is_(True)))  # type: ignore[return-value]
        await session.refresh(teacher)
    return teacher


async def get_by_slug(session: AsyncSession, slug: str | None) -> Teacher | None:
    if not slug:
        return await get_default(session)
    return await session.scalar(
        select(Teacher).where(Teacher.slug == slug.strip().lower(), Teacher.active.is_(True))
    )


async def teacher_of(session: AsyncSession, user: User) -> Teacher:
    if user.teacher_id is not None:
        teacher = await session.get(Teacher, user.teacher_id)
        if teacher is not None:
            return teacher
    return await get_default(session)


async def teacher_id_of(session: AsyncSession, user: User) -> int:
    return user.teacher_id if user.teacher_id is not None else (await get_default(session)).id


async def active_teachers(session: AsyncSession) -> list[Teacher]:
    return list(
        await session.scalars(select(Teacher).where(Teacher.active.is_(True)).order_by(Teacher.id))
    )


async def create_teacher(
    session: AsyncSession,
    slug: str,
    name: str,
    token: str,
    admins: list[int],
    bot_username: str = "",
) -> Teacher:
    slug = slug.strip().lower()
    if not SLUG_RE.match(slug):
        raise TeacherError("slug: 3-32 lowercase letters, digits or '-'")
    if await session.scalar(select(Teacher).where(Teacher.slug == slug)):
        raise TeacherError(f"slug '{slug}' is taken")
    if not re.match(r"^\d+:[\w-]{30,}$", token.strip()):
        raise TeacherError("this doesn't look like a BotFather token")
    if not admins:
        raise TeacherError("at least one admin Telegram ID is needed")
    teacher = Teacher(
        slug=slug,
        name=name.strip() or slug,
        is_default=False,
        active=True,
        bot_token_enc=encrypt_token(token.strip()),
        bot_username=bot_username,
        webhook_secret=secrets.token_urlsafe(32),
        setup_done=False,  # the teacher sees the setup wizard on first sign-in
    )
    teacher.admin_ids = list(dict.fromkeys(admins))
    session.add(teacher)
    await session.commit()
    await session.refresh(teacher)
    from app.services import billing

    await billing.start_trial(session, teacher, get_settings())
    await session.refresh(teacher)
    return teacher


async def create_demo_teacher(
    session: AsyncSession, slug: str, name: str, admins: list[int]
) -> Teacher:
    """A school without a Telegram bot, for trying the platform locally (never in production)."""
    slug = slug.strip().lower()
    if get_settings().is_production:
        raise TeacherError("demo schools are not available in production")
    if not SLUG_RE.match(slug):
        raise TeacherError("slug: 3-32 lowercase letters, digits or '-'")
    if await session.scalar(select(Teacher).where(Teacher.slug == slug)):
        raise TeacherError(f"slug '{slug}' is taken")
    if not admins:
        raise TeacherError("at least one admin Telegram ID is needed")
    teacher = Teacher(
        slug=slug,
        name=name.strip() or slug,
        is_default=False,
        active=True,
        bot_username="",
        webhook_secret=secrets.token_urlsafe(32),
        setup_done=False,
    )
    teacher.admin_ids = list(dict.fromkeys(admins))
    session.add(teacher)
    await session.commit()
    await session.refresh(teacher)
    from app.services import billing

    await billing.start_trial(session, teacher, get_settings())
    await session.refresh(teacher)
    return teacher


def slug_from(name: str) -> str:
    """'Hangeul Academy' → 'hangeul-academy' (latin letters only; a fallback otherwise)."""
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:24]
    return base if len(base) >= 3 else "school"


async def free_slug(session: AsyncSession, name: str) -> str:
    base = slug_from(name)
    slug, n = base, 1
    while await session.scalar(select(Teacher.id).where(Teacher.slug == slug)):
        n += 1
        slug = f"{base}-{n}"
    return slug


async def create_self_serve(
    session: AsyncSession,
    name: str,
    telegram_id: int,
    target_language: str,
    ui_languages: list[str],
    modules: dict[str, bool] | None = None,
) -> Teacher:
    """A school someone opens on the public page: no owner in the loop.

    It starts on the free trial and without a bot; the teacher connects their own
    BotFather token in the setup wizard, and the school works from that moment.
    """
    from app.services import languages

    for school in await session.scalars(select(Teacher).where(Teacher.is_default.is_(False))):
        if telegram_id in (school.admin_ids or []):
            raise TeacherError("you already have a school: sign in to the admin panel")
    try:
        target, ui, default = languages.check_school_languages(
            target_language, ui_languages, ui_languages[0] if ui_languages else ""
        )
    except ValueError as exc:
        raise TeacherError(str(exc)) from exc
    teacher = Teacher(
        slug=await free_slug(session, name),
        name=name.strip()[:128],
        is_default=False,
        active=True,
        bot_username="",
        webhook_secret=secrets.token_urlsafe(32),
        setup_done=False,
        target_language=target,
        ui_languages=ui,
        default_language=default,
        modules=modules or {},
    )
    teacher.admin_ids = [telegram_id]
    session.add(teacher)
    await session.commit()
    await session.refresh(teacher)
    from app.services import billing

    await billing.start_trial(session, teacher, get_settings())
    await session.refresh(teacher)
    return teacher


def set_bot_token(teacher: Teacher, token: str) -> None:
    token = token.strip()
    if not re.match(r"^\d+:[\w-]{30,}$", token):
        raise TeacherError("this doesn't look like a BotFather token")
    teacher.bot_token_enc = encrypt_token(token)


def role_for(telegram_id: int, teacher: Teacher | None) -> UserRole:
    return UserRole.ADMIN if telegram_id in admin_ids(teacher) else UserRole.STUDENT


async def has_builtin_content(session: AsyncSession, user: User) -> bool:
    """The games and lists that ship as files (Gym, Detective, Debate, Battle grammar,
    Beginner 1000) belong to the default teacher's school only."""
    return user.teacher_id is None or user.teacher_id == (await get_default(session)).id


def branding(teacher: Teacher) -> dict:
    from app.services.branding import out

    return out(teacher)

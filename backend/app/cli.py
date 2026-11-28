"""Management commands.

uv run python -m app.cli content load ../content/courses
uv run python -m app.cli access grant 123456789 enterprise-a2 --days 90
uv run python -m app.cli teacher add aziza "Aziza Karimova" --admin 123456789
"""

from __future__ import annotations

import asyncio
from pathlib import Path

import typer
from sqlalchemy import select

from app.db.session import SessionFactory, engine
from app.models import Course
from app.services import enrollments
from app.services.content import ContentError, read_course_file, upsert_course
from app.services.users import get_by_telegram_id

cli = typer.Typer(help="Laylo Ustozpro management commands", no_args_is_help=True)
content_cli = typer.Typer(help="Course content", no_args_is_help=True)
access_cli = typer.Typer(help="Student access", no_args_is_help=True)
db_cli = typer.Typer(help="Database", no_args_is_help=True)
cli.add_typer(content_cli, name="content")
cli.add_typer(db_cli, name="db")
ai_cli = typer.Typer(help="AI speaking evaluation", no_args_is_help=True)
cli.add_typer(ai_cli, name="ai")


@ai_cli.command("check")
def ai_check() -> None:
    """Check that the configured AI providers answer."""
    from app.core.config import get_settings
    from app.services.speaking_ai import check_providers

    for line in asyncio.run(check_providers(get_settings())):
        typer.echo(line)


cli.add_typer(access_cli, name="access")
teacher_cli = typer.Typer(help="Teachers (schools): each has its own bot", no_args_is_help=True)
cli.add_typer(teacher_cli, name="teacher")

TeacherOpt = typer.Option("", "--teacher", "-t", help="Teacher slug; empty = the default (Laylo)")


async def _teacher_id(session, slug: str) -> int:  # type: ignore[no-untyped-def]
    from app.services import teachers

    teacher = await teachers.get_by_slug(session, slug or None)
    if teacher is None:
        typer.secho(f"Unknown teacher '{slug}'", fg="red")
        raise typer.Exit(1)
    return teacher.id


def _run(coro):  # type: ignore[no-untyped-def]
    async def wrapper():  # type: ignore[no-untyped-def]
        try:
            return await coro
        finally:
            await engine.dispose()

    return asyncio.run(wrapper())


@db_cli.command("init")
def init_db() -> None:
    """Create all tables directly. For local SQLite only; PostgreSQL uses `alembic upgrade head`."""
    from app.db.base import Base

    if not str(engine.url).startswith("sqlite"):
        typer.secho("Use `alembic upgrade head` for PostgreSQL.", fg="red")
        raise typer.Exit(1)

    async def run() -> None:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        typer.secho(f"✓ tables ready in {engine.url.database}", fg="green")

    _run(run())


@content_cli.command("load")
def load_content(path: Path = typer.Argument(..., exists=True), teacher: str = TeacherOpt) -> None:
    """Load one course YAML file, or every *.yaml file in a directory."""
    files = sorted(path.glob("*.y*ml")) if path.is_dir() else [path]

    async def run() -> None:
        async with SessionFactory() as session:
            teacher_id = await _teacher_id(session, teacher)
            for file in files:
                try:
                    report = await upsert_course(session, read_course_file(file), teacher_id)
                except ContentError as exc:
                    typer.secho(f"✗ {file.name}: {exc}", fg="red")
                    raise typer.Exit(1) from exc
                if report.skipped:
                    typer.secho(f"• {report.course}: edited in the admin panel, skipped")
                    continue
                typer.secho(
                    f"✓ {report.course}: created {report.created}, updated {report.updated}",
                    fg="green",
                )
                if report.orphans:
                    typer.secho(
                        "  not in file (kept to protect progress, unpublish them instead): "
                        + ", ".join(report.orphans),
                        fg="yellow",
                    )

    _run(run())


@content_cli.command("vocab")
def load_vocab(
    path: Path = typer.Argument(..., exists=True),
    deck: str = typer.Option("", help="List id; defaults to the file name, e.g. enterprise3"),
    teacher: str = TeacherOpt,
) -> None:
    """Load a vocabulary CSV (unit, english, uzbek, pos, definition, example) or a folder."""
    from app.services.vocab import VocabError, load_deck, read_vocab_csv

    files = sorted(path.glob("*.csv")) if path.is_dir() else [path]

    async def run() -> None:
        async with SessionFactory() as session:
            teacher_id = await _teacher_id(session, teacher)
            from app.models import Teacher

            panel = (await session.get(Teacher, teacher_id)).panel_decks or []  # type: ignore[union-attr]
            for file in files:
                if (deck or file.stem) in panel:
                    typer.secho(f"• {deck or file.stem}: imported in the admin panel, skipped")
                    continue
                try:
                    rows = read_vocab_csv(file)
                except VocabError as exc:
                    typer.secho(f"✗ {exc}", fg="red")
                    raise typer.Exit(1) from exc
                report = await load_deck(session, deck or file.stem, rows, teacher_id)
                typer.secho(
                    f"✓ {report.deck}: {report.created} new, {report.updated} updated"
                    + (f", {report.kept} kept (not in file)" if report.kept else ""),
                    fg="green",
                )

    _run(run())


@content_cli.command("list")
def list_courses(teacher: str = TeacherOpt) -> None:
    async def run() -> None:
        async with SessionFactory() as session:
            teacher_id = await _teacher_id(session, teacher)
            for course in await session.scalars(
                select(Course).where(Course.teacher_id == teacher_id).order_by(Course.position)
            ):
                state = "published" if course.is_published else "draft"
                typer.echo(f"{course.slug:24} {course.access:8} {state:10} {course.title}")

    _run(run())


async def _target(session, telegram_id: int, slug: str):  # type: ignore[no-untyped-def]
    user = await get_by_telegram_id(session, telegram_id)
    course = (
        await session.scalar(
            select(Course).where(Course.slug == slug, Course.teacher_id == user.teacher_id)
        )
        if user
        else None
    )
    if user is None or course is None:
        typer.secho("User (must /start the bot first) or course not found", fg="red")
        raise typer.Exit(1)
    return user, course


@access_cli.command("grant")
def grant_access(
    telegram_id: int,
    course_slug: str,
    days: int = typer.Option(0, help="0 = unlimited"),
) -> None:
    async def run() -> None:
        async with SessionFactory() as session:
            user, course = await _target(session, telegram_id, course_slug)
            enrollment = await enrollments.grant(session, user, course, days or None)
            typer.secho(f"✓ access until {enrollment.expires_at or 'unlimited'}", fg="green")

    _run(run())


@access_cli.command("revoke")
def revoke_access(telegram_id: int, course_slug: str) -> None:
    async def run() -> None:
        async with SessionFactory() as session:
            user, course = await _target(session, telegram_id, course_slug)
            done = await enrollments.revoke(session, user, course)
            typer.echo("✓ revoked" if done else "nothing to revoke")

    _run(run())


@teacher_cli.command("add")
def add_teacher(
    slug: str = typer.Argument(..., help="Short id used in the Mini App link, e.g. aziza"),
    name: str = typer.Argument(..., help="Teacher's name, shown to students"),
    admin: list[int] = typer.Option(..., "--admin", "-a", help="Admin Telegram ID (repeatable)"),
) -> None:
    """Add a teacher. The bot token is asked for (hidden) so it never lands in shell history."""
    from app.services import teachers

    token = typer.prompt("BotFather token", hide_input=True)

    async def run() -> None:
        async with SessionFactory() as session:
            try:
                teacher = await teachers.create_teacher(session, slug, name, token, admin)
            except teachers.TeacherError as exc:
                typer.secho(f"✗ {exc}", fg="red")
                raise typer.Exit(1) from exc
            typer.secho(f"✓ teacher '{teacher.slug}' added (id {teacher.id})", fg="green")
            typer.echo("Restart the backend to start the new bot: docker compose restart backend")

    _run(run())


@teacher_cli.command("list")
def list_teachers() -> None:
    from app.models import Teacher
    from app.services import teachers

    async def run() -> None:
        async with SessionFactory() as session:
            await teachers.get_default(session)
            for t in await session.scalars(select(Teacher).order_by(Teacher.id)):
                state = "active" if t.active else "off"
                mark = " (default)" if t.is_default else ""
                admins = ",".join(map(str, teachers.admin_ids(t)))
                typer.echo(
                    f"{t.id:3} {t.slug:16} {state:6} @{t.bot_username or '-':20} "
                    f"{admins} {t.name}{mark}"
                )

    _run(run())


@teacher_cli.command("off")
def disable_teacher(slug: str) -> None:
    """Switch a teacher's school off (their bot stops after a restart)."""
    from app.models import Teacher

    async def run() -> None:
        async with SessionFactory() as session:
            teacher = await session.scalar(select(Teacher).where(Teacher.slug == slug))
            if teacher is None or teacher.is_default:
                typer.secho("Unknown teacher (the default one can't be switched off)", fg="red")
                raise typer.Exit(1)
            teacher.active = False
            await session.commit()
            typer.echo("✓ switched off; restart the backend")

    _run(run())


demo_cli = typer.Typer(help="Demo data for trying the platform locally", no_args_is_help=True)
cli.add_typer(demo_cli, name="demo")


@demo_cli.command("seed")
def demo_seed(
    reset: bool = typer.Option(True, help="Drop and recreate every table first"),
) -> None:
    """Create four demo schools (English, Korean, Turkish, German) with content and billing."""
    from app.core.config import get_settings
    from app.db.base import Base
    from app.demo import seed

    if get_settings().is_production:
        typer.secho("Never in production.", fg="red")
        raise typer.Exit(1)

    async def run() -> None:
        if reset:
            async with engine.begin() as conn:
                await conn.run_sync(Base.metadata.drop_all)
                await conn.run_sync(Base.metadata.create_all)
        async with SessionFactory() as session:
            personas = await seed(session)
        typer.secho("✓ Demo data loaded. Sign in as:", fg="green")
        for p in personas:
            typer.echo(f"  {p['role']:8} {p['telegram_id']:>5}  {p['name']}")

    _run(run())


if __name__ == "__main__":
    cli()

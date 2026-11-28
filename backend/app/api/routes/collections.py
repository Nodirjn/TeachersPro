"""Collections (teacher-built sections) — the admin panel builder and the Mini App player.

A teacher picks an engine (word path, unit games, forms table, outside activity),
uploads an Excel/CSV or types the rows, picks an icon, colour and where it appears
(Extra Practice, Games, or only inside a course). Students play it with the same
screens in every language; answers are checked here, never on the device.
"""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, File, HTTPException, Query, UploadFile, status
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select

from app.api.deps import CurrentUser, SessionDep, SettingsDep
from app.api.routes.admin import AdminDep
from app.models import Collection, CollectionItem, Course, ItemProgress, Teacher, User
from app.services import access, audit, modules, teachers
from app.services import collections as svc

admin_router = APIRouter(prefix="/admin", tags=["admin panel"])
router = APIRouter(tags=["collections"])
MAX_UPLOAD = 5 * 1024 * 1024


def _bad(message: str, code: int = status.HTTP_422_UNPROCESSABLE_ENTITY) -> HTTPException:
    return HTTPException(code, message)


# --- admin: the section builder --------------------------------------------------------------


class CollectionIn(BaseModel):
    kind: Literal["word_path", "word_units", "forms", "embed"]
    title: str = Field(min_length=1, max_length=120)
    subtitle: str = Field(default="", max_length=160)
    description: str = Field(default="", max_length=2000)
    icon: str = Field(default="📘", max_length=16)
    color: str = Field(default="#6366f1", pattern=r"^#[0-9a-fA-F]{6}$")
    skill: str = Field(default="vocabulary", max_length=16)
    placement: Literal["practice", "games", "both", "course"] = "practice"
    course_id: int | None = None
    published: bool = True
    games: list[str] | None = None
    form_names: list[str] | None = Field(default=None, max_length=svc.MAX_FORMS)
    url: str = Field(default="", max_length=1000)
    battle: bool | None = None
    per_day: int = Field(default=10, ge=1, le=100)


async def _check(session: SessionDep, school: Teacher, body: CollectionIn) -> dict[str, Any]:
    if body.course_id is not None:
        course = await session.get(Course, body.course_id)
        if course is None or course.teacher_id != school.id:
            raise _bad("unknown course")
    if body.placement == "course" and body.course_id is None:
        raise _bad("choose the course this section belongs to")
    config: dict[str, Any] = {"per_day": body.per_day}
    allowed = svc.KINDS[body.kind]["games"]
    if body.games is not None:
        games = [g for g in body.games if g in allowed]
        if allowed and not games:
            raise _bad("turn on at least one game")
        config["games"] = games
    if body.kind == "forms":
        names = [n.strip()[:24] for n in (body.form_names or ["V1", "V2", "V3"]) if n.strip()]
        if len(names) < 2:
            raise _bad("a forms table needs at least two column names")
        config["form_names"] = names
    if body.kind == "embed":
        if not body.url.startswith("https://"):
            raise _bad("the activity link must start with https://")
        config["url"] = body.url
    if body.battle is not None:
        config["battle"] = body.battle
    return config


async def _own(session: SessionDep, school: Teacher, collection_id: int) -> Collection:
    c = await session.get(Collection, collection_id)
    if c is None or c.teacher_id != school.id:
        raise _bad("Not found", status.HTTP_404_NOT_FOUND)
    return c


async def _admin_out(session: SessionDep, c: Collection) -> dict[str, Any]:
    count = await session.scalar(
        select(func.count(CollectionItem.id)).where(CollectionItem.collection_id == c.id)
    )
    groups = await session.scalar(
        select(func.count(func.distinct(CollectionItem.group))).where(
            CollectionItem.collection_id == c.id
        )
    )
    learners = await session.scalar(
        select(func.count(func.distinct(ItemProgress.user_id))).where(
            ItemProgress.collection_id == c.id
        )
    )
    return {
        **svc.collection_out(c),
        "items": count or 0,
        "groups": groups or 0,
        "learners": learners or 0,
        "per_day": (c.config or {}).get("per_day", 10),
        "position": c.position,
    }


@admin_router.get("/schools/{school_id}/collections/meta")
async def collections_meta(school_id: int, admin: AdminDep):
    admin.school(school_id)
    return {
        "templates": svc.TEMPLATES,
        "kinds": {
            k: {"columns": v["columns"], "required": v["required"], "games": v["games"]}
            for k, v in svc.KINDS.items()
        },
        "icons": svc.ICONS,
        "placements": list(svc.PLACEMENTS),
    }


@admin_router.get("/schools/{school_id}/collections")
async def admin_collections(school_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    rows = await session.scalars(
        select(Collection)
        .where(Collection.teacher_id == school.id)
        .order_by(Collection.position, Collection.id)
    )
    return [await _admin_out(session, c) for c in rows]


@admin_router.post("/schools/{school_id}/collections", status_code=status.HTTP_201_CREATED)
async def add_collection(school_id: int, body: CollectionIn, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    config = await _check(session, school, body)
    last = await session.scalar(
        select(func.max(Collection.position)).where(Collection.teacher_id == school.id)
    )
    c = Collection(
        teacher_id=school.id,
        kind=body.kind,
        title=body.title.strip(),
        subtitle=body.subtitle.strip(),
        description=body.description.strip(),
        icon=body.icon,
        color=body.color,
        skill=body.skill,
        placement=body.placement,
        course_id=body.course_id,
        published=body.published,
        config=config,
        position=(last or 0) + 1,
    )
    session.add(c)
    await session.commit()
    await audit.record(session, admin.telegram_id, school.id, "content.collection", f"+ {c.title}")
    return await _admin_out(session, c)


@admin_router.put("/schools/{school_id}/collections/{collection_id}")
async def edit_collection(
    school_id: int, collection_id: int, body: CollectionIn, admin: AdminDep, session: SessionDep
):
    school = admin.school(school_id)
    c = await _own(session, school, collection_id)
    if body.kind != c.kind:
        raise _bad("the engine of a section can't change; create a new one")
    config = await _check(session, school, body)
    for key in ("title", "subtitle", "description"):
        setattr(c, key, getattr(body, key).strip())
    for key in ("icon", "color", "skill", "placement", "course_id", "published"):
        setattr(c, key, getattr(body, key))
    c.config = config
    await session.commit()
    return await _admin_out(session, c)


@admin_router.delete(
    "/schools/{school_id}/collections/{collection_id}", status_code=status.HTTP_204_NO_CONTENT
)
async def remove_collection(
    school_id: int, collection_id: int, admin: AdminDep, session: SessionDep
):
    school = admin.school(school_id)
    c = await _own(session, school, collection_id)
    await session.execute(delete(ItemProgress).where(ItemProgress.collection_id == c.id))
    await session.execute(delete(CollectionItem).where(CollectionItem.collection_id == c.id))
    await session.delete(c)
    await session.commit()
    await audit.record(session, admin.telegram_id, school.id, "content.collection", f"- {c.title}")


class OrderIn(BaseModel):
    ids: list[int] = Field(max_length=500)


@admin_router.post("/schools/{school_id}/collections/order")
async def order_collections(school_id: int, body: OrderIn, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    rows = {
        c.id: c
        for c in await session.scalars(select(Collection).where(Collection.teacher_id == school.id))
    }
    for pos, cid in enumerate(body.ids, start=1):
        if cid in rows:
            rows[cid].position = pos
    await session.commit()
    return {"ok": True}


@admin_router.get("/schools/{school_id}/collections/template/{kind}")
async def collection_template(school_id: int, kind: str, admin: AdminDep):
    school = admin.school(school_id)
    if kind not in svc.KINDS or kind == "embed":
        raise _bad("Not found", status.HTTP_404_NOT_FOUND)
    return Response(
        svc.template_csv(kind, school.target_language).encode("utf-8-sig"),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{kind}-template.csv"'},
    )


@admin_router.get("/schools/{school_id}/collections/{collection_id}/items")
async def collection_items(
    school_id: int, collection_id: int, admin: AdminDep, session: SessionDep
):
    school = admin.school(school_id)
    c = await _own(session, school, collection_id)
    return [svc.item_out(i) for i in await svc.items_of(session, c.id)]


@admin_router.post("/schools/{school_id}/collections/{collection_id}/upload")
async def upload_items(
    school_id: int,
    collection_id: int,
    admin: AdminDep,
    session: SessionDep,
    settings: SettingsDep,
    file: UploadFile = File(...),
):
    school = admin.school(school_id)
    c = await _own(session, school, collection_id)
    data = await file.read(MAX_UPLOAD + 1)
    if len(data) > MAX_UPLOAD:
        raise _bad("the file is larger than 5 MB")
    from app.services import sheet_import

    try:
        rows = svc.read_table(file.filename or "", data)
        # Their own column names ("english", "soz", "단어"…) are recognised; AI helps if not.
        rows, _ = await sheet_import.normalise(
            rows, sheet_import.vocab_needs(c.kind), sheet_import.VOCAB_COLUMNS, settings
        )
        items = svc.items_from_rows(c.kind, rows, (c.config or {}).get("per_day", 10))
    except (svc.CollectionError, sheet_import.SheetError) as exc:
        raise _bad(str(exc)) from exc
    count = await svc.replace_items(session, c, items)
    await audit.record(
        session, admin.telegram_id, school.id, "content.collection", f"{c.title}: {count} rows"
    )
    return await _admin_out(session, c)


class RowsIn(BaseModel):
    rows: list[dict[str, str]] = Field(max_length=svc.MAX_ITEMS)


@admin_router.put("/schools/{school_id}/collections/{collection_id}/items")
async def save_items(
    school_id: int, collection_id: int, body: RowsIn, admin: AdminDep, session: SessionDep
):
    """The table editor in the panel sends every row; same checks as a file upload."""
    school = admin.school(school_id)
    c = await _own(session, school, collection_id)
    rows = [{k.lower(): str(v).strip() for k, v in r.items()} for r in body.rows]
    rows = [r for r in rows if any(r.values())]
    if not rows:
        await session.execute(delete(CollectionItem).where(CollectionItem.collection_id == c.id))
        await session.commit()
        return await _admin_out(session, c)
    try:
        items = svc.items_from_rows(c.kind, rows, (c.config or {}).get("per_day", 10))
    except svc.CollectionError as exc:
        raise _bad(str(exc)) from exc
    await svc.replace_items(session, c, items)
    return await _admin_out(session, c)


class BotIn(BaseModel):
    token: str = Field(min_length=20, max_length=128)


@admin_router.put("/schools/{school_id}/bot")
async def connect_bot(school_id: int, body: BotIn, admin: AdminDep, session: SessionDep):
    """A self-serve school connects its own BotFather token (the setup wizard's last step)."""
    from app.bot.runtime import bots_enabled, start_teacher_bot, stop_teacher_bot
    from app.core.config import get_settings

    school = admin.school(school_id)
    if school.is_default:
        raise _bad("the main school's bot is set in the server configuration")
    try:
        teachers.set_bot_token(school, body.token)
    except teachers.TeacherError as exc:
        raise _bad(str(exc)) from exc
    await session.commit()
    settings = get_settings()
    if bots_enabled(settings):
        await stop_teacher_bot(school.id)
        await start_teacher_bot(school, settings)
        await session.commit()  # the bot's username
    await audit.record(session, admin.telegram_id, school.id, "teacher.bot", "connected")
    return {"bot_username": school.bot_username, "connected": True}


# --- Mini App: students -----------------------------------------------------------------------

PLACEMENT_MODULE = {"practice": ("extra_practice",), "games": ("games",)}


async def _visible(session: SessionDep, user: User, c: Collection | None) -> Collection:
    """404 unless the student may open this section: their school, published, and either its
    home-screen section is on, or it belongs to a course they can open."""
    school = await teachers.teacher_of(session, user)
    if c is None or c.teacher_id != school.id or not c.published:
        raise _bad("Not found", status.HTTP_404_NOT_FOUND)
    keys = {"practice": ["extra_practice"], "games": ["games"], "both": ["extra_practice", "games"]}
    if any(modules.enabled(school, k) for k in keys.get(c.placement, [])):
        return c
    if c.course_id is not None:
        course = await session.get(Course, c.course_id)
        if (
            course is not None
            and (await access.get_course_access(session, user, course)).can_view_content
        ):
            return c
    raise _bad("Not found", status.HTTP_404_NOT_FOUND)


@router.get("/collections")
async def list_collections(
    user: CurrentUser,
    session: SessionDep,
    placement: Literal["practice", "games"] | None = None,
    course_id: int | None = None,
):
    school = await teachers.teacher_of(session, user)
    if placement is not None and not modules.enabled(school, PLACEMENT_MODULE[placement][0]):
        return []
    if course_id is not None:
        course = await session.get(Course, course_id)
        if course is None or course.teacher_id != school.id:
            return []
        if not (await access.get_course_access(session, user, course)).can_view_content:
            return []
    return await svc.student_collections(session, school.id, user, placement, course_id)


@router.get("/collections/{collection_id}")
async def get_collection(collection_id: int, user: CurrentUser, session: SessionDep):
    c = await _visible(session, user, await session.get(Collection, collection_id))
    return await svc.overview(session, c, user)


@router.get("/collections/{collection_id}/items")
async def collection_words(
    collection_id: int, user: CurrentUser, session: SessionDep, group: int | None = Query(None)
):
    """The word list / table to read (Learn mode), with the student's progress per item."""
    c = await _visible(session, user, await session.get(Collection, collection_id))
    progress = await svc.progress_of(session, user, c.id)
    return [
        {**svc.item_out(i), "box": progress[i.id].box if i.id in progress else 0}
        for i in await svc.items_of(session, c.id)
        if group is None or i.group == group
    ]


class RoundIn(BaseModel):
    game: Literal["flashcards", "quiz", "reverse", "match", "typing", "gap"]
    groups: list[int] | None = Field(default=None, max_length=200)
    mistakes: bool = False
    size: int = Field(default=10, ge=1, le=50)
    direction: Literal["fwd", "rev"] = "fwd"
    items: list[int] | None = Field(default=None, max_length=50)


@router.post("/collections/{collection_id}/round")
async def play_round(collection_id: int, body: RoundIn, user: CurrentUser, session: SessionDep):
    c = await _visible(session, user, await session.get(Collection, collection_id))
    if c.kind == "word_path" and body.groups:
        view = await svc.overview(session, c, user)
        locked = {g["group"] for g in view["groups"] if g["locked"]}
        if locked & set(body.groups):
            raise _bad("finish the previous day first", status.HTTP_409_CONFLICT)
    try:
        return await svc.round_for(
            session,
            c,
            user,
            body.game,
            body.groups,
            body.mistakes,
            body.size,
            body.direction,
            body.items,
        )
    except svc.CollectionError as exc:
        raise _bad(str(exc)) from exc


class AnswerIn(BaseModel):
    item_id: int
    game: Literal["flashcards", "quiz", "reverse", "match", "typing", "gap"]
    value: Any = None
    form: int | None = None


@router.post("/collections/{collection_id}/answer")
async def answer(collection_id: int, body: AnswerIn, user: CurrentUser, session: SessionDep):
    c = await _visible(session, user, await session.get(Collection, collection_id))
    try:
        return await svc.answer(session, c, user, body.item_id, body.game, body.value, body.form)
    except svc.CollectionError as exc:
        raise _bad(str(exc)) from exc

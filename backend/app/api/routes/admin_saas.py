"""Admin panel: a school's languages and sections, billing (teacher and owner views),
the sections the teacher builds (Extra Practice, Marathons, Resources) and templates.

Teachers manage only their own school (`admin.school(id)` 404s otherwise); owners
see every school and run the billing console.
"""

from __future__ import annotations

import json
from typing import Any, Literal

from fastapi import APIRouter, File, Form, HTTPException, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import SessionDep, SettingsDep
from app.api.routes.admin import AdminDep, OwnerDep, _school_out
from app.core.config import Settings
from app.models import (
    Collection,
    Course,
    CourseAccess,
    Invoice,
    Lesson,
    Marathon,
    MarathonDay,
    MarathonEntry,
    PracticeResult,
    PracticeSet,
    Resource,
    Teacher,
    Unit,
    VideoProvider,
)
from app.services import audit, billing, languages, modules, sections, teachers

router = APIRouter(prefix="/admin", tags=["admin panel"])


def _bad(message: str, code: int = status.HTTP_422_UNPROCESSABLE_ENTITY) -> HTTPException:
    return HTTPException(code, message)


# --- the school's profile: languages, sections, setup ------------------------------------------


def _profile_out(school: Teacher, settings: Settings) -> dict[str, Any]:
    return {
        **_school_out(school, settings),
        "target_language": school.target_language,
        "ui_languages": languages.school_languages(school.ui_languages),
        "default_language": school.default_language,
        "modules": modules.state(school),
        "module_names": modules.MODULES,
        "always_on": sorted(modules.ALWAYS_ON),
        "leaderboard_period": school.leaderboard_period,
        "setup_done": school.setup_done,
        "billing_exempt": school.billing_exempt,
        "catalog": languages.catalog(),
    }


@router.get("/schools/{school_id}/profile")
async def get_profile(school_id: int, admin: AdminDep, settings: SettingsDep):
    return _profile_out(admin.school(school_id), settings)


class ProfileIn(BaseModel):
    target_language: str | None = Field(default=None, max_length=8)
    ui_languages: list[str] | None = Field(default=None, min_length=1, max_length=8)
    default_language: str | None = Field(default=None, max_length=8)
    modules: dict[str, bool] | None = None
    leaderboard_period: Literal["week", "month", "all"] | None = None
    setup_done: bool | None = None
    app_title: str | None = Field(default=None, max_length=64)
    tagline: str | None = Field(default=None, max_length=128)
    brand_color: str | None = Field(default=None, max_length=16)


@router.patch("/schools/{school_id}/profile")
async def update_profile(
    school_id: int, body: ProfileIn, admin: AdminDep, session: SessionDep, settings: SettingsDep
):
    school = admin.school(school_id)
    if body.target_language or body.ui_languages or body.default_language:
        try:
            target, ui, default = languages.check_school_languages(
                body.target_language or school.target_language,
                body.ui_languages or languages.school_languages(school.ui_languages),
                body.default_language or school.default_language,
            )
        except languages.LanguageError as exc:
            raise _bad(str(exc)) from exc
        school.target_language, school.ui_languages, school.default_language = target, ui, default
    if body.modules is not None:
        try:
            modules.update(school, body.modules)
        except modules.ModuleError as exc:
            raise _bad(str(exc)) from exc
    if body.leaderboard_period:
        school.leaderboard_period = body.leaderboard_period
    if body.setup_done is not None:
        school.setup_done = body.setup_done
    if body.app_title is not None:
        school.app_title = body.app_title.strip()
    if body.tagline is not None:
        school.tagline = body.tagline.strip()
    if body.brand_color is not None:
        from app.services.branding import COLORS

        if body.brand_color not in COLORS:
            raise _bad("unknown colour")
        school.brand_color = body.brand_color
    await session.commit()
    await audit.record(session, admin.telegram_id, school.id, "school.profile", school.name)
    return _profile_out(school, settings)


# --- billing: the teacher's view ---------------------------------------------------------------


@router.get("/schools/{school_id}/billing")
async def get_billing(school_id: int, admin: AdminDep, session: SessionDep, settings: SettingsDep):
    return await billing.summary(session, admin.school(school_id), settings)


class InvoiceIn(BaseModel):
    product: Literal["setup", "platform", "ai"]
    months: int = Field(default=1, ge=0, le=12)


@router.post("/schools/{school_id}/billing/invoices", status_code=status.HTTP_201_CREATED)
async def create_invoice(
    school_id: int, body: InvoiceIn, admin: AdminDep, session: SessionDep, settings: SettingsDep
):
    school = admin.school(school_id)
    try:
        invoice = await billing.create_invoice(session, school, body.product, body.months, settings)
    except billing.BillingError as exc:
        raise _bad(str(exc)) from exc
    return billing.invoice_out(invoice)


async def _invoice(session: AsyncSession, admin, invoice_id: int) -> tuple[Invoice, Teacher]:  # type: ignore[no-untyped-def]
    invoice = await session.get(Invoice, invoice_id)
    if invoice is None:
        raise _bad("Invoice not found", status.HTTP_404_NOT_FOUND)
    return invoice, admin.school(invoice.teacher_id)  # 404 for another school's invoice


class CardIn(BaseModel):
    card_number: str = Field(min_length=12, max_length=24)


@router.post("/billing/invoices/{invoice_id}/pay")
async def pay_invoice(
    invoice_id: int, body: CardIn, admin: AdminDep, session: SessionDep, settings: SettingsDep
):
    invoice, school = await _invoice(session, admin, invoice_id)
    try:
        await billing.pay_with_card(session, invoice, body.card_number, settings)
    except billing.BillingError as exc:
        raise _bad(str(exc), status.HTTP_402_PAYMENT_REQUIRED) from exc
    await audit.record(
        session, admin.telegram_id, school.id, "billing.paid", f"{invoice.number} · card"
    )
    return await billing.summary(session, school, settings)


class TransferIn(BaseModel):
    note: str = Field(min_length=4, max_length=1000)


@router.post("/billing/invoices/{invoice_id}/transfer")
async def report_transfer(
    invoice_id: int, body: TransferIn, admin: AdminDep, session: SessionDep, settings: SettingsDep
):
    invoice, school = await _invoice(session, admin, invoice_id)
    try:
        await billing.report_transfer(session, invoice, body.note)
    except billing.BillingError as exc:
        raise _bad(str(exc)) from exc
    await audit.record(
        session, admin.telegram_id, school.id, "billing.transfer", f"{invoice.number}"
    )
    return await billing.summary(session, school, settings)


class AiIn(BaseModel):
    enabled: bool


@router.post("/schools/{school_id}/billing/ai")
async def switch_ai(
    school_id: int, body: AiIn, admin: AdminDep, session: SessionDep, settings: SettingsDep
):
    school = admin.school(school_id)
    if school.billing_exempt:
        raise _bad("this school is not billed")
    await billing.set_ai(session, school, body.enabled)
    return await billing.summary(session, school, settings)


# --- billing: the owner's console -------------------------------------------------------------


@router.get("/billing")
async def billing_console(admin: OwnerDep, session: SessionDep, settings: SettingsDep):
    schools = []
    for school in admin.schools:
        ent = await billing.entitlements(session, school, settings)
        schools.append(
            {
                "id": school.id,
                "name": school.name,
                "active": school.active,
                "exempt": school.billing_exempt,
                "setup_paid": await billing.setup_paid(session, school),
                "platform": ent["platform"].out(),
                "ai": ent["ai"].out(),
            }
        )
    pending = list(
        await session.scalars(
            select(Invoice).where(Invoice.status == "pending_review").order_by(Invoice.id)
        )
    )
    paid = list(
        await session.scalars(
            select(Invoice).where(Invoice.status == "paid").order_by(Invoice.id.desc()).limit(50)
        )
    )
    revenue = await session.scalar(
        select(func.coalesce(func.sum(Invoice.amount_cents), 0)).where(Invoice.status == "paid")
    )
    await session.commit()
    return {
        "schools": schools,
        "pending": [billing.invoice_out(i) for i in pending],
        "recent": [billing.invoice_out(i) for i in paid],
        "revenue": (revenue or 0) / 100,
        "prices": billing.prices(settings),
        "now": (await billing.now(session, settings)).isoformat(),
        "clock_offset_days": await billing.clock_offset_days(session),
        "clock_available": not settings.is_production,
    }


class DecisionIn(BaseModel):
    reason: str = Field(default="", max_length=128)


@router.post("/billing/invoices/{invoice_id}/{decision}")
async def decide_transfer(
    invoice_id: int,
    decision: Literal["confirm", "reject"],
    body: DecisionIn,
    admin: OwnerDep,
    session: SessionDep,
    settings: SettingsDep,
):
    invoice, school = await _invoice(session, admin, invoice_id)
    try:
        if decision == "confirm":
            if invoice.status != "pending_review":
                raise billing.BillingError(f"invoice is {invoice.status}")
            await billing.mark_paid(
                session, invoice, settings, "transfer", decided_by=admin.telegram_id
            )
        else:
            await billing.reject(session, invoice, admin.telegram_id, body.reason)
    except billing.BillingError as exc:
        raise _bad(str(exc)) from exc
    await audit.record(session, admin.telegram_id, school.id, f"billing.{decision}", invoice.number)
    await _notify_teacher(school, invoice, decision)
    return billing.invoice_out(invoice)


async def _notify_teacher(school: Teacher, invoice: Invoice, decision: str) -> None:
    """Tell the school's admins in Telegram (best effort; no bot in tests or demo)."""
    from app.bot.registry import registry

    bot = registry.for_teacher(school.id)
    if bot is None:
        return
    text = (
        f"✅ To‘lov tasdiqlandi: {invoice.number} (${invoice.amount_cents / 100:.0f})"
        if decision == "confirm"
        else f"❌ To‘lov tasdiqlanmadi: {invoice.number}. {invoice.failure}"
    )
    for admin_id in teachers.admin_ids(school):
        try:
            await bot.send_message(admin_id, text)
        except Exception:
            continue


class ExtendIn(BaseModel):
    product: Literal["platform", "ai"]
    days: int = Field(ge=-365, le=365)


@router.post("/billing/schools/{school_id}/extend")
async def extend_school(
    school_id: int, body: ExtendIn, admin: OwnerDep, session: SessionDep, settings: SettingsDep
):
    school = admin.school(school_id)
    try:
        await billing.extend(session, school, body.product, body.days, settings)
    except billing.BillingError as exc:
        raise _bad(str(exc)) from exc
    await audit.record(
        session, admin.telegram_id, school.id, "billing.extend", f"{body.product} {body.days:+d}d"
    )
    return await billing.summary(session, school, settings)


class ExemptIn(BaseModel):
    exempt: bool


@router.post("/billing/schools/{school_id}/exempt")
async def set_exempt(
    school_id: int, body: ExemptIn, admin: OwnerDep, session: SessionDep, settings: SettingsDep
):
    school = admin.school(school_id)
    school.billing_exempt = body.exempt
    await session.commit()
    return await billing.summary(session, school, settings)


class ClockIn(BaseModel):
    offset_days: int = Field(ge=-400, le=400)


@router.post("/billing/clock")
async def set_clock(body: ClockIn, admin: OwnerDep, session: SessionDep, settings: SettingsDep):
    """Test only: move the billing clock to see reminders, grace and suspension."""
    try:
        await billing.set_clock_offset(session, body.offset_days, settings)
    except billing.BillingError as exc:
        raise _bad(str(exc)) from exc
    return {
        "offset_days": body.offset_days,
        "now": (await billing.now(session, settings)).isoformat(),
    }


# --- a school without a real bot (demo / testing) --------------------------------------------


class DemoSchoolIn(BaseModel):
    slug: str = Field(min_length=3, max_length=32)
    name: str = Field(min_length=2, max_length=128)
    admin_ids: list[int] = Field(min_length=1, max_length=10)
    target_language: str = "en"
    ui_languages: list[str] = Field(default_factory=lambda: ["uz", "en"])


@router.post("/demo-schools", status_code=status.HTTP_201_CREATED)
async def create_demo_school(
    body: DemoSchoolIn, admin: OwnerDep, session: SessionDep, settings: SettingsDep
):
    """Outside production: add a school with no Telegram bot, to try the whole flow."""
    if settings.is_production:
        raise _bad("not available in production", status.HTTP_404_NOT_FOUND)
    try:
        target, ui, default = languages.check_school_languages(
            body.target_language, body.ui_languages, body.ui_languages[0]
        )
        school = await teachers.create_demo_teacher(session, body.slug, body.name, body.admin_ids)
    except (languages.LanguageError, teachers.TeacherError) as exc:
        raise _bad(str(exc)) from exc
    school.target_language, school.ui_languages, school.default_language = target, ui, default
    await session.commit()
    await audit.record(
        session, admin.telegram_id, school.id, "teacher.create", f"{school.name} (demo)"
    )
    return _profile_out(school, settings)


# --- templates & suggestions -----------------------------------------------------------------


@router.get("/templates")
async def templates(admin: AdminDep):
    return {
        "courses": sections.COURSE_TEMPLATES,
        "marathons": sections.MARATHON_TEMPLATES,
        "tips": {
            "daily_task": sections.DAILY_TASK_TIPS,
            "marathons": sections.MARATHON_TIPS,
            "practice": sections.PRACTICE_TIPS,
        },
        "question_types": {
            "mcq": "Test (bitta to‘g‘ri javob)",
            "gap_fill": "Bo‘sh joyni to‘ldirish",
            "error_correction": "Xatoni topib tuzatish",
            "transformation": "Gapni qayta yozish",
            "word_order": "So‘zlardan gap tuzish",
        },
    }


class CourseTemplateIn(BaseModel):
    template: str
    title: str = Field(min_length=2, max_length=128)
    level: str = Field(default="", max_length=16)


@router.post("/schools/{school_id}/templates/course", status_code=status.HTTP_201_CREATED)
async def course_from_template(
    school_id: int, body: CourseTemplateIn, admin: AdminDep, session: SessionDep
):
    """Create a course skeleton (units and empty lessons) for the teacher to fill in."""
    school = admin.school(school_id)
    tpl = next((t for t in sections.COURSE_TEMPLATES if t["key"] == body.template), None)
    if tpl is None:
        raise _bad("unknown template")
    from app.api.routes.admin_content import _slug

    last = await session.scalar(
        select(func.max(Course.position)).where(Course.teacher_id == school.id)
    )
    course = Course(
        teacher_id=school.id,
        slug=_slug(body.title),
        title=body.title.strip(),
        description=tpl["description"],
        level=body.level.strip() or None,
        access=CourseAccess.PRIVATE,
        sequential=True,
        is_published=False,  # the teacher publishes it when the lessons are ready
        position=(last or 0) + 1,
        edited_in_panel=True,
        units=[],
    )
    number = 0
    for u_index, unit_title in enumerate(tpl["units"]):
        unit = Unit(number=u_index + 1, title=unit_title, position=u_index, lessons=[])
        for l_index, lesson_title in enumerate(tpl["lessons"]):
            number += 1
            unit.lessons.append(
                Lesson(
                    number=number,
                    title=lesson_title,
                    position=l_index,
                    video_provider=VideoProvider.NONE,
                    duration_seconds=0,
                    is_published=True,
                    is_free_preview=False,
                    activities=[],
                )
            )
        course.units.append(unit)
    session.add(course)
    await session.commit()
    await audit.record(session, admin.telegram_id, school.id, "content.course", f"+ {course.title}")
    return {"id": course.id, "title": course.title}


# --- Resources -------------------------------------------------------------------------------


class ResourceIn(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(default="", max_length=2000)
    kind: Literal["link", "video", "audio", "pdf", "note"] = "link"
    url: str = Field(default="", max_length=1024)
    body: str = Field(default="", max_length=20000)
    tag: str = Field(default="", max_length=48)
    published: bool = True


def _resource_out(r: Resource) -> dict[str, Any]:
    return {
        "id": r.id,
        "title": r.title,
        "description": r.description,
        "kind": r.kind,
        "url": r.url,
        "body": r.body,
        "tag": r.tag,
        "published": r.published,
        "position": r.position,
    }


def _check_resource(body: ResourceIn) -> None:
    if body.kind == "note":
        if not body.body.strip():
            raise _bad("a note needs text")
    elif not body.url.strip().startswith(("http://", "https://")):
        raise _bad("add an http(s) link")


@router.get("/schools/{school_id}/resources")
async def admin_resources(school_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    rows = await session.scalars(
        select(Resource)
        .where(Resource.teacher_id == school.id)
        .order_by(Resource.position, Resource.id)
    )
    return [_resource_out(r) for r in rows]


@router.post("/schools/{school_id}/resources", status_code=status.HTTP_201_CREATED)
async def add_resource(school_id: int, body: ResourceIn, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    _check_resource(body)
    last = await session.scalar(
        select(func.max(Resource.position)).where(Resource.teacher_id == school.id)
    )
    resource = Resource(teacher_id=school.id, position=(last or 0) + 1, **body.model_dump())
    session.add(resource)
    await session.commit()
    await audit.record(session, admin.telegram_id, school.id, "content.resource", f"+ {body.title}")
    return _resource_out(resource)


async def _own(session: AsyncSession, model, school: Teacher, item_id: int):  # type: ignore[no-untyped-def]
    item = await session.get(model, item_id)
    if item is None or item.teacher_id != school.id:
        raise _bad("Not found", status.HTTP_404_NOT_FOUND)
    return item


@router.put("/schools/{school_id}/resources/{resource_id}")
async def edit_resource(
    school_id: int, resource_id: int, body: ResourceIn, admin: AdminDep, session: SessionDep
):
    school = admin.school(school_id)
    resource = await _own(session, Resource, school, resource_id)
    _check_resource(body)
    for key, value in body.model_dump().items():
        setattr(resource, key, value)
    await session.commit()
    return _resource_out(resource)


@router.delete(
    "/schools/{school_id}/resources/{resource_id}", status_code=status.HTTP_204_NO_CONTENT
)
async def remove_resource(school_id: int, resource_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    await session.delete(await _own(session, Resource, school, resource_id))
    await session.commit()


# --- Extra Practice sets ---------------------------------------------------------------------


class PracticeSetIn(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(default="", max_length=4000)
    skill: Literal["grammar", "vocabulary", "reading", "listening", "writing", "mixed"] = "grammar"
    level: str = Field(default="", max_length=8)
    group: str = Field(default="", max_length=80)
    questions: list[dict[str, Any]] = Field(default_factory=list)
    published: bool = True


async def _set_out(session: AsyncSession, s: PracticeSet, full: bool) -> dict[str, Any]:
    stats = (
        await session.execute(
            select(func.count(PracticeResult.id), func.avg(PracticeResult.best_score)).where(
                PracticeResult.set_id == s.id
            )
        )
    ).one()
    out: dict[str, Any] = {
        "id": s.id,
        "title": s.title,
        "description": s.description,
        "skill": s.skill,
        "level": s.level,
        "group": s.group,
        "published": s.published,
        "count": len(s.questions),
        "students": stats[0] or 0,
        "average": float(stats[1]) if stats[1] is not None else None,
    }
    if full:
        out["questions"] = s.questions
    return out


@router.get("/schools/{school_id}/practice-sets")
async def admin_practice_sets(school_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    return [
        await _set_out(session, s, full=False)
        for s in await sections.practice_sets(session, school.id, published_only=False)
    ]


@router.get("/schools/{school_id}/practice-sets/{set_id}")
async def admin_practice_set(school_id: int, set_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    return await _set_out(session, await _own(session, PracticeSet, school, set_id), full=True)


@router.post("/schools/{school_id}/practice-sets", status_code=status.HTTP_201_CREATED)
async def add_practice_set(
    school_id: int, body: PracticeSetIn, admin: AdminDep, session: SessionDep
):
    school = admin.school(school_id)
    try:
        questions = sections.clean_questions(body.questions)
    except sections.SectionError as exc:
        raise _bad(str(exc)) from exc
    last = await session.scalar(
        select(func.max(PracticeSet.position)).where(PracticeSet.teacher_id == school.id)
    )
    item = PracticeSet(
        teacher_id=school.id,
        position=(last or 0) + 1,
        **{**body.model_dump(), "questions": questions},
    )
    session.add(item)
    await session.commit()
    await audit.record(session, admin.telegram_id, school.id, "content.practice", f"+ {item.title}")
    return await _set_out(session, item, full=True)


@router.put("/schools/{school_id}/practice-sets/{set_id}")
async def edit_practice_set(
    school_id: int, set_id: int, body: PracticeSetIn, admin: AdminDep, session: SessionDep
):
    school = admin.school(school_id)
    item = await _own(session, PracticeSet, school, set_id)
    try:
        questions = sections.clean_questions(body.questions)
    except sections.SectionError as exc:
        raise _bad(str(exc)) from exc
    for key, value in {**body.model_dump(), "questions": questions}.items():
        setattr(item, key, value)
    await session.commit()
    return await _set_out(session, item, full=True)


@router.delete(
    "/schools/{school_id}/practice-sets/{set_id}", status_code=status.HTTP_204_NO_CONTENT
)
async def remove_practice_set(school_id: int, set_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    await session.delete(await _own(session, PracticeSet, school, set_id))
    await session.commit()


@router.post("/schools/{school_id}/practice-sets/import", status_code=status.HTTP_201_CREATED)
async def import_practice_sets(
    school_id: int,
    admin: AdminDep,
    session: SessionDep,
    settings: SettingsDep,
    file: UploadFile = File(...),
    dry_run: bool = Form(False),
    skill: str = Form("grammar"),
):
    """Upload questions and get them organised: Excel/CSV (one row per question; units and
    topics become sets, plus a mixed test per unit) or a grammar book JSON.
    `dry_run` shows the structure without saving."""
    from app.services import collections, sheet_import

    school = admin.school(school_id)
    raw = await file.read()
    if len(raw) > 5 * 1024 * 1024:
        raise _bad("the file is larger than 5 MB")
    name = (file.filename or "").lower()
    problems: list[str] = []
    used_ai = False
    try:
        if name.endswith((".csv", ".xlsx", ".xlsm")):
            rows = collections.read_table(name, raw)
            rows, used_ai = await sheet_import.normalise(
                rows, sheet_import.GRAMMAR_NEED, sheet_import.GRAMMAR_COLUMNS, settings
            )
            items = sheet_import.grammar_sets(
                rows, skill if skill in sections.SKILLS else "grammar"
            )
            if items and "problems" in items[-1]:
                problems = items.pop()["problems"]
            if not items:
                raise sections.SectionError("no questions found in this file")
            for item in items:
                item["questions"] = sections.clean_questions(item["questions"])
        else:
            book = json.loads(raw.decode("utf-8"))
            items = sections.sets_from_book(book)
    except (
        ValueError,
        UnicodeDecodeError,
        collections.CollectionError,
        sheet_import.SheetError,
    ) as exc:
        raise _bad(f"{exc}") from exc
    preview = {
        "groups": [
            {
                "group": g,
                "sets": [
                    {"title": i["title"], "count": len(i["questions"])}
                    for i in items
                    if i["group"] == g
                ],
            }
            for g in dict.fromkeys(i["group"] for i in items)
        ],
        "sets": len(items),
        "questions": sum(len(i["questions"]) for i in items),
        "problems": problems[:20],
        "ai": used_ai,
    }
    if dry_run:
        return preview
    last = (
        await session.scalar(
            select(func.max(PracticeSet.position)).where(PracticeSet.teacher_id == school.id)
        )
        or 0
    )
    for i, data in enumerate(items, 1):
        session.add(PracticeSet(teacher_id=school.id, position=last + i, published=True, **data))
    await session.commit()
    await audit.record(
        session, admin.telegram_id, school.id, "content.practice", f"import {len(items)} sets"
    )
    return {"created": len(items), **preview}


@router.get("/schools/{school_id}/practice-sets/template.csv")
async def practice_template(school_id: int, admin: AdminDep):
    from fastapi.responses import Response

    from app.services import sheet_import

    admin.school(school_id)
    return Response(
        sheet_import.GRAMMAR_TEMPLATE.encode("utf-8-sig"),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="grammar-template.csv"'},
    )


# --- Marathons -------------------------------------------------------------------------------


class MarathonDayIn(BaseModel):
    day: int = Field(ge=1, le=sections.MAX_DAYS)
    title: str = Field(default="", max_length=160)
    tasks: list[dict[str, Any]] = Field(default_factory=list, max_length=10)


class MarathonIn(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(default="", max_length=4000)
    prize: str = Field(default="", max_length=160)
    day_points: int = Field(default=10, ge=0, le=100)
    published: bool = True
    kind: Literal["tasks", "streak", "points", "collection"] = "tasks"
    rules: dict[str, Any] = Field(default_factory=dict)
    days: list[MarathonDayIn] = Field(default_factory=list, max_length=sections.MAX_DAYS)


async def _marathon_out(session: AsyncSession, m: Marathon) -> dict[str, Any]:
    days = list(
        await session.scalars(
            select(MarathonDay).where(MarathonDay.marathon_id == m.id).order_by(MarathonDay.day)
        )
    )
    joined = await session.scalar(
        select(func.count(MarathonEntry.id)).where(MarathonEntry.marathon_id == m.id)
    )
    return {
        "id": m.id,
        "title": m.title,
        "description": m.description,
        "prize": m.prize,
        "day_points": m.day_points,
        "published": m.published,
        "kind": m.kind,
        "rules": m.rules or {},
        "participants": joined or 0,
        "days": [{"day": d.day, "title": d.title, "tasks": d.tasks} for d in days],
    }


async def _save_days(
    session: AsyncSession, school: Teacher, marathon: Marathon, days: list[MarathonDayIn]
) -> None:
    numbers = [d.day for d in days]
    if numbers != list(range(1, len(days) + 1)):
        raise _bad("days must be numbered 1, 2, 3… without gaps")
    set_ids = set(
        await session.scalars(select(PracticeSet.id).where(PracticeSet.teacher_id == school.id))
    )
    cleaned = []
    for d in days:
        try:
            cleaned.append((d, sections.clean_tasks(d.tasks, set_ids)))
        except sections.SectionError as exc:
            raise _bad(f"day {d.day}: {exc}") from exc
    await session.execute(delete(MarathonDay).where(MarathonDay.marathon_id == marathon.id))
    for d, tasks in cleaned:
        session.add(
            MarathonDay(marathon_id=marathon.id, day=d.day, title=d.title.strip(), tasks=tasks)
        )


async def _check_marathon(session: AsyncSession, school: Teacher, body: MarathonIn) -> dict:
    """Rules for the kind; only a tasks marathon needs days written by hand."""
    ids = set(
        await session.scalars(select(Collection.id).where(Collection.teacher_id == school.id))
    )
    try:
        rules = sections.clean_rules(body.kind, body.rules, ids)
    except sections.SectionError as exc:
        raise _bad(str(exc)) from exc
    if body.kind == "tasks" and not body.days:
        raise _bad("add at least one day")
    return rules


@router.get("/schools/{school_id}/marathons")
async def admin_marathons(school_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    rows = await session.scalars(
        select(Marathon)
        .where(Marathon.teacher_id == school.id)
        .order_by(Marathon.position, Marathon.id)
    )
    return [await _marathon_out(session, m) for m in rows]


@router.post("/schools/{school_id}/marathons", status_code=status.HTTP_201_CREATED)
async def add_marathon(school_id: int, body: MarathonIn, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    rules = await _check_marathon(session, school, body)
    last = await session.scalar(
        select(func.max(Marathon.position)).where(Marathon.teacher_id == school.id)
    )
    marathon = Marathon(
        teacher_id=school.id,
        position=(last or 0) + 1,
        **body.model_dump(exclude={"days", "rules"}),
        rules=rules,
    )
    session.add(marathon)
    await session.flush()
    await _save_days(session, school, marathon, body.days if body.kind == "tasks" else [])
    await session.commit()
    await audit.record(
        session, admin.telegram_id, school.id, "content.marathon", f"+ {marathon.title}"
    )
    return await _marathon_out(session, marathon)


@router.put("/schools/{school_id}/marathons/{marathon_id}")
async def edit_marathon(
    school_id: int, marathon_id: int, body: MarathonIn, admin: AdminDep, session: SessionDep
):
    school = admin.school(school_id)
    marathon = await _own(session, Marathon, school, marathon_id)
    rules = await _check_marathon(session, school, body)
    for key, value in body.model_dump(exclude={"days", "rules"}).items():
        setattr(marathon, key, value)
    marathon.rules = rules
    await _save_days(session, school, marathon, body.days if body.kind == "tasks" else [])
    await session.commit()
    return await _marathon_out(session, marathon)


@router.delete(
    "/schools/{school_id}/marathons/{marathon_id}", status_code=status.HTTP_204_NO_CONTENT
)
async def remove_marathon(school_id: int, marathon_id: int, admin: AdminDep, session: SessionDep):
    school = admin.school(school_id)
    await session.delete(await _own(session, Marathon, school, marathon_id))
    await session.commit()


class MarathonTemplateIn(BaseModel):
    template: str
    title: str = Field(default="", max_length=160)


@router.post("/schools/{school_id}/templates/marathon", status_code=status.HTTP_201_CREATED)
async def marathon_from_template(
    school_id: int, body: MarathonTemplateIn, admin: AdminDep, session: SessionDep
):
    admin.school(school_id)  # 404 for another school
    tpl = next((t for t in sections.MARATHON_TEMPLATES if t["key"] == body.template), None)
    if tpl is None:
        raise _bad("unknown template")
    days = [
        MarathonDayIn(
            day=i,
            title=f"Day {i}",
            tasks=[{"kind": "text", "label": label} for label in tpl["tasks"]],
        )
        for i in range(1, tpl["days"] + 1)
    ]
    return await add_marathon(
        school_id,
        MarathonIn(title=body.title or tpl["title"], published=False, days=days),
        admin,
        session,
    )


@router.get("/schools/{school_id}/leaderboard")
async def admin_leaderboard(
    school_id: int, admin: AdminDep, session: SessionDep, period: str = "week"
):
    school = admin.school(school_id)
    if period not in ("week", "month", "all"):
        raise _bad("period: week, month or all")
    return await sections.leaderboard(session, school.id, period, None, limit=100)


# --- the meta lists the panel needs ----------------------------------------------------------


@router.get("/meta")
async def meta(admin: AdminDep):
    return {
        "languages": languages.catalog(),
        "modules": modules.MODULES,
        "always_on": sorted(modules.ALWAYS_ON),
        "skills": list(sections.SKILLS),
        "resource_kinds": list(sections.RESOURCE_KINDS),
    }

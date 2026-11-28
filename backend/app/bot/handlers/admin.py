"""Admin tools inside Telegram: review enrollment requests and manage access.

There is no web admin panel in the MVP. Course content is managed with the CLI
(`python -m app.cli content load ...`), and student access is managed here.
"""

from __future__ import annotations

import html

from aiogram import F, Router
from aiogram.filters import Command, CommandObject
from aiogram.types import CallbackQuery, Message
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.bot.filters import IsAdmin
from app.bot.keyboards import ReviewCallback, review_keyboard
from app.bot.notify import approval_text, format_request, notify_student
from app.bot.texts import t
from app.core.security import TelegramUser
from app.models import Course, Enrollment, EnrollmentRequest, RequestStatus, Teacher, User
from app.services import app_access, enrollments
from app.services.access import enrollment_is_active
from app.services.users import get_by_telegram_id, upsert_telegram_user
from app.services.videos import (
    attach_telegram_video,
    detach_video,
    find_lesson,
    parse_caption,
)

router = Router(name="admin")
router.message.filter(IsAdmin())
router.callback_query.filter(IsAdmin())

HELP = (
    "<b>Admin buyruqlari</b>\n\n"
    "/requests — kutilayotgan so'rovlar\n"
    "/grant <code>telegram_id kurs_slug [kun]</code> — kursga kirish berish\n"
    "/revoke <code>telegram_id kurs_slug</code> — kirishni yopish\n"
    "/student <code>telegram_id</code> — o'quvchi haqida\n"
    "/courses — kurslar ro'yxati\n"
    "/stats — umumiy statistika\n\n"
    "<b>Video qo'shish</b>\n"
    "Videoni botga yuboring va izohiga darsni yozing:\n"
    "<code>kurs_slug unit dars</code>, masalan <code>enterprise-a2 3 3</code>\n"
    "/removevideo <code>kurs_slug unit dars</code> — videoni olib tashlash"
)

VIDEO_HELP = (
    "Videoni qaysi darsga biriktirishni izohga yozing:\n"
    "<code>kurs_slug unit dars</code>\n\n"
    "Masalan: <code>enterprise-a2 3 3</code> → Enterprise A2, 3-bo'lim, 3-dars.\n"
    "Kurs slug'larini /courses buyrug'i ko'rsatadi."
)


async def _admin_user(
    session: AsyncSession, event: Message | CallbackQuery, teacher: Teacher
) -> User:
    tg = event.from_user
    assert tg is not None  # guaranteed by IsAdmin
    return await upsert_telegram_user(
        session, TelegramUser(id=tg.id, first_name=tg.first_name, username=tg.username), teacher
    )


async def _student(session: AsyncSession, teacher: Teacher, telegram_id: int) -> User | None:
    """A student of this school only: admins never see other teachers' students."""
    student = await get_by_telegram_id(session, telegram_id)
    return student if student is not None and student.teacher_id == teacher.id else None


@router.message(Command("admin", "help"))
async def cmd_help(message: Message) -> None:
    await message.answer(HELP)


@router.message(Command("requests"))
async def cmd_requests(message: Message, session: AsyncSession, teacher: Teacher) -> None:
    pending = await enrollments.list_pending(session, teacher.id)
    waiting = await app_access.pending_users(session, teacher.id)
    if not pending and not waiting:
        await message.answer("Kutilayotgan so'rovlar yo'q ✅")
        return
    for user in waiting:
        sent = await message.answer(
            app_access.request_text(user), reply_markup=app_access.review_keyboard(user.id)
        )
        # Keep this copy too, so it is updated when someone decides.
        user.access_messages = [*(user.access_messages or []), [sent.chat.id, sent.message_id]]
    await session.commit()
    for request in pending:
        await message.answer(format_request(request), reply_markup=review_keyboard(request.id))


@router.callback_query(app_access.AccessCallback.filter())
async def on_access_decision(
    callback: CallbackQuery,
    callback_data: app_access.AccessCallback,
    session: AsyncSession,
    teacher: Teacher,
) -> None:
    admin = await _admin_user(session, callback, teacher)
    student = await session.get(User, callback_data.user_id)
    if student is None or student.teacher_id != teacher.id:
        await callback.answer("O'quvchi topilmadi", show_alert=True)
        return
    approve = callback_data.action == "approve"
    done = await app_access.decide(session, student, admin, approve, callback.bot)
    if not done:
        await callback.answer("Bu so'rov allaqachon ko'rib chiqilgan", show_alert=True)
        return
    await callback.answer("Qabul qilindi ✅" if approve else "Rad etildi")


@router.message(Command("remove"))
async def cmd_remove_access(
    message: Message, command: CommandObject, session: AsyncSession, teacher: Teacher
) -> None:
    """/remove <telegram id | @username> — close the app for a student."""
    target = (command.args or "").strip()
    if not target:
        await message.answer(
            "Foydalanish: <code>/remove 123456789</code> yoki <code>/remove @username</code>"
        )
        return
    if target.startswith("@"):
        student = await session.scalar(
            select(User).where(User.username == target[1:], User.teacher_id == teacher.id)
        )
    elif target.isdigit():
        student = await _student(session, teacher, int(target))
    else:
        student = None
    if student is None:
        await message.answer("O'quvchi topilmadi.")
        return
    admin = await _admin_user(session, message, teacher)
    await app_access.revoke(session, student, admin, message.bot)
    await message.answer(f"🚫 {student.display_name or target} uchun ilova yopildi.")


@router.callback_query(ReviewCallback.filter(F.action == "approve"))
async def on_approve(
    callback: CallbackQuery, callback_data: ReviewCallback, session: AsyncSession, teacher: Teacher
) -> None:
    admin = await _admin_user(session, callback, teacher)
    request = await enrollments.get_request(session, callback_data.request_id)
    if (
        request is None
        or request.status != RequestStatus.PENDING
        or request.course.teacher_id != teacher.id
    ):
        await callback.answer("So'rov allaqachon ko'rib chiqilgan", show_alert=True)
        return
    student, course = request.user, request.course
    enrollment = await enrollments.grant(
        session, student, course, callback_data.days or None, granted_by=admin
    )
    until = f"{enrollment.expires_at:%d.%m.%Y} gacha" if enrollment.expires_at else "cheksiz"
    if isinstance(callback.message, Message):
        await callback.message.edit_text(
            f"{callback.message.html_text}\n\n✅ <b>Tasdiqlandi</b> ({until})"
        )
    await callback.answer("Tasdiqlandi")
    await notify_student(callback.bot, student, approval_text(student, course.title, enrollment))


@router.callback_query(ReviewCallback.filter(F.action == "reject"))
async def on_reject(
    callback: CallbackQuery, callback_data: ReviewCallback, session: AsyncSession, teacher: Teacher
) -> None:
    admin = await _admin_user(session, callback, teacher)
    request = await enrollments.get_request(session, callback_data.request_id)
    if (
        request is None
        or request.status != RequestStatus.PENDING
        or request.course.teacher_id != teacher.id
    ):
        await callback.answer("So'rov allaqachon ko'rib chiqilgan", show_alert=True)
        return
    await enrollments.reject(session, request, admin)
    if isinstance(callback.message, Message):
        await callback.message.edit_text(f"{callback.message.html_text}\n\n❌ <b>Rad etildi</b>")
    await callback.answer("Rad etildi")
    student = request.user
    await notify_student(
        callback.bot,
        student,
        t("rejected", student.language, course=html.escape(request.course.title)),
    )


async def _parse_target(
    message: Message, command: CommandObject, session: AsyncSession, teacher: Teacher, usage: str
) -> tuple[User, Course, list[str]] | None:
    args = (command.args or "").split()
    if len(args) < 2 or not args[0].isdigit():
        await message.answer(f"Foydalanish: <code>{usage}</code>")
        return None
    student = await _student(session, teacher, int(args[0]))
    if student is None:
        await message.answer("O'quvchi topilmadi. U avval botga /start bosishi kerak.")
        return None
    course = await session.scalar(
        select(Course).where(Course.slug == args[1], Course.teacher_id == teacher.id)
    )
    if course is None:
        await message.answer("Kurs topilmadi. /courses buyrug'i bilan slug'ni tekshiring.")
        return None
    return student, course, args[2:]


@router.message(Command("grant"))
async def cmd_grant(
    message: Message, command: CommandObject, session: AsyncSession, teacher: Teacher
) -> None:
    target = await _parse_target(
        message, command, session, teacher, "/grant 123456789 enterprise-a2 90"
    )
    if target is None:
        return
    student, course, rest = target
    days = int(rest[0]) if rest and rest[0].isdigit() and int(rest[0]) > 0 else None
    admin = await _admin_user(session, message, teacher)
    enrollment = await enrollments.grant(session, student, course, days, granted_by=admin)
    await message.answer(
        f"✅ {html.escape(student.full_name)} → <b>{html.escape(course.title)}</b>"
    )
    await notify_student(message.bot, student, approval_text(student, course.title, enrollment))


@router.message(Command("revoke"))
async def cmd_revoke(
    message: Message, command: CommandObject, session: AsyncSession, teacher: Teacher
) -> None:
    target = await _parse_target(
        message, command, session, teacher, "/revoke 123456789 enterprise-a2"
    )
    if target is None:
        return
    student, course, _ = target
    if await enrollments.revoke(session, student, course):
        await message.answer("🔒 Kirish yopildi.")
        await notify_student(
            message.bot,
            student,
            t("revoked", student.language, course=html.escape(course.title)),
        )
    else:
        await message.answer("Bu o'quvchida ushbu kursga faol kirish yo'q.")


@router.message(Command("student"))
async def cmd_student(
    message: Message, command: CommandObject, session: AsyncSession, teacher: Teacher
) -> None:
    arg = (command.args or "").strip()
    if not arg.isdigit():
        await message.answer("Foydalanish: <code>/student 123456789</code>")
        return
    student = await _student(session, teacher, int(arg))
    if student is None:
        await message.answer("O'quvchi topilmadi.")
        return
    rows = await session.execute(
        select(Enrollment, Course).join(Course).where(Enrollment.user_id == student.id)
    )
    lines = [
        f"• {html.escape(course.title)} — "
        f"{'faol' if enrollment_is_active(e) else e.status}"
        f"{f' ({e.expires_at:%d.%m.%Y} gacha)' if e.expires_at else ''}"
        for e, course in rows
    ]
    await message.answer(
        f"👤 <b>{html.escape(student.full_name)}</b> (<code>{student.telegram_id}</code>)\n"
        + ("\n".join(lines) if lines else "Kurslar yo'q")
    )


@router.message(Command("courses"))
async def cmd_courses(message: Message, session: AsyncSession, teacher: Teacher) -> None:
    courses = await session.scalars(
        select(Course).where(Course.teacher_id == teacher.id).order_by(Course.position, Course.id)
    )
    lines = [
        f"{'🟢' if c.is_published else '⚪️'} <code>{c.slug}</code> — {html.escape(c.title)} "
        f"({c.access})"
        for c in courses
    ]
    await message.answer("\n".join(lines) or "Kurslar hali yuklanmagan.")


@router.message(Command("stats"))
async def cmd_stats(message: Message, session: AsyncSession, teacher: Teacher) -> None:
    users = await session.scalar(select(func.count(User.id)).where(User.teacher_id == teacher.id))
    enrolled = await session.scalar(
        select(func.count(func.distinct(Enrollment.user_id)))
        .join(Course, Course.id == Enrollment.course_id)
        .where(Course.teacher_id == teacher.id)
    )
    pending = await session.scalar(
        select(func.count(EnrollmentRequest.id))
        .join(Course, Course.id == EnrollmentRequest.course_id)
        .where(EnrollmentRequest.status == RequestStatus.PENDING, Course.teacher_id == teacher.id)
    )
    await message.answer(
        f"👥 Foydalanuvchilar: <b>{users}</b>\n"
        f"🎓 Kursga yozilganlar: <b>{enrolled}</b>\n"
        f"⏳ Kutilayotgan so'rovlar: <b>{pending}</b>"
    )


@router.message(F.video | F.document.mime_type.startswith("video/"))
async def on_lesson_video(message: Message, session: AsyncSession, teacher: Teacher) -> None:
    """Attach a video sent by an admin to the lesson named in its caption."""
    address = parse_caption(message.caption)
    if address is None:
        await message.reply("❗️ " + VIDEO_HELP)
        return
    lesson = await find_lesson(session, address, teacher.id)
    if lesson is None:
        await message.reply(
            f"Dars topilmadi: <code>{html.escape(str(address))}</code>\n\n{VIDEO_HELP}"
        )
        return

    if message.video is not None:
        file_id, duration = message.video.file_id, message.video.duration
    else:
        assert message.document is not None
        file_id, duration = message.document.file_id, 0

    await attach_telegram_video(session, lesson, file_id, duration)
    minutes, seconds = divmod(duration, 60)
    length = f" ({minutes}:{seconds:02d})" if duration else ""
    await message.reply(
        f"✅ Video biriktirildi\n"
        f"📚 <code>{html.escape(str(address))}</code> — {html.escape(lesson.title)}{length}\n\n"
        "O'quvchilar uni Mini App'dagi \"Videoni ko'rish\" tugmasi orqali oladi."
    )


@router.message(Command("removevideo"))
async def cmd_remove_video(
    message: Message, command: CommandObject, session: AsyncSession, teacher: Teacher
) -> None:
    address = parse_caption(command.args)
    lesson = await find_lesson(session, address, teacher.id) if address else None
    if lesson is None:
        await message.answer("Foydalanish: <code>/removevideo enterprise-a2 3 3</code>")
        return
    await detach_video(session, lesson)
    await message.answer(f"🗑 Video olib tashlandi: {html.escape(lesson.title)}")

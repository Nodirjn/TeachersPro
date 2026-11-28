"""Course certificates: a PDF with the student's name, issued when a course is finished."""

from __future__ import annotations

import io
import secrets
import unicodedata
from datetime import datetime

from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4, landscape
from reportlab.pdfgen import canvas
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Certificate, Course, User
from app.services import teachers
from app.services.access import build_outline

BRAND = HexColor("#6236b3")
BRAND_SOFT = HexColor("#ebe2fb")
INK = HexColor("#261c3c")
INK_SOFT = HexColor("#6b6082")


class NotFinished(Exception):
    pass


def _latin(text: str) -> str:
    """The PDF uses the built-in Helvetica: plain apostrophes and Latin-1."""
    text = (
        text.replace("ʻ", "'")
        .replace("ʼ", "'")
        .replace("‘", "'")
        .replace("’", "'")
        .replace("“", '"')
        .replace("”", '"')
        .replace("—", "-")
        .replace("–", "-")
    )
    text = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in text if ord(ch) < 256 and not unicodedata.combining(ch))


async def finished(session: AsyncSession, user: User, course: Course) -> bool:
    outline = await build_outline(session, user, course)
    return outline.total > 0 and outline.completed >= outline.total


async def issue(session: AsyncSession, user: User, course: Course) -> Certificate:
    """The student's certificate for a finished course (made once, then kept)."""
    existing = await session.scalar(
        select(Certificate).where(
            Certificate.user_id == user.id, Certificate.course_id == course.id
        )
    )
    if existing is not None:
        return existing
    if not await finished(session, user, course):
        raise NotFinished
    teacher = await teachers.teacher_of(session, user)
    cert = Certificate(
        user_id=user.id,
        course_id=course.id,
        code=secrets.token_hex(4).upper(),
        student_name=user.display_name or user.full_name or str(user.telegram_id),
        course_title=course.title,
        school_name=teacher.name,
    )
    session.add(cert)
    try:
        await session.commit()
    except IntegrityError:  # issued at the same moment by another request
        await session.rollback()
        existing = await session.scalar(
            select(Certificate).where(
                Certificate.user_id == user.id, Certificate.course_id == course.id
            )
        )
        assert existing is not None
        return existing
    await session.refresh(cert)
    return cert


def render_pdf(cert: Certificate) -> bytes:
    buffer = io.BytesIO()
    width, height = landscape(A4)
    pdf = canvas.Canvas(buffer, pagesize=(width, height))
    pdf.setTitle(_latin(f"Certificate - {cert.student_name}"))

    # Frame
    pdf.setFillColor(BRAND_SOFT)
    pdf.rect(0, 0, width, height, fill=1, stroke=0)
    pdf.setFillColor(HexColor("#ffffff"))
    pdf.roundRect(28, 28, width - 56, height - 56, 18, fill=1, stroke=0)
    pdf.setStrokeColor(BRAND)
    pdf.setLineWidth(2)
    pdf.roundRect(44, 44, width - 88, height - 88, 12, fill=0, stroke=1)

    center = width / 2
    pdf.setFillColor(BRAND)
    pdf.setFont("Helvetica-Bold", 14)
    pdf.drawCentredString(center, height - 110, _latin(cert.school_name).upper())
    pdf.setFont("Helvetica-Bold", 40)
    pdf.setFillColor(INK)
    pdf.drawCentredString(center, height - 170, "CERTIFICATE")
    pdf.setFont("Helvetica", 16)
    pdf.setFillColor(INK_SOFT)
    pdf.drawCentredString(center, height - 198, "OF COMPLETION")

    pdf.setFont("Helvetica", 14)
    pdf.drawCentredString(center, height - 250, "This certificate is proudly presented to")
    name = _latin(cert.student_name)
    size = 34 if len(name) <= 28 else 26
    pdf.setFont("Helvetica-Bold", size)
    pdf.setFillColor(BRAND)
    pdf.drawCentredString(center, height - 300, name)
    pdf.setStrokeColor(BRAND_SOFT)
    pdf.setLineWidth(1.5)
    pdf.line(center - 220, height - 315, center + 220, height - 315)

    pdf.setFont("Helvetica", 14)
    pdf.setFillColor(INK_SOFT)
    pdf.drawCentredString(center, height - 350, "for successfully completing the course")
    pdf.setFont("Helvetica-Bold", 22)
    pdf.setFillColor(INK)
    pdf.drawCentredString(center, height - 382, _latin(cert.course_title))

    issued: datetime = cert.created_at
    pdf.setFont("Helvetica", 11)
    pdf.setFillColor(INK_SOFT)
    pdf.drawString(90, 88, f"Date: {issued:%d.%m.%Y}" if issued else "")
    pdf.drawRightString(width - 90, 88, f"Certificate ID: {cert.code}")
    pdf.setFont("Helvetica-Bold", 12)
    pdf.setFillColor(INK)
    pdf.drawCentredString(center, 100, _latin(cert.school_name))
    pdf.setFont("Helvetica", 10)
    pdf.setFillColor(INK_SOFT)
    pdf.drawCentredString(center, 86, "Teacher")
    pdf.showPage()
    pdf.save()
    return buffer.getvalue()

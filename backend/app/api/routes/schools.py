"""Public files of a school (its logo for the Mini App header)."""

from fastapi import APIRouter, HTTPException, status
from fastapi.responses import FileResponse
from sqlalchemy import select

from app.api.deps import SessionDep, SettingsDep
from app.models import Teacher
from app.services import branding

router = APIRouter(prefix="/schools", tags=["schools"])


@router.get("/{slug}/logo")
async def school_logo(slug: str, session: SessionDep, settings: SettingsDep):
    teacher = await session.scalar(select(Teacher).where(Teacher.slug == slug))
    path = branding.logo_path(teacher, settings) if teacher else None
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No logo")
    # The URL carries the logo key, so a new logo gets a new URL.
    return FileResponse(
        path, media_type="image/png", headers={"Cache-Control": "public, max-age=604800"}
    )

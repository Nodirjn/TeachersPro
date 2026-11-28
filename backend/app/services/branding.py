"""How a school looks in the Mini App: its title, tagline, colour and logo."""

from __future__ import annotations

import io
import secrets
from pathlib import Path
from typing import Any

from app.core.config import Settings
from app.models import Teacher

COLORS = ("violet", "indigo", "blue", "teal", "emerald", "orange", "rose", "slate")
LOGO_SIZE = 256
LOGO_MAX_BYTES = 5 * 1024 * 1024


class BrandingError(ValueError):
    pass


def _dir(settings: Settings) -> Path:
    path = Path(settings.reading_dir) / "_branding"  # same persistent volume as reading PDFs
    path.mkdir(parents=True, exist_ok=True)
    return path


def logo_path(teacher: Teacher, settings: Settings) -> Path | None:
    if not teacher.logo_key:
        return None
    path = _dir(settings) / f"{teacher.logo_key}.png"
    return path if path.exists() else None


def store_logo(teacher: Teacher, data: bytes, settings: Settings) -> None:
    """Square-crop, shrink and save as PNG. The key changes so caches refresh."""
    from PIL import Image, UnidentifiedImageError

    if len(data) > LOGO_MAX_BYTES:
        raise BrandingError("Rasm 5 MB dan katta")
    try:
        image = Image.open(io.BytesIO(data))
        image.load()
    except (UnidentifiedImageError, OSError) as exc:
        raise BrandingError("Bu rasm emas (PNG yoki JPG yuboring)") from exc
    image = image.convert("RGBA")  # type: ignore[assignment]
    side = min(image.size)
    left, top = (image.width - side) // 2, (image.height - side) // 2
    image = image.crop((left, top, left + side, top + side)).resize(  # type: ignore[assignment]
        (LOGO_SIZE, LOGO_SIZE), Image.Resampling.LANCZOS
    )
    remove_logo(teacher, settings)
    teacher.logo_key = f"{teacher.id}-{secrets.token_hex(4)}"
    image.save(_dir(settings) / f"{teacher.logo_key}.png", "PNG", optimize=True)


def remove_logo(teacher: Teacher, settings: Settings) -> None:
    if path := logo_path(teacher, settings):
        path.unlink(missing_ok=True)
    teacher.logo_key = ""


def out(teacher: Teacher, api_prefix: str = "/api/v1") -> dict[str, Any]:
    return {
        "app_title": teacher.app_title,
        "tagline": teacher.tagline,
        "brand_color": teacher.brand_color if teacher.brand_color in COLORS else "violet",
        "logo_url": f"{api_prefix}/schools/{teacher.slug}/logo?v={teacher.logo_key}"
        if teacher.logo_key
        else None,
    }

"""Signed access to private media: Mux video playback and DigitalOcean Spaces files."""

from __future__ import annotations

import base64
import time
from functools import lru_cache
from typing import Any

import jwt

from app.core.config import Settings
from app.models import Lesson, VideoProvider


class MediaNotConfigured(Exception):
    pass


def playback_for(lesson: Lesson, settings: Settings) -> dict[str, Any] | None:
    if not lesson.video_id or lesson.video_provider == VideoProvider.NONE:
        return None
    if lesson.video_provider == VideoProvider.YOUTUBE:
        return {"provider": "youtube", "video_id": lesson.video_id}
    if lesson.video_provider == VideoProvider.TELEGRAM:
        # The file_id stays on the server; the bot sends the video on request.
        return {"provider": "telegram"}
    if lesson.video_provider == VideoProvider.MUX:
        return {
            "provider": "mux",
            "playback_id": lesson.video_id,
            "token": sign_mux_playback(lesson.video_id, settings),
        }
    return None


def sign_mux_playback(playback_id: str, settings: Settings) -> str:
    """Short-lived JWT for a Mux signed playback ID.

    https://docs.mux.com/guides/secure-video-playback
    """
    if not settings.mux_signing_key_id or not settings.mux_signing_private_key:
        raise MediaNotConfigured("Mux signing key is not configured")
    private_key = base64.b64decode(settings.mux_signing_private_key)
    payload = {
        "sub": playback_id,
        "aud": "v",
        "exp": int(time.time()) + settings.video_token_ttl_seconds,
        "kid": settings.mux_signing_key_id,
    }
    return jwt.encode(
        payload, private_key, algorithm="RS256", headers={"kid": settings.mux_signing_key_id}
    )


@lru_cache
def _s3_client(endpoint: str, region: str, key: str, secret: str) -> Any:
    import boto3  # imported lazily: only needed when worksheets are served

    return boto3.client(
        "s3",
        endpoint_url=endpoint,
        region_name=region,
        aws_access_key_id=key,
        aws_secret_access_key=secret,
    )


def presigned_file_url(file_key: str, settings: Settings) -> str:
    if not (settings.s3_endpoint_url and settings.s3_bucket and settings.s3_access_key):
        raise MediaNotConfigured("Object storage is not configured")
    client = _s3_client(
        settings.s3_endpoint_url, settings.s3_region, settings.s3_access_key, settings.s3_secret_key
    )
    return str(
        client.generate_presigned_url(
            "get_object",
            Params={"Bucket": settings.s3_bucket, "Key": file_key},
            ExpiresIn=settings.file_url_ttl_seconds,
        )
    )

"""Telegram Mini App `initData` validation and API access tokens.

Validation follows the official algorithm:
https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
"""

from __future__ import annotations

import hashlib
import hmac
import json
import time
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qsl

import jwt


class InvalidInitData(Exception):
    """Raised when Telegram `initData` is malformed, forged or expired."""


@dataclass(frozen=True, slots=True)
class TelegramUser:
    id: int
    first_name: str
    last_name: str | None = None
    username: str | None = None
    language_code: str | None = None
    photo_url: str | None = None


def validate_init_data(init_data: str, bot_token: str, max_age_seconds: int) -> TelegramUser:
    if not init_data or not bot_token:
        raise InvalidInitData("init data or bot token is empty")

    pairs = dict(parse_qsl(init_data, keep_blank_values=True, strict_parsing=False))
    received_hash = pairs.pop("hash", None)
    if not received_hash:
        raise InvalidInitData("hash is missing")

    data_check_string = "\n".join(f"{key}={pairs[key]}" for key in sorted(pairs))
    secret_key = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    expected_hash = hmac.new(secret_key, data_check_string.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected_hash, received_hash):
        raise InvalidInitData("hash mismatch")

    try:
        auth_date = int(pairs.get("auth_date", "0"))
    except ValueError as exc:
        raise InvalidInitData("auth_date is invalid") from exc
    if max_age_seconds and time.time() - auth_date > max_age_seconds:
        raise InvalidInitData("init data is expired")

    try:
        raw_user = json.loads(pairs["user"])
        return TelegramUser(
            id=int(raw_user["id"]),
            first_name=raw_user.get("first_name", ""),
            last_name=raw_user.get("last_name"),
            username=raw_user.get("username"),
            language_code=raw_user.get("language_code"),
            photo_url=raw_user.get("photo_url"),
        )
    except (KeyError, ValueError, TypeError) as exc:
        raise InvalidInitData("user payload is invalid") from exc


def validate_login_widget(
    data: dict[str, object], bot_token: str, max_age_seconds: int
) -> TelegramUser:
    """Data from the Telegram Login Widget (used by the web admin panel).

    https://core.telegram.org/widgets/login#checking-authorization
    """
    if not bot_token:
        raise InvalidInitData("bot token is empty")
    fields = {k: str(v) for k, v in data.items() if v is not None and k != "hash"}
    received_hash = str(data.get("hash") or "")
    if not received_hash or "id" not in fields:
        raise InvalidInitData("hash or id is missing")
    check = "\n".join(f"{k}={fields[k]}" for k in sorted(fields))
    secret_key = hashlib.sha256(bot_token.encode()).digest()
    expected = hmac.new(secret_key, check.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, received_hash):
        raise InvalidInitData("hash mismatch")
    try:
        auth_date = int(fields.get("auth_date", "0"))
        user_id = int(fields["id"])
    except ValueError as exc:
        raise InvalidInitData("auth_date or id is invalid") from exc
    if max_age_seconds and time.time() - auth_date > max_age_seconds:
        raise InvalidInitData("login data is expired")
    return TelegramUser(
        id=user_id,
        first_name=fields.get("first_name", ""),
        last_name=fields.get("last_name"),
        username=fields.get("username"),
        photo_url=fields.get("photo_url"),
    )


ADMIN_KIND = "admin"


def create_admin_token(telegram_id: int, secret: str, ttl_minutes: int) -> str:
    """A web admin panel session. Mini App tokens can't be used there, and back."""
    now = datetime.now(UTC)
    payload = {
        "sub": str(telegram_id),
        "kind": ADMIN_KIND,
        "iat": now,
        "exp": now + timedelta(minutes=ttl_minutes),
    }
    return jwt.encode(payload, secret, algorithm="HS256")


def decode_admin_token(token: str, secret: str) -> int:
    payload = jwt.decode(token, secret, algorithms=["HS256"])
    if payload.get("kind") != ADMIN_KIND:
        raise jwt.InvalidTokenError("not an admin token")
    return int(payload["sub"])


def create_access_token(user_id: int, secret: str, ttl_minutes: int) -> str:
    now = datetime.now(UTC)
    payload = {"sub": str(user_id), "iat": now, "exp": now + timedelta(minutes=ttl_minutes)}
    return jwt.encode(payload, secret, algorithm="HS256")


def decode_access_token(token: str, secret: str) -> int:
    payload = jwt.decode(token, secret, algorithms=["HS256"])
    if payload.get("kind"):  # an admin panel token is not a Mini App token
        raise jwt.InvalidTokenError("not a Mini App token")
    return int(payload["sub"])

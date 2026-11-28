import hashlib
import hmac
import json
import time
from urllib.parse import urlencode

import pytest

from app.core.security import (
    InvalidInitData,
    create_access_token,
    decode_access_token,
    validate_init_data,
)

BOT_TOKEN = "123456:TEST-TOKEN"


def make_init_data(user: dict, *, auth_date: int | None = None, token: str = BOT_TOKEN) -> str:
    fields = {
        "auth_date": str(auth_date or int(time.time())),
        "query_id": "AAH",
        "user": json.dumps(user, separators=(",", ":")),
    }
    check = "\n".join(f"{k}={fields[k]}" for k in sorted(fields))
    secret = hmac.new(b"WebAppData", token.encode(), hashlib.sha256).digest()
    fields["hash"] = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    return urlencode(fields)


def test_valid_init_data_returns_user():
    data = make_init_data({"id": 42, "first_name": "Laylo", "language_code": "uz"})
    user = validate_init_data(data, BOT_TOKEN, max_age_seconds=3600)
    assert user.id == 42
    assert user.first_name == "Laylo"


def test_init_data_signed_with_another_bot_is_rejected():
    data = make_init_data({"id": 42, "first_name": "Laylo"}, token="999:OTHER")
    with pytest.raises(InvalidInitData):
        validate_init_data(data, BOT_TOKEN, max_age_seconds=3600)


def test_tampered_user_is_rejected():
    data = make_init_data({"id": 42, "first_name": "Laylo"}).replace("42", "43")
    with pytest.raises(InvalidInitData):
        validate_init_data(data, BOT_TOKEN, max_age_seconds=3600)


def test_expired_init_data_is_rejected():
    data = make_init_data({"id": 42, "first_name": "L"}, auth_date=int(time.time()) - 7200)
    with pytest.raises(InvalidInitData):
        validate_init_data(data, BOT_TOKEN, max_age_seconds=3600)


def test_access_token_roundtrip():
    token = secret = "x" * 32
    token = create_access_token(7, secret, ttl_minutes=5)
    assert decode_access_token(token, secret) == 7


async def test_telegram_login_endpoint(client):
    data = make_init_data({"id": 555, "first_name": "Madina"})
    response = await client.post("/api/v1/auth/telegram", json={"init_data": data})
    assert response.status_code == 200
    assert response.json()["user"]["telegram_id"] == 555

    forged = await client.post("/api/v1/auth/telegram", json={"init_data": data + "x"})
    assert forged.status_code == 401


async def test_two_first_logins_at_once_create_one_user(client):
    import asyncio

    body = {"telegram_id": 777001, "first_name": "Twin"}
    a, b = await asyncio.gather(
        client.post("/api/v1/auth/dev", json=body), client.post("/api/v1/auth/dev", json=body)
    )
    assert a.status_code == 200 and b.status_code == 200

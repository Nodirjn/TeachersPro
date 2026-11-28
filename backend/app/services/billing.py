"""Billing: what a school has paid for, and what that unlocks.

Products
- ``setup``    one-time fee; includes the first platform month(s).
- ``platform`` monthly; without it the school's app is closed to students.
- ``ai``       monthly add-on; without it only the AI features stop.

Rules (industry-standard dunning)
- Each product has ``paid_until``. Its state is computed from the clock, never stored:
  ``active`` → (paid_until passes) → ``grace`` for N days → ``suspended``.
- Suspension never deletes data: paying again reopens everything at once.
- AI is off whenever the platform is not active/grace.
- The platform's own school (``billing_exempt``) is always active.

Payments
- ``mock`` mode simulates a card processor (Payme-like) with test cards, so the whole
  flow can be tried without real money. Card ``8600 0000 0000 0001`` succeeds,
  ``…0002`` is declined (insufficient funds), ``…0003`` fails (expired card).
- A bank/card transfer can be reported with a receipt note; an owner confirms it.
- To use a real processor later, replace ``charge_card`` only.

Test clock
- Outside production an owner can move the platform clock forward (``clock_offset_days``)
  to see reminders, grace and suspension without waiting a month.
"""

from __future__ import annotations

import math
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.time import as_utc, utcnow
from app.models import Invoice, PlatformSetting, Subscription, Teacher

PRODUCTS = ("setup", "platform", "ai")
MONTH = timedelta(days=30)
TEST_CARDS = {
    "8600000000000001": None,  # success
    "8600000000000002": "insufficient_funds",
    "8600000000000003": "card_expired",
}


class BillingError(ValueError):
    pass


# --- the clock -------------------------------------------------------------------------------


async def clock_offset_days(session: AsyncSession) -> int:
    row = await session.get(PlatformSetting, "clock")
    return int((row.value or {}).get("offset_days", 0)) if row else 0


async def now(session: AsyncSession, settings: Settings | None = None) -> datetime:
    """The billing clock: real time, plus the owner's test offset outside production."""
    settings = settings or get_settings()
    if settings.is_production:
        return utcnow()
    return utcnow() + timedelta(days=await clock_offset_days(session))


async def set_clock_offset(session: AsyncSession, days: int, settings: Settings) -> None:
    if settings.is_production:
        raise BillingError("the test clock is not available in production")
    if not -400 <= days <= 400:
        raise BillingError("offset must be within ±400 days")
    row = await session.get(PlatformSetting, "clock")
    if row is None:
        row = PlatformSetting(key="clock", value={})
        session.add(row)
    row.value = {"offset_days": days}
    await session.commit()


# --- prices ----------------------------------------------------------------------------------


def prices(settings: Settings) -> dict[str, int]:
    return {
        "setup": settings.price_setup_usd,
        "platform": settings.price_platform_usd,
        "ai": settings.price_ai_usd,
    }


def amount_cents(product: str, months: int, settings: Settings) -> int:
    if product == "setup":
        return settings.price_setup_usd * 100
    base = prices(settings)[product] * 100 * months
    # Paying ahead: 6 months 10 % off, 12 months 20 % off.
    discount = 20 if months >= 12 else 10 if months >= 6 else 0
    return base * (100 - discount) // 100


# --- state -----------------------------------------------------------------------------------


@dataclass
class ProductState:
    state: str  # active | grace | suspended | unpaid | off | exempt
    paid_until: datetime | None
    days_left: int | None  # until paid_until (negative = days overdue)
    grace_ends: datetime | None

    @property
    def usable(self) -> bool:
        return self.state in ("active", "grace", "exempt")

    def out(self) -> dict[str, Any]:
        return {
            "state": self.state,
            "usable": self.usable,
            "paid_until": self.paid_until.isoformat() if self.paid_until else None,
            "days_left": self.days_left,
            "grace_ends": self.grace_ends.isoformat() if self.grace_ends else None,
        }


async def _subscription(session: AsyncSession, teacher_id: int, product: str) -> Subscription:
    sub = await session.scalar(
        select(Subscription).where(
            Subscription.teacher_id == teacher_id, Subscription.product == product
        )
    )
    if sub is None:
        sub = Subscription(teacher_id=teacher_id, product=product, enabled=product == "platform")
        session.add(sub)
        await session.flush()
    return sub


def _state(paid_until: datetime | None, at: datetime, grace_days: int) -> ProductState:
    if paid_until is None:
        return ProductState("unpaid", None, None, None)
    paid_until = as_utc(paid_until)
    grace_ends = paid_until + timedelta(days=grace_days)
    # Whole days, rounded up: "1 day left" until the very last hour.
    seconds = (paid_until - at).total_seconds()
    days_left = math.ceil(seconds / 86400) if seconds >= 0 else -math.ceil(-seconds / 86400)
    if at <= paid_until:
        return ProductState("active", paid_until, days_left, grace_ends)
    if at <= grace_ends:
        return ProductState("grace", paid_until, days_left, grace_ends)
    return ProductState("suspended", paid_until, days_left, grace_ends)


async def setup_paid(session: AsyncSession, teacher: Teacher) -> bool:
    if teacher.billing_exempt:
        return True
    return bool(
        await session.scalar(
            select(Invoice.id).where(
                Invoice.teacher_id == teacher.id,
                Invoice.product == "setup",
                Invoice.status == "paid",
            )
        )
    )


async def entitlements(
    session: AsyncSession, teacher: Teacher, settings: Settings | None = None
) -> dict[str, ProductState]:
    """The state of each product for this school right now."""
    settings = settings or get_settings()
    at = await now(session, settings)
    if teacher.billing_exempt:
        exempt = ProductState("exempt", None, None, None)
        return {"platform": exempt, "ai": exempt}
    platform_sub = await _subscription(session, teacher.id, "platform")
    ai_sub = await _subscription(session, teacher.id, "ai")
    platform = _state(platform_sub.paid_until, at, settings.billing_grace_days)
    if not ai_sub.enabled:
        ai = ProductState("off", ai_sub.paid_until, None, None)
    elif not platform.usable:
        ai = ProductState("suspended", ai_sub.paid_until, None, None)
    else:
        ai = _state(ai_sub.paid_until, at, settings.billing_grace_days)
    return {"platform": platform, "ai": ai}


async def platform_open(session: AsyncSession, teacher: Teacher) -> bool:
    return (await entitlements(session, teacher))["platform"].usable


async def ai_available(session: AsyncSession, teacher: Teacher) -> bool:
    return (await entitlements(session, teacher))["ai"].usable


# --- invoices --------------------------------------------------------------------------------


def _number() -> str:
    return f"INV-{secrets.token_hex(4).upper()}"


async def create_invoice(
    session: AsyncSession, teacher: Teacher, product: str, months: int, settings: Settings
) -> Invoice:
    if product not in PRODUCTS:
        raise BillingError("unknown product")
    if teacher.billing_exempt:
        raise BillingError("this school is not billed")
    if product == "setup":
        if await setup_paid(session, teacher):
            raise BillingError("the setup fee is already paid")
        months = 0
    else:
        if months not in (1, 3, 6, 12):
            raise BillingError("months must be 1, 3, 6 or 12")
        if not await setup_paid(session, teacher):
            raise BillingError("pay the setup fee first")
    # One open invoice per product: reuse it instead of piling up duplicates.
    existing = await session.scalar(
        select(Invoice).where(
            Invoice.teacher_id == teacher.id,
            Invoice.product == product,
            Invoice.status.in_(("open", "pending_review")),
        )
    )
    if existing is not None:
        if existing.status == "pending_review":
            raise BillingError("a payment for this is already waiting for confirmation")
        existing.months = months
        existing.amount_cents = amount_cents(product, months, settings)
        await session.commit()
        return existing
    invoice = Invoice(
        number=_number(),
        teacher_id=teacher.id,
        product=product,
        months=months,
        amount_cents=amount_cents(product, months, settings),
        status="open",
    )
    session.add(invoice)
    await session.commit()
    await session.refresh(invoice)
    return invoice


async def _apply(session: AsyncSession, invoice: Invoice, settings: Settings) -> None:
    """Extend what the paid invoice bought. Called once, when it becomes `paid`."""
    at = await now(session, settings)
    if invoice.product == "setup":
        product, months = "platform", settings.setup_includes_months
    else:
        product, months = invoice.product, invoice.months
    if months <= 0:
        return
    sub = await _subscription(session, invoice.teacher_id, product)
    # Paying late starts from today; paying early adds to the time left.
    start = max(as_utc(sub.paid_until), at) if sub.paid_until else at
    sub.paid_until = start + MONTH * months
    if product == "ai":
        sub.enabled = True


async def mark_paid(
    session: AsyncSession,
    invoice: Invoice,
    settings: Settings,
    method: str,
    ref: str = "",
    decided_by: int | None = None,
) -> Invoice:
    if invoice.status == "paid":
        return invoice  # idempotent: a repeated callback changes nothing
    if invoice.status not in ("open", "pending_review"):
        raise BillingError(f"invoice is {invoice.status}")
    invoice.status = "paid"
    invoice.method = method
    invoice.provider_ref = ref or invoice.provider_ref
    invoice.paid_at = await now(session, settings)
    invoice.decided_by = decided_by
    invoice.failure = ""
    await _apply(session, invoice, settings)
    await session.commit()
    return invoice


def charge_card(card_number: str, amount_cents: int) -> tuple[bool, str]:
    """The (simulated) card processor. Returns (ok, reference or error code)."""
    digits = "".join(ch for ch in card_number if ch.isdigit())
    if len(digits) != 16:
        return False, "invalid_card"
    if digits not in TEST_CARDS:
        return False, "unknown_test_card"
    error = TEST_CARDS[digits]
    if error:
        return False, error
    return True, f"MOCK-{secrets.token_hex(6).upper()}"


async def pay_with_card(
    session: AsyncSession, invoice: Invoice, card_number: str, settings: Settings
) -> Invoice:
    if settings.payments_mode != "mock" or settings.is_production:
        raise BillingError("card payments are not connected yet")
    if invoice.status not in ("open",):
        raise BillingError(f"invoice is {invoice.status}")
    ok, result = charge_card(card_number, invoice.amount_cents)
    if not ok:
        invoice.failure = result
        await session.commit()
        raise BillingError(result)
    return await mark_paid(session, invoice, settings, "mock_card", result)


async def report_transfer(session: AsyncSession, invoice: Invoice, note: str) -> Invoice:
    if invoice.status != "open":
        raise BillingError(f"invoice is {invoice.status}")
    if len(note.strip()) < 4:
        raise BillingError("describe the transfer (date, amount, last 4 card digits)")
    invoice.status = "pending_review"
    invoice.method = "transfer"
    invoice.receipt_note = note.strip()[:1000]
    await session.commit()
    return invoice


async def reject(session: AsyncSession, invoice: Invoice, owner_id: int, reason: str) -> Invoice:
    if invoice.status != "pending_review":
        raise BillingError(f"invoice is {invoice.status}")
    invoice.status = "open"  # the teacher can try again
    invoice.failure = (reason or "rejected")[:128]
    invoice.decided_by = owner_id
    await session.commit()
    return invoice


async def start_trial(session: AsyncSession, teacher: Teacher, settings: Settings) -> None:
    """A new school gets a free trial of the platform (industry-standard onboarding)."""
    if teacher.billing_exempt or settings.trial_days <= 0:
        return
    sub = await _subscription(session, teacher.id, "platform")
    if sub.paid_until is None:
        sub.paid_until = await now(session, settings) + timedelta(days=settings.trial_days)
    await session.commit()


async def set_ai(session: AsyncSession, teacher: Teacher, on: bool) -> None:
    sub = await _subscription(session, teacher.id, "ai")
    sub.enabled = on
    await session.commit()


async def extend(
    session: AsyncSession, teacher: Teacher, product: str, days: int, settings: Settings
) -> None:
    """An owner's manual change (a gift, a correction): ±days on a product."""
    if product not in ("platform", "ai"):
        raise BillingError("unknown product")
    if not -365 <= days <= 365 or days == 0:
        raise BillingError("days must be within ±365")
    sub = await _subscription(session, teacher.id, product)
    at = await now(session, settings)
    base = max(as_utc(sub.paid_until), at) if sub.paid_until else at
    sub.paid_until = base + timedelta(days=days)
    if product == "ai":
        sub.enabled = True
    await session.commit()


# --- summaries -------------------------------------------------------------------------------


def invoice_out(invoice: Invoice) -> dict[str, Any]:
    return {
        "id": invoice.id,
        "number": invoice.number,
        "school_id": invoice.teacher_id,
        "product": invoice.product,
        "months": invoice.months,
        "amount": invoice.amount_cents / 100,
        "currency": invoice.currency,
        "status": invoice.status,
        "method": invoice.method,
        "receipt_note": invoice.receipt_note,
        "failure": invoice.failure,
        "provider_ref": invoice.provider_ref,
        "created_at": invoice.created_at.isoformat() if invoice.created_at else None,
        "paid_at": invoice.paid_at.isoformat() if invoice.paid_at else None,
    }


async def summary(session: AsyncSession, teacher: Teacher, settings: Settings) -> dict[str, Any]:
    ent = await entitlements(session, teacher, settings)
    ai_sub = None if teacher.billing_exempt else await _subscription(session, teacher.id, "ai")
    invoices = list(
        await session.scalars(
            select(Invoice).where(Invoice.teacher_id == teacher.id).order_by(Invoice.id.desc())
        )
    )
    await session.commit()  # subscriptions created on first look
    return {
        "exempt": teacher.billing_exempt,
        "setup_paid": await setup_paid(session, teacher),
        "platform": ent["platform"].out(),
        "ai": {**ent["ai"].out(), "enabled": bool(ai_sub and ai_sub.enabled)},
        "invoices": [invoice_out(i) for i in invoices],
        "prices": prices(settings),
        "grace_days": settings.billing_grace_days,
        "payments_mode": "manual" if settings.is_production else settings.payments_mode,
        "test_cards": [] if settings.is_production else list(TEST_CARDS),
        "now": (await now(session, settings)).isoformat(),
        "clock_offset_days": await clock_offset_days(session),
    }


async def due_soon(session: AsyncSession, settings: Settings) -> list[tuple[Teacher, str, int]]:
    """Schools to remind: (school, product, days left) for paid_until within N days, or overdue."""
    at = await now(session, settings)
    rows = (
        await session.execute(
            select(Teacher, Subscription)
            .join(Subscription, Subscription.teacher_id == Teacher.id)
            .where(
                Teacher.active.is_(True),
                Teacher.billing_exempt.is_(False),
                Subscription.enabled.is_(True),
                Subscription.paid_until.is_not(None),
            )
        )
    ).all()
    out = []
    for teacher, sub in rows:
        st = _state(sub.paid_until, at, settings.billing_grace_days)
        if (
            st.days_left is not None
            and st.days_left <= settings.billing_remind_days
            and st.days_left >= -settings.billing_grace_days - 1
        ):
            out.append((teacher, sub.product, st.days_left))
    return out

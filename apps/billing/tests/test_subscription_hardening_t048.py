"""T-048 reproduction and regression tests for subscription purchase hardening."""
from __future__ import annotations

import json
import uuid
from datetime import timedelta
from unittest.mock import patch

import pytest
from django.contrib import admin
from django.test import Client, override_settings
from django.utils import timezone

from apps.accounts.models import UserRole
from apps.billing.models import PaymentStatus, SubscriptionPayment
from apps.billing.services.gateway import (
    PaymentGatewayAdapter,
    PaymentInitiateRequest,
    PaymentInitiateResult,
    PaymentStatusResult,
    PaymentVerifyRequest,
    PaymentVerifyResult,
    get_gateway,
    reset_sandbox_gateway,
)
from apps.billing.services.subscription_payment import (
    handle_subscription_payment_callback,
    initiate_subscription_payment,
)
from apps.venues.models import VenueSubscription
from apps.venues.services import activate_subscription, get_owner_venue_subscription
from apps.venues.tests.factories import SubscriptionPlanFactory, UserFactory, VenueFactory

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def clean_sandbox_gateway():
    reset_sandbox_gateway()
    yield
    reset_sandbox_gateway()


def _make_approved_venue_and_plan(price_toman: int = 300_000):
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    admin_user = UserFactory(role=UserRole.ADMIN)
    venue = VenueFactory(owner=owner, is_approved=True)
    plan = SubscriptionPlanFactory(duration_days=30, price_toman=price_toman, is_active=True)
    return owner, admin_user, venue, plan


def test_t048_1_duplicate_overlapping_success_flags_refund_required():
    """M1: Two overlapping subscription checkouts for the same venue/plan flag the second refund_required."""
    owner, _, venue, plan = _make_approved_venue_and_plan()
    tx1, _, _ = initiate_subscription_payment(
        user=owner,
        venue_id=venue.id,
        plan_id=plan.id,
        idempotency_key=f"dup-1-{uuid.uuid4().hex}",
        callback_url="http://127.0.0.1:3000/owner/subscriptions/callback",
    )
    tx2, _, _ = initiate_subscription_payment(
        user=owner,
        venue_id=venue.id,
        plan_id=plan.id,
        idempotency_key=f"dup-2-{uuid.uuid4().hex}",
        callback_url="http://127.0.0.1:3000/owner/subscriptions/callback",
    )

    res1 = handle_subscription_payment_callback(
        callback_params={"authority": tx1.provider_reference, "outcome": "success"}
    )
    assert res1.payment_status == PaymentStatus.SUCCESS
    assert res1.subscription_id is not None

    res2 = handle_subscription_payment_callback(
        callback_params={"authority": tx2.provider_reference, "outcome": "success"}
    )
    assert res2.payment_status == PaymentStatus.SUCCESS
    assert res2.subscription_id is None
    tx2.refresh_from_db()
    assert tx2.refund_required is True
    assert VenueSubscription.objects.filter(venue=venue, plan=plan).count() == 1


def test_t048_1_genuine_renewal_still_stacks():
    """A genuine renewal initiated after the previous payment settled still stacks a new window."""
    owner, _, venue, plan = _make_approved_venue_and_plan()
    tx1, _, _ = initiate_subscription_payment(
        user=owner,
        venue_id=venue.id,
        plan_id=plan.id,
        idempotency_key=f"ren-1-{uuid.uuid4().hex}",
        callback_url="http://127.0.0.1:3000/owner/subscriptions/callback",
    )
    res1 = handle_subscription_payment_callback(
        callback_params={"authority": tx1.provider_reference, "outcome": "success"}
    )
    assert res1.subscription_id is not None

    tx2, _, _ = initiate_subscription_payment(
        user=owner,
        venue_id=venue.id,
        plan_id=plan.id,
        idempotency_key=f"ren-2-{uuid.uuid4().hex}",
        callback_url="http://127.0.0.1:3000/owner/subscriptions/callback",
    )
    res2 = handle_subscription_payment_callback(
        callback_params={"authority": tx2.provider_reference, "outcome": "success"}
    )
    assert res2.payment_status == PaymentStatus.SUCCESS
    assert res2.subscription_id is not None
    tx2.refresh_from_db()
    assert tx2.refund_required is False
    assert VenueSubscription.objects.filter(venue=venue, plan=plan).count() == 2


def test_t048_2_timeout_transaction_retries_verify_on_callback():
    """M2: TIMEOUT callback invokes server-to-server verify and activates when settled."""
    owner, _, venue, plan = _make_approved_venue_and_plan()
    tx, _, _ = initiate_subscription_payment(
        user=owner,
        venue_id=venue.id,
        plan_id=plan.id,
        idempotency_key=f"to-{uuid.uuid4().hex}",
        callback_url="http://127.0.0.1:3000/owner/subscriptions/callback",
    )
    gateway = get_gateway("sandbox")
    gateway.set_mode("timeout")
    res_to = handle_subscription_payment_callback(
        callback_params={"authority": tx.provider_reference}
    )
    assert res_to.payment_status == PaymentStatus.TIMEOUT
    tx.refresh_from_db()
    assert tx.status == PaymentStatus.TIMEOUT

    gateway.set_mode("success")
    res_ok = handle_subscription_payment_callback(
        callback_params={"authority": tx.provider_reference, "outcome": "success"}
    )
    assert res_ok.payment_status == PaymentStatus.SUCCESS
    assert res_ok.subscription_id is not None
    tx.refresh_from_db()
    assert tx.status == PaymentStatus.SUCCESS


def test_t048_3_callback_rechecks_venue_is_approved_under_lock():
    """M3: If venue is unapproved before callback settlement, do not activate and flag refund_required."""
    owner, _, venue, plan = _make_approved_venue_and_plan()
    tx, _, _ = initiate_subscription_payment(
        user=owner,
        venue_id=venue.id,
        plan_id=plan.id,
        idempotency_key=f"unapp-{uuid.uuid4().hex}",
        callback_url="http://127.0.0.1:3000/owner/subscriptions/callback",
    )
    venue.is_approved = False
    venue.save(update_fields=["is_approved", "updated_at"])

    res = handle_subscription_payment_callback(
        callback_params={"authority": tx.provider_reference, "outcome": "success"}
    )
    assert res.payment_status == PaymentStatus.SUCCESS
    assert res.subscription_id is None
    tx.refresh_from_db()
    assert tx.refund_required is True
    assert VenueSubscription.objects.filter(venue=venue).count() == 0


def test_t048_4_financial_report_sub_count_ignores_status_filter():
    """Subscription count in financial report covers full date range before payment_status filter."""
    owner, admin_user, venue, plan = _make_approved_venue_and_plan()
    SubscriptionPayment.objects.create(
        venue=venue,
        plan=plan,
        owner=owner,
        amount_toman=300_000,
        status=PaymentStatus.SUCCESS,
        idempotency_key=f"sc-1-{uuid.uuid4().hex}",
    )
    SubscriptionPayment.objects.create(
        venue=venue,
        plan=plan,
        owner=owner,
        amount_toman=300_000,
        status=PaymentStatus.FAILED,
        idempotency_key=f"sc-2-{uuid.uuid4().hex}",
    )
    client = Client()
    client.force_login(admin_user)
    resp = client.get(
        "/api/v1/billing/admin/financial-report/",
        data={"payment_status": PaymentStatus.SUCCESS},
    )
    assert resp.status_code == 200
    subs = resp.json()["subscriptions"]
    assert subs["count"] == 2
    assert len(subs["rows"]) == 1


def test_t048_5_subscription_history_uses_actual_paid_and_distinct_free_source():
    """History shows actual paid amount (not mutated plan price) and distinct source for free claim."""
    owner, _, venue, paid_plan = _make_approved_venue_and_plan(price_toman=250_000)
    free_plan = SubscriptionPlanFactory(name="Free Trial", duration_days=7, price_toman=0, is_active=True)

    # Free claim
    initiate_subscription_payment(
        user=owner,
        venue_id=venue.id,
        plan_id=free_plan.id,
        idempotency_key=f"hist-free-{uuid.uuid4().hex}",
        callback_url="http://127.0.0.1:3000/owner/subscriptions/callback",
    )

    # Paid purchase, then admin changes plan price
    tx_paid, _, _ = initiate_subscription_payment(
        user=owner,
        venue_id=venue.id,
        plan_id=paid_plan.id,
        idempotency_key=f"hist-paid-{uuid.uuid4().hex}",
        callback_url="http://127.0.0.1:3000/owner/subscriptions/callback",
    )
    handle_subscription_payment_callback(
        callback_params={"authority": tx_paid.provider_reference, "outcome": "success"}
    )
    paid_plan.price_toman = 999_000
    paid_plan.save(update_fields=["price_toman", "updated_at"])

    client = Client()
    client.force_login(owner)
    resp = client.get(f"/api/v1/billing/subscriptions/venues/{venue.id}/history/")
    assert resp.status_code == 200
    rows = resp.json()
    free_row = next(r for r in rows if r["plan_id"] == free_plan.id)
    paid_row = next(r for r in rows if r["plan_id"] == paid_plan.id)

    assert free_row["source"] != "ONLINE_PAYMENT"
    assert free_row["source"] != "ADMIN_GRANT"
    assert paid_row["source"] == "ONLINE_PAYMENT"
    assert paid_row["price_toman"] == 250_000
    assert paid_row["amount_paid_toman"] == 250_000


def test_t048_6_subscription_payment_registered_readonly_in_admin():
    """SubscriptionPayment is registered read-only in Django admin with refund_required filter."""
    assert SubscriptionPayment in admin.site._registry
    model_admin = admin.site._registry[SubscriptionPayment]
    assert model_admin.has_add_permission(None) is False
    assert model_admin.has_change_permission(None) is False
    assert model_admin.has_delete_permission(None) is False
    filter_fields = [f[0] if isinstance(f, tuple) else f for f in model_admin.list_filter]
    assert "refund_required" in filter_fields


def test_t048_7_owner_venue_subscription_uses_single_active_window():
    """get_owner_venue_subscription returns plan_name and dates from the active window, not stacked future."""
    owner, admin_user, venue, plan_a = _make_approved_venue_and_plan()
    plan_b = SubscriptionPlanFactory(name="Future Stacked Plan", duration_days=30, price_toman=500_000)
    now = timezone.now()
    sub_active = activate_subscription(venue, plan=plan_a, activated_by=admin_user, now=now)
    activate_subscription(venue, plan=plan_b, activated_by=admin_user, now=now)

    result = get_owner_venue_subscription(owner, venue.id, now=now + timedelta(days=1))
    assert result["is_active"] is True
    assert result["plan_name"] == plan_a.name
    assert result["starts_at"] == sub_active.starts_at
    assert result["expires_at"] == sub_active.expires_at


def test_t048_8_extract_reference_uses_transaction_provider():
    """Callback extracts reference using the transaction's stored provider_name, not only settings."""
    owner, _, venue, plan = _make_approved_venue_and_plan()

    class CustomAdapter(PaymentGatewayAdapter):
        def initiate(self, request: PaymentInitiateRequest) -> PaymentInitiateResult:
            return PaymentInitiateResult(success=True, authority="CUST-REF-1", redirect_url="https://pay.test/1")

        def verify(self, request: PaymentVerifyRequest) -> PaymentVerifyResult:
            return PaymentVerifyResult(
                success=True,
                status=PaymentStatus.SUCCESS,
                amount_toman=request.amount_toman,
                tracking_code="TRK-CUST-1",
                card_pan_masked="603799******1111",
            )

        def extract_reference(self, callback_params: dict) -> str:
            return str(callback_params.get("custom_token") or "").strip()

        def get_status(self, authority: str) -> PaymentStatusResult:
            return PaymentStatusResult(status=PaymentStatus.PENDING)

    tx = SubscriptionPayment.objects.create(
        venue=venue,
        plan=plan,
        owner=owner,
        amount_toman=plan.price_toman,
        status=PaymentStatus.PENDING,
        provider_name="custom_gw",
        provider_reference="CUST-REF-1",
        idempotency_key=f"cust-{uuid.uuid4().hex}",
    )

    real_get_gateway = get_gateway

    def fake_get_gateway(name: str):
        if name == "custom_gw":
            return CustomAdapter()
        return real_get_gateway(name)

    with (
        override_settings(PAYMENT_GATEWAY_PROVIDER="sandbox"),
        patch("apps.billing.services.subscription_payment.get_gateway", side_effect=fake_get_gateway),
    ):
        res = handle_subscription_payment_callback(callback_params={"custom_token": "CUST-REF-1"})
    assert res.payment_status == PaymentStatus.SUCCESS
    assert res.subscription_id is not None
    tx.refresh_from_db()
    assert tx.status == PaymentStatus.SUCCESS


def test_t048_9_retry_initiate_for_failed_transaction_returns_409():
    """Re-initiating with the idempotency_key of a FAILED transaction returns 409, not 201 with empty redirect."""
    owner, _, venue, plan = _make_approved_venue_and_plan()
    idem_key = f"fail-retry-{uuid.uuid4().hex}"
    SubscriptionPayment.objects.create(
        venue=venue,
        plan=plan,
        owner=owner,
        amount_toman=plan.price_toman,
        status=PaymentStatus.FAILED,
        provider_name="sandbox",
        idempotency_key=idem_key,
        redirect_url="",
    )

    client = Client()
    client.force_login(owner)
    resp = client.post(
        "/api/v1/billing/subscriptions/initiate/",
        data=json.dumps(
            {
                "venue_id": venue.id,
                "plan_id": plan.id,
                "idempotency_key": idem_key,
                "callback_url": "http://127.0.0.1:3000/owner/subscriptions/callback",
            }
        ),
        content_type="application/json",
    )
    assert resp.status_code == 409
    assert resp.json()["error_code"] == "PAYMENT_ALREADY_PROCESSED"

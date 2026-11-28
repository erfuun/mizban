"""Tests for subscription payment initiation, callback settlement, history, and sandbox (Task 3)."""
from __future__ import annotations

import json
import uuid
from concurrent.futures import ThreadPoolExecutor

import pytest
from django.core.cache import cache
from django.db import connection
from django.test import Client, override_settings

from apps.accounts.models import UserRole
from apps.billing.models import PaymentStatus, SubscriptionPayment
from apps.billing.services.gateway import (
    SandboxGatewayAdapter,
    get_gateway,
    reset_sandbox_gateway,
)
from apps.billing.services.subscription_payment import (
    handle_subscription_payment_callback,
    verify_subscription_payment_transaction,
)
from apps.venues.models import VenueSubscription
from apps.venues.services import (
    activate_subscription,
    get_venue_cache_key,
    get_venue_slug_cache_key,
)
from apps.venues.tests.factories import SubscriptionPlanFactory, UserFactory, VenueFactory

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def clean_sandbox_gateway():
    reset_sandbox_gateway()
    yield
    reset_sandbox_gateway()


def _initiate_payload(
    venue_id: int,
    plan_id: int,
    *,
    idempotency_key: str | None = None,
    callback_url: str = "http://127.0.0.1:3000/owner/subscriptions/callback",
) -> str:
    return json.dumps(
        {
            "venue_id": venue_id,
            "plan_id": plan_id,
            "idempotency_key": idempotency_key or f"sub-idem-{uuid.uuid4().hex}",
            "callback_url": callback_url,
        }
    )


def test_initiate_subscription_payment_guards():
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    other_owner = UserFactory(role=UserRole.VENUE_OWNER)
    customer = UserFactory(role=UserRole.CUSTOMER)
    unapproved_venue = VenueFactory(owner=owner, is_approved=False)
    approved_venue = VenueFactory(owner=owner, is_approved=True)
    active_plan = SubscriptionPlanFactory(price_toman=500_000, is_active=True)
    inactive_plan = SubscriptionPlanFactory(price_toman=250_000, is_active=False)

    client = Client()

    # Unauthenticated -> 401
    resp = client.post(
        "/api/v1/billing/subscriptions/initiate/",
        data=_initiate_payload(approved_venue.id, active_plan.id),
        content_type="application/json",
    )
    assert resp.status_code == 401

    # CUSTOMER -> 403
    client.force_login(customer)
    resp = client.post(
        "/api/v1/billing/subscriptions/initiate/",
        data=_initiate_payload(approved_venue.id, active_plan.id),
        content_type="application/json",
    )
    assert resp.status_code == 403

    # Other owner -> 403 IDOR
    client.force_login(other_owner)
    resp = client.post(
        "/api/v1/billing/subscriptions/initiate/",
        data=_initiate_payload(approved_venue.id, active_plan.id),
        content_type="application/json",
    )
    assert resp.status_code == 403

    # Unapproved venue -> 409 VENUE_NOT_APPROVED_FOR_SUBSCRIPTION
    client.force_login(owner)
    resp = client.post(
        "/api/v1/billing/subscriptions/initiate/",
        data=_initiate_payload(unapproved_venue.id, active_plan.id),
        content_type="application/json",
    )
    assert resp.status_code == 409
    assert resp.json()["error_code"] == "VENUE_NOT_APPROVED_FOR_SUBSCRIPTION"

    # Inactive plan -> 400 INACTIVE_SUBSCRIPTION_PLAN
    resp = client.post(
        "/api/v1/billing/subscriptions/initiate/",
        data=_initiate_payload(approved_venue.id, inactive_plan.id),
        content_type="application/json",
    )
    assert resp.status_code == 400
    assert resp.json()["error_code"] == "INACTIVE_SUBSCRIPTION_PLAN"

    # Invalid callback_url -> 422
    resp = client.post(
        "/api/v1/billing/subscriptions/initiate/",
        data=_initiate_payload(
            approved_venue.id,
            active_plan.id,
            callback_url="https://evil.example/steal",
        ),
        content_type="application/json",
    )
    assert resp.status_code == 422


def test_initiate_zero_toman_plan_direct_and_one_time_claim():
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    venue = VenueFactory(owner=owner, is_approved=True)
    free_plan = SubscriptionPlanFactory(name="Trial 14d", duration_days=14, price_toman=0, is_active=True)

    client = Client()
    client.force_login(owner)

    idem_key = f"free-{uuid.uuid4().hex}"
    resp1 = client.post(
        "/api/v1/billing/subscriptions/initiate/",
        data=_initiate_payload(venue.id, free_plan.id, idempotency_key=idem_key),
        content_type="application/json",
    )
    assert resp1.status_code == 201
    d1 = resp1.json()
    assert d1["activated_immediately"] is True
    assert d1["status"] == PaymentStatus.SUCCESS
    assert d1["provider_name"] == "direct"
    assert d1["amount_toman"] == 0
    assert d1["redirect_url"] == ""
    assert d1["subscription_id"] is not None
    assert venue.has_active_subscription() is True

    # Re-initiating same idempotency_key returns same SubscriptionPayment idempotently
    resp2 = client.post(
        "/api/v1/billing/subscriptions/initiate/",
        data=_initiate_payload(venue.id, free_plan.id, idempotency_key=idem_key),
        content_type="application/json",
    )
    assert resp2.status_code == 201
    d2 = resp2.json()
    assert d2["transaction_id"] == d1["transaction_id"]
    assert d2["subscription_id"] == d1["subscription_id"]
    assert d2["activated_immediately"] is True
    assert SubscriptionPayment.objects.filter(venue=venue, plan=free_plan).count() == 1
    assert VenueSubscription.objects.filter(venue=venue, plan=free_plan).count() == 1

    # Re-initiating with a new idempotency_key for the same 0-Toman plan raises 409 FREE_PLAN_ALREADY_CLAIMED
    resp3 = client.post(
        "/api/v1/billing/subscriptions/initiate/",
        data=_initiate_payload(venue.id, free_plan.id, idempotency_key=f"free-2-{uuid.uuid4().hex}"),
        content_type="application/json",
    )
    assert resp3.status_code == 409
    assert resp3.json()["error_code"] == "FREE_PLAN_ALREADY_CLAIMED"


@override_settings(DEBUG=True)
def test_paid_subscription_initiate_gateway_and_callback_flow(django_capture_on_commit_callbacks):
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    venue = VenueFactory(owner=owner, is_approved=True)
    plan = SubscriptionPlanFactory(name="Monthly Pro", duration_days=30, price_toman=500_000, is_active=True)

    # Seed venue metadata cache keys to verify ARCH-004 invalidation on callback activation
    cache.set(get_venue_cache_key(venue.id), {"id": venue.id}, timeout=3600)
    cache.set(get_venue_slug_cache_key(venue.slug), {"id": venue.id}, timeout=3600)

    client = Client()
    client.force_login(owner)

    resp = client.post(
        "/api/v1/billing/subscriptions/initiate",
        data=_initiate_payload(
            venue.id,
            plan.id,
            callback_url="http://127.0.0.1:3000/owner/subscriptions/callback?venue_id=" + str(venue.id),
        ),
        content_type="application/json",
    )
    assert resp.status_code == 201
    init_data = resp.json()
    assert init_data["status"] == PaymentStatus.PENDING
    assert init_data["amount_toman"] == 500_000
    assert init_data["activated_immediately"] is False
    assert init_data["subscription_id"] is None
    authority = init_data["provider_reference"]
    assert authority.startswith("SBX-")
    assert f"/billing/sandbox/pay/{authority}/" in init_data["redirect_url"]

    # Sandbox page renders 200 in DEBUG=True with subscription callback form action
    sbx_resp = client.get(f"/billing/sandbox/pay/{authority}/")
    assert sbx_resp.status_code == 200
    html = sbx_resp.content.decode("utf-8")
    assert "/api/v1/billing/subscriptions/callback/" in html
    assert "Monthly Pro" in html
    assert "500000" in html

    # Sandbox page returns 404 when DEBUG=False
    with override_settings(DEBUG=False):
        assert client.get(f"/billing/sandbox/pay/{authority}/").status_code == 404

    # Callback GET with Accept: text/html in DEBUG=True redirects with query params
    with django_capture_on_commit_callbacks(execute=True):
        cb_html_resp = client.get(
            "/api/v1/billing/subscriptions/callback/",
            data={
                "authority": authority,
                "outcome": "success",
                "callback_url": "https://evil.example/ignored",
            },
            HTTP_ACCEPT="text/html",
        )
    assert cb_html_resp.status_code == 302
    location = cb_html_resp["Location"]
    assert location.startswith(f"http://127.0.0.1:3000/owner/subscriptions/callback?venue_id={venue.id}")
    assert "payment_status=SUCCESS" in location
    assert "subscription_id=" in location
    assert "evil.example" not in location

    tx = SubscriptionPayment.objects.get(pk=init_data["transaction_id"])
    assert tx.status == PaymentStatus.SUCCESS
    assert tx.venue_subscription_id is not None
    assert tx.tracking_code != ""
    assert tx.verified_at is not None
    assert venue.has_active_subscription() is True
    assert cache.get(get_venue_cache_key(venue.id)) is None
    assert cache.get(get_venue_slug_cache_key(venue.slug)) is None

    # Replaying callback returns idempotent JSON result with only 1 VenueSubscription created
    replay_resp = client.post(
        "/api/v1/billing/subscriptions/callback",
        data=json.dumps({"authority": authority}),
        content_type="application/json",
    )
    assert replay_resp.status_code == 200
    replay_data = replay_resp.json()
    assert replay_data["payment_status"] == PaymentStatus.SUCCESS
    assert replay_data["subscription_id"] == tx.venue_subscription_id
    assert replay_data["tracking_code"] == tx.tracking_code
    assert VenueSubscription.objects.filter(venue=venue).count() == 1


def test_callback_activates_even_if_plan_deactivated_mid_checkout():
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    venue = VenueFactory(owner=owner, is_approved=True)
    plan = SubscriptionPlanFactory(name="Legacy Plan", duration_days=30, price_toman=400_000, is_active=True)

    client = Client()
    client.force_login(owner)
    init_resp = client.post(
        "/api/v1/billing/subscriptions/initiate/",
        data=_initiate_payload(venue.id, plan.id),
        content_type="application/json",
    )
    assert init_resp.status_code == 201
    authority = init_resp.json()["provider_reference"]

    # Admin retires plan while owner is completing checkout at the bank gateway
    plan.is_active = False
    plan.save(update_fields=["is_active", "updated_at"])

    cb_resp = client.get(f"/api/v1/billing/subscriptions/callback/?authority={authority}&outcome=success")
    assert cb_resp.status_code == 200
    data = cb_resp.json()
    assert data["payment_status"] == PaymentStatus.SUCCESS
    assert data["subscription_id"] is not None
    assert venue.has_active_subscription() is True


def test_callback_gateway_failures_and_amount_mismatch():
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    venue = VenueFactory(owner=owner, is_approved=True)
    plan = SubscriptionPlanFactory(price_toman=300_000, is_active=True)

    client = Client()
    client.force_login(owner)

    # 1. Failure mode
    r_fail = client.post(
        "/api/v1/billing/subscriptions/initiate/",
        data=_initiate_payload(venue.id, plan.id),
        content_type="application/json",
    )
    auth_fail = r_fail.json()["provider_reference"]
    gateway = get_gateway("sandbox")
    assert isinstance(gateway, SandboxGatewayAdapter)
    gateway.set_mode("failure")
    cb_fail = client.get(f"/api/v1/billing/subscriptions/callback/?authority={auth_fail}")
    assert cb_fail.status_code == 200
    assert cb_fail.json()["payment_status"] == PaymentStatus.FAILED
    assert cb_fail.json()["subscription_id"] is None

    # 2. Timeout mode
    gateway.set_mode("success")
    r_timeout = client.post(
        "/api/v1/billing/subscriptions/initiate/",
        data=_initiate_payload(venue.id, plan.id),
        content_type="application/json",
    )
    auth_timeout = r_timeout.json()["provider_reference"]
    gateway.set_mode("timeout")
    cb_timeout = client.get(f"/api/v1/billing/subscriptions/callback/?authority={auth_timeout}")
    assert cb_timeout.status_code == 200
    assert cb_timeout.json()["payment_status"] == PaymentStatus.TIMEOUT
    assert cb_timeout.json()["subscription_id"] is None

    # 3. Amount mismatch
    gateway.set_mode("success")
    r_mismatch = client.post(
        "/api/v1/billing/subscriptions/initiate/",
        data=_initiate_payload(venue.id, plan.id),
        content_type="application/json",
    )
    auth_mismatch = r_mismatch.json()["provider_reference"]
    gateway._records[auth_mismatch]["amount_toman"] = 100_000
    cb_mismatch = client.get(f"/api/v1/billing/subscriptions/callback/?authority={auth_mismatch}")
    assert cb_mismatch.status_code == 200
    assert cb_mismatch.json()["payment_status"] == PaymentStatus.FAILED
    assert cb_mismatch.json()["subscription_id"] is None

    assert VenueSubscription.objects.filter(venue=venue).count() == 0


def test_venue_subscription_history_and_payments_endpoints():
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    other_owner = UserFactory(role=UserRole.VENUE_OWNER)
    admin = UserFactory(role=UserRole.ADMIN, is_staff=True)
    venue = VenueFactory(owner=owner, is_approved=True)
    plan = SubscriptionPlanFactory(name="Gold 30d", duration_days=30, price_toman=600_000, is_active=True)

    # Admin grant window
    activate_subscription(venue, plan=plan, activated_by=admin, note="Admin welcome bonus")

    client = Client()
    client.force_login(owner)

    # Online payment success (stacks on top of admin grant)
    r_ok = client.post(
        "/api/v1/billing/subscriptions/initiate/",
        data=_initiate_payload(venue.id, plan.id),
        content_type="application/json",
    )
    auth_ok = r_ok.json()["provider_reference"]
    client.get(f"/api/v1/billing/subscriptions/callback/?authority={auth_ok}&outcome=success")

    # Pending payment attempt
    r_pending = client.post(
        "/api/v1/billing/subscriptions/initiate/",
        data=_initiate_payload(venue.id, plan.id),
        content_type="application/json",
    )
    assert r_pending.status_code == 201

    # Failed payment attempt
    r_fail = client.post(
        "/api/v1/billing/subscriptions/initiate/",
        data=_initiate_payload(venue.id, plan.id),
        content_type="application/json",
    )
    auth_fail = r_fail.json()["provider_reference"]
    client.get(f"/api/v1/billing/subscriptions/callback/?authority={auth_fail}&outcome=fail")

    # History endpoint returns both ONLINE_PAYMENT and ADMIN_GRANT
    hist_resp = client.get(f"/api/v1/billing/subscriptions/venues/{venue.id}/history/")
    assert hist_resp.status_code == 200
    hist = hist_resp.json()
    assert len(hist) == 2
    sources = {row["source"] for row in hist}
    assert sources == {"ONLINE_PAYMENT", "ADMIN_GRANT"}
    online_row = next(row for row in hist if row["source"] == "ONLINE_PAYMENT")
    assert online_row["amount_paid_toman"] == 600_000
    assert online_row["payment_status"] == PaymentStatus.SUCCESS
    assert online_row["tracking_code"] != ""
    assert online_row["jalali_starts_at"]
    assert online_row["jalali_expires_at"]
    admin_row = next(row for row in hist if row["source"] == "ADMIN_GRANT")
    assert admin_row["amount_paid_toman"] == 0
    assert admin_row["payment_status"] is None
    assert admin_row["note"] == "Admin welcome bonus"

    # Payments endpoint returns SUCCESS, PENDING, FAILED rows
    pay_resp = client.get(f"/api/v1/billing/subscriptions/venues/{venue.id}/payments/")
    assert pay_resp.status_code == 200
    pays = pay_resp.json()
    assert len(pays) == 3
    assert {row["status"] for row in pays} == {
        PaymentStatus.SUCCESS,
        PaymentStatus.PENDING,
        PaymentStatus.FAILED,
    }
    assert all(row["plan_name"] == "Gold 30d" for row in pays)

    # IDOR check: other owner gets 403 on both endpoints
    client.force_login(other_owner)
    assert client.get(f"/api/v1/billing/subscriptions/venues/{venue.id}/history/").status_code == 403
    assert client.get(f"/api/v1/billing/subscriptions/venues/{venue.id}/payments/").status_code == 403


@pytest.mark.django_db(transaction=True)
def test_concurrent_subscription_callbacks_activate_once():
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    venue = VenueFactory(owner=owner, is_approved=True)
    plan = SubscriptionPlanFactory(name="Concurrent 30d", duration_days=30, price_toman=500_000, is_active=True)

    client = Client()
    client.force_login(owner)
    r_init = client.post(
        "/api/v1/billing/subscriptions/initiate/",
        data=_initiate_payload(venue.id, plan.id),
        content_type="application/json",
    )
    assert r_init.status_code == 201
    authority = r_init.json()["provider_reference"]

    def _run_cb():
        try:
            return handle_subscription_payment_callback(callback_params={"authority": authority})
        finally:
            connection.close()

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(_run_cb)
        f2 = pool.submit(_run_cb)
        res1 = f1.result()
        res2 = f2.result()

    assert res1.payment_status == PaymentStatus.SUCCESS
    assert res2.payment_status == PaymentStatus.SUCCESS
    assert res1.subscription_id == res2.subscription_id
    assert VenueSubscription.objects.filter(venue=venue).count() == 1


def test_stale_failed_or_timeout_verify_cannot_overwrite_success(monkeypatch):
    from django.utils import timezone as dj_tz

    from apps.billing.services.gateway import PaymentVerifyResult
    from core.exceptions import PaymentGatewayTimeoutError

    owner = UserFactory(role=UserRole.VENUE_OWNER)
    venue = VenueFactory(owner=owner, is_approved=True)
    plan = SubscriptionPlanFactory(price_toman=500_000, is_active=True)
    gateway = get_gateway("sandbox")

    for mode in ("failure", "timeout"):
        authority = f"SBX-RACE-{uuid.uuid4().hex[:12].upper()}"
        tx = SubscriptionPayment.objects.create(
            venue=venue,
            plan=plan,
            owner=owner,
            amount_toman=plan.price_toman,
            status=PaymentStatus.PENDING,
            provider_name="sandbox",
            provider_reference=authority,
            idempotency_key=f"race-{uuid.uuid4().hex}",
        )

        def _racy_verify(request, _tx_id=tx.id, _mode=mode):
            # Simulate another worker committing SUCCESS while this verify is in flight
            SubscriptionPayment.objects.filter(pk=_tx_id).update(
                status=PaymentStatus.SUCCESS,
                tracking_code="TRK-WINNER",
                verified_at=dj_tz.now(),
            )
            if _mode == "timeout":
                raise PaymentGatewayTimeoutError("Simulated verify timeout after winner committed.")
            return PaymentVerifyResult(
                success=False,
                status="FAILED",
                raw_status="-2",
                error_message="Non-idempotent gateway failure after winner committed.",
            )

        monkeypatch.setattr(gateway, "verify", _racy_verify)
        result_tx = verify_subscription_payment_transaction(provider_reference=authority)

        tx.refresh_from_db()
        assert result_tx.status == PaymentStatus.SUCCESS
        assert tx.status == PaymentStatus.SUCCESS
        assert tx.tracking_code == "TRK-WINNER"
        assert tx.error_message == ""


def test_callback_refuses_to_activate_when_locked_row_not_success(monkeypatch):
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    venue = VenueFactory(owner=owner, is_approved=True)
    plan = SubscriptionPlanFactory(price_toman=500_000, is_active=True)
    authority = f"SBX-LOCK-{uuid.uuid4().hex[:12].upper()}"
    tx = SubscriptionPayment.objects.create(
        venue=venue,
        plan=plan,
        owner=owner,
        amount_toman=plan.price_toman,
        status=PaymentStatus.PENDING,
        provider_name="sandbox",
        provider_reference=authority,
        idempotency_key=f"lock-{uuid.uuid4().hex}",
    )

    def _stale_verify_returning_success(**kwargs):
        # Mutate DB row to FAILED, but return stale in-memory SUCCESS snapshot
        SubscriptionPayment.objects.filter(pk=tx.pk).update(
            status=PaymentStatus.FAILED,
            error_message="Concurrent failure in DB.",
        )
        tx.status = PaymentStatus.SUCCESS
        return tx

    monkeypatch.setattr(
        "apps.billing.services.subscription_payment.verify_subscription_payment_transaction",
        _stale_verify_returning_success,
    )

    res = handle_subscription_payment_callback(callback_params={"authority": authority})
    assert res.payment_status == PaymentStatus.FAILED
    assert res.subscription_id is None
    assert VenueSubscription.objects.filter(venue=venue).count() == 0


def test_renewing_active_subscription_via_payment_keeps_owner_status_active_with_stacked_expiry():
    from datetime import datetime

    owner = UserFactory(role=UserRole.VENUE_OWNER)
    venue = VenueFactory(owner=owner, is_approved=True)
    free_plan = SubscriptionPlanFactory(name="Trial 14d", duration_days=14, price_toman=0, is_active=True)
    paid_plan = SubscriptionPlanFactory(name="Gold 30d", duration_days=30, price_toman=500_000, is_active=True)

    client = Client()
    client.force_login(owner)

    # 1. Activate initial 14-day subscription
    r_free = client.post(
        "/api/v1/billing/subscriptions/initiate/",
        data=_initiate_payload(venue.id, free_plan.id),
        content_type="application/json",
    )
    assert r_free.status_code == 201
    sub1 = VenueSubscription.objects.get(pk=r_free.json()["subscription_id"])

    # 2. Renew/stack with 30-day paid plan while still active
    r_init = client.post(
        "/api/v1/billing/subscriptions/initiate/",
        data=_initiate_payload(venue.id, paid_plan.id),
        content_type="application/json",
    )
    assert r_init.status_code == 201
    authority = r_init.json()["provider_reference"]

    r_cb = client.get(f"/api/v1/billing/subscriptions/callback/?authority={authority}&outcome=success")
    assert r_cb.status_code == 200
    assert r_cb.json()["payment_status"] == PaymentStatus.SUCCESS
    sub2 = VenueSubscription.objects.get(pk=r_cb.json()["subscription_id"])
    assert sub2.starts_at == sub1.expires_at

    # 3. Owner subscription read endpoint reports is_active=True with stacked expiry (~44 days)
    r_sub = client.get(f"/api/v1/venues/owner/venues/{venue.id}/subscription/")
    assert r_sub.status_code == 200
    sub_data = r_sub.json()
    assert sub_data["is_active"] is True
    assert sub_data["plan_name"] == "Gold 30d"
    assert sub_data["has_ever_subscribed"] is True
    assert 43 <= sub_data["days_remaining"] <= 44
    assert abs((datetime.fromisoformat(sub_data["starts_at"]) - sub1.starts_at).total_seconds()) < 0.001
    assert abs((datetime.fromisoformat(sub_data["expires_at"]) - sub2.expires_at).total_seconds()) < 0.001

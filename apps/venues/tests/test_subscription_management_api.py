"""Tests for SubscriptionPlan CRUD & Admin Manual Activation API (Task 2)."""
from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from typing import Any, cast

import pytest
from django.core.cache import cache
from django.test import Client

from apps.accounts.models import UserRole
from apps.venues.models import SubscriptionPlan, Venue, VenueSubscription
from apps.venues.services import activate_subscription
from apps.venues.tests.factories import SubscriptionPlanFactory, UserFactory, VenueFactory
from core.exceptions import InactiveSubscriptionPlanError
from core.jalali import format_jalali
from core.testing import authenticate_client

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def clear_cache():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def client() -> Client:
    return Client()


@pytest.fixture
def admin_user():
    return UserFactory(role=UserRole.ADMIN, is_staff=True)


@pytest.fixture
def owner_user():
    return UserFactory(role=UserRole.VENUE_OWNER)


@pytest.fixture
def customer_user():
    return UserFactory(role=UserRole.CUSTOMER)


def _create_plan(**kwargs: Any) -> SubscriptionPlan:
    return cast(SubscriptionPlan, SubscriptionPlanFactory(**kwargs))


def _create_venue(**kwargs: Any) -> Venue:
    return cast(Venue, VenueFactory(**kwargs))


def test_list_active_subscription_plans_role_and_filtering(
    client: Client, admin_user, owner_user, customer_user
):
    p_90 = _create_plan(name="90-Day Pro", duration_days=90, price_toman=900_000, is_active=True)
    p_30_b = _create_plan(name="Beta 30", duration_days=30, price_toman=300_000, is_active=True)
    p_30_a = _create_plan(name="Alpha 30", duration_days=30, price_toman=250_000, is_active=True)
    _create_plan(name="Retired Plan", duration_days=15, price_toman=100_000, is_active=False)

    # Unauthenticated -> 401
    assert client.get("/api/v1/venues/subscription-plans/").status_code == 401

    # Customer -> 403
    authenticate_client(client, customer_user)
    assert client.get("/api/v1/venues/subscription-plans/").status_code == 403

    # Venue Owner -> 200, active only, ordered by (duration_days, name)
    authenticate_client(client, owner_user)
    owner_resp = client.get("/api/v1/venues/subscription-plans/")
    assert owner_resp.status_code == 200
    assert [p["id"] for p in owner_resp.json()] == [p_30_a.id, p_30_b.id, p_90.id]
    assert owner_resp.json()[0] == {
        "id": p_30_a.id,
        "name": "Alpha 30",
        "duration_days": 30,
        "price_toman": 250_000,
        "is_active": True,
    }

    # No-trailing-slash alias works (and does not collide with /{slug})
    alias_resp = client.get("/api/v1/venues/subscription-plans")
    assert alias_resp.status_code == 200
    assert alias_resp.json() == owner_resp.json()

    # Admin -> 200, same active plans
    authenticate_client(client, admin_user)
    admin_resp = client.get("/api/v1/venues/subscription-plans/")
    assert admin_resp.status_code == 200
    assert admin_resp.json() == owner_resp.json()


def test_admin_subscription_plan_crud_and_validation(
    client: Client, admin_user, owner_user, customer_user
):
    existing = _create_plan(name="Existing Plan", duration_days=30, price_toman=500_000, is_active=False)

    # Unauthenticated -> 401
    assert client.get("/api/v1/venues/admin/subscription-plans/").status_code == 401

    # Non-admin roles -> 403 across list, create, update
    for non_admin in (customer_user, owner_user):
        authenticate_client(client, non_admin)
        assert client.get("/api/v1/venues/admin/subscription-plans/").status_code == 403
        assert (
            client.post(
                "/api/v1/venues/admin/subscription-plans/",
                data=json.dumps({"name": "New", "duration_days": 30, "price_toman": 100_000}),
                content_type="application/json",
            ).status_code
            == 403
        )
        assert (
            client.put(
                f"/api/v1/venues/admin/subscription-plans/{existing.id}/",
                data=json.dumps({"name": "Edited", "duration_days": 30, "price_toman": 100_000, "is_active": True}),
                content_type="application/json",
            ).status_code
            == 403
        )

    authenticate_client(client, admin_user)

    # Create plan (201), including whitespace trimming & 0-Toman plan
    create_resp = client.post(
        "/api/v1/venues/admin/subscription-plans/",
        data=json.dumps(
            {
                "name": "  Starter Free  ",
                "duration_days": 14,
                "price_toman": 0,
                "is_active": True,
            }
        ),
        content_type="application/json",
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    assert created["name"] == "Starter Free"
    assert created["duration_days"] == 14
    assert created["price_toman"] == 0
    assert created["is_active"] is True

    # Admin list returns all plans (including inactive) ordered by (duration_days, name)
    list_resp = client.get("/api/v1/venues/admin/subscription-plans/")
    assert list_resp.status_code == 200
    assert [p["id"] for p in list_resp.json()] == [created["id"], existing.id]

    # Alias without trailing slash works
    assert client.get("/api/v1/venues/admin/subscription-plans").status_code == 200

    # Update plan & toggle is_active=False (200)
    update_resp = client.put(
        f"/api/v1/venues/admin/subscription-plans/{created['id']}/",
        data=json.dumps(
            {
                "name": "Starter Updated",
                "duration_days": 21,
                "price_toman": 150_000,
                "is_active": False,
            }
        ),
        content_type="application/json",
    )
    assert update_resp.status_code == 200
    assert update_resp.json() == {
        "id": created["id"],
        "name": "Starter Updated",
        "duration_days": 21,
        "price_toman": 150_000,
        "is_active": False,
    }

    # Duplicate name on create -> 409 SUBSCRIPTION_PLAN_ALREADY_EXISTS
    dup_create = client.post(
        "/api/v1/venues/admin/subscription-plans/",
        data=json.dumps({"name": "Starter Updated", "duration_days": 30, "price_toman": 200_000}),
        content_type="application/json",
    )
    assert dup_create.status_code == 409
    assert dup_create.json()["error_code"] == "SUBSCRIPTION_PLAN_ALREADY_EXISTS"

    # Duplicate name on update -> 409 SUBSCRIPTION_PLAN_ALREADY_EXISTS
    dup_update = client.put(
        f"/api/v1/venues/admin/subscription-plans/{existing.id}/",
        data=json.dumps(
            {
                "name": "Starter Updated",
                "duration_days": 30,
                "price_toman": 500_000,
                "is_active": True,
            }
        ),
        content_type="application/json",
    )
    assert dup_update.status_code == 409
    assert dup_update.json()["error_code"] == "SUBSCRIPTION_PLAN_ALREADY_EXISTS"

    # Validation errors -> 422
    invalid_payloads = [
        {"name": "Zero Days", "duration_days": 0, "price_toman": 100_000},
        {"name": "Negative Days", "duration_days": -5, "price_toman": 100_000},
        {"name": "Negative Price", "duration_days": 30, "price_toman": -1},
        {"name": "   ", "duration_days": 30, "price_toman": 100_000},
        {"name": "Float Price", "duration_days": 30, "price_toman": 100.5},
        {"name": "Bool Days", "duration_days": True, "price_toman": 100_000},
        {"name": "Extra Field", "duration_days": 30, "price_toman": 100_000, "extra": "bad"},
    ]
    for bad in invalid_payloads:
        bad_resp = client.post(
            "/api/v1/venues/admin/subscription-plans/",
            data=json.dumps(bad),
            content_type="application/json",
        )
        assert bad_resp.status_code == 422, f"Expected 422 for {bad}, got {bad_resp.status_code}"

    # Unknown plan_id on update -> 404
    missing_resp = client.put(
        "/api/v1/venues/admin/subscription-plans/999999/",
        data=json.dumps({"name": "Missing", "duration_days": 30, "price_toman": 100_000, "is_active": True}),
        content_type="application/json",
    )
    assert missing_resp.status_code == 404


def test_admin_activate_venue_subscription_stacks_and_allows_unapproved(
    client: Client, admin_user, owner_user, customer_user
):
    unapproved_venue = _create_venue(owner=owner_user, is_approved=False)
    active_plan_30 = _create_plan(name="Monthly", duration_days=30, price_toman=300_000, is_active=True)
    active_plan_60 = _create_plan(name="Bi-Monthly", duration_days=60, price_toman=550_000, is_active=True)
    inactive_plan = _create_plan(name="Old Plan", duration_days=30, price_toman=200_000, is_active=False)

    url = f"/api/v1/venues/admin/venues/{unapproved_venue.id}/subscription/activate/"

    # Unauthenticated -> 401
    assert (
        client.post(
            url,
            data=json.dumps({"plan_id": active_plan_30.id}),
            content_type="application/json",
        ).status_code
        == 401
    )

    # Non-admin -> 403
    for non_admin in (owner_user, customer_user):
        authenticate_client(client, non_admin)
        assert (
            client.post(
                url,
                data=json.dumps({"plan_id": active_plan_30.id}),
                content_type="application/json",
            ).status_code
            == 403
        )

    authenticate_client(client, admin_user)

    # Activate for unapproved venue -> 201
    r1 = client.post(
        url,
        data=json.dumps({"plan_id": active_plan_30.id, "note": "Bank transfer #101"}),
        content_type="application/json",
    )
    assert r1.status_code == 201
    d1 = r1.json()
    sub1 = VenueSubscription.objects.get(pk=d1["id"])
    assert d1["venue_id"] == unapproved_venue.id
    assert d1["plan_id"] == active_plan_30.id
    assert d1["plan_name"] == "Monthly"
    assert d1["note"] == "Bank transfer #101"
    assert d1["jalali_expires_at"] == format_jalali(sub1.expires_at)
    assert sub1.expires_at == sub1.starts_at + timedelta(days=30)

    # Subsequent activation stacks onto sub1.expires_at
    r2 = client.post(
        f"/api/v1/venues/admin/venues/{unapproved_venue.id}/subscription/activate",
        data=json.dumps({"plan_id": active_plan_60.id, "note": "Extension #102"}),
        content_type="application/json",
    )
    assert r2.status_code == 201
    d2 = r2.json()
    sub2 = VenueSubscription.objects.get(pk=d2["id"])
    assert sub2.starts_at == sub1.expires_at
    assert sub2.expires_at == sub1.expires_at + timedelta(days=60)

    # Inactive plan -> 400 INACTIVE_SUBSCRIPTION_PLAN
    r_inactive = client.post(
        url,
        data=json.dumps({"plan_id": inactive_plan.id}),
        content_type="application/json",
    )
    assert r_inactive.status_code == 400
    assert r_inactive.json()["error_code"] == "INACTIVE_SUBSCRIPTION_PLAN"

    # Unknown venue -> 404
    r_bad_venue = client.post(
        "/api/v1/venues/admin/venues/999999/subscription/activate/",
        data=json.dumps({"plan_id": active_plan_30.id}),
        content_type="application/json",
    )
    assert r_bad_venue.status_code == 404

    # Unknown plan -> 404
    r_bad_plan = client.post(
        url,
        data=json.dumps({"plan_id": 999999}),
        content_type="application/json",
    )
    assert r_bad_plan.status_code == 404


def test_activate_subscription_allow_inactive_plan_flag(owner_user, admin_user):
    venue = _create_venue(owner=owner_user, is_approved=True)
    plan = _create_plan(duration_days=30, is_active=False)
    t0 = datetime(2026, 6, 1, 12, 0, 0, tzinfo=UTC)

    # Default allow_inactive_plan=False rejects inactive plans
    with pytest.raises(InactiveSubscriptionPlanError):
        activate_subscription(venue, plan=plan, activated_by=admin_user, now=t0)

    # Callback settlement path passes allow_inactive_plan=True -> succeeds
    sub = activate_subscription(
        venue,
        plan=plan,
        activated_by=admin_user,
        note="Online payment #1",
        now=t0,
        allow_inactive_plan=True,
    )
    assert sub.venue_id == venue.id
    assert sub.plan_id == plan.id
    assert sub.starts_at == t0
    assert sub.expires_at == t0 + timedelta(days=30)

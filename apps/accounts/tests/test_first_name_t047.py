"""T-047 m4 tests: User.first_name, PATCH /api/v1/accounts/me/, and review reviewer_name."""
from __future__ import annotations

import json
from datetime import timedelta

import pytest
from django.test import Client
from django.utils import timezone

from apps.accounts.models import UserRole
from apps.bookings.models import BookingStatus
from apps.bookings.tests.factories import BookingFactory
from apps.reviews.models import Review
from apps.venues.tests.factories import UserFactory

pytestmark = pytest.mark.django_db


def test_patch_accounts_me_and_auth_me_first_name():
    user = UserFactory(role=UserRole.CUSTOMER)
    assert user.first_name == ""

    client = Client()
    # Unauthenticated -> 401
    assert (
        client.patch(
            "/api/v1/accounts/me/",
            data=json.dumps({"first_name": "Sara"}),
            content_type="application/json",
        ).status_code
        == 401
    )

    client.force_login(user)

    # GET /api/v1/auth/me/ includes first_name
    me_resp = client.get("/api/v1/auth/me/")
    assert me_resp.status_code == 200
    assert me_resp.json()["first_name"] == ""

    # PATCH strips whitespace
    patch_resp = client.patch(
        "/api/v1/accounts/me/",
        data=json.dumps({"first_name": "  سارا  "}),
        content_type="application/json",
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["first_name"] == "سارا"
    user.refresh_from_db()
    assert user.first_name == "سارا"

    # Too long (>100 chars) -> 422
    too_long = client.patch(
        "/api/v1/accounts/me/",
        data=json.dumps({"first_name": "a" * 101}),
        content_type="application/json",
    )
    assert too_long.status_code == 422

    # Empty string clears first_name
    clear_resp = client.patch(
        "/api/v1/accounts/me/",
        data=json.dumps({"first_name": "   "}),
        content_type="application/json",
    )
    assert clear_resp.status_code == 200
    assert clear_resp.json()["first_name"] == ""
    user.refresh_from_db()
    assert user.first_name == ""


def test_review_reviewer_name_uses_first_name_or_customer():
    user = UserFactory(role=UserRole.CUSTOMER, first_name="علی")
    booking = BookingFactory(
        customer=user,
        status=BookingStatus.COMPLETED,
        end_at=timezone.now() - timedelta(hours=2),
    )
    Review.objects.create(booking=booking, rating=5, text="عالی بود", is_visible=True)

    client = Client()
    resp_named = client.get(f"/api/v1/reviews/venues/{booking.venue_id}/")
    assert resp_named.status_code == 200
    assert resp_named.json()["reviews"][0]["reviewer_name"] == "علی"

    user.first_name = ""
    user.save(update_fields=["first_name"])

    resp_blank = client.get(f"/api/v1/reviews/venues/{booking.venue_id}/")
    assert resp_blank.status_code == 200
    assert resp_blank.json()["reviews"][0]["reviewer_name"] == "Customer"

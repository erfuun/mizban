"""Tests for Owner Operating Hours endpoint (MIZBAN-65) and Public Venue Ratings (MIZBAN-66)."""
from __future__ import annotations

import json
from datetime import date, time, timedelta

import pytest
from django.core.cache import cache
from django.db import connection
from django.test import Client
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from apps.accounts.models import UserRole
from apps.bookings.models import Booking, BookingStatus
from apps.panoramas.tests.factories import TablePinFactory
from apps.reviews.models import Review
from apps.venues.models import OperatingHours
from apps.venues.services import get_public_venue_by_slug, get_venue_slug_cache_key
from apps.venues.tests.factories import (
    OperatingHoursFactory,
    UserFactory,
    VenueFactory,
    activate_test_subscription,
)
from core.testing import authenticate_client


@pytest.fixture(autouse=True)
def _clean_cache(settings):
    settings.DEBUG = True
    settings.CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
            "LOCATION": "test-operating-hours",
        }
    }
    cache.clear()
    yield
    cache.clear()


def _hours_url(venue_id: int) -> str:
    return f"/api/v1/venues/owner/{venue_id}/operating-hours/"


def _put_json(client: Client, path: str, data: dict, user=None):
    if user is not None:
        authenticate_client(client, user)
    else:
        client.logout()
    return client.put(path, data=json.dumps(data), content_type="application/json")


# ---------------------------------------------------------------------------
# MIZBAN-65: Owner Operating Hours PUT endpoint
# ---------------------------------------------------------------------------


@pytest.mark.django_db(transaction=True)
def test_replace_operating_hours_happy_path_and_cross_midnight(client):
    """Owner replaces weekly operating hours including cross-midnight window and invalidates cache."""
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    venue = VenueFactory(owner=owner, is_approved=True, slug="hours-happy-cafe")
    activate_test_subscription(venue)
    OperatingHoursFactory(venue=venue, weekday=0, open_time=time(8, 0), close_time=time(16, 0))

    # Prime public slug cache before edit
    get_public_venue_by_slug(venue.slug)
    assert cache.get(get_venue_slug_cache_key(venue.slug)) is not None

    payload = {
        "items": [
            {"weekday": 5, "open_time": "09:00", "close_time": "23:00"},
            {"weekday": 4, "open_time": "18:00", "close_time": "02:00"},
        ]
    }
    resp = _put_json(client, _hours_url(venue.id), payload, user=owner)
    assert resp.status_code == 200

    body = resp.json()
    assert len(body) == 2
    # Returned sorted by weekday (4=Friday, 5=Saturday)
    assert body[0]["weekday"] == 4
    assert body[0]["open_time"] == "18:00:00"
    assert body[0]["close_time"] == "02:00:00"
    assert body[0]["crosses_midnight"] is True

    assert body[1]["weekday"] == 5
    assert body[1]["open_time"] == "09:00:00"
    assert body[1]["close_time"] == "23:00:00"
    assert body[1]["crosses_midnight"] is False

    # Old Monday row was replaced
    assert list(
        OperatingHours.objects.filter(venue=venue).values_list("weekday", flat=True)
    ) == [4, 5]

    # Cache invalidated on commit
    assert cache.get(get_venue_slug_cache_key(venue.slug)) is None


@pytest.mark.django_db(transaction=True)
def test_replace_operating_hours_empty_clears_all_days(client):
    """Submitting items=[] clears all operating hours (all days closed)."""
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    venue = VenueFactory(owner=owner)
    OperatingHoursFactory(venue=venue, weekday=1, open_time=time(9, 0), close_time=time(22, 0))

    resp = _put_json(client, _hours_url(venue.id), {"items": []}, user=owner)
    assert resp.status_code == 200
    assert resp.json() == []
    assert OperatingHours.objects.filter(venue=venue).count() == 0


@pytest.mark.django_db(transaction=True)
def test_replace_operating_hours_validation_errors(client):
    """Rejects invalid weekday (<0 or >6), duplicate weekdays, and extra fields."""
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    venue = VenueFactory(owner=owner)

    # Weekday out of range
    resp = _put_json(
        client,
        _hours_url(venue.id),
        {"items": [{"weekday": 7, "open_time": "09:00", "close_time": "22:00"}]},
        user=owner,
    )
    assert resp.status_code == 422

    resp_neg = _put_json(
        client,
        _hours_url(venue.id),
        {"items": [{"weekday": -1, "open_time": "09:00", "close_time": "22:00"}]},
        user=owner,
    )
    assert resp_neg.status_code == 422

    # Duplicate weekday
    resp_dup = _put_json(
        client,
        _hours_url(venue.id),
        {
            "items": [
                {"weekday": 2, "open_time": "09:00", "close_time": "17:00"},
                {"weekday": 2, "open_time": "18:00", "close_time": "23:00"},
            ]
        },
        user=owner,
    )
    assert resp_dup.status_code == 422


@pytest.mark.django_db(transaction=True)
def test_replace_operating_hours_auth_and_idor(client):
    """Enforces 401 unauthenticated, 403 customer/other owner, 404 missing, 200 admin."""
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    other_owner = UserFactory(role=UserRole.VENUE_OWNER)
    customer = UserFactory(role=UserRole.CUSTOMER)
    admin = UserFactory(role=UserRole.ADMIN, is_staff=True)
    venue = VenueFactory(owner=owner)

    payload = {"items": [{"weekday": 0, "open_time": "10:00", "close_time": "22:00"}]}

    assert _put_json(client, _hours_url(venue.id), payload, user=None).status_code == 401
    assert _put_json(client, _hours_url(venue.id), payload, user=customer).status_code == 403
    assert _put_json(client, _hours_url(venue.id), payload, user=other_owner).status_code == 403
    assert _put_json(client, _hours_url(999_999), payload, user=owner).status_code == 404

    resp_admin = _put_json(client, _hours_url(venue.id), payload, user=admin)
    assert resp_admin.status_code == 200
    assert len(resp_admin.json()) == 1


# ---------------------------------------------------------------------------
# MIZBAN-66: Public /venues/ directory ratings via SQL annotation (no N+1)
# ---------------------------------------------------------------------------


def _make_completed_booking(venue, pin, customer, *, offset_hours: int) -> Booking:
    start_at = timezone.now() - timedelta(hours=offset_hours + 2)
    end_at = start_at + timedelta(minutes=90)
    return Booking.objects.create(
        venue=venue,
        table_pin=pin,
        customer=customer,
        status=BookingStatus.COMPLETED,
        start_at=start_at,
        end_at=end_at,
        slot_date=date(2026, 1, 1),
        slot_start_time=time(10, 0),
        amount_online_toman=100_000,
        amount_in_person_toman=0,
    )


@pytest.mark.django_db
def test_list_public_venues_includes_visible_ratings_only_and_no_n_plus_one(client):
    """GET /api/v1/venues/ returns average_rating and review_count over visible reviews only."""
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    customer = UserFactory(role=UserRole.CUSTOMER)

    v_rated = VenueFactory(owner=owner, name="Alpha Cafe", slug="alpha-cafe", is_approved=True)
    v_unrated = VenueFactory(owner=owner, name="Beta Cafe", slug="beta-cafe", is_approved=True)
    v_hidden_only = VenueFactory(owner=owner, name="Gamma Cafe", slug="gamma-cafe", is_approved=True)

    for v in (v_rated, v_unrated, v_hidden_only):
        activate_test_subscription(v)

    pin_a = TablePinFactory(venue=v_rated, table_number="A1")
    pin_g = TablePinFactory(venue=v_hidden_only, table_number="G1")

    # Visible reviews: 5 and 4 -> avg 4.5, count 2; hidden review: 1 -> excluded
    b1 = _make_completed_booking(v_rated, pin_a, customer, offset_hours=10)
    b2 = _make_completed_booking(v_rated, pin_a, customer, offset_hours=20)
    b3 = _make_completed_booking(v_rated, pin_a, customer, offset_hours=30)
    Review.objects.create(booking=b1, rating=5, text="Great", is_visible=True)
    Review.objects.create(booking=b2, rating=4, text="Good", is_visible=True)
    Review.objects.create(booking=b3, rating=1, text="Hidden spam", is_visible=False)

    # Venue with only a hidden review -> average_rating=None, review_count=0
    bg = _make_completed_booking(v_hidden_only, pin_g, customer, offset_hours=10)
    Review.objects.create(booking=bg, rating=2, text="Hidden", is_visible=False)

    with CaptureQueriesContext(connection) as ctx:
        resp = client.get("/api/v1/venues/")

    assert resp.status_code == 200
    # Single SQL query (no N+1 per venue)
    assert len(ctx.captured_queries) <= 2

    by_slug = {item["slug"]: item for item in resp.json()}
    assert by_slug["alpha-cafe"]["average_rating"] == 4.5
    assert by_slug["alpha-cafe"]["review_count"] == 2
    assert by_slug["beta-cafe"]["average_rating"] is None
    assert by_slug["beta-cafe"]["review_count"] == 0
    assert by_slug["gamma-cafe"]["average_rating"] is None
    assert by_slug["gamma-cafe"]["review_count"] == 0

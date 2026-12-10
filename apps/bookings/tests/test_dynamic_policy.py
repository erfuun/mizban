"""Tests for dynamic per-venue reservation lead-time and cancellation policies."""
from __future__ import annotations

import json
from datetime import UTC, date, datetime, time, timedelta

import pytest
from django.test import Client

from apps.accounts.models import UserRole
from apps.bookings.models import BookingStatus
from apps.bookings.services import (
    cancel_booking,
    compute_booking_cancel_eligibility,
    create_booking_lock,
)
from apps.panoramas.tests.factories import TablePinFactory
from apps.scheduling.services import generate_slots, get_venue_slots_for_date
from apps.venues.tests.factories import (
    OperatingHoursFactory,
    UserFactory,
    VenueFactory,
    activate_test_subscription,
)
from core.exceptions import CancellationWindowClosedError, LeadTimeViolationError
from core.jalali import TEHRAN
from core.policy import ReservationPolicyMode
from core.testing import authenticate_client


def test_previous_midnight_lead_time_boundary():
    """PREVIOUS_MIDNIGHT allows booking up to 00:00:00 Tehran on the slot day and rejects 00:00:01."""
    slot_day = date(2026, 1, 10)
    midnight_tehran = datetime(2026, 1, 10, 0, 0, 0, tzinfo=TEHRAN).astimezone(UTC)

    slots_at_midnight = generate_slots(
        open_time=time(10, 0),
        close_time=time(14, 0),
        on_date=slot_day,
        now=midnight_tehran,
        lead_policy=ReservationPolicyMode.PREVIOUS_MIDNIGHT,
        lead_hours=12,
    )
    assert all(s.is_bookable for s in slots_at_midnight)

    slots_after_midnight = generate_slots(
        open_time=time(10, 0),
        close_time=time(14, 0),
        on_date=slot_day,
        now=midnight_tehran + timedelta(seconds=1),
        lead_policy=ReservationPolicyMode.PREVIOUS_MIDNIGHT,
        lead_hours=12,
    )
    assert all(not s.is_bookable for s in slots_after_midnight)
    assert all(s.disabled_reason == "LEAD_TIME_VIOLATION" for s in slots_after_midnight)


@pytest.mark.django_db(transaction=True)
def test_owner_can_update_venue_reservation_policies_and_public_api_reflects_change():
    """Owner PUT /api/v1/venues/owner/venues/{id} updates policy fields and invalidates public cache."""
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    venue = VenueFactory(owner=owner, is_approved=True)
    activate_test_subscription(venue)

    client = Client()
    # Warm public cache with defaults
    pub_before = client.get(f"/api/v1/venues/{venue.slug}")
    assert pub_before.status_code == 200
    assert pub_before.json()["booking_lead_policy"] == ReservationPolicyMode.HOURS_BEFORE
    assert pub_before.json()["booking_lead_hours"] == 12
    assert pub_before.json()["cancellation_policy"] == ReservationPolicyMode.HOURS_BEFORE
    assert pub_before.json()["cancellation_hours"] == 12

    authenticate_client(client, owner)
    resp = client.put(
        f"/api/v1/venues/owner/venues/{venue.id}",
        data=json.dumps(
            {
                "booking_lead_policy": ReservationPolicyMode.PREVIOUS_MIDNIGHT,
                "booking_lead_hours": 6,
                "cancellation_policy": ReservationPolicyMode.HOURS_BEFORE,
                "cancellation_hours": 4,
            }
        ),
        content_type="application/json",
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["booking_lead_policy"] == ReservationPolicyMode.PREVIOUS_MIDNIGHT
    assert body["booking_lead_hours"] == 6
    assert body["cancellation_policy"] == ReservationPolicyMode.HOURS_BEFORE
    assert body["cancellation_hours"] == 4

    # Public endpoint reflects new policy immediately (cache invalidated)
    pub_after = client.get(f"/api/v1/venues/{venue.slug}")
    assert pub_after.status_code == 200
    assert pub_after.json()["booking_lead_policy"] == ReservationPolicyMode.PREVIOUS_MIDNIGHT
    assert pub_after.json()["cancellation_hours"] == 4


@pytest.mark.django_db
def test_owner_update_rejects_invalid_policy_values():
    """Out-of-range hours or unknown policy modes fail validation with 422."""
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    venue = VenueFactory(owner=owner)
    client = Client()
    authenticate_client(client, owner)

    bad_mode = client.put(
        f"/api/v1/venues/owner/venues/{venue.id}",
        data=json.dumps({"cancellation_policy": "INVALID_MODE"}),
        content_type="application/json",
    )
    assert bad_mode.status_code == 422

    bad_hours = client.put(
        f"/api/v1/venues/owner/venues/{venue.id}",
        data=json.dumps({"cancellation_hours": 999}),
        content_type="application/json",
    )
    assert bad_hours.status_code == 422


@pytest.mark.django_db
def test_booking_snapshots_venue_cancellation_policy_against_later_owner_changes():
    """Owner tightening venue policy after booking does not affect already-created bookings."""
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    customer = UserFactory(role=UserRole.CUSTOMER)
    venue = VenueFactory(
        owner=owner,
        is_approved=True,
        booking_lead_policy=ReservationPolicyMode.HOURS_BEFORE,
        booking_lead_hours=6,
        cancellation_policy=ReservationPolicyMode.HOURS_BEFORE,
        cancellation_hours=6,
    )
    OperatingHoursFactory(
        venue=venue,
        weekday=date(2026, 2, 10).weekday(),
        open_time=time(10, 0),
        close_time=time(22, 0),
    )
    pin = TablePinFactory(venue=venue, reservation_fee_toman=40_000)

    slot_day = date(2026, 2, 10)
    slot_start_utc = datetime.combine(slot_day, time(18, 0), tzinfo=TEHRAN).astimezone(UTC)
    created_now = slot_start_utc - timedelta(hours=20)

    booking = create_booking_lock(
        user=customer,
        table_pin=pin,
        slot_date=slot_day,
        slot_start_time=time(18, 0),
        now=created_now,
    )
    assert booking.cancellation_policy_snapshot == ReservationPolicyMode.HOURS_BEFORE
    assert booking.cancellation_hours_snapshot == 6

    booking.transition_to(BookingStatus.CONFIRMED)

    # Owner tightens venue policy to 48 hours after booking was confirmed
    venue.cancellation_policy = ReservationPolicyMode.HOURS_BEFORE
    venue.cancellation_hours = 48
    venue.save(update_fields=["cancellation_policy", "cancellation_hours"])

    # 8 hours before slot: still allowed because booking snapshotted 6h!
    cancel_now = slot_start_utc - timedelta(hours=8)
    is_cancellable, refund = compute_booking_cancel_eligibility(booking, now=cancel_now)
    assert is_cancellable is True
    assert refund == 40_000

    result = cancel_booking(booking=booking, actor=customer, now=cancel_now)
    assert result.status == BookingStatus.CANCELLED
    assert result.refunded_to_wallet_toman == 40_000


@pytest.mark.django_db
def test_previous_midnight_cancellation_and_lead_time_enforcement():
    """PREVIOUS_MIDNIGHT enforces Tehran 00:00 cutoff in both create_booking_lock and cancel_booking."""
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    customer = UserFactory(role=UserRole.CUSTOMER)
    venue = VenueFactory(
        owner=owner,
        is_approved=True,
        booking_lead_policy=ReservationPolicyMode.PREVIOUS_MIDNIGHT,
        booking_lead_hours=12,
        cancellation_policy=ReservationPolicyMode.PREVIOUS_MIDNIGHT,
        cancellation_hours=12,
    )
    slot_day = date(2026, 3, 15)
    OperatingHoursFactory(venue=venue, weekday=slot_day.weekday(), open_time=time(10, 0), close_time=time(22, 0))
    pin = TablePinFactory(venue=venue, reservation_fee_toman=30_000)

    midnight_tehran = datetime(2026, 3, 15, 0, 0, 0, tzinfo=TEHRAN).astimezone(UTC)

    # 1 second past midnight on slot day -> lead-time violation
    with pytest.raises(LeadTimeViolationError):
        create_booking_lock(
            user=customer,
            table_pin=pin,
            slot_date=slot_day,
            slot_start_time=time(18, 0),
            now=midnight_tehran + timedelta(seconds=1),
        )

    # get_venue_slots_for_date uses venue's PREVIOUS_MIDNIGHT policy
    slots_after = get_venue_slots_for_date(venue, on_date=slot_day, now=midnight_tehran + timedelta(seconds=1))
    assert slots_after and all(not s.is_bookable for s in slots_after)

    # 1 minute before midnight -> booking succeeds and snapshots PREVIOUS_MIDNIGHT
    booking = create_booking_lock(
        user=customer,
        table_pin=pin,
        slot_date=slot_day,
        slot_start_time=time(18, 0),
        now=midnight_tehran - timedelta(minutes=1),
    )
    assert booking.cancellation_policy_snapshot == ReservationPolicyMode.PREVIOUS_MIDNIGHT
    booking.transition_to(BookingStatus.CONFIRMED)

    # 1 second past midnight -> cancellation rejected
    with pytest.raises(CancellationWindowClosedError) as exc_info:
        cancel_booking(booking=booking, actor=customer, now=midnight_tehran + timedelta(seconds=1))
    assert exc_info.value.details["cancellation_policy"] == ReservationPolicyMode.PREVIOUS_MIDNIGHT

    # Exactly at midnight -> cancellation allowed
    result = cancel_booking(booking=booking, actor=customer, now=midnight_tehran)
    assert result.status == BookingStatus.CANCELLED
    assert result.refunded_to_wallet_toman == 30_000

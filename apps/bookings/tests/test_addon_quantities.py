"""Tests for Design Add-on Quantities (FR-12) on booking initiation and split receipt."""
from __future__ import annotations

import json
from datetime import time, timedelta

import pytest
from django.test import Client
from django.utils import timezone

from apps.accounts.models import UserRole
from apps.bookings.models import Booking, BookingAddon, BookingStatus
from apps.panoramas.tests.factories import SpaceFactory, TablePinFactory
from apps.venues.tests.factories import (
    DesignAddonFactory,
    OperatingHoursFactory,
    UserFactory,
    VenueFactory,
    activate_test_subscription,
)
from core.jalali import TEHRAN
from core.testing import authenticate_client

pytestmark = pytest.mark.django_db


def _setup_bookable_venue():
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    customer = UserFactory(role=UserRole.CUSTOMER)
    venue = VenueFactory(owner=owner, is_approved=True)
    activate_test_subscription(venue)

    target_date = (timezone.now().astimezone(TEHRAN) + timedelta(days=3)).date()
    OperatingHoursFactory(
        venue=venue,
        weekday=target_date.weekday(),
        open_time=time(10, 0),
        close_time=time(22, 0),
    )
    space = SpaceFactory(venue=venue, is_active=True)
    pin = TablePinFactory(venue=venue, space=space, is_active=True, reservation_fee_toman=100_000)
    addon_flowers = DesignAddonFactory(venue=venue, title="گل‌آرایی", fee=150_000, is_active=True)
    addon_candles = DesignAddonFactory(venue=venue, title="شمع‌آرایی", fee=40_000, is_active=True)
    return {
        "owner": owner,
        "customer": customer,
        "venue": venue,
        "pin": pin,
        "target_date": target_date,
        "addon_flowers": addon_flowers,
        "addon_candles": addon_candles,
    }


def test_initiate_booking_with_addon_quantities_and_receipt():
    ctx = _setup_bookable_venue()
    client = authenticate_client(Client(), ctx["customer"])

    resp = client.post(
        "/api/v1/bookings/initiate/",
        data=json.dumps(
            {
                "table_pin_id": ctx["pin"].id,
                "venue_id": ctx["venue"].id,
                "slot_date": ctx["target_date"].isoformat(),
                "slot_start_time": "10:00",
                "addons": [
                    {"addon_id": ctx["addon_flowers"].id, "quantity": 2},
                    {"addon_id": ctx["addon_candles"].id, "quantity": 3},
                ],
            }
        ),
        content_type="application/json",
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["amount_online_toman"] == 100_000
    assert data["amount_in_person_toman"] == 2 * 150_000 + 3 * 40_000

    booking = Booking.objects.get(id=data["booking_id"])
    rows = {
        ba.design_addon_id: (ba.quantity, ba.price_snapshot_toman)
        for ba in BookingAddon.objects.filter(booking=booking)
    }
    assert rows == {
        ctx["addon_flowers"].id: (2, 150_000),
        ctx["addon_candles"].id: (3, 40_000),
    }

    # Confirm booking and check split receipt exposes quantity & multiplied line_total_toman
    booking.transition_to(BookingStatus.CONFIRMED)
    receipt_resp = client.get(f"/api/v1/bookings/{booking.id}/receipt/")
    assert receipt_resp.status_code == 200
    receipt = receipt_resp.json()
    assert receipt["total_online_toman"] == 100_000
    assert receipt["total_in_person_toman"] == 420_000
    assert receipt["grand_total_toman"] == 520_000
    items_by_id = {item["addon_id"]: item for item in receipt["payable_in_person"]["items"]}
    assert items_by_id[ctx["addon_flowers"].id]["quantity"] == 2
    assert items_by_id[ctx["addon_flowers"].id]["unit_fee_toman"] == 150_000
    assert items_by_id[ctx["addon_flowers"].id]["line_total_toman"] == 300_000
    assert items_by_id[ctx["addon_candles"].id]["quantity"] == 3
    assert items_by_id[ctx["addon_candles"].id]["unit_fee_toman"] == 40_000
    assert items_by_id[ctx["addon_candles"].id]["line_total_toman"] == 120_000


def test_initiate_booking_legacy_addon_ids_backward_compatible():
    ctx = _setup_bookable_venue()
    client = authenticate_client(Client(), ctx["customer"])

    resp = client.post(
        "/api/v1/bookings/initiate/",
        data=json.dumps(
            {
                "table_pin_id": ctx["pin"].id,
                "venue_id": ctx["venue"].id,
                "slot_date": ctx["target_date"].isoformat(),
                "slot_start_time": "12:00",
                "addon_ids": [ctx["addon_flowers"].id],
            }
        ),
        content_type="application/json",
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["amount_in_person_toman"] == 150_000
    ba = BookingAddon.objects.get(booking_id=data["booking_id"])
    assert ba.quantity == 1
    assert ba.price_snapshot_toman == 150_000


@pytest.mark.parametrize("bad_quantity", [0, -1, 21])
def test_initiate_booking_rejects_out_of_range_quantity(bad_quantity):
    ctx = _setup_bookable_venue()
    client = authenticate_client(Client(), ctx["customer"])

    resp = client.post(
        "/api/v1/bookings/initiate/",
        data=json.dumps(
            {
                "table_pin_id": ctx["pin"].id,
                "venue_id": ctx["venue"].id,
                "slot_date": ctx["target_date"].isoformat(),
                "slot_start_time": "14:00",
                "addons": [{"addon_id": ctx["addon_flowers"].id, "quantity": bad_quantity}],
            }
        ),
        content_type="application/json",
    )
    assert resp.status_code == 422


def test_initiate_booking_rejects_duplicate_addon_quantity_overflow():
    ctx = _setup_bookable_venue()
    client = authenticate_client(Client(), ctx["customer"])

    resp = client.post(
        "/api/v1/bookings/initiate/",
        data=json.dumps(
            {
                "table_pin_id": ctx["pin"].id,
                "venue_id": ctx["venue"].id,
                "slot_date": ctx["target_date"].isoformat(),
                "slot_start_time": "16:00",
                "addons": [
                    {"addon_id": ctx["addon_flowers"].id, "quantity": 15},
                    {"addon_id": ctx["addon_flowers"].id, "quantity": 10},
                ],
            }
        ),
        content_type="application/json",
    )
    assert resp.status_code == 400
    assert resp.json()["error_code"] == "INVALID_ADDON"

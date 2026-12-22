"""PostgreSQL tests for owner bookings list and SpaceOut.panorama_status (Task PH-06-02-PRE)."""
from __future__ import annotations

import uuid
from datetime import timedelta

import pytest
from django.db import connection
from django.test import Client
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from apps.accounts.models import UserRole
from apps.bookings.models import BookingStatus
from apps.bookings.tests.factories import BookingFactory
from apps.panoramas.models import PanoramaImage, PanoramaStatus, Space
from apps.panoramas.tests.factories import TablePinFactory
from apps.venues.tests.factories import UserFactory, VenueFactory

pytestmark = pytest.mark.django_db


class TestOwnerVenueBookingsEndpoint:
    def test_owner_lists_own_bookings_with_phone_only_on_confirmed_and_nearest_first(self):
        owner = UserFactory(role=UserRole.VENUE_OWNER)
        venue = VenueFactory(owner=owner, is_approved=True)
        pin = TablePinFactory(venue=venue, table_number="T-12", reservation_fee_toman=75_000)

        customer = UserFactory(role=UserRole.CUSTOMER, phone="09123456789")
        now = timezone.now()
        confirmed = BookingFactory(
            venue=venue,
            table_pin=pin,
            customer=customer,
            status=BookingStatus.CONFIRMED,
            start_at=now + timedelta(days=4),
            end_at=now + timedelta(days=4, hours=1, minutes=30),
            amount_online_toman=75_000,
            amount_in_person_toman=120_000,
        )
        pending = BookingFactory(
            venue=venue,
            table_pin=pin,
            customer=customer,
            status=BookingStatus.PENDING_PAYMENT,
            start_at=now + timedelta(days=2),
            end_at=now + timedelta(days=2, hours=1, minutes=30),
            amount_online_toman=75_000,
            amount_in_person_toman=0,
        )
        cancelled = BookingFactory(
            venue=venue,
            table_pin=pin,
            customer=customer,
            status=BookingStatus.CANCELLED,
            start_at=now + timedelta(days=5),
            end_at=now + timedelta(days=5, hours=1, minutes=30),
            amount_online_toman=75_000,
            amount_in_person_toman=0,
        )
        expired = BookingFactory(
            venue=venue,
            table_pin=pin,
            customer=customer,
            status=BookingStatus.EXPIRED,
            start_at=now + timedelta(days=6),
            end_at=now + timedelta(days=6, hours=1, minutes=30),
            amount_online_toman=75_000,
            amount_in_person_toman=0,
        )
        completed = BookingFactory(
            venue=venue,
            table_pin=pin,
            customer=customer,
            status=BookingStatus.COMPLETED,
            start_at=now + timedelta(days=7),
            end_at=now + timedelta(days=7, hours=1, minutes=30),
            amount_online_toman=75_000,
            amount_in_person_toman=0,
        )

        client = Client()
        client.force_login(owner)
        resp = client.get(f"/api/v1/venues/owner/venues/{venue.id}/bookings/")
        assert resp.status_code == 200

        items = resp.json()
        assert [item["booking_id"] for item in items] == [
            pending.id,
            confirmed.id,
            cancelled.id,
            expired.id,
            completed.id,
        ]
        # BR-13 / ASM-002: full phone visible ONLY on CONFIRMED bookings; None otherwise
        assert items[0]["customer_phone"] is None
        assert items[0]["customer_phone_masked"] is None
        assert items[1]["customer_phone"] == "09123456789"
        assert items[1]["customer_phone_masked"] == "0912***789"
        for non_confirmed in items[2:]:
            assert non_confirmed["customer_phone"] is None
            assert non_confirmed["customer_phone_masked"] is None

        assert items[0]["table_number"] == "T-12"
        assert items[0]["status"] == BookingStatus.PENDING_PAYMENT
        assert items[0]["amount_online_toman"] == 75_000
        assert items[0]["amount_in_person_toman"] == 0
        assert items[0]["jalali_date"] != ""
        assert items[0]["start_jalali"] != ""
        assert items[0]["end_jalali"] != ""

    def test_empty_venue_returns_empty_list(self):
        owner = UserFactory(role=UserRole.VENUE_OWNER)
        venue = VenueFactory(owner=owner)
        client = Client()
        client.force_login(owner)
        resp = client.get(f"/api/v1/venues/owner/venues/{venue.id}/bookings/")
        assert resp.status_code == 200
        assert resp.json() == []

    def test_permissions_401_403_404(self):
        owner = UserFactory(role=UserRole.VENUE_OWNER)
        other_owner = UserFactory(role=UserRole.VENUE_OWNER)
        customer = UserFactory(role=UserRole.CUSTOMER)
        venue = VenueFactory(owner=owner)

        anon = Client()
        assert anon.get(f"/api/v1/venues/owner/venues/{venue.id}/bookings/").status_code == 401

        c_client = Client()
        c_client.force_login(customer)
        assert c_client.get(f"/api/v1/venues/owner/venues/{venue.id}/bookings/").status_code == 403

        o_client = Client()
        o_client.force_login(other_owner)
        assert o_client.get(f"/api/v1/venues/owner/venues/{venue.id}/bookings/").status_code == 403

        owner_client = Client()
        owner_client.force_login(owner)
        assert owner_client.get("/api/v1/venues/owner/venues/9999999/bookings/").status_code == 404

    def test_bounded_constant_query_count(self):
        owner = UserFactory(role=UserRole.VENUE_OWNER)
        venue = VenueFactory(owner=owner)
        pin = TablePinFactory(venue=venue)
        customer = UserFactory(role=UserRole.CUSTOMER)
        now = timezone.now()
        BookingFactory(
            venue=venue,
            table_pin=pin,
            customer=customer,
            start_at=now + timedelta(days=1),
            end_at=now + timedelta(days=1, hours=1, minutes=30),
        )

        client = Client()
        client.force_login(owner)
        with CaptureQueriesContext(connection) as ctx1:
            r1 = client.get(f"/api/v1/venues/owner/venues/{venue.id}/bookings/")
        assert r1.status_code == 200

        for idx in range(4):
            BookingFactory(
                venue=venue,
                table_pin=pin,
                customer=customer,
                start_at=now + timedelta(days=idx + 2),
                end_at=now + timedelta(days=idx + 2, hours=1, minutes=30),
            )

        with CaptureQueriesContext(connection) as ctx5:
            r5 = client.get(f"/api/v1/venues/owner/venues/{venue.id}/bookings/")
        assert r5.status_code == 200
        assert len(r5.json()) == 5
        assert len(ctx5) == len(ctx1)

    def test_filters_by_status_and_date_range(self):
        owner = UserFactory(role=UserRole.VENUE_OWNER)
        venue = VenueFactory(owner=owner, is_approved=True)
        pin = TablePinFactory(venue=venue, table_number="T-1")
        customer = UserFactory(role=UserRole.CUSTOMER)
        now = timezone.now().replace(hour=10, minute=0, second=0, microsecond=0)

        b_day1_confirmed = BookingFactory(
            venue=venue,
            table_pin=pin,
            customer=customer,
            status=BookingStatus.CONFIRMED,
            start_at=now + timedelta(days=1),
            end_at=now + timedelta(days=1, hours=1, minutes=30),
        )
        b_day2_pending = BookingFactory(
            venue=venue,
            table_pin=pin,
            customer=customer,
            status=BookingStatus.PENDING_PAYMENT,
            start_at=now + timedelta(days=2),
            end_at=now + timedelta(days=2, hours=1, minutes=30),
        )
        b_day4_cancelled = BookingFactory(
            venue=venue,
            table_pin=pin,
            customer=customer,
            status=BookingStatus.CANCELLED,
            start_at=now + timedelta(days=4),
            end_at=now + timedelta(days=4, hours=1, minutes=30),
        )

        client = Client()
        client.force_login(owner)

        r_status = client.get(
            f"/api/v1/venues/owner/venues/{venue.id}/bookings/?status={BookingStatus.PENDING_PAYMENT}"
        )
        assert r_status.status_code == 200
        assert [item["booking_id"] for item in r_status.json()] == [b_day2_pending.id]

        from_iso = b_day2_pending.slot_date.isoformat()
        to_iso = b_day4_cancelled.slot_date.isoformat()
        r_dates = client.get(
            f"/api/v1/venues/owner/venues/{venue.id}/bookings/?from_date={from_iso}&to_date={to_iso}"
        )
        assert r_dates.status_code == 200
        assert [item["booking_id"] for item in r_dates.json()] == [
            b_day2_pending.id,
            b_day4_cancelled.id,
        ]

        r_combo = client.get(
            f"/api/v1/venues/owner/venues/{venue.id}/bookings/?status={BookingStatus.CONFIRMED}&from_date={from_iso}"
        )
        assert r_combo.status_code == 200
        assert r_combo.json() == []

        r_single = client.get(
            f"/api/v1/venues/owner/venues/{venue.id}/bookings/?from_date={b_day1_confirmed.slot_date.isoformat()}&to_date={b_day1_confirmed.slot_date.isoformat()}"
        )
        assert r_single.status_code == 200
        assert [item["booking_id"] for item in r_single.json()] == [b_day1_confirmed.id]

        r_bad_status = client.get(
            f"/api/v1/venues/owner/venues/{venue.id}/bookings/?status=BOGUS"
        )
        assert r_bad_status.status_code == 422

        r_bad_range = client.get(
            f"/api/v1/venues/owner/venues/{venue.id}/bookings/?from_date={to_iso}&to_date={from_iso}"
        )
        assert r_bad_range.status_code == 422


class TestSpaceOutPanoramaStatus:
    def test_panorama_status_values_and_constant_queries(self):
        owner = UserFactory(role=UserRole.VENUE_OWNER)
        venue = VenueFactory(owner=owner, is_approved=True)

        Space.objects.create(venue=venue, name="No Pano", display_order=1, is_active=True)
        s_ready = Space.objects.create(venue=venue, name="Ready", display_order=2, is_active=True)
        p_ready = PanoramaImage.objects.create(
            id=uuid.uuid4(),
            space=s_ready,
            status=PanoramaStatus.READY,
        )
        s_ready.active_panorama = p_ready
        s_ready.save(update_fields=["active_panorama"])

        client = Client()
        client.force_login(owner)
        with CaptureQueriesContext(connection) as ctx2:
            r2 = client.get(f"/api/v1/venues/{venue.id}/spaces")
        assert r2.status_code == 200
        by_name = {item["name"]: item["panorama_status"] for item in r2.json()}
        assert by_name["No Pano"] is None
        assert by_name["Ready"] == PanoramaStatus.READY

        # Add PROCESSING and FAILED spaces -> query count must stay constant
        for name, st in [
            ("Proc", PanoramaStatus.PROCESSING),
            ("Fail", PanoramaStatus.FAILED),
            ("Up", PanoramaStatus.UPLOADED),
        ]:
            sp = Space.objects.create(venue=venue, name=name, display_order=3, is_active=True)
            pano = PanoramaImage.objects.create(id=uuid.uuid4(), space=sp, status=st)
            sp.active_panorama = pano
            sp.save(update_fields=["active_panorama"])

        with CaptureQueriesContext(connection) as ctx5:
            r5 = client.get(f"/api/v1/venues/{venue.id}/spaces")
        assert r5.status_code == 200
        by_name5 = {item["name"]: item["panorama_status"] for item in r5.json()}
        assert by_name5["Proc"] == PanoramaStatus.PROCESSING
        assert by_name5["Fail"] == PanoramaStatus.FAILED
        assert by_name5["Up"] == PanoramaStatus.UPLOADED
        assert len(ctx5) == len(ctx2)

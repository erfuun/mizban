"""Regression tests for DEV-ONLY and demo seed management commands."""
from __future__ import annotations

from datetime import timedelta

import pytest
from django.core.management import call_command
from django.test import override_settings

from apps.billing.models import PaymentTransaction, SubscriptionPayment
from apps.bookings.models import Booking, BookingStatus
from apps.panoramas.models import PanoramaStatus
from apps.reviews.models import Review
from apps.venues.models import DesignAddon, SubscriptionPlan, Venue, VenueReviewStatus, VenueType
from apps.wallets.models import Wallet, WalletTransaction

pytestmark = pytest.mark.django_db


@override_settings(DEBUG=True)
def test_seed_dev_panorama_clear_preserves_real_cafe_and_shared_plan():
    call_command("seed_dev_panorama")
    call_command("seed_dev_real_cafe")

    assert Venue.objects.filter(slug="sample-cafe-dev").exists()
    assert Venue.objects.filter(slug="real-cafe-dev").exists()
    assert SubscriptionPlan.objects.filter(name="طرح نمونه توسعه").exists()

    call_command("seed_dev_panorama", "--clear")

    assert not Venue.objects.filter(slug="sample-cafe-dev").exists()
    assert Venue.objects.filter(slug="real-cafe-dev").exists()
    assert SubscriptionPlan.objects.filter(name="طرح نمونه توسعه").exists()


@override_settings(DEBUG=True)
def test_seed_dev_real_cafe_publishes_active_panorama():
    call_command("seed_dev_real_cafe")

    venue = Venue.objects.get(slug="real-cafe-dev")
    spaces = list(venue.spaces.select_related("active_panorama"))
    assert len(spaces) == 3
    for space in spaces:
        assert space.active_panorama is not None
        assert space.active_panorama.status == PanoramaStatus.READY
        assert (space.active_panorama.width or 0) >= 4096


@override_settings(DEBUG=True)
def test_seed_demo_cafe_complete_idempotent_across_days_and_clearable():
    call_command("seed_demo_cafe")

    firoozeh = Venue.objects.get(slug="firoozeh-cafe")
    narenj = Venue.objects.get(slug="narenj-restaurant")
    sadaf = Venue.objects.get(slug="sadaf-cafe-pending")

    assert firoozeh.is_approved is True
    assert firoozeh.review_status == VenueReviewStatus.APPROVED
    assert firoozeh.has_active_subscription() is True
    assert all(
        s.active_panorama is not None and s.active_panorama.status == PanoramaStatus.READY
        for s in firoozeh.spaces.select_related("active_panorama")
    )

    assert narenj.venue_type == VenueType.RESTAURANT
    assert narenj.city == "اصفهان"
    assert narenj.is_approved is True
    assert narenj.has_active_subscription() is True
    assert all(
        s.active_panorama is not None and s.active_panorama.status == PanoramaStatus.READY
        for s in narenj.spaces.select_related("active_panorama")
    )

    assert sadaf.is_approved is False
    assert sadaf.review_status == VenueReviewStatus.PENDING_REVIEW

    # Reviews & Persian customer first_name
    reviews = list(Review.objects.filter(booking__venue=firoozeh).select_related("booking__customer"))
    assert len(reviews) == 5
    for review in reviews:
        assert review.booking.customer.first_name != ""

    # Addon thumbnails generated
    assert DesignAddon.objects.filter(venue=firoozeh).count() == 5
    assert all(bool(a.image) for a in DesignAddon.objects.filter(venue=firoozeh))
    assert DesignAddon.objects.filter(venue=narenj).count() == 2
    assert all(bool(a.image) for a in DesignAddon.objects.filter(venue=narenj))

    # Financial records, subscription payment, and wallet ledger
    assert Booking.objects.filter(venue=firoozeh, status=BookingStatus.COMPLETED).count() == 5
    assert Booking.objects.filter(venue=firoozeh, status=BookingStatus.CONFIRMED).count() == 1
    assert PaymentTransaction.objects.filter(booking__venue=firoozeh).count() == 6
    assert SubscriptionPayment.objects.filter(venue=firoozeh).count() == 1
    assert WalletTransaction.objects.filter(
        idempotency_key__in=["demo-wallet-credit-1", "demo-wallet-debit-1", "demo-wallet-credit-2"]
    ).count() == 3
    w1 = Wallet.objects.get(user__phone="09120008001")
    assert w1.balance_toman == 110_000

    # Simulate running the command on a later day by shifting existing booking start_at
    first_booking = Booking.objects.filter(venue=firoozeh, status=BookingStatus.COMPLETED).first()
    assert first_booking is not None
    first_booking.start_at -= timedelta(days=5)
    first_booking.end_at -= timedelta(days=5)
    first_booking.save(update_fields=["start_at", "end_at"])

    call_command("seed_demo_cafe")

    assert Booking.objects.filter(venue=firoozeh, status=BookingStatus.COMPLETED).count() == 5
    assert Booking.objects.filter(venue=firoozeh, status=BookingStatus.CONFIRMED).count() == 1
    assert Review.objects.filter(booking__venue=firoozeh).count() == 5
    assert PaymentTransaction.objects.filter(booking__venue=firoozeh).count() == 6
    assert SubscriptionPayment.objects.filter(venue=firoozeh).count() == 1
    assert WalletTransaction.objects.filter(
        idempotency_key__in=["demo-wallet-credit-1", "demo-wallet-debit-1", "demo-wallet-credit-2"]
    ).count() == 3

    # Clear removes all 3 demo venues cleanly despite PROTECT FKs
    call_command("seed_demo_cafe", "--clear")
    assert not Venue.objects.filter(
        slug__in=["firoozeh-cafe", "narenj-restaurant", "sadaf-cafe-pending"]
    ).exists()

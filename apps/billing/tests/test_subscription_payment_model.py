"""Model and domain exception tests for SubscriptionPayment (Task 1)."""
from __future__ import annotations

from typing import cast

import pytest
from django.db import IntegrityError, transaction

from apps.billing.models import PaymentStatus, SubscriptionPayment
from apps.venues.models import SubscriptionPlan, Venue
from apps.venues.tests.factories import SubscriptionPlanFactory, VenueFactory
from core.exceptions import (
    FreePlanAlreadyClaimedError,
    InvalidStatusTransitionError,
    SubscriptionPlanAlreadyExistsError,
    VenueNotApprovedForSubscriptionError,
)

pytestmark = [
    pytest.mark.django_db,
]


def test_subscription_payment_constraints_and_defaults() -> None:
    venue = cast(Venue, VenueFactory())
    plan = cast(SubscriptionPlan, SubscriptionPlanFactory(price_toman=250_000))

    payment = SubscriptionPayment.objects.create(
        venue=venue,
        plan=plan,
        owner=venue.owner,
        amount_toman=250_000,
        idempotency_key="sub-pay-default-1",
    )
    assert payment.currency == "TOMAN"
    assert payment.status == PaymentStatus.INITIATED
    assert payment.provider_reference is None
    assert payment.venue_subscription is None

    # Multiple NULL provider_reference values are allowed
    payment_null_ref = SubscriptionPayment.objects.create(
        venue=venue,
        plan=plan,
        owner=venue.owner,
        amount_toman=250_000,
        idempotency_key="sub-pay-null-ref-2",
        provider_reference=None,
    )
    assert payment_null_ref.provider_reference is None

    # Non-negative amount_toman CheckConstraint
    with pytest.raises(IntegrityError):
        with transaction.atomic():
            SubscriptionPayment.objects.create(
                venue=venue,
                plan=plan,
                owner=venue.owner,
                amount_toman=-1,
                idempotency_key="sub-pay-negative-amount",
            )

    # Unique non-null provider_reference
    SubscriptionPayment.objects.create(
        venue=venue,
        plan=plan,
        owner=venue.owner,
        amount_toman=250_000,
        idempotency_key="sub-pay-ref-1",
        provider_reference="SBX-SUB-001",
    )
    with pytest.raises(IntegrityError):
        with transaction.atomic():
            SubscriptionPayment.objects.create(
                venue=venue,
                plan=plan,
                owner=venue.owner,
                amount_toman=250_000,
                idempotency_key="sub-pay-ref-2",
                provider_reference="SBX-SUB-001",
            )

    # Unique idempotency_key
    with pytest.raises(IntegrityError):
        with transaction.atomic():
            SubscriptionPayment.objects.create(
                venue=venue,
                plan=plan,
                owner=venue.owner,
                amount_toman=250_000,
                idempotency_key="sub-pay-default-1",
            )


def test_subscription_payment_transitions() -> None:
    venue = cast(Venue, VenueFactory())
    plan = cast(SubscriptionPlan, SubscriptionPlanFactory(price_toman=300_000))
    payment = SubscriptionPayment.objects.create(
        venue=venue,
        plan=plan,
        owner=venue.owner,
        amount_toman=300_000,
        idempotency_key="sub-pay-transition-1",
    )

    payment.transition_to(PaymentStatus.PENDING, provider_reference="SBX-SUB-TRANS-1")
    payment.refresh_from_db()
    assert payment.status == PaymentStatus.PENDING
    assert payment.provider_reference == "SBX-SUB-TRANS-1"

    payment.transition_to(PaymentStatus.SUCCESS, tracking_code="TRK-12345")
    payment.refresh_from_db()
    assert payment.status == PaymentStatus.SUCCESS
    assert payment.tracking_code == "TRK-12345"

    with pytest.raises(InvalidStatusTransitionError):
        payment.transition_to(PaymentStatus.FAILED)


def test_subscription_domain_exceptions_metadata() -> None:
    plan_exists = SubscriptionPlanAlreadyExistsError()
    assert plan_exists.error_code == "SUBSCRIPTION_PLAN_ALREADY_EXISTS"
    assert plan_exists.status_code == 409

    not_approved = VenueNotApprovedForSubscriptionError()
    assert not_approved.error_code == "VENUE_NOT_APPROVED_FOR_SUBSCRIPTION"
    assert not_approved.status_code == 409

    free_claimed = FreePlanAlreadyClaimedError()
    assert free_claimed.error_code == "FREE_PLAN_ALREADY_CLAIMED"
    assert free_claimed.status_code == 409

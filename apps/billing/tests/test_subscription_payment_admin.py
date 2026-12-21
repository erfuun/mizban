"""Tests for read-only SubscriptionPayment Unfold admin registration (MIZBAN-66)."""
from __future__ import annotations

from typing import cast

import pytest
from django.contrib import admin
from django.test import RequestFactory
from django.urls import reverse

from apps.accounts.models import User, UserRole
from apps.billing.admin import SubscriptionPaymentAdmin
from apps.billing.models import PaymentStatus, SubscriptionPayment
from apps.venues.models import SubscriptionPlan, Venue
from apps.venues.tests.factories import SubscriptionPlanFactory, UserFactory, VenueFactory

pytestmark = pytest.mark.django_db


def test_subscription_payment_registered_and_read_only() -> None:
    """SubscriptionPayment must be registered in Django admin as strictly read-only."""
    assert SubscriptionPayment in admin.site._registry
    model_admin = admin.site._registry[SubscriptionPayment]
    assert isinstance(model_admin, SubscriptionPaymentAdmin)

    superuser = cast(User, UserFactory(role=UserRole.ADMIN, is_staff=True, is_superuser=True))
    request = RequestFactory().get("/admin/billing/subscriptionpayment/")
    request.user = superuser

    venue = cast(Venue, VenueFactory())
    plan = cast(SubscriptionPlan, SubscriptionPlanFactory(price_toman=250_000))
    payment = SubscriptionPayment.objects.create(
        venue=venue,
        plan=plan,
        owner=venue.owner,
        amount_toman=250_000,
        status=PaymentStatus.SUCCESS,
        idempotency_key="admin-sub-pay-readonly-1",
    )

    assert model_admin.has_add_permission(request) is False
    assert model_admin.has_change_permission(request) is False
    assert model_admin.has_change_permission(request, payment) is False
    assert model_admin.has_delete_permission(request) is False
    assert model_admin.has_delete_permission(request, payment) is False

    assert model_admin.display_amount(payment) == "250,000 تومان"
    assert model_admin.display_status(payment) == (
        PaymentStatus.SUCCESS,
        payment.get_status_display(),
    )
    assert reverse("admin:billing_subscriptionpayment_changelist") == "/admin/billing/subscriptionpayment/"

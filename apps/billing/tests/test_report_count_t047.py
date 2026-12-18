"""T-047 m1 regression test: payments.count covers full date range before payment_status filter."""
from __future__ import annotations

import pytest
from django.test import Client

from apps.accounts.models import UserRole
from apps.billing.models import PaymentStatus
from apps.billing.tests.factories import PaymentTransactionFactory
from apps.venues.tests.factories import UserFactory

pytestmark = pytest.mark.django_db


def test_financial_report_payment_count_ignores_status_filter():
    admin = UserFactory(role=UserRole.ADMIN)
    PaymentTransactionFactory(status=PaymentStatus.SUCCESS, amount_toman=100_000)
    PaymentTransactionFactory(status=PaymentStatus.SUCCESS, amount_toman=200_000)
    PaymentTransactionFactory(status=PaymentStatus.FAILED, amount_toman=50_000)

    client = Client()
    client.force_login(admin)

    resp = client.get(
        "/api/v1/billing/admin/financial-report/",
        data={"payment_status": PaymentStatus.SUCCESS},
    )
    assert resp.status_code == 200
    payments = resp.json()["payments"]
    assert payments["count"] == 3
    assert payments["counts_by_status"][PaymentStatus.SUCCESS] == 2
    assert payments["counts_by_status"][PaymentStatus.FAILED] == 1
    assert len(payments["rows"]) == 2
    assert all(row["status"] == PaymentStatus.SUCCESS for row in payments["rows"])

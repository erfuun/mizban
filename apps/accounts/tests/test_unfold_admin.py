"""Smoke tests for Unfold + django-unfold-farsi admin wiring, RTL rendering, and changelists."""
from __future__ import annotations

import pytest
from django.core.checks import run_checks
from django.test import Client
from django.urls import reverse

from apps.accounts.models import User, UserRole

pytestmark = pytest.mark.django_db


def test_unfold_farsi_system_checks_clean() -> None:
    issues = [issue for issue in run_checks() if str(issue.id).startswith("unfold_farsi.")]
    assert issues == []


def test_admin_login_renders_rtl_farsi() -> None:
    client = Client()
    resp = client.get("/admin/login/")
    assert resp.status_code == 200
    html = resp.content.decode("utf-8")
    assert 'dir="rtl"' in html
    assert "unfold_farsi/css/unfold_custom.css" in html


def test_admin_dashboard_and_all_changelists_render_for_superuser() -> None:
    admin_user = User.objects.create_superuser(phone="09120009901", password="secret-password")
    client = Client()
    client.force_login(admin_user)

    index_resp = client.get("/admin/")
    assert index_resp.status_code == 200
    index_html = index_resp.content.decode("utf-8")
    assert "مدیریت میزبان" in index_html
    assert "کافه‌ها و رستوران‌ها" in index_html
    assert "درآمد موفق درگاه" in index_html

    changelist_names = [
        "admin:accounts_user_changelist",
        "admin:auth_group_changelist",
        "admin:venues_venue_changelist",
        "admin:venues_operatinghours_changelist",
        "admin:venues_designaddon_changelist",
        "admin:venues_subscriptionplan_changelist",
        "admin:venues_venuesubscription_changelist",
        "admin:panoramas_space_changelist",
        "admin:panoramas_panoramaimage_changelist",
        "admin:panoramas_tablepin_changelist",
        "admin:scheduling_blockedslot_changelist",
        "admin:bookings_booking_changelist",
        "admin:bookings_bookingaddon_changelist",
        "admin:wallets_wallet_changelist",
        "admin:wallets_wallettransaction_changelist",
        "admin:billing_paymenttransaction_changelist",
        "admin:reviews_review_changelist",
        "admin:notifications_notification_changelist",
    ]
    for url_name in changelist_names:
        resp = client.get(reverse(url_name))
        assert resp.status_code == 200, f"Expected 200 for {url_name}, got {resp.status_code}"


def test_admin_language_switcher_toggles_rtl_and_ltr() -> None:
    admin_user = User.objects.create_user(
        phone="09120009902",
        role=UserRole.ADMIN,
        is_staff=True,
        is_superuser=True,
    )
    client = Client()
    client.force_login(admin_user)

    resp_en = client.post("/i18n/setlang/", {"language": "en", "next": "/admin/"}, follow=True)
    assert resp_en.status_code == 200
    assert 'dir="ltr"' in resp_en.content.decode("utf-8")

    resp_fa = client.post("/i18n/setlang/", {"language": "fa", "next": "/admin/"}, follow=True)
    assert resp_fa.status_code == 200
    assert 'dir="rtl"' in resp_fa.content.decode("utf-8")

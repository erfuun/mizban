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


def test_user_and_group_admin_use_unfold_forms_and_flows() -> None:
    from django.contrib import admin
    from django.contrib.auth.models import Group
    from unfold.forms import AdminPasswordChangeForm
    from unfold.forms import UserChangeForm as UnfoldUserChangeForm
    from unfold.forms import UserCreationForm as UnfoldUserCreationForm
    from unfold_farsi.admin import ModelAdmin

    user_admin = admin.site._registry[User]
    group_admin = admin.site._registry[Group]
    assert isinstance(user_admin, ModelAdmin)
    assert isinstance(group_admin, ModelAdmin)
    assert issubclass(user_admin.form, UnfoldUserChangeForm)
    assert issubclass(user_admin.add_form, UnfoldUserCreationForm)
    assert issubclass(user_admin.change_password_form, AdminPasswordChangeForm)

    superuser = User.objects.create_superuser(phone="09120009903", password="secret-password-1")
    client = Client()
    client.force_login(superuser)

    # Add user form renders and creates a user with a hashed password
    add_url = reverse("admin:accounts_user_add")
    add_get = client.get(add_url)
    assert add_get.status_code == 200

    add_post = client.post(
        add_url,
        {
            "phone": "09120009904",
            "role": UserRole.VENUE_OWNER,
            "usable_password": "true",
            "password1": "StrongPass!2026",
            "password2": "StrongPass!2026",
        },
    )
    assert add_post.status_code == 302
    created_user = User.objects.get(phone="09120009904")
    assert created_user.role == UserRole.VENUE_OWNER
    assert created_user.check_password("StrongPass!2026")

    # Change user form renders with Unfold's password-change link
    change_url = reverse("admin:accounts_user_change", args=[created_user.pk])
    change_get = client.get(change_url)
    assert change_get.status_code == 200
    assert "../password/" in change_get.content.decode("utf-8")

    # Change password form renders and updates the user's password
    password_url = reverse("admin:auth_user_password_change", args=[created_user.pk])
    pw_get = client.get(password_url)
    assert pw_get.status_code == 200

    pw_post = client.post(
        password_url,
        {
            "password1": "NewStrongPass!2026",
            "password2": "NewStrongPass!2026",
        },
    )
    assert pw_post.status_code == 302
    created_user.refresh_from_db()
    assert created_user.check_password("NewStrongPass!2026")

    # Group add view renders through Unfold
    group_add_get = client.get(reverse("admin:auth_group_add"))
    assert group_add_get.status_code == 200

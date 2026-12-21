"""Unfold & django-unfold-farsi configuration, navigation, and dashboard callbacks for Miz Ban."""
from __future__ import annotations

from typing import Any

from django.conf import settings
from django.db.models import Sum
from django.http import HttpRequest
from django.templatetags.static import static
from django.urls import reverse_lazy
from django.utils.translation import gettext_lazy as _
from unfold_farsi.settings import apply_unfold_farsi_defaults

from core.jalali import format_jalali


def environment_callback(request: HttpRequest) -> list[str]:
    """Render an environment badge in the Unfold header."""
    env_name = getattr(settings, "ENVIRONMENT", "development")
    if settings.DEBUG or env_name == "development":
        return [str(_("محیط توسعه")), "info"]
    if env_name == "staging":
        return [str(_("محیط آزمایشی")), "warning"]
    return [str(_("محیط تولید")), "danger"]


def pending_venues_badge(request: HttpRequest) -> str | None:
    """Return count of venues awaiting admin review for the sidebar badge."""
    try:
        from apps.venues.models import Venue, VenueReviewStatus

        count = Venue.objects.filter(review_status=VenueReviewStatus.PENDING_REVIEW).count()
        return str(count) if count > 0 else None
    except Exception:
        return None


def failed_panoramas_badge(request: HttpRequest) -> str | None:
    """Return count of failed 360 panorama conversions for the sidebar badge."""
    try:
        from apps.panoramas.models import PanoramaImage, PanoramaStatus

        count = PanoramaImage.objects.filter(status=PanoramaStatus.FAILED).count()
        return str(count) if count > 0 else None
    except Exception:
        return None


def refund_required_payments_badge(request: HttpRequest) -> str | None:
    """Return count of payment transactions flagged for card refund."""
    try:
        from apps.billing.models import PaymentTransaction

        count = PaymentTransaction.objects.filter(refund_required=True).count()
        return str(count) if count > 0 else None
    except Exception:
        return None


def _format_toman(amount: int) -> str:
    return f"{amount:,} تومان"


def dashboard_callback(request: HttpRequest, context: dict[str, Any]) -> dict[str, Any]:
    """Populate KPI cards and operational tables for the Unfold admin index."""
    from apps.accounts.models import User
    from apps.billing.models import PaymentStatus, PaymentTransaction
    from apps.bookings.models import Booking, BookingStatus
    from apps.panoramas.models import PanoramaImage, PanoramaStatus
    from apps.reviews.models import Review
    from apps.venues.models import Venue, VenueReviewStatus
    from apps.wallets.models import Wallet

    total_venues = Venue.objects.count()
    approved_venues = Venue.objects.filter(is_approved=True).count()
    pending_venues_qs = Venue.objects.filter(review_status=VenueReviewStatus.PENDING_REVIEW).select_related("owner")
    pending_venues_count = pending_venues_qs.count()

    confirmed_bookings = Booking.objects.filter(status=BookingStatus.CONFIRMED).count()
    completed_bookings = Booking.objects.filter(status=BookingStatus.COMPLETED).count()
    total_revenue_toman = (
        PaymentTransaction.objects.filter(status=PaymentStatus.SUCCESS).aggregate(total=Sum("amount_toman"))["total"]
        or 0
    )
    total_wallet_toman = Wallet.objects.aggregate(total=Sum("balance_toman"))["total"] or 0
    ready_panoramas = PanoramaImage.objects.filter(status=PanoramaStatus.READY).count()
    failed_panoramas = PanoramaImage.objects.filter(status=PanoramaStatus.FAILED).count()
    total_users = User.objects.count()
    visible_reviews = Review.objects.filter(is_visible=True).count()

    recent_bookings = (
        Booking.objects.select_related("venue", "table_pin", "customer")
        .order_by("-created_at")[:6]
    )
    pending_venues = pending_venues_qs.order_by("-submitted_for_review_at", "-created_at")[:5]

    context.update(
        {
            "mizban_kpis": [
                {
                    "title": _("کافه‌ها و رستوران‌ها"),
                    "value": f"{approved_venues:,} / {total_venues:,}",
                    "footer": _("تایید شده / کل — %(pending)s در انتظار بررسی")
                    % {"pending": pending_venues_count},
                    "icon": "storefront",
                    "href": reverse_lazy("admin:venues_venue_changelist"),
                },
                {
                    "title": _("رزروهای قطعی و تکمیل‌شده"),
                    "value": f"{confirmed_bookings:,} / {completed_bookings:,}",
                    "footer": _("قطعی جاری / تکمیل‌شده کل"),
                    "icon": "event_available",
                    "href": reverse_lazy("admin:bookings_booking_changelist"),
                },
                {
                    "title": _("درآمد موفق درگاه"),
                    "value": _format_toman(total_revenue_toman),
                    "footer": _("مجموع موجودی کیف پول‌ها: %(wallet)s")
                    % {"wallet": _format_toman(total_wallet_toman)},
                    "icon": "payments",
                    "href": reverse_lazy("admin:billing_paymenttransaction_changelist"),
                },
                {
                    "title": _("تصاویر ۳۶۰ و کاربران"),
                    "value": f"{ready_panoramas:,} ۳۶۰°",
                    "footer": _("%(users)s کاربر · %(reviews)s نظر تاییدشده · %(failed)s خطای پردازش")
                    % {"users": total_users, "reviews": visible_reviews, "failed": failed_panoramas},
                    "icon": "panorama_photosphere",
                    "href": reverse_lazy("admin:panoramas_panoramaimage_changelist"),
                },
            ],
            "mizban_recent_bookings_table": {
                "headers": [
                    _("شناسه"),
                    _("کافه"),
                    _("میز"),
                    _("مشتری"),
                    _("تاریخ"),
                    _("مبلغ آنلاین"),
                    _("وضعیت"),
                ],
                "rows": [
                    [
                        f"#{booking.id}",
                        booking.venue.name,
                        booking.table_pin.table_number,
                        booking.customer.phone,
                        format_jalali(booking.start_at),
                        _format_toman(booking.amount_online_toman),
                        booking.get_status_display(),
                    ]
                    for booking in recent_bookings
                ],
            },
            "mizban_pending_venues_table": {
                "headers": [
                    _("نام کافه"),
                    _("شهر"),
                    _("نوع"),
                    _("مالک"),
                    _("تاریخ ثبت"),
                ],
                "rows": [
                    [
                        venue.name,
                        venue.city,
                        venue.get_venue_type_display(),
                        venue.owner.phone,
                        format_jalali(venue.created_at),
                    ]
                    for venue in pending_venues
                ],
            },
        }
    )
    return context


def build_unfold_config() -> dict[str, Any]:
    """Build the complete UNFOLD settings dictionary with django-unfold-farsi defaults."""
    base_config: dict[str, Any] = {
        "SITE_TITLE": _("مدیریت میزبان"),
        "SITE_HEADER": _("میزبان"),
        "SITE_SUBHEADER": _("پلتفرم رزرواسیون ۳۶۰ درجه"),
        "SITE_SYMBOL": "table_restaurant",
        "SITE_URL": "/",
        "SHOW_HISTORY": True,
        "SHOW_VIEW_ON_SITE": False,
        "SHOW_BACK_BUTTON": True,
        "SHOW_LANGUAGES": True,
        "LANGUAGE_FLAGS": {
            "fa": "🇮🇷",
            "en": "🇬🇧",
        },
        "ENVIRONMENT": "core.admin_config.environment_callback",
        "DASHBOARD_CALLBACK": "core.admin_config.dashboard_callback",
        "BORDER_RADIUS": "8px",
        "COLORS": {
            "primary": {
                "50": "236 253 245",
                "100": "209 250 229",
                "200": "167 243 208",
                "300": "110 231 183",
                "400": "52 211 153",
                "500": "16 185 129",
                "600": "5 150 105",
                "700": "4 120 87",
                "800": "6 95 70",
                "900": "6 78 59",
                "950": "2 44 34",
            },
        },
        "COMMAND": {
            "search_models": True,
            "show_history": True,
        },
        "SIDEBAR": {
            "show_search": True,
            "show_all_applications": False,
            "navigation": [
                {
                    "title": _("نمای کلی"),
                    "separator": True,
                    "items": [
                        {
                            "title": _("داشبورد"),
                            "icon": "dashboard",
                            "link": reverse_lazy("admin:index"),
                        },
                    ],
                },
                {
                    "title": _("مجموعه‌ها و ۳۶۰ درجه"),
                    "separator": True,
                    "collapsible": True,
                    "items": [
                        {
                            "title": _("کافه‌ها و رستوران‌ها"),
                            "icon": "storefront",
                            "link": reverse_lazy("admin:venues_venue_changelist"),
                            "badge": "core.admin_config.pending_venues_badge",
                            "badge_variant": "warning",
                        },
                        {
                            "title": _("فضاها"),
                            "icon": "view_in_ar",
                            "link": reverse_lazy("admin:panoramas_space_changelist"),
                        },
                        {
                            "title": _("تصاویر ۳۶۰ درجه"),
                            "icon": "panorama_photosphere",
                            "link": reverse_lazy("admin:panoramas_panoramaimage_changelist"),
                            "badge": "core.admin_config.failed_panoramas_badge",
                            "badge_variant": "danger",
                        },
                        {
                            "title": _("میزها و پین‌ها"),
                            "icon": "table_restaurant",
                            "link": reverse_lazy("admin:panoramas_tablepin_changelist"),
                        },
                        {
                            "title": _("ساعات کاری"),
                            "icon": "schedule",
                            "link": reverse_lazy("admin:venues_operatinghours_changelist"),
                        },
                        {
                            "title": _("افزودنی‌های دکور"),
                            "icon": "celebration",
                            "link": reverse_lazy("admin:venues_designaddon_changelist"),
                        },
                    ],
                },
                {
                    "title": _("رزرو و زمان‌بندی"),
                    "separator": True,
                    "collapsible": True,
                    "items": [
                        {
                            "title": _("رزروها"),
                            "icon": "event_available",
                            "link": reverse_lazy("admin:bookings_booking_changelist"),
                        },
                        {
                            "title": _("افزودنی‌های رزرو"),
                            "icon": "add_shopping_cart",
                            "link": reverse_lazy("admin:bookings_bookingaddon_changelist"),
                        },
                        {
                            "title": _("اسلات‌های مسدود"),
                            "icon": "event_busy",
                            "link": reverse_lazy("admin:scheduling_blockedslot_changelist"),
                        },
                    ],
                },
                {
                    "title": _("مالی، کیف پول و اشتراک"),
                    "separator": True,
                    "collapsible": True,
                    "items": [
                        {
                            "title": _("تراکنش‌های درگاه"),
                            "icon": "payments",
                            "link": reverse_lazy("admin:billing_paymenttransaction_changelist"),
                            "badge": "core.admin_config.refund_required_payments_badge",
                            "badge_variant": "danger",
                        },
                        {
                            "title": _("پرداخت‌های اشتراک"),
                            "icon": "receipt",
                            "link": reverse_lazy("admin:billing_subscriptionpayment_changelist"),
                        },
                        {
                            "title": _("کیف پول‌ها"),
                            "icon": "account_balance_wallet",
                            "link": reverse_lazy("admin:wallets_wallet_changelist"),
                        },
                        {
                            "title": _("دفتر کل کیف پول"),
                            "icon": "receipt_long",
                            "link": reverse_lazy("admin:wallets_wallettransaction_changelist"),
                        },
                        {
                            "title": _("پلن‌های اشتراک"),
                            "icon": "card_membership",
                            "link": reverse_lazy("admin:venues_subscriptionplan_changelist"),
                        },
                        {
                            "title": _("اشتراک کافه‌ها"),
                            "icon": "verified",
                            "link": reverse_lazy("admin:venues_venuesubscription_changelist"),
                        },
                    ],
                },
                {
                    "title": _("کاربران و محتوا"),
                    "separator": True,
                    "collapsible": True,
                    "items": [
                        {
                            "title": _("کاربران"),
                            "icon": "group",
                            "link": reverse_lazy("admin:accounts_user_changelist"),
                        },
                        {
                            "title": _("گروه‌های دسترسی"),
                            "icon": "admin_panel_settings",
                            "link": reverse_lazy("admin:auth_group_changelist"),
                        },
                        {
                            "title": _("نظرات مشتریان"),
                            "icon": "reviews",
                            "link": reverse_lazy("admin:reviews_review_changelist"),
                        },
                        {
                            "title": _("اعلان‌ها"),
                            "icon": "notifications",
                            "link": reverse_lazy("admin:notifications_notification_changelist"),
                        },
                    ],
                },
            ],
        },
        "TABS": [
            {
                "models": [
                    "venues.venue",
                    "venues.operatinghours",
                    "venues.designaddon",
                    "venues.venuesubscription",
                ],
                "items": [
                    {
                        "title": _("کافه‌ها"),
                        "link": reverse_lazy("admin:venues_venue_changelist"),
                    },
                    {
                        "title": _("ساعات کاری"),
                        "link": reverse_lazy("admin:venues_operatinghours_changelist"),
                    },
                    {
                        "title": _("افزودنی‌های دکور"),
                        "link": reverse_lazy("admin:venues_designaddon_changelist"),
                    },
                    {
                        "title": _("اشتراک‌ها"),
                        "link": reverse_lazy("admin:venues_venuesubscription_changelist"),
                    },
                ],
            },
            {
                "models": [
                    "panoramas.space",
                    "panoramas.panoramaimage",
                    "panoramas.tablepin",
                ],
                "items": [
                    {
                        "title": _("فضاها"),
                        "link": reverse_lazy("admin:panoramas_space_changelist"),
                    },
                    {
                        "title": _("تصاویر ۳۶۰ درجه"),
                        "link": reverse_lazy("admin:panoramas_panoramaimage_changelist"),
                    },
                    {
                        "title": _("میزها و پین‌ها"),
                        "link": reverse_lazy("admin:panoramas_tablepin_changelist"),
                    },
                ],
            },
            {
                "models": [
                    "bookings.booking",
                    "bookings.bookingaddon",
                    "scheduling.blockedslot",
                ],
                "items": [
                    {
                        "title": _("رزروها"),
                        "link": reverse_lazy("admin:bookings_booking_changelist"),
                    },
                    {
                        "title": _("افزودنی‌های رزرو"),
                        "link": reverse_lazy("admin:bookings_bookingaddon_changelist"),
                    },
                    {
                        "title": _("اسلات‌های مسدود"),
                        "link": reverse_lazy("admin:scheduling_blockedslot_changelist"),
                    },
                ],
            },
            {
                "models": [
                    "wallets.wallet",
                    "wallets.wallettransaction",
                    "billing.paymenttransaction",
                    "billing.subscriptionpayment",
                ],
                "items": [
                    {
                        "title": _("تراکنش‌های درگاه"),
                        "link": reverse_lazy("admin:billing_paymenttransaction_changelist"),
                    },
                    {
                        "title": _("پرداخت‌های اشتراک"),
                        "link": reverse_lazy("admin:billing_subscriptionpayment_changelist"),
                    },
                    {
                        "title": _("کیف پول‌ها"),
                        "link": reverse_lazy("admin:wallets_wallet_changelist"),
                    },
                    {
                        "title": _("دفتر کل کیف پول"),
                        "link": reverse_lazy("admin:wallets_wallettransaction_changelist"),
                    },
                ],
            },
        ],
    }
    return apply_unfold_farsi_defaults(base_config, static=static)

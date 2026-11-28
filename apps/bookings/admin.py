"""Django Unfold Admin registration for Booking and BookingAddon (Task T-011)."""
from __future__ import annotations

from django.contrib import admin
from django.utils.translation import gettext_lazy as _
from unfold.contrib.filters.admin import ChoicesDropdownFilter, RelatedDropdownFilter
from unfold.decorators import display
from unfold_farsi.admin import JalaliDateListFilter, ModelAdmin, TabularInline

from apps.bookings.models import Booking, BookingAddon, BookingStatus


class BookingAddonInline(TabularInline):
    model = BookingAddon
    extra = 0
    tab = True
    readonly_fields = ["design_addon", "price_snapshot_toman", "created_at"]


@admin.register(Booking)
class BookingAdmin(ModelAdmin):
    list_display = [
        "id",
        "venue",
        "table_pin",
        "customer",
        "display_status",
        "jalali_date",
        "jalali_start_datetime",
        "display_online_amount",
        "display_in_person_amount",
    ]
    list_filter = [
        ("status", ChoicesDropdownFilter),
        ("venue", RelatedDropdownFilter),
        ("slot_date", JalaliDateListFilter),
        ("created_at", JalaliDateListFilter),
    ]
    list_filter_submit = True
    compressed_fields = True
    search_fields = ["id", "customer__phone", "venue__name", "table_pin__table_number"]
    autocomplete_fields = ["venue", "table_pin", "customer"]
    readonly_fields = [
        "created_at",
        "updated_at",
        "jalali_date",
        "jalali_start_datetime",
        "jalali_end_datetime",
    ]
    fieldsets = [
        (
            _("اطلاعات رزرو"),
            {"fields": ["venue", "table_pin", "customer", "status"]},
        ),
        (
            _("زمان اسلات"),
            {
                "classes": ["tab"],
                "fields": [
                    "slot_date",
                    "slot_start_time",
                    "start_at",
                    "end_at",
                    "jalali_date",
                    "jalali_start_datetime",
                    "jalali_end_datetime",
                ],
            },
        ),
        (
            _("مبالغ و قفل"),
            {
                "classes": ["tab"],
                "fields": [
                    "amount_online_toman",
                    "amount_in_person_toman",
                    "locked_at",
                    "lock_expires_at",
                    "created_at",
                    "updated_at",
                ],
            },
        ),
    ]
    inlines = [BookingAddonInline]

    @display(
        description=_("وضعیت"),
        ordering="status",
        label={
            BookingStatus.INITIATED: "info",
            BookingStatus.PENDING_PAYMENT: "warning",
            BookingStatus.CONFIRMED: "success",
            BookingStatus.COMPLETED: "success",
            BookingStatus.EXPIRED: "danger",
            BookingStatus.CANCELLED: "danger",
        },
    )
    def display_status(self, obj: Booking) -> tuple[str, str]:
        return obj.status, obj.get_status_display()

    @display(description=_("پرداخت آنلاین"), ordering="amount_online_toman")
    def display_online_amount(self, obj: Booking) -> str:
        return f"{obj.amount_online_toman:,} تومان"

    @display(description=_("پرداخت حضوری"), ordering="amount_in_person_toman")
    def display_in_person_amount(self, obj: Booking) -> str:
        return f"{obj.amount_in_person_toman:,} تومان"


@admin.register(BookingAddon)
class BookingAddonAdmin(ModelAdmin):
    list_display = ["id", "booking", "design_addon", "display_price_snapshot", "created_at"]
    list_filter = [("design_addon__venue", RelatedDropdownFilter), ("created_at", JalaliDateListFilter)]
    list_filter_submit = True

    @display(description=_("مبلغ ثبت‌شده"), ordering="price_snapshot_toman")
    def display_price_snapshot(self, obj: BookingAddon) -> str:
        return f"{obj.price_snapshot_toman:,} تومان"

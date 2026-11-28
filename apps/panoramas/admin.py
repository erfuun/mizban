"""Admin registrations for the panoramas app (Space, PanoramaImage, TablePin)."""
from __future__ import annotations

from django.contrib import admin
from django.utils.translation import gettext_lazy as _
from unfold.contrib.filters.admin import (
    BooleanRadioFilter,
    ChoicesDropdownFilter,
    RelatedDropdownFilter,
)
from unfold.decorators import display
from unfold_farsi.admin import JalaliDateListFilter, ModelAdmin, TabularInline

from apps.panoramas.models import PanoramaImage, PanoramaStatus, Space, TablePin


class TablePinInline(TabularInline):
    model = TablePin
    extra = 0
    tab = True
    fields = ("table_number", "capacity", "reservation_fee_toman", "is_smoking", "pitch", "yaw", "is_active")


@admin.register(Space)
class SpaceAdmin(ModelAdmin):
    list_display = ["name", "venue", "display_order", "is_active", "active_panorama", "created_at"]
    list_filter = [
        ("is_active", BooleanRadioFilter),
        ("venue", RelatedDropdownFilter),
        ("created_at", JalaliDateListFilter),
    ]
    list_filter_submit = True
    search_fields = ["name", "venue__name"]
    autocomplete_fields = ["venue", "active_panorama"]
    inlines = [TablePinInline]


@admin.register(PanoramaImage)
class PanoramaImageAdmin(ModelAdmin):
    list_display = ["id", "space", "display_status", "width", "height", "created_at", "processed_at"]
    list_filter = [
        ("status", ChoicesDropdownFilter),
        ("space__venue", RelatedDropdownFilter),
        ("created_at", JalaliDateListFilter),
    ]
    list_filter_submit = True
    search_fields = ["id", "space__name", "space__venue__name"]
    readonly_fields = ["id", "created_at", "processed_at"]
    autocomplete_fields = ["space"]

    @display(
        description=_("وضعیت پردازش"),
        ordering="status",
        label={
            PanoramaStatus.UPLOADED: "info",
            PanoramaStatus.PROCESSING: "warning",
            PanoramaStatus.READY: "success",
            PanoramaStatus.FAILED: "danger",
        },
    )
    def display_status(self, obj: PanoramaImage) -> tuple[str, str]:
        return obj.status, obj.get_status_display()


@admin.register(TablePin)
class TablePinAdmin(ModelAdmin):
    list_display = [
        "table_number",
        "venue",
        "space",
        "capacity",
        "display_fee",
        "is_smoking",
        "pitch",
        "yaw",
        "is_active",
    ]
    list_filter = [
        ("is_active", BooleanRadioFilter),
        ("is_smoking", BooleanRadioFilter),
        ("venue", RelatedDropdownFilter),
        ("space", RelatedDropdownFilter),
    ]
    list_filter_submit = True
    search_fields = ["table_number", "venue__name", "space__name"]
    autocomplete_fields = ["venue", "space", "panorama_image"]

    @display(description=_("هزینه رزرو"), ordering="reservation_fee_toman")
    def display_fee(self, obj: TablePin) -> str:
        return f"{obj.reservation_fee_toman:,} تومان"

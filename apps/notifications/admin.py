"""Read-only Django Unfold Admin view for in-app Notification audit."""
from __future__ import annotations

from typing import Any

from django.contrib import admin
from django.http import HttpRequest
from django.utils.translation import gettext_lazy as _
from unfold.contrib.filters.admin import BooleanRadioFilter, ChoicesDropdownFilter
from unfold.decorators import display
from unfold_farsi.admin import JalaliDateListFilter, ModelAdmin

from apps.notifications.models import Notification, NotificationType


@admin.register(Notification)
class NotificationAdmin(ModelAdmin):
    list_display = ("id", "recipient", "display_type", "venue", "booking", "is_read", "created_at")
    list_filter = (
        ("type", ChoicesDropdownFilter),
        ("is_read", BooleanRadioFilter),
        ("created_at", JalaliDateListFilter),
    )
    list_filter_submit = True
    search_fields = ("recipient__phone", "venue__name")
    readonly_fields = ("recipient", "type", "booking", "venue", "is_read", "created_at")

    @display(
        description=_("نوع اعلان"),
        ordering="type",
        label={
            NotificationType.BOOKING_CONFIRMED: "success",
            NotificationType.BOOKING_CANCELLED: "warning",
            NotificationType.VENUE_APPROVED: "success",
            NotificationType.VENUE_REJECTED: "danger",
        },
    )
    def display_type(self, obj: Notification) -> tuple[str, str]:
        return obj.type, obj.get_type_display()

    def has_add_permission(self, request: HttpRequest) -> bool:
        return False

    def has_change_permission(self, request: HttpRequest, obj: Any = None) -> bool:
        return False

    def has_delete_permission(self, request: HttpRequest, obj: Any = None) -> bool:
        return False

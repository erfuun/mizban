"""Read-only Django Unfold Admin registration for BlockedSlot support visibility (Task T-026)."""
from __future__ import annotations

from typing import Any

from django.contrib import admin
from django.http import HttpRequest
from unfold.contrib.filters.admin import RelatedDropdownFilter
from unfold_farsi.admin import JalaliDateListFilter, ModelAdmin

from apps.scheduling.models import BlockedSlot


@admin.register(BlockedSlot)
class BlockedSlotAdmin(ModelAdmin):
    list_display = ("id", "table_pin", "start_at", "end_at", "created_by", "created_at")
    list_filter = (
        ("table_pin__venue", RelatedDropdownFilter),
        ("start_at", JalaliDateListFilter),
        ("created_at", JalaliDateListFilter),
    )
    list_filter_submit = True
    search_fields = ("table_pin__table_number", "table_pin__venue__name", "reason")
    readonly_fields = ("table_pin", "start_at", "end_at", "reason", "created_by", "created_at")

    def has_add_permission(self, request: HttpRequest) -> bool:
        return False

    def has_change_permission(self, request: HttpRequest, obj: Any = None) -> bool:
        return False

    def has_delete_permission(self, request: HttpRequest, obj: Any = None) -> bool:
        return False

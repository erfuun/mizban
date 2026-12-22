"""Read-only Django Unfold Admin views for billing payment audit."""
from __future__ import annotations

from typing import Any

from django.contrib import admin
from django.http import HttpRequest
from django.utils.translation import gettext_lazy as _
from unfold.contrib.filters.admin import BooleanRadioFilter, ChoicesDropdownFilter
from unfold.decorators import display
from unfold_farsi.admin import JalaliDateListFilter, ModelAdmin

from apps.billing.models import PaymentStatus, PaymentTransaction, SubscriptionPayment


@admin.register(PaymentTransaction)
class PaymentTransactionAdmin(ModelAdmin):
    list_display = (
        "id",
        "booking",
        "customer",
        "display_amount",
        "display_status",
        "provider_name",
        "refund_required",
        "tracking_code",
        "created_at",
    )
    list_filter = (
        ("status", ChoicesDropdownFilter),
        ("refund_required", BooleanRadioFilter),
        "provider_name",
        ("created_at", JalaliDateListFilter),
    )
    list_filter_submit = True
    search_fields = (
        "idempotency_key",
        "provider_reference",
        "tracking_code",
        "customer__phone",
    )
    readonly_fields = (
        "booking",
        "customer",
        "amount_toman",
        "currency",
        "status",
        "provider_name",
        "provider_reference",
        "idempotency_key",
        "redirect_url",
        "tracking_code",
        "card_pan_masked",
        "error_message",
        "refund_required",
        "created_at",
        "updated_at",
        "verified_at",
    )

    @display(
        description=_("وضعیت پرداخت"),
        ordering="status",
        label={
            PaymentStatus.INITIATED: "info",
            PaymentStatus.PENDING: "warning",
            PaymentStatus.SUCCESS: "success",
            PaymentStatus.FAILED: "danger",
            PaymentStatus.TIMEOUT: "danger",
        },
    )
    def display_status(self, obj: PaymentTransaction) -> tuple[str, str]:
        return obj.status, obj.get_status_display()

    @display(description=_("مبلغ"), ordering="amount_toman")
    def display_amount(self, obj: PaymentTransaction) -> str:
        return f"{obj.amount_toman:,} تومان"

    def has_add_permission(self, request: HttpRequest) -> bool:
        return False

    def has_change_permission(self, request: HttpRequest, obj: Any = None) -> bool:
        return False

    def has_delete_permission(self, request: HttpRequest, obj: Any = None) -> bool:
        return False


@admin.register(SubscriptionPayment)
class SubscriptionPaymentAdmin(ModelAdmin):
    list_display = (
        "id",
        "venue",
        "plan",
        "owner",
        "display_amount",
        "display_status",
        "provider_name",
        "refund_required",
        "tracking_code",
        "created_at",
    )
    list_filter = (
        ("status", ChoicesDropdownFilter),
        ("refund_required", BooleanRadioFilter),
        "provider_name",
        ("created_at", JalaliDateListFilter),
    )
    list_filter_submit = True
    search_fields = (
        "idempotency_key",
        "provider_reference",
        "tracking_code",
        "owner__phone",
        "venue__name",
    )
    readonly_fields = (
        "venue",
        "plan",
        "owner",
        "venue_subscription",
        "amount_toman",
        "currency",
        "status",
        "provider_name",
        "provider_reference",
        "idempotency_key",
        "redirect_url",
        "tracking_code",
        "card_pan_masked",
        "error_message",
        "refund_required",
        "created_at",
        "updated_at",
        "verified_at",
    )

    @display(
        description=_("وضعیت پرداخت"),
        ordering="status",
        label={
            PaymentStatus.INITIATED: "info",
            PaymentStatus.PENDING: "warning",
            PaymentStatus.SUCCESS: "success",
            PaymentStatus.FAILED: "danger",
            PaymentStatus.TIMEOUT: "danger",
        },
    )
    def display_status(self, obj: SubscriptionPayment) -> tuple[str, str]:
        return obj.status, obj.get_status_display()

    @display(description=_("مبلغ"), ordering="amount_toman")
    def display_amount(self, obj: SubscriptionPayment) -> str:
        return f"{obj.amount_toman:,} تومان"

    def has_add_permission(self, request: HttpRequest) -> bool:
        return False

    def has_change_permission(self, request: HttpRequest, obj: Any = None) -> bool:
        return False

    def has_delete_permission(self, request: HttpRequest, obj: Any = None) -> bool:
        return False

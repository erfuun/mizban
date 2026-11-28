"""Django Unfold Admin registration for the wallets app.

Task T-022 (PH-05 / WS-BILLING-WALLET / TD-005):
- Read-only audit views for Wallet and WalletTransaction.
- Disables add/delete on Wallet (balance cannot be edited via admin).
- Disables add/change/delete on WalletTransaction (append-only ledger audit trail).
"""
from __future__ import annotations

from typing import Any

from django.contrib import admin
from django.http import HttpRequest
from django.utils.translation import gettext_lazy as _
from unfold.contrib.filters.admin import ChoicesDropdownFilter
from unfold.decorators import display
from unfold_farsi.admin import JalaliDateListFilter, ModelAdmin

from apps.wallets.models import Wallet, WalletTransaction, WalletTransactionType


@admin.register(Wallet)
class WalletAdmin(ModelAdmin):
    """Read-only admin view for customer Wallets."""

    list_display = ("id", "user", "display_balance", "created_at", "updated_at")
    list_filter = (("created_at", JalaliDateListFilter),)
    list_filter_submit = True
    search_fields = ("user__phone",)
    readonly_fields = ("user", "balance_toman", "created_at", "updated_at")

    @display(description=_("موجودی"), ordering="balance_toman")
    def display_balance(self, obj: Wallet) -> str:
        return f"{obj.balance_toman:,} تومان"

    def has_add_permission(self, request: HttpRequest) -> bool:
        return False

    def has_delete_permission(self, request: HttpRequest, obj: Any = None) -> bool:
        return False


@admin.register(WalletTransaction)
class WalletTransactionAdmin(ModelAdmin):
    """Read-only append-only ledger transaction audit view."""

    list_display = (
        "id",
        "wallet",
        "display_type",
        "display_amount",
        "display_balance_after",
        "reason",
        "idempotency_key",
        "created_at",
    )
    list_filter = (("type", ChoicesDropdownFilter), ("created_at", JalaliDateListFilter))
    list_filter_submit = True
    search_fields = (
        "idempotency_key",
        "reason",
        "wallet__user__phone",
    )
    readonly_fields = (
        "wallet",
        "type",
        "amount_toman",
        "balance_after_toman",
        "reason",
        "booking",
        "payment_transaction",
        "idempotency_key",
        "created_at",
    )

    @display(
        description=_("نوع تراکنش"),
        ordering="type",
        label={
            WalletTransactionType.CREDIT: "success",
            WalletTransactionType.DEBIT: "danger",
        },
    )
    def display_type(self, obj: WalletTransaction) -> tuple[str, str]:
        return obj.type, obj.get_type_display()

    @display(description=_("مبلغ"), ordering="amount_toman")
    def display_amount(self, obj: WalletTransaction) -> str:
        return f"{obj.amount_toman:,} تومان"

    @display(description=_("موجودی پس از تراکنش"), ordering="balance_after_toman")
    def display_balance_after(self, obj: WalletTransaction) -> str:
        return f"{obj.balance_after_toman:,} تومان"

    def has_add_permission(self, request: HttpRequest) -> bool:
        return False

    def has_change_permission(self, request: HttpRequest, obj: Any = None) -> bool:
        return False

    def has_delete_permission(self, request: HttpRequest, obj: Any = None) -> bool:
        return False

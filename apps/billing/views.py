"""Dev-only HTML views for billing (Sandbox payment simulation page, T-028-PRE)."""
from __future__ import annotations

from django.conf import settings
from django.http import Http404, HttpRequest, HttpResponse
from django.shortcuts import render
from django.utils import timezone

from apps.billing.models import PaymentStatus, PaymentTransaction, SubscriptionPayment


def sandbox_pay_view(request: HttpRequest, authority: str) -> HttpResponse:
    """Render the dev-only sandbox payment simulation page.

    Strictly impossible in production: returns 404 whenever settings.DEBUG is False,
    for unknown/expired/non-pending authorities, or for any non-sandbox provider.
    """
    if not getattr(settings, "DEBUG", False) and not getattr(settings, "ALLOW_SANDBOX_PAY_PAGE", False):
        raise Http404("Sandbox payment page is disabled outside development.")

    callback_url = request.GET.get("callback_url", "")
    tx = (
        PaymentTransaction.objects.select_related("booking", "booking__venue")
        .filter(provider_reference=authority)
        .first()
    )
    if tx is not None:
        if tx.provider_name != "sandbox":
            raise Http404("Sandbox payment page only supports the sandbox provider.")
        if tx.status != PaymentStatus.PENDING:
            raise Http404("Sandbox transaction is no longer pending.")
        if tx.booking.lock_expires_at and tx.booking.lock_expires_at <= timezone.now():
            raise Http404("Booking reservation lock has expired.")
        context = {
            "authority": authority,
            "item_label": "شماره رزرو",
            "item_value": f"#{tx.booking_id}",
            "form_action": "/api/v1/billing/callback/",
            "venue_name": tx.booking.venue.name,
            "amount_toman": tx.amount_toman,
            "callback_url": callback_url,
        }
    else:
        sub_tx = (
            SubscriptionPayment.objects.select_related("venue", "plan")
            .filter(provider_reference=authority)
            .first()
        )
        if not sub_tx:
            raise Http404("Sandbox transaction not found.")
        if sub_tx.provider_name != "sandbox":
            raise Http404("Sandbox payment page only supports the sandbox provider.")
        if sub_tx.status != PaymentStatus.PENDING:
            raise Http404("Sandbox transaction is no longer pending.")
        context = {
            "authority": authority,
            "item_label": "شماره پرداخت اشتراک",
            "item_value": f"#{sub_tx.id} — {sub_tx.plan.name}",
            "form_action": "/api/v1/billing/subscriptions/callback/",
            "venue_name": sub_tx.venue.name,
            "amount_toman": sub_tx.amount_toman,
            "callback_url": callback_url,
        }

    return render(request, "billing/sandbox_pay.html", context)

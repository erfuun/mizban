"""Subscription payment domain services (Task 3)."""
from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any

from django.conf import settings
from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.http import Http404
from django.utils import timezone

from apps.accounts.models import UserRole
from apps.billing.models import PaymentStatus, SubscriptionPayment
from apps.billing.services.gateway import (
    PaymentInitiateRequest,
    PaymentVerifyRequest,
    get_gateway,
)
from apps.venues.models import SubscriptionPlan, Venue, VenueSubscription
from apps.venues.services import activate_subscription, get_owner_venue
from core.exceptions import (
    FreePlanAlreadyClaimedError,
    InactiveSubscriptionPlanError,
    InvalidStatusTransitionError,
    PaymentAlreadyProcessedError,
    PaymentAmountMismatchError,
    PaymentGatewayError,
    PaymentGatewayTimeoutError,
    PaymentVerificationFailedError,
    VenueNotApprovedForSubscriptionError,
)
from core.jalali import format_jalali

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class SubscriptionCallbackResult:
    """Outcome of processing a subscription payment gateway callback."""

    venue_id: int
    subscription_payment_id: int
    payment_status: str
    subscription_id: int | None = None
    tracking_code: str = ""
    message: str = ""


def _is_owner_or_admin(user: Any, owner_id: int) -> bool:
    return bool(
        user
        and (
            getattr(user, "is_staff", False)
            or getattr(user, "role", None) == UserRole.ADMIN
            or getattr(user, "id", None) == owner_id
        )
    )


def _idempotency_tuple(tx: SubscriptionPayment) -> tuple[SubscriptionPayment, str, bool]:
    if tx.status == PaymentStatus.FAILED:
        raise PaymentAlreadyProcessedError(
            "Subscription payment attempt already failed. Use a new idempotency_key to retry.",
            details={"transaction_id": tx.id, "status": tx.status},
        )
    activated_immediately = (
        tx.provider_name == "direct"
        and tx.status == PaymentStatus.SUCCESS
        and tx.venue_subscription_id is not None
    )
    return tx, tx.redirect_url, activated_immediately


def initiate_subscription_payment(
    *,
    user: Any,
    venue_id: int,
    plan_id: int,
    idempotency_key: str,
    callback_url: str,
    gateway_name: str | None = None,
) -> tuple[SubscriptionPayment, str, bool]:
    """Initiate a self-serve subscription purchase or direct 0-Toman activation.

    Returns:
        (SubscriptionPayment, redirect_url, activated_immediately)
    """
    get_owner_venue(user, venue_id)

    existing = (
        SubscriptionPayment.objects.select_related("venue_subscription")
        .filter(idempotency_key=idempotency_key)
        .first()
    )
    if existing:
        if not _is_owner_or_admin(user, existing.owner_id):
            raise PermissionDenied("You do not have permission to access this subscription payment.")
        return _idempotency_tuple(existing)

    provider = (
        gateway_name or str(getattr(settings, "PAYMENT_GATEWAY_PROVIDER", "sandbox") or "sandbox")
    ).lower()

    with transaction.atomic():
        locked_venue = (
            Venue.objects.select_for_update()
            .select_related("owner")
            .filter(pk=venue_id)
            .first()
        )
        if not locked_venue:
            raise Http404("Venue not found.")

        if not _is_owner_or_admin(user, locked_venue.owner_id):
            raise PermissionDenied("You do not own this venue.")

        existing_in_tx = (
            SubscriptionPayment.objects.select_related("venue_subscription")
            .filter(idempotency_key=idempotency_key)
            .first()
        )
        if existing_in_tx:
            if not _is_owner_or_admin(user, existing_in_tx.owner_id):
                raise PermissionDenied("You do not have permission to access this subscription payment.")
            return _idempotency_tuple(existing_in_tx)

        if not locked_venue.is_approved:
            raise VenueNotApprovedForSubscriptionError(details={"venue_id": locked_venue.id})

        plan = SubscriptionPlan.objects.filter(pk=plan_id).first()
        if not plan:
            raise Http404("Subscription plan not found.")

        if not plan.is_active:
            raise InactiveSubscriptionPlanError(
                details={"plan_id": plan.id, "plan_name": plan.name},
            )

        if plan.price_toman == 0:
            if VenueSubscription.objects.filter(venue=locked_venue, plan=plan).exists():
                raise FreePlanAlreadyClaimedError(
                    details={"venue_id": locked_venue.id, "plan_id": plan.id},
                )
            now = timezone.now()
            sub = activate_subscription(
                locked_venue,
                plan=plan,
                activated_by=user,
                note=f"Direct plan #{plan.id}",
                now=now,
            )
            sub_pay = SubscriptionPayment.objects.create(
                venue=locked_venue,
                plan=plan,
                owner=locked_venue.owner,
                venue_subscription=sub,
                amount_toman=0,
                currency="TOMAN",
                status=PaymentStatus.SUCCESS,
                provider_name="direct",
                provider_reference=None,
                idempotency_key=idempotency_key,
                redirect_url="",
                verified_at=now,
            )
            return sub_pay, "", True

        sub_pay = SubscriptionPayment.objects.create(
            venue=locked_venue,
            plan=plan,
            owner=locked_venue.owner,
            amount_toman=plan.price_toman,
            currency="TOMAN",
            status=PaymentStatus.INITIATED,
            provider_name=provider,
            idempotency_key=idempotency_key,
        )
        venue_name = locked_venue.name
        owner_phone = getattr(locked_venue.owner, "phone", "")
        plan_name = plan.name
        locked_venue_id = locked_venue.id
        locked_plan_id = plan.id

    gateway = get_gateway(provider)
    init_request = PaymentInitiateRequest(
        amount_toman=sub_pay.amount_toman,
        callback_url=callback_url,
        description=f"Subscription '{plan_name}' for {venue_name}",
        order_id=f"sub-{sub_pay.id}",
        customer_phone=owner_phone,
        customer_email="",
        metadata={
            "subscription_payment_id": sub_pay.id,
            "venue_id": locked_venue_id,
            "plan_id": locked_plan_id,
        },
    )

    try:
        result = gateway.initiate(init_request)
    except PaymentGatewayTimeoutError as exc:
        logger.warning("Gateway initiate timeout for subscription payment %s: %s", sub_pay.id, exc)
        sub_pay.transition_to(PaymentStatus.TIMEOUT, error_message=str(exc))
        raise
    except Exception as exc:
        logger.exception("Gateway initiate error for subscription payment %s: %s", sub_pay.id, exc)
        sub_pay.transition_to(PaymentStatus.FAILED, error_message=str(exc))
        raise PaymentGatewayError(f"Payment gateway initiation failed: {exc}") from exc

    if not result.success:
        logger.warning("Gateway rejected initiate for subscription payment %s: %s", sub_pay.id, result.error_message)
        sub_pay.transition_to(PaymentStatus.FAILED, error_message=result.error_message)
        raise PaymentGatewayError(f"Payment gateway rejected initiation: {result.error_message}")

    sub_pay.transition_to(
        PaymentStatus.PENDING,
        provider_reference=result.authority,
        redirect_url=result.redirect_url,
    )
    return sub_pay, result.redirect_url, False


def _locked_verify_transition(
    tx_id: int,
    new_status: str,
    **kwargs: Any,
) -> tuple[SubscriptionPayment, bool]:
    """Apply post-verify transition under select_for_update(); never overwrite SUCCESS."""
    with transaction.atomic():
        tx_locked = (
            SubscriptionPayment.objects.select_for_update()
            .select_related("venue", "plan", "owner")
            .get(pk=tx_id)
        )
        if tx_locked.status == PaymentStatus.SUCCESS:
            return tx_locked, True
        if tx_locked.status == PaymentStatus.FAILED or tx_locked.status == new_status:
            return tx_locked, False
        tx_locked.transition_to(new_status, **kwargs)
        return tx_locked, False


def verify_subscription_payment_transaction(
    *,
    provider_reference: str,
    callback_params: dict[str, Any] | None = None,
    gateway_name: str | None = None,
) -> SubscriptionPayment:
    """Verify a subscription payment server-to-server outside any transaction."""
    tx = (
        SubscriptionPayment.objects.select_related("venue", "plan", "owner")
        .filter(provider_reference=provider_reference)
        .first()
    )
    if not tx:
        raise PaymentVerificationFailedError("No subscription payment found for the specified provider reference.")

    if tx.status == PaymentStatus.SUCCESS:
        return tx

    if tx.status == PaymentStatus.FAILED:
        raise PaymentAlreadyProcessedError("Subscription payment has already failed and cannot be verified.")

    if tx.status not in {PaymentStatus.PENDING, PaymentStatus.TIMEOUT}:
        raise InvalidStatusTransitionError(f"Cannot verify subscription payment in status {tx.status}.")

    gateway = get_gateway(gateway_name or tx.provider_name)
    verify_request = PaymentVerifyRequest(
        authority=provider_reference,
        amount_toman=tx.amount_toman,
        callback_params=callback_params or {},
    )

    try:
        result = gateway.verify(verify_request)
    except PaymentGatewayTimeoutError as exc:
        logger.warning("Gateway verify timeout for subscription payment %s: %s", tx.id, exc)
        tx_locked, already_success = _locked_verify_transition(
            tx.id,
            PaymentStatus.TIMEOUT,
            error_message=str(exc),
        )
        if already_success:
            return tx_locked
        raise
    except Exception as exc:
        logger.exception("Gateway verify error for subscription payment %s: %s", tx.id, exc)
        tx_locked, already_success = _locked_verify_transition(
            tx.id,
            PaymentStatus.FAILED,
            error_message=str(exc),
        )
        if already_success:
            return tx_locked
        raise PaymentVerificationFailedError(f"Payment verification failed: {exc}") from exc

    if not result.success:
        logger.warning("Gateway verify rejected subscription payment %s: %s", tx.id, result.error_message)
        tx_locked, already_success = _locked_verify_transition(
            tx.id,
            PaymentStatus.FAILED,
            error_message=result.error_message,
        )
        if already_success:
            return tx_locked
        raise PaymentVerificationFailedError(f"Payment verification rejected: {result.error_message}")

    if result.amount_toman != tx.amount_toman:
        msg = f"Amount mismatch: gateway verified {result.amount_toman} Toman, expected {tx.amount_toman} Toman"
        logger.error("Subscription payment amount mismatch for tx %s: %s", tx.id, msg)
        tx_locked, already_success = _locked_verify_transition(
            tx.id,
            PaymentStatus.FAILED,
            error_message=msg,
        )
        if already_success:
            return tx_locked
        raise PaymentAmountMismatchError(msg)

    tx_locked, _ = _locked_verify_transition(
        tx.id,
        PaymentStatus.SUCCESS,
        tracking_code=result.tracking_code,
        card_pan_masked=result.card_pan_masked,
        verified_at=timezone.now(),
    )
    if tx_locked.status == PaymentStatus.FAILED:
        raise PaymentAlreadyProcessedError("Subscription payment has already failed and cannot be verified.")
    if tx_locked.status != PaymentStatus.SUCCESS:
        raise InvalidStatusTransitionError(
            f"Cannot verify subscription payment in status {tx_locked.status}."
        )
    return tx_locked


def handle_subscription_payment_callback(
    *,
    callback_params: dict[str, Any],
    gateway_name: str | None = None,
) -> SubscriptionCallbackResult:
    """Process incoming subscription gateway callback and activate subscription atomically."""
    default_provider = (
        gateway_name or str(getattr(settings, "PAYMENT_GATEWAY_PROVIDER", "sandbox") or "sandbox")
    ).lower()
    if gateway_name:
        candidate_providers = [default_provider]
    else:
        stored_providers = list(
            SubscriptionPayment.objects.exclude(provider_name="direct")
            .values_list("provider_name", flat=True)
            .distinct()
        )
        candidate_providers = [default_provider] + [
            p.lower() for p in stored_providers if p and p.lower() != default_provider
        ]

    reference = ""
    tx: SubscriptionPayment | None = None
    for candidate_provider in candidate_providers:
        extracted = get_gateway(candidate_provider).extract_reference(callback_params)
        if not extracted:
            continue
        if not reference:
            reference = extracted
        matched = (
            SubscriptionPayment.objects.select_related("venue", "plan", "owner")
            .filter(provider_reference=extracted, provider_name=candidate_provider)
            .first()
        )
        if matched is not None:
            reference = extracted
            tx = matched
            break

    if not reference:
        raise Http404("Missing or invalid payment reference.")

    if not tx:
        raise Http404("Subscription payment not found.")

    if tx.status == PaymentStatus.SUCCESS and tx.venue_subscription_id is not None:
        return SubscriptionCallbackResult(
            venue_id=tx.venue_id,
            subscription_payment_id=tx.id,
            payment_status=PaymentStatus.SUCCESS,
            subscription_id=tx.venue_subscription_id,
            tracking_code=tx.tracking_code,
            message="Payment already verified and subscription activated.",
        )

    if tx.status == PaymentStatus.FAILED:
        return SubscriptionCallbackResult(
            venue_id=tx.venue_id,
            subscription_payment_id=tx.id,
            payment_status=tx.status,
            subscription_id=tx.venue_subscription_id,
            tracking_code="",
            message=tx.error_message or "Payment was not successful.",
        )

    if tx.status != PaymentStatus.SUCCESS:
        try:
            tx = verify_subscription_payment_transaction(
                provider_reference=reference,
                callback_params=callback_params,
                gateway_name=tx.provider_name,
            )
        except PaymentGatewayTimeoutError:
            return SubscriptionCallbackResult(
                venue_id=tx.venue_id,
                subscription_payment_id=tx.id,
                payment_status=PaymentStatus.TIMEOUT,
                subscription_id=tx.venue_subscription_id,
                tracking_code="",
                message="Payment gateway verification timed out.",
            )
        except PaymentAlreadyProcessedError:
            tx.refresh_from_db()
            return SubscriptionCallbackResult(
                venue_id=tx.venue_id,
                subscription_payment_id=tx.id,
                payment_status=tx.status,
                subscription_id=tx.venue_subscription_id,
                tracking_code=tx.tracking_code,
                message=tx.error_message or "Payment transaction already processed.",
            )
        except (PaymentVerificationFailedError, PaymentAmountMismatchError, PaymentGatewayError) as exc:
            tx.refresh_from_db()
            return SubscriptionCallbackResult(
                venue_id=tx.venue_id,
                subscription_payment_id=tx.id,
                payment_status=PaymentStatus.FAILED,
                subscription_id=tx.venue_subscription_id,
                tracking_code="",
                message=str(exc) or "Payment verification failed.",
            )

    if tx.status != PaymentStatus.SUCCESS:
        return SubscriptionCallbackResult(
            venue_id=tx.venue_id,
            subscription_payment_id=tx.id,
            payment_status=tx.status,
            subscription_id=tx.venue_subscription_id,
            tracking_code="",
            message=tx.error_message or "Payment verification was not successful.",
        )

    with transaction.atomic():
        tx_locked = (
            SubscriptionPayment.objects.select_for_update()
            .select_related("plan", "owner")
            .get(pk=tx.pk)
        )
        locked_venue = Venue.objects.select_for_update().get(pk=tx_locked.venue_id)

        if tx_locked.venue_subscription_id is not None:
            return SubscriptionCallbackResult(
                venue_id=locked_venue.id,
                subscription_payment_id=tx_locked.id,
                payment_status=PaymentStatus.SUCCESS,
                subscription_id=tx_locked.venue_subscription_id,
                tracking_code=tx_locked.tracking_code,
                message="Payment already verified and subscription activated.",
            )

        if tx_locked.status != PaymentStatus.SUCCESS:
            return SubscriptionCallbackResult(
                venue_id=locked_venue.id,
                subscription_payment_id=tx_locked.id,
                payment_status=tx_locked.status,
                subscription_id=None,
                tracking_code="",
                message=tx_locked.error_message or "Payment verification was not successful.",
            )

        if not locked_venue.is_approved:
            tx_locked.refund_required = True
            tx_locked.error_message = "Venue is no longer approved for subscription activation."
            tx_locked.save(update_fields=["refund_required", "error_message", "updated_at"])
            return SubscriptionCallbackResult(
                venue_id=locked_venue.id,
                subscription_payment_id=tx_locked.id,
                payment_status=PaymentStatus.SUCCESS,
                subscription_id=None,
                tracking_code=tx_locked.tracking_code,
                message="Venue is no longer approved; refund required to bank card.",
            )

        has_overlapping_success = (
            SubscriptionPayment.objects.filter(
                venue_id=locked_venue.id,
                plan_id=tx_locked.plan_id,
                status=PaymentStatus.SUCCESS,
                venue_subscription_id__isnull=False,
                verified_at__gte=tx_locked.created_at,
            )
            .exclude(pk=tx_locked.pk)
            .exists()
        )
        if has_overlapping_success:
            tx_locked.refund_required = True
            tx_locked.error_message = "Duplicate successful subscription payment for same venue and plan."
            tx_locked.save(update_fields=["refund_required", "error_message", "updated_at"])
            return SubscriptionCallbackResult(
                venue_id=locked_venue.id,
                subscription_payment_id=tx_locked.id,
                payment_status=PaymentStatus.SUCCESS,
                subscription_id=None,
                tracking_code=tx_locked.tracking_code,
                message="Duplicate successful payment detected; refund required to bank card.",
            )

        sub = activate_subscription(
            locked_venue,
            plan=tx_locked.plan_id,
            activated_by=tx_locked.owner,
            note=f"Online payment #{tx_locked.id}",
            allow_inactive_plan=True,
        )
        tx_locked.venue_subscription = sub
        tx_locked.save(update_fields=["venue_subscription", "updated_at"])

        return SubscriptionCallbackResult(
            venue_id=locked_venue.id,
            subscription_payment_id=tx_locked.id,
            payment_status=PaymentStatus.SUCCESS,
            subscription_id=sub.id,
            tracking_code=tx_locked.tracking_code,
            message="Payment verified and subscription activated successfully.",
        )


def list_venue_subscription_history(
    user: Any,
    venue_id: int,
    *,
    limit: int = 50,
    offset: int = 0,
) -> list[dict[str, Any]]:
    """List activated subscription windows (online & admin grants) for an owner's venue."""
    venue = get_owner_venue(user, venue_id)
    clamped_limit = max(1, min(int(limit), 100))
    clamped_offset = max(0, int(offset))
    now = timezone.now()

    subs = list(
        VenueSubscription.objects.select_related("plan", "payment", "created_by")
        .filter(venue=venue)
        .order_by("-created_at", "-id")[clamped_offset : clamped_offset + clamped_limit]
    )

    rows: list[dict[str, Any]] = []
    for sub in subs:
        try:
            payment: SubscriptionPayment | None = sub.payment
        except SubscriptionPayment.DoesNotExist:
            payment = None

        if payment is None:
            source = "ADMIN_GRANT"
        elif payment.provider_name == "direct":
            source = "FREE_PLAN_CLAIM"
        else:
            source = "ONLINE_PAYMENT"

        rows.append(
            {
                "id": sub.id,
                "venue_id": sub.venue_id,
                "plan_id": sub.plan_id,
                "plan_name": sub.plan.name,
                "duration_days": sub.plan.duration_days,
                "price_toman": payment.amount_toman if payment is not None else sub.plan.price_toman,
                "starts_at": sub.starts_at,
                "expires_at": sub.expires_at,
                "jalali_starts_at": format_jalali(sub.starts_at),
                "jalali_expires_at": format_jalali(sub.expires_at),
                "is_active_window": sub.starts_at <= now < sub.expires_at,
                "source": source,
                "amount_paid_toman": payment.amount_toman if payment is not None else 0,
                "payment_status": payment.status if payment is not None else None,
                "tracking_code": payment.tracking_code if payment is not None else "",
                "note": sub.note,
                "created_at": sub.created_at,
            }
        )
    return rows


def list_venue_subscription_payments(
    user: Any,
    venue_id: int,
    *,
    limit: int = 50,
    offset: int = 0,
) -> list[SubscriptionPayment]:
    """List subscription payment attempts for an owner's venue."""
    venue = get_owner_venue(user, venue_id)
    clamped_limit = max(1, min(int(limit), 100))
    clamped_offset = max(0, int(offset))
    return list(
        SubscriptionPayment.objects.select_related("plan")
        .filter(venue=venue)
        .order_by("-created_at", "-id")[clamped_offset : clamped_offset + clamped_limit]
    )

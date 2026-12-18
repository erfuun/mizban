"""Service layer for the venues app (Task T-009).

Architecture rules:
- ARCH-001: All business logic, DB mutations, and permissions live here.
- ARCH-002: All state-affecting writes execute inside transaction.atomic().
- ARCH-004: Venue metadata cache TTL is 3600s. Cache invalidation happens
  via transaction.on_commit() hooks to ensure data consistency.
- NFR-005: Public venue data never includes owner phone numbers.
"""
from __future__ import annotations

import io
import logging
import math
import re
import uuid
from datetime import date, datetime, time, timedelta
from typing import Any

from django.core.cache import cache
from django.core.exceptions import PermissionDenied
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.files.base import ContentFile
from django.core.files.uploadedfile import UploadedFile
from django.db import IntegrityError, transaction
from django.db.models import Avg, Count, Exists, FloatField, IntegerField, OuterRef, Subquery
from django.db.models.deletion import ProtectedError
from django.db.models.functions import Coalesce
from django.http import Http404
from django.utils import timezone
from django.utils.text import slugify
from PIL import Image, UnidentifiedImageError

from apps.accounts.models import UserRole
from apps.venues.models import (
    DesignAddon,
    OperatingHours,
    SubscriptionPlan,
    Venue,
    VenueReviewStatus,
    VenueSubscription,
)
from core.exceptions import (
    AddonInUseError,
    FileTooLargeError,
    ImageDecompressionBombError,
    InactiveSubscriptionPlanError,
    InvalidImageError,
    SubscriptionPlanAlreadyExistsError,
    VenueNotSubmittableError,
)
from core.jalali import format_jalali

logger = logging.getLogger(__name__)

VENUE_CACHE_TTL = 3600  # 1 hour
MAX_BIGINT = 9_223_372_036_854_775_807
MAX_ADDON_IMAGE_FILE_SIZE = 5 * 1024 * 1024  # 5 MB (FR-32)
ALLOWED_ADDON_IMAGE_MIME_EXTENSIONS = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}


def get_venue_cache_key(venue_id: int) -> str:
    return f"venue:metadata:{venue_id}"


def get_venue_slug_cache_key(slug: str) -> str:
    return f"venue:metadata:slug:{slug}"


def invalidate_venue_cache(venue_id: int, slug: str | None = None) -> None:
    """Invalidate cached venue metadata.

    Called via transaction.on_commit() to ensure cache eviction only happens
    after the database transaction successfully commits.
    """
    keys = [get_venue_cache_key(venue_id)]
    if slug:
        keys.append(get_venue_slug_cache_key(slug))
    cache.delete_many(keys)
    logger.info("Invalidated cache for venue id=%s slug=%s", venue_id, slug)


def list_public_venues(
    city: str | None = None,
    venue_type: str | None = None,
    *,
    limit: int = 50,
    offset: int = 0,
) -> list[Venue]:
    """Return publicly listed venues (BR-005: approved + active subscription)."""
    from apps.reviews.models import Review

    clamped_limit = max(1, min(int(limit), 100))
    clamped_offset = max(0, int(offset))

    visible_reviews_sub = Review.objects.filter(
        booking__venue_id=OuterRef("pk"),
        is_visible=True,
    ).values("booking__venue_id")

    qs = (
        Venue.objects.public()
        .annotate(
            _avg_rating=Subquery(
                visible_reviews_sub.annotate(avg=Avg("rating")).values("avg")[:1],
                output_field=FloatField(),
            ),
            review_count=Coalesce(
                Subquery(
                    visible_reviews_sub.annotate(cnt=Count("id")).values("cnt")[:1],
                    output_field=IntegerField(),
                ),
                0,
            ),
        )
        .order_by("name", "id")
    )
    if city:
        qs = qs.filter(city__iexact=city.strip())
    if venue_type:
        qs = qs.filter(venue_type=venue_type.strip().upper())

    venues = list(qs[clamped_offset : clamped_offset + clamped_limit])
    for venue in venues:
        avg_raw = getattr(venue, "_avg_rating", None)
        count_val = int(getattr(venue, "review_count", 0) or 0)
        venue.review_count = count_val
        venue.average_rating = (
            round(float(avg_raw), 1) if avg_raw is not None and count_val > 0 else None
        )
    return venues


def get_public_venue_by_slug(slug: str) -> dict[str, Any]:
    """Return public details for an approved, active venue.

    Caches the serialized dictionary for 3600s (ARCH-004).
    Excludes unapproved or inactive venues (BR-005) with 404.
    """
    cache_key = get_venue_slug_cache_key(slug)
    cached_data = cache.get(cache_key)
    if cached_data is not None:
        if not Venue.objects.public().filter(slug=slug).exists():
            invalidate_venue_cache(cached_data["id"], slug)
            raise Http404("Venue not found or not publicly available.")
        return cached_data

    venue = (
        Venue.objects.public()
        .filter(slug=slug)
        .prefetch_related("operating_hours", "design_addons")
        .first()
    )
    if not venue:
        raise Http404("Venue not found or not publicly available.")

    data = {
        "id": venue.id,
        "name": venue.name,
        "slug": venue.slug,
        "city": venue.city,
        "venue_type": venue.venue_type,
        "address": venue.address,
        "description": venue.description,
        "booking_lead_policy": venue.booking_lead_policy,
        "booking_lead_hours": venue.booking_lead_hours,
        "cancellation_policy": venue.cancellation_policy,
        "cancellation_hours": venue.cancellation_hours,
        "operating_hours": [
            {
                "id": oh.id,
                "weekday": oh.weekday,
                "open_time": oh.open_time,
                "close_time": oh.close_time,
                "crosses_midnight": oh.crosses_midnight,
            }
            for oh in venue.operating_hours.all()
        ],
        "design_addons": [
            {
                "id": da.id,
                "title": da.title,
                "fee": da.fee,
                "is_active": da.is_active,
                "image_url": da.image.url if da.image and da.image.name else None,
            }
            for da in venue.design_addons.filter(is_active=True)
        ],
    }

    cache.set(cache_key, data, timeout=VENUE_CACHE_TTL)
    cache.set(get_venue_cache_key(venue.id), data, timeout=VENUE_CACHE_TTL)
    return data


def list_owner_venues(user: Any) -> list[Venue]:
    """List venues owned by the authenticated caller.

    Role enforcement: must be VENUE_OWNER or ADMIN.
    """
    if not (user.is_staff or user.role in (UserRole.VENUE_OWNER, UserRole.ADMIN)):
        raise PermissionDenied("Only venue owners or admins can access owner venues.")

    now = timezone.now()
    active_sub_exists = VenueSubscription.objects.filter(
        venue_id=OuterRef("pk"),
        starts_at__lte=now,
        expires_at__gt=now,
    )
    qs = (
        Venue.objects.filter(owner=user)
        .annotate(_has_active_subscription=Exists(active_sub_exists))
        .prefetch_related("operating_hours", "design_addons")
    )
    return list(qs)


def get_owner_venue(user: Any, venue_id: int) -> Venue:
    """Get owner's venue by ID with IDOR prevention.

    Raises PermissionDenied if caller is not the owner (and not admin).
    """
    if not (user.is_staff or user.role in (UserRole.VENUE_OWNER, UserRole.ADMIN)):
        raise PermissionDenied("Only venue owners or admins can view owner venues.")

    venue = (
        Venue.objects.filter(id=venue_id)
        .prefetch_related("operating_hours", "design_addons")
        .first()
    )
    if not venue:
        raise Http404("Venue not found.")

    if venue.owner_id != user.id and not (user.is_staff or user.role == UserRole.ADMIN):
        raise PermissionDenied("You do not own this venue.")

    return venue


def create_venue_for_owner(
    user: Any,
    name: str,
    city: str,
    venue_type: str,
    address: str,
    description: str = "",
    slug: str | None = None,
) -> Venue:
    """Create a new venue for an owner (or self-upgrading customer, AMB-09).

    Invariants:
    - Authenticated CUSTOMER, VENUE_OWNER, or ADMIN may create a venue.
    - If caller has role CUSTOMER, atomically promotes user.role to VENUE_OWNER.
    - is_approved is always False on creation.
    - Runs inside transaction.atomic().
    """
    if not (
        getattr(user, "is_staff", False)
        or getattr(user, "role", None) in (UserRole.CUSTOMER, UserRole.VENUE_OWNER, UserRole.ADMIN)
    ):
        raise PermissionDenied("Only authenticated users can create venues.")

    base_slug = slugify(slug or name)
    if not base_slug:
        base_slug = f"venue-{user.id}"

    max_slug_attempts = 20
    with transaction.atomic():
        candidate_slug = base_slug
        counter = 1
        while Venue.objects.filter(slug=candidate_slug).exists():
            candidate_slug = f"{base_slug}-{counter}"
            counter += 1

        venue = None
        for _ in range(max_slug_attempts):
            try:
                with transaction.atomic():
                    venue = Venue.objects.create(
                        owner=user,
                        name=name.strip(),
                        slug=candidate_slug,
                        city=city.strip(),
                        venue_type=venue_type.strip().upper(),
                        address=address.strip(),
                        description=description.strip() if description else "",
                        is_approved=False,
                    )
                break
            except IntegrityError as exc:
                if "slug" not in str(exc).lower():
                    raise
                candidate_slug = f"{base_slug}-{counter}"
                counter += 1
        if venue is None:
            raise IntegrityError(f"Could not allocate a unique slug for base '{base_slug}'.")

        if getattr(user, "role", None) == UserRole.CUSTOMER:
            user.role = UserRole.VENUE_OWNER
            user.save(update_fields=["role"])

    return venue


def update_venue_for_owner(
    user: Any,
    venue_id: int,
    *,
    name: str | None = None,
    city: str | None = None,
    venue_type: str | None = None,
    address: str | None = None,
    description: str | None = None,
    booking_lead_policy: str | None = None,
    booking_lead_hours: int | None = None,
    cancellation_policy: str | None = None,
    cancellation_hours: int | None = None,
) -> Venue:
    """Update a venue owned by the caller.

    Invariants:
    - IDOR check: caller must own venue (or be admin).
    - Cannot modify is_approved or subscription_status (mass assignment protection).
    - Cache invalidation occurs inside transaction.on_commit().
    """
    with transaction.atomic():
        venue = Venue.objects.select_for_update().filter(id=venue_id).first()
        if not venue:
            raise Http404("Venue not found.")

        if venue.owner_id != user.id and not (user.is_staff or user.role == UserRole.ADMIN):
            raise PermissionDenied("You do not own this venue.")

        if name is not None:
            venue.name = name.strip()
        if city is not None:
            venue.city = city.strip()
        if venue_type is not None:
            venue.venue_type = venue_type.strip().upper()
        if address is not None:
            venue.address = address.strip()
        if description is not None:
            venue.description = description.strip()
        if booking_lead_policy is not None:
            venue.booking_lead_policy = booking_lead_policy
        if booking_lead_hours is not None:
            venue.booking_lead_hours = booking_lead_hours
        if cancellation_policy is not None:
            venue.cancellation_policy = cancellation_policy
        if cancellation_hours is not None:
            venue.cancellation_hours = cancellation_hours

        venue.save()

        # Invalidate metadata cache on commit
        vid, vslug = venue.id, venue.slug
        transaction.on_commit(lambda: invalidate_venue_cache(vid, vslug))

    return venue


def replace_owner_operating_hours(
    user: Any,
    venue_id: int,
    items: list[dict[str, Any]],
) -> list[OperatingHours]:
    """Replace a venue's weekly operating hours atomically (MIZBAN-65).

    Invariants:
    - Role/IDOR check: caller must be the venue owner or an admin.
    - Each item must have weekday in 0..6 (no duplicates), open_time and close_time
      (cross-midnight windows where close_time <= open_time are valid).
    - Runs inside transaction.atomic() with select_for_update() on Venue.
    - Invalidates venue metadata cache via transaction.on_commit().
    """
    if not (user.is_staff or user.role in (UserRole.VENUE_OWNER, UserRole.ADMIN)):
        raise PermissionDenied("Only venue owners or admins can update operating hours.")

    seen_weekdays: set[int] = set()
    normalized: list[tuple[int, time, time]] = []
    for entry in items:
        weekday = entry.get("weekday")
        open_time_val = entry.get("open_time")
        close_time_val = entry.get("close_time")

        if isinstance(weekday, bool) or not isinstance(weekday, int) or not (0 <= weekday <= 6):
            raise DjangoValidationError({"weekday": "Weekday must be an integer between 0 and 6."})
        if weekday in seen_weekdays:
            raise DjangoValidationError({"weekday": f"Duplicate weekday {weekday} is not allowed."})
        if not isinstance(open_time_val, time) or not isinstance(close_time_val, time):
            raise DjangoValidationError(
                {"open_time": "open_time and close_time must be valid time values."}
            )
        seen_weekdays.add(weekday)
        normalized.append((weekday, open_time_val, close_time_val))

    normalized.sort(key=lambda row: row[0])

    with transaction.atomic():
        venue = Venue.objects.select_for_update().filter(id=venue_id).first()
        if not venue:
            raise Http404("Venue not found.")

        if venue.owner_id != user.id and not (user.is_staff or user.role == UserRole.ADMIN):
            raise PermissionDenied("You do not own this venue.")

        OperatingHours.objects.filter(venue=venue).delete()
        if normalized:
            OperatingHours.objects.bulk_create(
                [
                    OperatingHours(
                        venue=venue,
                        weekday=weekday,
                        open_time=open_time_val,
                        close_time=close_time_val,
                    )
                    for weekday, open_time_val, close_time_val in normalized
                ]
            )

        result = list(OperatingHours.objects.filter(venue=venue).order_by("weekday"))
        vid, vslug = venue.id, venue.slug
        transaction.on_commit(lambda: invalidate_venue_cache(vid, vslug))

    logger.info(
        "Updated operating hours for venue id=%s (%s open days) by user id=%s",
        vid,
        len(result),
        user.id,
    )
    return result


def submit_venue_for_review(user: Any, venue_id: int) -> Venue:
    """Owner workflow: submit a DRAFT or REJECTED venue for admin review (FR-33 / T-036)."""
    venue = get_owner_venue(user, venue_id)

    with transaction.atomic():
        locked_venue = (
            Venue.objects.select_for_update()
            .prefetch_related("operating_hours", "design_addons")
            .filter(id=venue.id)
            .first()
        )
        if not locked_venue:
            raise Http404("Venue not found.")

        if locked_venue.review_status not in (
            VenueReviewStatus.DRAFT,
            VenueReviewStatus.REJECTED,
        ):
            raise VenueNotSubmittableError(
                "Venue can only be submitted for review from DRAFT or REJECTED status.",
                details={"review_status": locked_venue.review_status},
            )

        locked_venue.review_status = VenueReviewStatus.PENDING_REVIEW
        locked_venue.is_approved = False
        locked_venue.submitted_for_review_at = timezone.now()
        locked_venue.rejection_reason = ""
        locked_venue.save(
            update_fields=[
                "review_status",
                "is_approved",
                "submitted_for_review_at",
                "rejection_reason",
                "updated_at",
            ]
        )

        vid, vslug = locked_venue.id, locked_venue.slug
        transaction.on_commit(lambda: invalidate_venue_cache(vid, vslug))

    logger.info("Owner id=%s submitted venue id=%s slug=%s for review", user.id, vid, vslug)
    return locked_venue


def approve_venue(admin_user: Any, venue_id: int) -> Venue:
    """Platform admin workflow: approve a venue.

    Invariants:
    - Admin only (role == ADMIN or is_staff=True).
    - is_approved becomes True, review_status becomes APPROVED, rejection_reason cleared.
    - Invalidation on transaction commit.
    """
    if not (admin_user.is_staff or admin_user.role == UserRole.ADMIN):
        raise PermissionDenied("Only administrators can approve venues.")

    with transaction.atomic():
        venue = Venue.objects.select_for_update().filter(id=venue_id).first()
        if not venue:
            raise Http404("Venue not found.")

        venue.review_status = VenueReviewStatus.APPROVED
        venue.is_approved = True
        venue.rejection_reason = ""
        venue.save(update_fields=["review_status", "is_approved", "rejection_reason", "updated_at"])

        from apps.notifications.models import NotificationType
        from apps.notifications.services import create_notification

        create_notification(
            recipient=venue.owner,
            type=NotificationType.VENUE_APPROVED,
            venue=venue,
        )

        vid, vslug = venue.id, venue.slug
        transaction.on_commit(lambda: invalidate_venue_cache(vid, vslug))

    logger.info("Admin id=%s approved venue id=%s slug=%s", admin_user.id, vid, vslug)
    return venue


def reject_venue(admin_user: Any, venue_id: int, *, reason: str) -> Venue:
    """Platform admin workflow: reject/unapprove a venue with a reason (FR-37 / T-036).

    Invariants:
    - Admin only (role == ADMIN or is_staff=True).
    - reason must be a non-blank string up to 1000 characters.
    - is_approved becomes False, review_status becomes REJECTED.
    - Invalidation on transaction commit.
    """
    if not (admin_user.is_staff or admin_user.role == UserRole.ADMIN):
        raise PermissionDenied("Only administrators can reject venues.")

    if not isinstance(reason, str):
        raise DjangoValidationError({"reason": "Rejection reason must be a string."})
    cleaned = reason.strip()
    if not cleaned or len(cleaned) > 1000:
        raise DjangoValidationError(
            {"reason": "Rejection reason must be between 1 and 1000 characters."}
        )

    with transaction.atomic():
        venue = Venue.objects.select_for_update().filter(id=venue_id).first()
        if not venue:
            raise Http404("Venue not found.")

        venue.review_status = VenueReviewStatus.REJECTED
        venue.is_approved = False
        venue.rejection_reason = cleaned
        venue.save(update_fields=["review_status", "is_approved", "rejection_reason", "updated_at"])

        from apps.notifications.models import NotificationType
        from apps.notifications.services import create_notification

        create_notification(
            recipient=venue.owner,
            type=NotificationType.VENUE_REJECTED,
            venue=venue,
        )

        vid, vslug = venue.id, venue.slug
        transaction.on_commit(lambda: invalidate_venue_cache(vid, vslug))

    logger.info("Admin id=%s rejected venue id=%s slug=%s", admin_user.id, vid, vslug)
    return venue


def activate_subscription(
    venue: Venue | int,
    *,
    plan: SubscriptionPlan | int,
    activated_by: Any,
    note: str = "",
    now: datetime | None = None,
    allow_inactive_plan: bool = False,
) -> VenueSubscription:
    """Manually activate or stack a subscription window for a venue (Decision 5 / Task T-025).

    Stacking rule:
    - If the venue currently has an active subscription (expires_at > now),
      starts_at = current expires_at, expires_at = starts_at + plan.duration_days.
    - Otherwise, starts_at = now, expires_at = now + plan.duration_days.
    """
    current_time = now or timezone.now()
    venue_id = venue.pk if isinstance(venue, Venue) else venue
    plan_id = plan.pk if isinstance(plan, SubscriptionPlan) else plan

    with transaction.atomic():
        locked_venue = Venue.objects.select_for_update().filter(pk=venue_id).first()
        if not locked_venue:
            raise Http404("Venue not found.")

        plan_obj = SubscriptionPlan.objects.filter(pk=plan_id).first()
        if not plan_obj:
            raise Http404("Subscription plan not found.")

        if not allow_inactive_plan and not plan_obj.is_active:
            raise InactiveSubscriptionPlanError(
                "Cannot activate an inactive subscription plan.",
                details={"plan_id": plan_obj.id, "plan_name": plan_obj.name},
            )

        latest = (
            VenueSubscription.objects.filter(venue=locked_venue)
            .order_by("-expires_at", "-id")
            .first()
        )
        if latest is not None and latest.expires_at > current_time:
            starts_at = latest.expires_at
        else:
            starts_at = current_time

        expires_at = starts_at + timedelta(days=plan_obj.duration_days)

        sub = VenueSubscription.objects.create(
            venue=locked_venue,
            plan=plan_obj,
            starts_at=starts_at,
            expires_at=expires_at,
            created_by=activated_by,
            note=note or "",
        )

        vid, vslug = locked_venue.id, locked_venue.slug
        transaction.on_commit(lambda: invalidate_venue_cache(vid, vslug))

    logger.info(
        "Subscription activated for venue id=%s plan_id=%s expires_at=%s",
        vid,
        plan_obj.id,
        expires_at.isoformat(),
    )
    return sub


def get_owner_venue_subscription(
    user: Any,
    venue_id: int,
    *,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Return current subscription status for an owner's venue (Task T-025).

    Uses get_owner_venue for identical role/IDOR (403/404) enforcement.
    """
    venue = get_owner_venue(user, venue_id)
    current_time = now or timezone.now()

    latest = (
        VenueSubscription.objects.select_related("plan")
        .filter(venue=venue)
        .order_by("-expires_at", "-id")
        .first()
    )
    if latest is None:
        return {
            "is_active": False,
            "plan_name": None,
            "starts_at": None,
            "expires_at": None,
            "jalali_expires_at": None,
            "days_remaining": 0,
            "has_ever_subscribed": False,
        }

    active_now = (
        VenueSubscription.objects.select_related("plan")
        .filter(venue=venue, starts_at__lte=current_time, expires_at__gt=current_time)
        .order_by("-expires_at", "-id")
        .first()
    )
    if active_now is not None:
        return {
            "is_active": True,
            "plan_name": active_now.plan.name,
            "starts_at": active_now.starts_at,
            "expires_at": active_now.expires_at,
            "jalali_expires_at": format_jalali(active_now.expires_at),
            "days_remaining": max(
                0, math.ceil((active_now.expires_at - current_time).total_seconds() / 86400)
            ),
            "has_ever_subscribed": True,
        }

    return {
        "is_active": False,
        "plan_name": latest.plan.name,
        "starts_at": latest.starts_at,
        "expires_at": latest.expires_at,
        "jalali_expires_at": format_jalali(latest.expires_at),
        "days_remaining": 0,
        "has_ever_subscribed": True,
    }


def mask_phone(phone: str) -> str:
    """Mask middle digits of a phone number so full numbers never leave the server."""
    digits = (phone or "").strip()
    if len(digits) >= 7:
        return f"{digits[:4]}***{digits[-3:]}"
    if len(digits) >= 3:
        return f"{digits[:1]}***{digits[-1:]}"
    return "***"


_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _parse_iso_date(value: str | None, field_name: str) -> date | None:
    """Validate and parse a strict YYYY-MM-DD date string (or blank/None)."""
    if value is None or value == "":
        return None
    if not isinstance(value, str) or not _ISO_DATE_RE.match(value):
        raise DjangoValidationError(
            {field_name: f"Invalid date format for {field_name}. Expected YYYY-MM-DD."}
        )
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise DjangoValidationError(
            {field_name: f"Invalid calendar date for {field_name}."}
        ) from exc


def list_owner_venue_bookings(
    user: Any,
    venue_id: int,
    *,
    status: str | None = None,
    from_date: str | None = None,
    to_date: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[dict[str, Any]]:
    """List bookings for an owner's venue ordered by nearest slot start first (PH-06-02-PRE).

    Supports optional status and Tehran-local slot_date range filters (from_date, to_date).
    Enforces identical role/IDOR checks (403/404) via get_owner_venue().
    Constant-query read via select_related('table_pin', 'customer').
    """
    from apps.bookings.models import Booking, BookingStatus

    venue = get_owner_venue(user, venue_id)

    cleaned_status = status.strip() if isinstance(status, str) else status
    if cleaned_status:
        if cleaned_status not in BookingStatus.values:
            raise DjangoValidationError({"status": "Invalid booking status."})
    else:
        cleaned_status = None

    parsed_from = _parse_iso_date(from_date, "from_date")
    parsed_to = _parse_iso_date(to_date, "to_date")
    if parsed_from is not None and parsed_to is not None and parsed_from > parsed_to:
        raise DjangoValidationError({"from_date": "from_date must not be after to_date."})

    clamped_limit = max(1, min(int(limit), 200))
    clamped_offset = max(0, int(offset))

    qs = Booking.objects.select_related("table_pin", "customer").filter(venue=venue)
    if cleaned_status is not None:
        qs = qs.filter(status=cleaned_status)
    if parsed_from is not None:
        qs = qs.filter(slot_date__gte=parsed_from)
    if parsed_to is not None:
        qs = qs.filter(slot_date__lte=parsed_to)

    bookings = list(qs.order_by("start_at", "id")[clamped_offset : clamped_offset + clamped_limit])

    return [
        {
            "booking_id": booking.id,
            "status": booking.status,
            "table_number": booking.table_pin.table_number,
            "slot_date": booking.slot_date,
            "jalali_date": format_jalali(booking.start_at, fmt="%Y/%m/%d"),
            "slot_start_time": booking.slot_start_time,
            "start_at": booking.start_at,
            "end_at": booking.end_at,
            "start_jalali": format_jalali(booking.start_at, fmt="%Y/%m/%d %H:%M"),
            "end_jalali": format_jalali(booking.end_at, fmt="%Y/%m/%d %H:%M"),
            "amount_online_toman": booking.amount_online_toman,
            "amount_in_person_toman": booking.amount_in_person_toman,
            "customer_phone": (
                booking.customer.phone
                if booking.status == BookingStatus.CONFIRMED
                else None
            ),
            "customer_phone_masked": (
                mask_phone(booking.customer.phone)
                if booking.status == BookingStatus.CONFIRMED
                else None
            ),
            "created_at": booking.created_at,
        }
        for booking in bookings
    ]


def list_admin_venues(
    admin_user: Any,
    *,
    limit: int = 50,
    offset: int = 0,
) -> list[Venue]:
    """List all venues (any status) for platform administrators (T-046 m35)."""
    if not (admin_user.is_staff or admin_user.role == UserRole.ADMIN):
        raise PermissionDenied("Only administrators can list all venues.")
    clamped_limit = max(1, min(int(limit), 100))
    clamped_offset = max(0, int(offset))
    return list(Venue.objects.order_by("name", "id")[clamped_offset : clamped_offset + clamped_limit])


def _validate_addon_fields(title: str, fee: int) -> str:
    """Validate and normalize design add-on title and fee (FR-32 / T-035)."""
    cleaned = title.strip() if isinstance(title, str) else ""
    if not cleaned:
        raise DjangoValidationError({"title": "Design add-on title cannot be blank."})
    if len(cleaned) > 200:
        raise DjangoValidationError({"title": "Design add-on title must be at most 200 characters."})
    if isinstance(fee, bool) or fee < 0:
        raise DjangoValidationError({"fee": "Design add-on fee must be a non-negative integer."})
    if fee > MAX_BIGINT:
        raise DjangoValidationError(
            {"fee": f"Design add-on fee must be at most {MAX_BIGINT}."}
        )
    return cleaned


def list_owner_addons(user: Any, venue_id: int) -> list[DesignAddon]:
    """List all design add-ons (including inactive) for an owner's venue."""
    venue = get_owner_venue(user, venue_id)
    return list(venue.design_addons.all())


def get_owner_addon(user: Any, venue_id: int, addon_id: int) -> DesignAddon:
    """Return a single design add-on belonging to the owner's venue (404 if absent or other venue)."""
    venue = get_owner_venue(user, venue_id)
    addon = venue.design_addons.filter(id=addon_id).first()
    if addon is None:
        raise Http404("Design add-on not found.")
    return addon


def create_owner_addon(
    user: Any,
    venue_id: int,
    *,
    title: str,
    fee: int,
    is_active: bool = True,
) -> DesignAddon:
    """Create a design add-on for an owner's venue and invalidate venue cache on commit."""
    venue = get_owner_venue(user, venue_id)
    cleaned_title = _validate_addon_fields(title, fee)
    with transaction.atomic():
        addon = DesignAddon.objects.create(
            venue=venue,
            title=cleaned_title,
            fee=fee,
            is_active=is_active,
        )
        vid, vslug = venue.id, venue.slug
        transaction.on_commit(lambda: invalidate_venue_cache(vid, vslug))
    return addon


def update_owner_addon(
    user: Any,
    venue_id: int,
    addon_id: int,
    *,
    title: str,
    fee: int,
    is_active: bool,
) -> DesignAddon:
    """Replace fields of an owner's venue design add-on and invalidate cache on commit."""
    venue = get_owner_venue(user, venue_id)
    addon = venue.design_addons.filter(id=addon_id).first()
    if addon is None:
        raise Http404("Design add-on not found.")
    cleaned_title = _validate_addon_fields(title, fee)
    with transaction.atomic():
        addon.title = cleaned_title
        addon.fee = fee
        addon.is_active = is_active
        addon.save(update_fields=["title", "fee", "is_active", "updated_at"])
        vid, vslug = venue.id, venue.slug
        transaction.on_commit(lambda: invalidate_venue_cache(vid, vslug))
    return addon


def delete_owner_addon(user: Any, venue_id: int, addon_id: int) -> None:
    """Delete an owner's venue design add-on; raise AddonInUseError if referenced by bookings."""
    venue = get_owner_venue(user, venue_id)
    addon = venue.design_addons.filter(id=addon_id).first()
    if addon is None:
        raise Http404("Design add-on not found.")
    with transaction.atomic():
        try:
            addon.delete()
        except ProtectedError as exc:
            raise AddonInUseError() from exc
        vid, vslug = venue.id, venue.slug
        transaction.on_commit(lambda: invalidate_venue_cache(vid, vslug))


def _validate_addon_image_bytes(content: bytes) -> str:
    """Validate addon image magic bytes and Pillow integrity; return canonical extension."""
    if not content:
        raise InvalidImageError("File is empty or contains no readable data.")

    ext: str | None = None
    header = content[:32]
    if header.startswith(b"\xff\xd8\xff"):
        ext = ".jpg"
    elif header.startswith(b"\x89PNG\r\n\x1a\n"):
        ext = ".png"
    elif len(header) >= 12 and header.startswith(b"RIFF") and header[8:12] == b"WEBP":
        ext = ".webp"

    if ext is None:
        raise InvalidImageError(
            "Uploaded file does not match allowed image formats. Only JPEG, PNG, or WebP are accepted."
        )

    try:
        stream = io.BytesIO(content)
        im = Image.open(stream)
        im.verify()
        stream.seek(0)
        im = Image.open(stream)
        format_name = (im.format or "").upper()
        if format_name not in ("JPEG", "PNG", "WEBP"):
            raise InvalidImageError(f"Unsupported image format: {format_name}.")
    except Image.DecompressionBombError as exc:
        logger.warning("Rejected decompression bomb addon image upload: %s", exc)
        raise ImageDecompressionBombError(
            "Uploaded image exceeds safe pixel limits (decompression bomb detected)."
        ) from exc
    except InvalidImageError:
        raise
    except (UnidentifiedImageError, SyntaxError, ValueError, OSError) as exc:
        logger.warning("Rejected corrupt/invalid addon image upload: %s", exc)
        raise InvalidImageError("File content is corrupted or not a valid image.") from exc

    return ext


def upload_owner_addon_image(
    user: Any,
    venue_id: int,
    addon_id: int,
    file: UploadedFile,
) -> DesignAddon:
    """Validate and save a photo for an owner's venue design add-on (FR-32).

    Enforces:
    - Owner/admin authz via get_owner_venue().
    - Max file size 5MB.
    - Magic-byte + Pillow im.verify() validation (JPEG/PNG/WebP only).
    - UUIDv4 filename (never trusts client filename).
    - Invalidates venue public metadata cache via transaction.on_commit().
    """
    venue = get_owner_venue(user, venue_id)
    addon = venue.design_addons.filter(id=addon_id).first()
    if addon is None:
        raise Http404("Design add-on not found.")

    if file.size is not None and file.size > MAX_ADDON_IMAGE_FILE_SIZE:
        raise FileTooLargeError("File size exceeds the maximum allowed limit of 5MB.")

    content = file.read(MAX_ADDON_IMAGE_FILE_SIZE + 1)
    if len(content) > MAX_ADDON_IMAGE_FILE_SIZE:
        raise FileTooLargeError("File size exceeds the maximum allowed limit of 5MB.")

    ext = _validate_addon_image_bytes(content)
    filename = f"{uuid.uuid4()}{ext}"

    with transaction.atomic():
        locked_addon = (
            DesignAddon.objects.select_for_update()
            .filter(id=addon.id, venue_id=venue.id)
            .first()
        )
        if locked_addon is None:
            raise Http404("Design add-on not found.")

        old_storage = locked_addon.image.storage if locked_addon.image else None
        old_name = locked_addon.image.name if locked_addon.image else ""

        locked_addon.image.save(filename, ContentFile(content), save=False)
        locked_addon.save(update_fields=["image", "updated_at"])

        vid, vslug = venue.id, venue.slug

        def _post_commit() -> None:
            invalidate_venue_cache(vid, vslug)
            if old_storage and old_name and old_name != locked_addon.image.name:
                try:
                    old_storage.delete(old_name)
                except Exception:
                    logger.warning("Failed to delete previous addon image %s", old_name)

        transaction.on_commit(_post_commit)

    return locked_addon


def _require_admin(user: Any) -> None:
    """Ensure caller is an admin user (role == ADMIN or is_staff)."""
    if not (getattr(user, "is_staff", False) or getattr(user, "role", None) == UserRole.ADMIN):
        raise PermissionDenied("Only administrators can manage subscription plans.")


def _validate_subscription_plan_fields(name: str, duration_days: int, price_toman: int) -> str:
    """Validate and normalize subscription plan attributes."""
    cleaned_name = name.strip() if isinstance(name, str) else ""
    if not cleaned_name:
        raise DjangoValidationError({"name": "Subscription plan name cannot be blank."})
    if len(cleaned_name) > 100:
        raise DjangoValidationError({"name": "Subscription plan name must be at most 100 characters."})
    if isinstance(duration_days, bool) or duration_days <= 0 or duration_days > 3650:
        raise DjangoValidationError({"duration_days": "Duration must be between 1 and 3650 days."})
    if isinstance(price_toman, bool) or price_toman < 0 or price_toman > MAX_BIGINT:
        raise DjangoValidationError({"price_toman": "Price must be a non-negative integer."})
    return cleaned_name


def list_active_subscription_plans(user: Any) -> list[SubscriptionPlan]:
    """List active subscription plans for authenticated venue owners and admins."""
    if not (
        getattr(user, "is_staff", False)
        or getattr(user, "role", None) in (UserRole.VENUE_OWNER, UserRole.ADMIN)
    ):
        raise PermissionDenied("Only venue owners or admins can list subscription plans.")
    return list(SubscriptionPlan.objects.filter(is_active=True).order_by("duration_days", "name"))


def list_admin_subscription_plans(admin_user: Any) -> list[SubscriptionPlan]:
    """List all subscription plans (active and inactive) for administrators."""
    _require_admin(admin_user)
    return list(SubscriptionPlan.objects.order_by("duration_days", "name"))


def create_subscription_plan(
    admin_user: Any,
    *,
    name: str,
    duration_days: int,
    price_toman: int,
    is_active: bool = True,
) -> SubscriptionPlan:
    """Create a new subscription plan (admin only)."""
    _require_admin(admin_user)
    cleaned_name = _validate_subscription_plan_fields(name, duration_days, price_toman)
    with transaction.atomic():
        try:
            return SubscriptionPlan.objects.create(
                name=cleaned_name,
                duration_days=duration_days,
                price_toman=price_toman,
                is_active=is_active,
            )
        except IntegrityError as exc:
            msg = str(exc).lower()
            if "name" in msg or "unique" in msg:
                raise SubscriptionPlanAlreadyExistsError(details={"name": cleaned_name}) from exc
            raise


def update_subscription_plan(
    admin_user: Any,
    plan_id: int,
    *,
    name: str,
    duration_days: int,
    price_toman: int,
    is_active: bool,
) -> SubscriptionPlan:
    """Update an existing subscription plan (admin only)."""
    _require_admin(admin_user)
    cleaned_name = _validate_subscription_plan_fields(name, duration_days, price_toman)
    with transaction.atomic():
        plan = SubscriptionPlan.objects.select_for_update().filter(id=plan_id).first()
        if plan is None:
            raise Http404("Subscription plan not found.")
        plan.name = cleaned_name
        plan.duration_days = duration_days
        plan.price_toman = price_toman
        plan.is_active = is_active
        try:
            plan.save(update_fields=["name", "duration_days", "price_toman", "is_active", "updated_at"])
        except IntegrityError as exc:
            msg = str(exc).lower()
            if "name" in msg or "unique" in msg:
                raise SubscriptionPlanAlreadyExistsError(details={"name": cleaned_name}) from exc
            raise
    return plan


def admin_activate_venue_subscription(
    admin_user: Any,
    venue_id: int,
    *,
    plan_id: int,
    note: str = "",
) -> dict[str, Any]:
    """Manually activate or stack a venue subscription (admin only)."""
    _require_admin(admin_user)
    if not isinstance(note, str):
        raise DjangoValidationError({"note": "Note must be a string."})
    cleaned_note = note.strip()
    if len(cleaned_note) > 500:
        raise DjangoValidationError({"note": "Note must be at most 500 characters."})

    sub = activate_subscription(
        venue=venue_id,
        plan=plan_id,
        activated_by=admin_user,
        note=cleaned_note,
    )
    return {
        "id": sub.id,
        "venue_id": sub.venue_id,
        "plan_id": sub.plan_id,
        "plan_name": sub.plan.name,
        "starts_at": sub.starts_at,
        "expires_at": sub.expires_at,
        "jalali_expires_at": format_jalali(sub.expires_at),
        "note": sub.note,
        "created_at": sub.created_at,
    }

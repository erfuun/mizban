"""Pydantic in/out schemas for the venues app (Task T-009).

Naming (Architecture Spec section 28): PascalCase with an explicit
In/Out suffix, e.g. VenueCreateIn / VenuePublicDetailOut.
Never expose customer or owner phone numbers in public schemas (NFR-005).
"""
from __future__ import annotations

from datetime import date, datetime, time
from typing import Any, Literal

from ninja import Schema
from pydantic import ConfigDict, Field, StrictInt, field_validator

from core.policy import MAX_POLICY_HOURS, MIN_POLICY_HOURS

ReservationPolicyLiteral = Literal["HOURS_BEFORE", "PREVIOUS_MIDNIGHT"]


class OperatingHoursOut(Schema):
    id: int
    weekday: int
    open_time: time
    close_time: time
    crosses_midnight: bool


class OperatingHoursItemIn(Schema):
    """Single weekday operating-hours entry (MIZBAN-65)."""

    model_config = ConfigDict(extra="forbid")

    weekday: StrictInt = Field(ge=0, le=6)
    open_time: time
    close_time: time


class OperatingHoursReplaceIn(Schema):
    """Owner payload for replacing a venue's weekly operating hours (MIZBAN-65)."""

    model_config = ConfigDict(extra="forbid")

    items: list[OperatingHoursItemIn] = Field(default_factory=list, max_length=7)

    @field_validator("items")
    @classmethod
    def _validate_unique_weekdays(
        cls, value: list[OperatingHoursItemIn]
    ) -> list[OperatingHoursItemIn]:
        seen: set[int] = set()
        for item in value:
            if item.weekday in seen:
                raise ValueError(f"Duplicate weekday {item.weekday} in operating hours.")
            seen.add(item.weekday)
        return value


class DesignAddonOut(Schema):
    id: int
    title: str
    fee: int
    is_active: bool
    image_url: str | None = None

    @staticmethod
    def resolve_image_url(obj: Any) -> str | None:
        if isinstance(obj, dict):
            return obj.get("image_url")
        image = getattr(obj, "image", None)
        if image and getattr(image, "name", ""):
            try:
                return str(image.url)
            except Exception:
                return None
        return None


class _DesignAddonInBase(Schema):
    """Shared validation for design add-on create and update payloads."""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=200)
    fee: StrictInt = Field(ge=0, le=9_223_372_036_854_775_807)

    @field_validator("title")
    @classmethod
    def _validate_title(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Design add-on title cannot be blank.")
        return cleaned


class DesignAddonCreateIn(_DesignAddonInBase):
    """Owner payload for creating a design add-on (FR-32 / T-035)."""

    is_active: bool = True


class DesignAddonUpdateIn(_DesignAddonInBase):
    """Owner payload for replacing a design add-on (FR-32 / T-035)."""

    is_active: bool


class VenuePublicItemOut(Schema):
    """Public catalogue listing item.

    Privacy rule: Never exposes owner phone number or internal flags.
    """
    id: int
    name: str
    slug: str
    city: str
    venue_type: str
    address: str
    description: str
    average_rating: float | None = None
    review_count: int = 0


class VenuePublicDetailOut(VenuePublicItemOut):
    """Public catalogue detail view."""
    booking_lead_policy: str
    booking_lead_hours: int
    cancellation_policy: str
    cancellation_hours: int
    operating_hours: list[OperatingHoursOut] = []
    design_addons: list[DesignAddonOut] = []


class VenueOwnerOut(Schema):
    """Owner view of a venue with management metadata."""
    id: int
    name: str
    slug: str
    city: str
    venue_type: str
    address: str
    description: str
    booking_lead_policy: str
    booking_lead_hours: int
    cancellation_policy: str
    cancellation_hours: int
    is_approved: bool
    review_status: str
    rejection_reason: str
    submitted_for_review_at: datetime | None
    subscription_status: str
    is_publicly_visible: bool
    created_at: datetime
    updated_at: datetime
    operating_hours: list[OperatingHoursOut] = []
    design_addons: list[DesignAddonOut] = []


class VenueCreateIn(Schema):
    model_config = ConfigDict(extra="forbid")

    name: str
    city: str
    venue_type: str
    address: str
    description: str = ""
    slug: str | None = None


class VenueUpdateIn(Schema):
    """Update schema for venue owners.

    Explicit fields only: is_approved and subscription_status cannot be
    modified by owners (mass assignment prevention).
    """

    model_config = ConfigDict(extra="forbid")

    name: str | None = None
    city: str | None = None
    venue_type: str | None = None
    address: str | None = None
    description: str | None = None
    booking_lead_policy: ReservationPolicyLiteral | None = None
    booking_lead_hours: StrictInt | None = Field(default=None, ge=MIN_POLICY_HOURS, le=MAX_POLICY_HOURS)
    cancellation_policy: ReservationPolicyLiteral | None = None
    cancellation_hours: StrictInt | None = Field(default=None, ge=MIN_POLICY_HOURS, le=MAX_POLICY_HOURS)


class VenueRejectIn(Schema):
    """Admin payload for rejecting a venue with a reason (FR-37 / T-036)."""

    model_config = ConfigDict(extra="forbid")

    reason: str = Field(min_length=1, max_length=1000)

    @field_validator("reason")
    @classmethod
    def _validate_reason(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Rejection reason cannot be blank.")
        return cleaned


class VenueApprovalOut(Schema):
    id: int
    slug: str
    is_approved: bool
    review_status: str
    rejection_reason: str = ""
    message: str


class VenueSubscriptionOut(Schema):
    """Owner read-only subscription status payload (Decision 5 / Task T-025)."""

    model_config = ConfigDict(extra="forbid")

    is_active: bool
    plan_name: str | None = None
    starts_at: datetime | None = None
    expires_at: datetime | None = None
    jalali_expires_at: str | None = None
    days_remaining: int
    has_ever_subscribed: bool


class OwnerBookingOut(Schema):
    """Read-only owner booking list item with customer phone visible only when CONFIRMED (BR-13 / ASM-002)."""

    model_config = ConfigDict(extra="forbid")

    booking_id: int
    status: str
    table_number: str
    slot_date: date
    jalali_date: str
    slot_start_time: time
    start_at: datetime
    end_at: datetime
    start_jalali: str
    end_jalali: str
    amount_online_toman: int
    amount_in_person_toman: int
    customer_phone: str | None = None
    customer_phone_masked: str | None
    created_at: datetime


class VenueAdminItemOut(Schema):
    """Admin venue list item across all statuses (T-046 m35)."""

    id: int
    name: str
    slug: str
    is_approved: bool
    review_status: str


class SubscriptionPlanOut(Schema):
    """Subscription plan representation for owner and admin APIs."""

    model_config = ConfigDict(extra="forbid")

    id: int
    name: str
    duration_days: int
    price_toman: int
    is_active: bool


class _SubscriptionPlanInBase(Schema):
    """Shared validation for admin subscription plan create/update payloads."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=100)
    duration_days: StrictInt = Field(gt=0, le=3650)
    price_toman: StrictInt = Field(ge=0, le=9_223_372_036_854_775_807)

    @field_validator("name")
    @classmethod
    def _validate_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Subscription plan name cannot be blank.")
        return cleaned


class SubscriptionPlanCreateIn(_SubscriptionPlanInBase):
    """Admin payload for creating a subscription plan."""

    is_active: bool = True


class SubscriptionPlanUpdateIn(_SubscriptionPlanInBase):
    """Admin payload for updating an existing subscription plan."""

    is_active: bool


class VenueSubscriptionActivateIn(Schema):
    """Admin payload for manually activating or extending a venue subscription."""

    model_config = ConfigDict(extra="forbid")

    plan_id: StrictInt = Field(gt=0)
    note: str = Field(default="", max_length=500)


class VenueSubscriptionActivationOut(Schema):
    """Result payload after manual admin subscription activation."""

    model_config = ConfigDict(extra="forbid")

    id: int
    venue_id: int
    plan_id: int
    plan_name: str
    starts_at: datetime
    expires_at: datetime
    jalali_expires_at: str
    note: str
    created_at: datetime

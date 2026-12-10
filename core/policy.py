"""Dynamic reservation lead-time and cancellation cutoff policy helpers.

Supports two per-venue policy modes:
- ``HOURS_BEFORE``: cutoff is ``slot_start_utc - timedelta(hours=hours)``.
- ``PREVIOUS_MIDNIGHT``: cutoff is ``00:00:00`` local venue time (Asia/Tehran)
  on the calendar day of the slot, converted to aware UTC (ARCH-006).

All comparisons happen strictly in aware UTC.
"""
from __future__ import annotations

from datetime import UTC, datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.db import models

from core.jalali import TEHRAN


class ReservationPolicyMode(models.TextChoices):
    HOURS_BEFORE = "HOURS_BEFORE", "Hours before slot"
    PREVIOUS_MIDNIGHT = "PREVIOUS_MIDNIGHT", "Midnight before slot day"


DEFAULT_BOOKING_LEAD_POLICY = ReservationPolicyMode.HOURS_BEFORE
DEFAULT_BOOKING_LEAD_HOURS = 12
DEFAULT_CANCELLATION_POLICY = ReservationPolicyMode.HOURS_BEFORE
DEFAULT_CANCELLATION_HOURS = 12
MIN_POLICY_HOURS = 0
MAX_POLICY_HOURS = 168  # 7 days


def _to_aware_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def compute_policy_cutoff_utc(
    *,
    slot_start_utc: datetime,
    policy: str,
    hours: int,
    tz: ZoneInfo = TEHRAN,
) -> datetime:
    """Return the latest aware-UTC instant at which the action is still permitted."""
    start_utc = _to_aware_utc(slot_start_utc)
    if policy == ReservationPolicyMode.PREVIOUS_MIDNIGHT:
        slot_local_date = start_utc.astimezone(tz).date()
        return datetime.combine(slot_local_date, time(0, 0), tzinfo=tz).astimezone(UTC)
    return start_utc - timedelta(hours=int(hours))


def is_within_policy_window(
    *,
    slot_start_utc: datetime,
    now: datetime,
    policy: str,
    hours: int,
    tz: ZoneInfo = TEHRAN,
) -> bool:
    """Return True iff ``now`` is at or before the policy cutoff for ``slot_start_utc``."""
    now_utc = _to_aware_utc(now)
    cutoff_utc = compute_policy_cutoff_utc(
        slot_start_utc=slot_start_utc,
        policy=policy,
        hours=hours,
        tz=tz,
    )
    return now_utc <= cutoff_utc


def describe_policy_en(policy: str, hours: int) -> str:
    """Human-readable English summary used in API error messages."""
    if policy == ReservationPolicyMode.PREVIOUS_MIDNIGHT:
        return "before midnight (00:00 Tehran time) on the day of the slot"
    return f"at least {int(hours)} hours before the slot start time"

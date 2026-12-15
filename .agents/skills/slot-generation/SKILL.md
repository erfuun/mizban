---
name: slot-generation
description: >-
  Use when working on venue operating hours, 90-minute slot generation,
  30-minute cleaning buffers, cross-midnight windows, or the 24-hour booking
  lead rule in apps/scheduling (BR-01, BR-02, BR-03, ARCH-004, ARCH-006).
---

# Slot generation (BR-01, BR-02, BR-03)

Generate deterministic 90-minute bookable slots with a 30-minute cleaning buffer in UTC from venue operating hours.

## Rules

- **Deterministic generation (`apps/scheduling/services.py`).** Generate slots on read from the venue's `OperatingHours` for the requested date. Do not persist pre-generated slot rows or let venue owners edit slot lengths.
- **120-minute cycle (BR-01, BR-02).** Each slot spans `[start, start + 90m)` followed by a 30-minute buffer `[start + 90m, start + 120m)`. Emit slots while `start + 90m <= close_dt` (the buffer separates consecutive slots and does not extend past closing time).
- **Cross-midnight windows.** Build `open_dt` and `close_dt` as aware datetimes. When `close_time <= open_time` (for example 18:00 to 02:00), roll `close_dt` to the next day. Never do arithmetic on bare `time` objects.
- **UTC only (ARCH-006).** Convert the caller's Jalali or Tehran local date once at the API boundary via `core/jalali.py`. Keep all generation and comparisons in aware UTC (`django.utils.timezone`).
- **24-hour lead rule (BR-03).** A slot is bookable only when `slot_start_dt - now >= timedelta(hours=24)`. Return slots inside the 24-hour window as disabled with a reason rather than dropping them.
- **Live availability (ARCH-004).** Compute slot status (free, locked, booked, blocked) at query time from bookings and owner `BlockedSlot` records. You may cache venue operating hours metadata (1-hour TTL, invalidated on edit), never slot availability.

## Example

```python
def generate_slots(open_dt, close_dt):
    slots, start = [], open_dt
    while start + timedelta(minutes=90) <= close_dt:
        slots.append(Slot(start=start, end=start + timedelta(minutes=90)))
        start += timedelta(minutes=120)
    return slots

def is_bookable(slot_start, now):
    return slot_start - now >= timedelta(hours=24)
```

## Avoid

- Using naive `datetime.now()` or storing local/Jalali times.
- Off-by-one checks at the 24-hour boundary (`24h00m` is bookable, `23h59m` is not).
- Caching slot availability or pre-generating slot tables.

## Verification

Test cross-midnight operating hours, the exact 24h00m vs 23h59m boundary, and live reflection of new bookings and `BlockedSlot` entries without cache invalidation.

---
name: booking-lock
description: >-
  Use when modifying table availability, booking holds, payment confirmation,
  or booking cancellation in apps/bookings/services.py (TD-004, ARCH-002, BR-05).
---

# Booking lock (TD-004)

Prevent double booking with a database-level, 10-minute hold inside `transaction.atomic()` and `select_for_update()`.

## Rules

- **Single availability definition.** Keep all availability logic in `apps/bookings/services.py` and `Booking.objects.active_locks_for_slot(table_pin_id, slot_date, slot_start_time)`. A slot is occupied if a booking is `CONFIRMED`, or `PENDING_PAYMENT` with `lock_expires_at > now` (aware UTC).
- **Creating a hold.** Open `transaction.atomic()`, lock the `TablePin` row with `select_for_update()`, and check `active_locks_for_slot(...)`. On conflict, raise the domain error for HTTP 409 `SLOT_ALREADY_RESERVED`. Otherwise insert `PENDING_PAYMENT` with `locked_at = now` and `lock_expires_at = now + timedelta(minutes=10)`. Commit before calling any external service.
- **Expiry without cron.** Availability queries ignore expired locks by timestamp comparison. A Beat job may mark old rows `EXPIRED` for reporting, but correctness never depends on it.
- **Payment confirmation.** In one `transaction.atomic()`, lock the booking row with `select_for_update()`, verify status is still `PENDING_PAYMENT` and `now < lock_expires_at`, then set `CONFIRMED`.
- **Cancellation (BR-05).** Allow cancellation only when at least 36 hours remain before slot start. In one transaction, lock the booking row, set `CANCELLED`, and credit the wallet through `apps/wallets/services.py` (see the `wallet-ledger` skill).

## Example

```python
LOCK_TTL = timedelta(minutes=10)

def create_booking_lock(*, user, table_pin, slot_date, slot_start_time):
    with transaction.atomic():
        pin = TablePin.objects.select_for_update().get(pk=table_pin.pk)
        if Booking.objects.active_locks_for_slot(pin.pk, slot_date, slot_start_time).exists():
            raise SlotAlreadyReservedError(...)
        now = timezone.now()
        return Booking.objects.create(
            user=user,
            table_pin=pin,
            slot_date=slot_date,
            slot_start_time=slot_start_time,
            status="PENDING_PAYMENT",
            locked_at=now,
            lock_expires_at=now + LOCK_TTL,
        )
# Call the payment gateway only after commit.
```

## Avoid

- Checking a boolean flag on the table outside a row lock.
- Using Redis locks or Redlock (rejected in TD-004).
- Calling the payment gateway inside `transaction.atomic()`.
- Re-implementing availability checks in Python loops instead of `active_locks_for_slot()`.

## Verification

Run concurrency tests against PostgreSQL to verify two simultaneous lock requests for the same slot yield one `PENDING_PAYMENT` row and one 409 `SLOT_ALREADY_RESERVED`.

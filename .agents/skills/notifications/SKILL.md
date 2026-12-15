---
name: notifications
description: >-
  Use when working on in-app notifications in apps/notifications or triggering
  notification creation from booking or venue approval flows (FR-36, BR-10, BR-16).
---

# In-app notifications (FR-36, BR-10, BR-16)

Deliver booking and venue moderation events inside the app without SMS or email.

## Rules

- **Scope and types.** Keep notification code in `apps/notifications/`. Supported types in v1 are `BOOKING_CONFIRMED`, `BOOKING_CANCELLED`, `VENUE_APPROVED`, and `VENUE_REJECTED`.
- **Model.** `Notification` has `recipient` (FK to user), `type`, nullable `booking` FK (`SET_NULL`), nullable `venue` FK (`SET_NULL`), `is_read` (default `False`), and `created_at`. Never use `CASCADE` on `booking` or `venue` so audit rows survive.
- **Recipient matrix.**
  - `BOOKING_CONFIRMED` and `BOOKING_CANCELLED`: create a row for the venue owner only. Customers see status changes in `GET /api/v1/bookings/my/`.
  - `VENUE_APPROVED` and `VENUE_REJECTED`: create a row for the venue owner (include the rejection reason in the body for `VENUE_REJECTED`).
- **Synchronous in the same transaction.** Call `create_notification()` inside the same `transaction.atomic()` block as the booking or venue state transition so notifications never get lost or outlive a rollback.
- **Channel limit (BR-10).** Notifications are in-app only. Never send SMS from notification code (SMS is OTP-only) and never add an email field.
- **Read and mark-as-read API (BR-16).** Return only the authenticated user's notifications, newest first, with pagination default 50 and max 100. Marking another user's notification as read must return 403, not a silent no-op.
- **Privacy (BR-13).** Never include a customer's phone number in a notification body.
- **No delete endpoint.** Do not add user delete or purge endpoints in v1.

## Example

```python
with transaction.atomic():
    booking.transition_to(BookingStatus.CONFIRMED)
    create_notification(
        recipient=booking.venue.owner,
        type=NotificationType.BOOKING_CONFIRMED,
        booking=booking,
    )
```

## Verification

Test that rolled-back transitions create no notification, that customers receive no booking notification rows, and that marking another user's notification read returns 403.

---
name: reviews
description: >-
  Use when working on customer reviews, eligibility checks, public review
  reads, average ratings, or admin moderation in apps/reviews
  (FR-24, FR-25, FR-41, BR-09, BR-13).
---

# Reviews (FR-24, FR-25, FR-41, BR-09, BR-13)

One review per completed booking, moderated by visibility flag, with no phone numbers in public responses.

## Rules

- **Model (`apps/reviews/models.py`).** `Review` stores `booking` (FK), `rating`, `text`, `is_visible` (default `True`, `db_index=True`), and `created_at`. Derive venue and table pin through `booking.venue` and `booking.table_pin`; do not add duplicate venue or table FKs.
- **One review per booking (BR-09).** Enforce a `UniqueConstraint` on `booking`, and check for an existing review in the service before inserting.
- **Eligibility (`apps/reviews/services.py`).** Check in the service under `select_for_update()` on the booking: `booking.customer_id == user.id`, `booking.status == BookingStatus.COMPLETED`, and `booking.end_at <= timezone.now()`.
- **Validation.** `rating` is a strict integer from 1 to 5 (`StrictInt` in the schema, validated in the service, and guarded by `CheckConstraint` `review_rating_between_1_and_5`). `text` is required and capped at 1000 characters; reject over-long text with a domain error instead of silently truncating.
- **Moderation and averages (FR-41, FR-07).** Admins hide or show reviews by toggling `is_visible`. Never delete review rows. Public venue and table-pin reads return `is_visible=True` rows only, and venue average ratings are computed at read time over visible reviews rather than stored on `Venue`.
- **Privacy (BR-13, NFR-28).** Never include a customer's phone number in public review responses. Expose only the customer's first name, falling back to `"Customer"`.
- **No customer edits or deletes.** Customers cannot edit or delete submitted reviews in v1.

## Avoid

- Allowing reviews without a completed booking owned by the requesting user.
- Storing cached average ratings or duplicate venue/table FKs on `Review`.
- Deleting moderated reviews instead of setting `is_visible=False`.

## Verification

Test eligibility rejections (wrong user -> 403, incomplete or future booking -> 409, duplicate review -> 409), hidden review exclusion from public reads and averages, and absence of phone numbers in public payloads.

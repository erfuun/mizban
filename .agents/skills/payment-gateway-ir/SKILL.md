---
name: payment-gateway-ir
description: >-
  Use when working on Iranian Shaparak/Zarinpal payment requests, server-side
  verification callbacks, idempotency, or split receipts in apps/billing
  (BR-04, ARCH-005).
---

# Iranian payment gateway (BR-04, ARCH-005)

Charge only the table reservation fee online through a single gateway adapter with server-side verification and idempotent callbacks.

## Rules

- **Adapter boundary (`apps/billing/`).** Keep provider details (merchant IDs from env, endpoints, status codes) behind one adapter interface: `request_payment(amount_toman, callback_url, description) -> (authority, redirect_url)` and `verify(authority, amount_toman) -> VerifyResult`.
- **Order of operations.** Inside `transaction.atomic()`, create the `PaymentTransaction` row with `amount = booking.table_fee` read from the database (never from client input). Commit first, then call `request_payment(...)` outside any transaction, save `authority`, and return the redirect URL.
- **Table fee only (BR-04, ARCH-005).** Charge only the table reservation fee online. Design add-on totals appear on the receipt as payable in person and never enter the gateway amount.
- **Server-side verification.** Treat callback query params (`authority`, `status`) as untrusted browser input. Call `verify(authority, stored_amount)` server-side with an 8-second timeout, using the stored `PaymentTransaction` amount. Confirm only on a verified exact-amount match.
- **Idempotent confirmation.** Keep `authority` unique. Lock both booking and payment rows with `select_for_update()` in one transaction (see the `booking-lock` skill). If the transaction is already confirmed, return the existing result as a no-op.
- **Failure and expiry.** On failed verification or user abandonment, leave the booking `PENDING_PAYMENT` until `lock_expires_at` passes; do not add manual unlock paths.
- **Split receipt.** Render paid-online (table fee + gateway tracking code) and payable-in-person (add-ons total) as separate lines from database rows.
- **No payload logging.** Never log full callback payloads or gateway secrets.

## Example

```python
with transaction.atomic():
    tx = PaymentTransaction.objects.create(
        booking=booking,
        amount=booking.table_fee,
    )
# Transaction committed; safe to call external gateway.
authority, url = gateway.request_payment(
    amount=tx.amount,
    callback_url=callback_url,
    description=description,
)
tx.authority = authority
tx.save(update_fields=["authority"])
```

## Avoid

- Confirming a booking from the callback's `OK` query param without calling `verify()`.
- Passing a client-supplied or session amount into `verify()`.
- Calling `request_payment()` or `verify()` inside `transaction.atomic()`.
- Bundling design add-ons into the online payment amount.

## Verification

Test against the mocked adapter boundary for success, failed verification, amount mismatch, and duplicate callback replay.

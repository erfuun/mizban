---
name: wallet-ledger
description: >-
  Use when modifying wallet balances, cancellation refunds, or wallet checkout
  debits in apps/wallets (TD-005, BR-05, BR-06).
---

# Wallet ledger (TD-005, BR-05, BR-06)

Keep wallet balances auditable, idempotent, and non-negative using an append-only ledger under row locks.

## Rules

- **Models and constraints (`apps/wallets/models.py`).** `Wallet` holds one integer Toman `balance` (`BigIntegerField`) per user with `CheckConstraint(balance >= 0)`. `WalletTransaction` records `wallet`, signed integer `amount_toman`, `type`, `reference`, `balance_after`, and `created_at`. Never update or delete `WalletTransaction` rows.
- **Single mutation entry point.** Every balance change goes through `credit()` or `debit()` in `apps/wallets/services.py`. Never mutate `wallet.balance` from views, callbacks, or other apps.
- **Atomic lock and idempotency.** Inside `transaction.atomic()`, lock the `Wallet` row with `select_for_update()` first, then check for an existing `(wallet, reference)` row (enforced by a unique constraint). If it exists, return it unchanged so duplicate callbacks and double-clicks never double-credit. Otherwise update `balance`, insert the `WalletTransaction` with `balance_after`, and commit. Use deterministic references such as `cancel-refund:{booking_id}` and `booking-pay:{booking_id}`.
- **Cancellation refunds (BR-05).** Inside the booking cancellation transaction (at least 36 hours before slot start), lock the booking, set `CANCELLED`, and call `wallets.credit` for 100% of the online table fee.
- **Checkout debits.** Debit via `apps/wallets/services.py` inside the booking transaction. Check balance before writing and raise a domain error on insufficient funds; never perform partial debits and never rely solely on the DB constraint for error handling.
- **Closed-loop wallet (BR-06).** Wallet funds can only pay for future bookings. Never build a cash withdrawal or bank payout path.

## Example

```python
@transaction.atomic
def credit(*, wallet, amount_toman: int, reference: str, tx_type: str):
    wallet = Wallet.objects.select_for_update().get(pk=wallet.pk)
    existing = WalletTransaction.objects.filter(wallet=wallet, reference=reference).first()
    if existing:
        return existing
    wallet.balance += amount_toman
    wallet.save(update_fields=["balance"])
    return WalletTransaction.objects.create(
        wallet=wallet,
        amount_toman=amount_toman,
        type=tx_type,
        reference=reference,
        balance_after=wallet.balance,
    )
```

## Avoid

- Updating `wallet.balance` directly outside `apps/wallets/services.py`.
- Crediting refunds without a unique idempotency `reference`.
- Using floats for Toman amounts.
- Adding withdrawal or payout endpoints.

## Verification

Test duplicate `credit()` / `debit()` replays with the same `reference`, insufficient-balance rejection on debit, and concurrent balance updates against PostgreSQL.

# Spec 025 - Subscription Purchase Hardening (T-048)
Status: Implemented | Lane: Backend | Implements: T-048

## Prerequisite
- T-047 `m1` (`payments.count` computed before `payment_status` filter) is present on this branch (`276a398`).

## Scope (Items 1–9, all reproduced with failing tests first)
1. **Duplicate overlapping `SUCCESS` payment (`M1`):** Added `SubscriptionPayment.refund_required` (`billing/0005_subscriptionpayment_refund_required`). Under row lock in `handle_subscription_payment_callback`, if another `SUCCESS` payment exists for the same `(venue_id, plan_id)` with `verified_at >= tx_locked.created_at`, flags `refund_required=True` and does not activate a second window. Genuine renewals initiated after settlement still stack.
2. **Recoverable `TIMEOUT` transaction (`M2`):** In `handle_subscription_payment_callback`, `TIMEOUT` transactions now proceed to server-to-server `verify_subscription_payment_transaction` with exact amount matching (activating on `SUCCESS`, remaining `TIMEOUT` otherwise). Manual verify endpoint is out of scope (tracked as open work).
3. **Re-check `is_approved` under lock (`M3`):** If `locked_venue.is_approved` is `False` at callback settlement time, do not activate, set `refund_required=True`, and return the existing `SubscriptionCallbackResult` shape.
4. **Financial report `subscriptions.count`:** Computed over the full Tehran-local date range (`sub_range_qs.count()`) before applying `payment_status` filter, matching `payments.count` (REQ-REP-004).
5. **Subscription history (`list_venue_subscription_history`):** Returns actual paid amount (`payment.amount_toman`) in `price_toman` (instead of mutated current plan price) when a payment row exists, and labels 0-Toman direct claims as `FREE_PLAN_CLAIM` (distinct from `ONLINE_PAYMENT` and `ADMIN_GRANT`; renders safely via frontend fallback).
6. **Django Admin registration:** Registered `SubscriptionPayment` read-only in `apps/billing/admin.py` mirroring `PaymentTransactionAdmin`, with `refund_required` filter.
7. **`get_owner_venue_subscription`:** Returns `plan_name`, `starts_at`, `expires_at`, `jalali_expires_at`, and `days_remaining` strictly from the single active window (`active_now`), not mixing a stacked future window's plan/expiry.
8. **`extract_reference` uses transaction provider:** `handle_subscription_payment_callback` extracts references across stored `provider_name`s (starting with settings default) and matches `tx.provider_name`.
9. **Retry `initiate` for `FAILED` transaction:** `_idempotency_tuple` raises `PaymentAlreadyProcessedError` (HTTP `409 Conflict`, existing API contract) instead of returning `201` with an empty `redirect_url`.

## Out of Scope / Open Work
- **Free plan claim semantics:** Currently one-time per `(venue, plan)` (`FREE_PLAN_ALREADY_CLAIMED`, `409`). Product decision remains open.
- **Sandbox multi-process amount check:** `SandboxGatewayAdapter` stores records in-process; cross-process amount tamper verification is documented as a sandbox limitation (real gateway adapter is out of scope).
- **Manual verify endpoint:** Not added in this batch (open follow-up).
- **Frontend changes & live gateway integration:** Explicitly excluded from T-048.

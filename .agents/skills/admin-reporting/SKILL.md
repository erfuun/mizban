---
name: admin-reporting
description: >-
  Use when working on the admin financial report (FR-40, UC-10) in
  apps/billing or apps/wallets, including payment/wallet totals, date filters,
  pagination, and admin role checks.
---

# Admin financial report (FR-40, UC-10)

Read-only report over platform payment and wallet transactions for admins.

## Rules

- **Access control.** Require role `ADMIN` inside the service, not only in the view. `is_staff` alone does not qualify. Return 403 for customers and venue owners.
- **Read-only scope.** Add no write endpoints, payouts, or CSV/PDF exports here.
- **Data sources.** Read only the existing ledger tables:
  - `billing.PaymentTransaction` (`amount_toman`, `status`): sum `SUCCESS` rows only. List `FAILED`, `TIMEOUT`, `INITIATED`, and `PENDING` rows if requested, but exclude them from totals.
  - `wallets.WalletTransaction` (`amount_toman`, `type` in `CREDIT`/`DEBIT`): read-only against the append-only ledger (TD-005).
  - Subscription payments: online subscription purchase (FR-27) is post-MVP, so the subscription section stays empty. Never invent rows or fail because it is empty.
- **Date filters.** Accept `from` and `to` as Tehran local dates and convert them once at the API boundary into a half-open UTC range (ARCH-006). Missing `to` means up to now; missing `from` means from the beginning.
- **Database aggregation.** Compute `SUM(amount_toman)` in PostgreSQL over the full filtered queryset, one aggregate query per section. Return integer Toman. Never sum over a single page or use floats in Python.
- **Pagination and indexes.** Default to 50 rows, cap at 100. Keep queries aligned with existing indexes: `idx_pay_status_created_at` on `PaymentTransaction (status, created_at)`, `idx_wallet_tx_time` on `WalletTransaction (created_at)`, and `db_index=True` on `WalletTransaction.type`.
- **Privacy.** Identify customers by `customer_id` / `user_id` only. Exclude phone numbers, emails, and card details.

## Avoid

- Including non-`SUCCESS` payments in revenue totals.
- Computing totals from the paginated slice instead of the full filtered queryset.
- Enforcing the `ADMIN` check only in views or frontend navigation.

## Verification

Test with all three roles (`ADMIN`, venue owner, customer), verify totals stay identical across pages, and confirm `FAILED`/`PENDING` rows are excluded from sums.

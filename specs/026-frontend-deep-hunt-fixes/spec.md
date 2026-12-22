# Spec 026 - Frontend Deep-Hunt Fixes (F-06)
Status: Implemented | Lane: Frontend Only | Implements: F-06

## Scope
Frontend-only fixes across customer, owner, and admin flows. Zero backend changes and zero new dependencies.

## Fixed Items
1. **`VenuePanoramaExplorer` space-switching race:** Added `spaceRequestGenRef` so stale `getPublicSpacePanorama` responses are ignored.
2. **`BookingFlow` null `lock_expires_at` deadlock:** Immediately dispatches `LOCK_EXPIRED` when `lock_expires_at` is missing/null so the user sees the expired screen with restart button instead of a frozen `00:00`.
   - **Backend gap reported:** `apps/bookings/api.py` has no lock-release endpoint (only `/my/`, `/initiate/`, `/{id}/cancel/`, `/{id}/receipt/`), so no release button was added.
3. **`bookings/callback` `CANCELLED` state:** Treated as an explicit failure showing the red card, `"پرداخت لغو شد."`, and link to `/my-bookings`.
5. **`OwnerVenueDashboard` partial in-person total:** Displays `"+"` and `"— ۵۰ رزروی اول"` when `hasMoreBookings` is true.
6. **`OwnerVenueDashboard` error dead-end:** Added `"تلاش دوباره"` button and `"بازگشت به پنل مالک"` (`/owner`) link.
7. **`OwnerVenueDashboard` raw server error text:** Replaced raw `err.message` with fixed Persian messages for venue metadata save, space creation, and blocked-slot errors.
8. **`OwnerVenueDashboard` 50-row subscription history cap:** Labels header `"— ۵۰ مورد اخیر"` when `subscriptionHistory.length >= 50`.
9. **`admin/financial-report` independent pagination offsets:** Each section (`payments`, `wallet`, `subscriptions`) now paginates with its own `offset` (`paymentRows.length`, `walletRows.length`, `subscriptionRows.length`) and `hasMore*` flag.
10. **`admin/financial-report` stuck `loadingMore` button:** Resets `loadingMore` to `false` when filters change mid-flight.
11. **`admin/financial-report` stale table after refresh error:** Prefixes error with `"دادهٔ قدیمی نمایش داده می‌شود — "` when previous rows remain visible, and always shows the `"تلاش مجدد"` button.
12. **`admin/venues/[id]` space preview race:** Added `spacePreviewGenRef` so stale `getOwnerPanoramaPreview` responses are discarded.
14. **`admin/subscriptions` double-click manual activation:** Resets `selectedPlanId` to `null` after a successful manual activation so an accidental second click cannot stack a second window.
15. **Zero-refund `CONFIRMED` cancel summary (`m-B9`):** Explicitly states `"بدون بازپرداخت — با لغو این رزرو هیچ وجهی به کیف پول شما بازگردانده نمی‌شود."` when `status === "CONFIRMED" && is_cancellable && cancel_refund_toman <= 0`.
16. **`OwnerVenueDashboard` subscription `idempotency_key`:** Retains the key across `ApiError` retries and resets only after success or when changing `venueId`/`plan.id`.

## Noted / Existing Healthy Behavior
- **Item 4 (`OwnerVenueDashboard` initial empty states):** Initial loading already renders skeleton placeholders while `loading` is true before mounting section empty states.
- **Item 13 (single busy flag in admin lists):** `admin/venues`, `admin/reviews`, and `admin/subscriptions` already guard mutations with per-row/page state flags (`mutatingId`, `togglingPlanId`, `activating`).

# Subscription Purchase & Management — Design Document

**Date:** 2026-11-28  
**Status:** Ready for Approval (Builder Check complete)  
**Scope:** Full-stack self-serve venue subscription purchase/renewal (owner) + full Next.js admin plan & venue subscription management + financial report integration (`FR-27`, `FR-40`, `BR-07`, `BR-08`).

---

## 1. Intent & Why

Currently, venue subscriptions in Miz Ban only support manual activation in Django Admin (`SubscriptionPlanAdmin`, `VenueSubscriptionAdmin`) and read-only status badges in the Next.js owner/admin panels. `GET /api/v1/billing/admin/financial-report/` returns a hardcoded zero/empty `subscriptions` placeholder, and `PaymentTransaction` is coupled exclusively to `Booking`.

This feature completes the subscription lifecycle so that:
1. **Venue owners** can browse active subscription plans, purchase or renew/extend a venue's subscription online (or activate 0-Toman plans directly), view payment/activation history, and receive clear confirmation/failure feedback after gateway return.
2. **Platform admins** can create, edit, and activate/deactivate `SubscriptionPlan` packages, manually grant/extend a venue's subscription, and inspect paid subscription revenue and rows in both `/admin/subscriptions` and `/admin/financial-report` without leaving the Next.js admin panel.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- Add `SubscriptionPayment` in `apps/billing` (Approach A) to track gateway-backed and direct (0-Toman) subscription purchases independently from `PaymentTransaction`.
- Expose owner APIs for listing active plans, initiating subscription purchases, verifying gateway callbacks (and activating/stacking `VenueSubscription` via `apps.venues.services.activate_subscription()`), and listing venue subscription history.
- Expose admin APIs for `SubscriptionPlan` management (list, create, update/toggle active), manual `VenueSubscription` activation/extension, and listing `VenueSubscription` records.
- Extend `sandbox_pay_view` / `sandbox_pay.html` so dev-mode sandbox payments work seamlessly for both booking and subscription authorities.
- Populate `FinancialReportOut.subscriptions` in `apps/billing/services/report.py` from `SubscriptionPayment` and render subscription rows in `/admin/financial-report`.
- Add owner purchase/renewal + history UI on `/owner/venues/[id]` + `/owner/subscriptions/callback`, and admin plan/subscription management UI on `/admin/subscriptions` (plus quick link/section on `/admin/venues/[id]`).

### Non-Goals
- Recurring auto-renewal or stored bank card tokenization (all renewals are explicit manual purchases or admin grants that stack onto `expires_at` via `activate_subscription()`).
- Paying for subscriptions with a customer's in-app booking-refund wallet (`BR-06` restricts wallet funds to booking spend only).
- Hard-deleting `SubscriptionPlan`s (`VenueSubscription.plan` uses `on_delete=models.PROTECT`; plans are retired by setting `is_active=False`).
- Adding new real-world IPG provider implementations beyond the existing `PaymentGatewayAdapter` / `SandboxGatewayAdapter` contract.

### Anti-Goals
- Modifying `PaymentTransaction` to make `booking` nullable or altering existing booking payment / ADR-006 concurrency logic.
- Trusting client-supplied `amount_toman` or `plan_id` metadata from gateway callbacks (`amount_toman` is always snapshotted from `SubscriptionPlan.price_toman` at initiation and verified server-to-server).
- Making network calls inside `transaction.atomic()`.
- Exposing owner phone numbers, `card_pan_masked`, or `tracking_code` in admin financial report rows.

---

## 3. Constraints & Architectural Guardrails

- **Dependency direction (modular monolith):** `apps/billing` already imports from `apps/accounts`, `apps/bookings`, `apps/wallets`, and `apps/notifications`; `apps/venues` imports only `apps/accounts` (plus lazy imports of `apps/notifications`/`apps/bookings`). `apps/billing` will import `apps.venues.models` and `apps.venues.services.activate_subscription`; `apps/venues` will NOT import `apps/billing`.
- **ARCH-001:** Ninja views only authenticate, validate schemas, and call services.
- **ARCH-002:** State-affecting DB writes run inside `transaction.atomic()` with `select_for_update()` row locking (`SubscriptionPayment` locked before `Venue` when activating, or matching consistent lock ordering).
- **ARCH-004:** `activate_subscription()` already invalidates venue metadata caches (`venue:metadata:{id}`, `venue:metadata:slug:{slug}`) via `transaction.on_commit()`.
- **ARCH-005:** All gateway calls go through `apps.billing.services.gateway.get_gateway()` outside `transaction.atomic()`.
- **ARCH-006:** All timestamps stored in aware UTC (`timezone.now()`); Jalali formatting via `core.jalali.format_jalali()` and Tehran-local date filtering via `core.jalali.TEHRAN`.
- **Money:** Always integer Toman (`BigIntegerField`, `StrictInt`, `>= 0`).
- **Protected paths & sizing:** Migrations in `apps/billing/migrations/**` and `api/openapi.snapshot.json` require human gate review. Implementation tasks will be split into ≤~400 changed lines each.

---

## 4. Approaches Considered

- **Approach A (Selected): Separate `SubscriptionPayment` model in `apps/billing`**
  - Keeps `PaymentTransaction` strictly for `Booking` payments (`booking NOT NULL`), avoiding changes to booking callback logic, `PaymentTransactionOut`, and `FinancialReportPaymentRowOut`.
  - Adds `SubscriptionPayment` with the same gateway state machine (`INITIATED -> PENDING -> SUCCESS / FAILED / TIMEOUT`), idempotency key, `provider_reference`, and a link to the activated `VenueSubscription`.
  - Uses dedicated `/api/v1/billing/subscriptions/initiate/` and `/api/v1/billing/subscriptions/callback/` endpoints while sharing `get_gateway()` and `sandbox_pay_view`.
- **Approach B (Rejected): Generalize `PaymentTransaction` with nullable `booking`**
  - Would combine booking and subscription transactions into one table, but weakens `PaymentTransaction.booking` integrity, risks regressions in ADR-006 booking callback handling, and forces changes across existing booking billing schemas/queries.

---

## 5. Architecture & Data Model

### 5.1 `SubscriptionPayment` (`apps/billing/models.py`)
New model in `apps/billing`:
- `venue`: `ForeignKey("venues.Venue", on_delete=models.PROTECT, related_name="subscription_payments")`
- `plan`: `ForeignKey("venues.SubscriptionPlan", on_delete=models.PROTECT, related_name="subscription_payments")`
- `owner`: `ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="subscription_payments")`
- `venue_subscription`: `OneToOneField("venues.VenueSubscription", null=True, blank=True, on_delete=models.PROTECT, related_name="payment")` — set atomically once payment succeeds and `activate_subscription()` creates the `VenueSubscription`.
- `amount_toman`: `BigIntegerField` (CheckConstraint `amount_toman__gte=0`) — snapshotted from `plan.price_toman` at creation.
- `currency`: `CharField(max_length=10, default="TOMAN")`
- `status`: `CharField(max_length=20, choices=PaymentStatus.choices, default=PaymentStatus.INITIATED, db_index=True)` — reuses `PaymentStatus` & `VALID_PAYMENT_TRANSITIONS`.
- `provider_name`: `CharField(max_length=50, default="sandbox", db_index=True)` (`"direct"` for 0-Toman plans activated without a gateway).
- `provider_reference`: `CharField(max_length=255, null=True, blank=True, db_index=True)` — partial `UniqueConstraint` when not null (`unique_sub_pay_provider_reference`).
- `idempotency_key`: `CharField(max_length=100, unique=True, db_index=True)`
- `redirect_url`: `TextField(blank=True, default="")`
- `tracking_code`: `CharField(max_length=100, blank=True, default="")`
- `card_pan_masked`: `CharField(max_length=30, blank=True, default="")`
- `error_message`: `TextField(blank=True, default="")`
- `created_at`: `DateTimeField(auto_now_add=True)`
- `updated_at`: `DateTimeField(auto_now=True)`
- `verified_at`: `DateTimeField(null=True, blank=True)`
- Indexes: `["venue", "status"]`, `["owner", "status"]`, `["created_at"]`, `["status", "created_at"]`.

### 5.2 Notification Type (`apps/notifications/models.py`)
Optional/clean addition? Leave existing `NotificationType` unchanged unless explicitly desired — **Builder call / design decision**: keep `NotificationType` unchanged so `apps/notifications` needs no migration. (Owner immediately sees updated subscription status on callback redirect and in the owner dashboard.)

---

## 6. Service & API Contract

All schemas use `ConfigDict(extra="forbid")` and `PascalCase` `In`/`Out` naming.

### 6.1 Venue Plan & Admin Management Endpoints (`apps/venues/api.py` + `apps/venues/services.py`)

1. **List active plans (authenticated owner or admin):**
   - `GET /api/v1/venues/subscription-plans/` (alias without trailing slash `include_in_schema=False`)
   - Auth: `auth` (`VENUE_OWNER` or `ADMIN` or `is_staff`, else `403 FORBIDDEN`).
   - Returns `list[SubscriptionPlanOut]` (`id`, `name`, `duration_days`, `price_toman`, `is_active`) ordered by `duration_days`, `name`, filtered to `is_active=True`.

2. **Owner venue subscription history (authenticated owner or admin):**
   - `GET /api/v1/venues/owner/venues/{venue_id}/subscription/history/`
   - Auth: `auth` + `get_owner_venue()` IDOR check (`403`/`404`).
   - Returns `list[VenueSubscriptionHistoryOut]` (`id`, `plan_id`, `plan_name`, `duration_days`, `price_toman`, `starts_at`, `expires_at`, `jalali_starts_at`, `jalali_expires_at`, `is_currently_active`, `source` (`"ONLINE_PAYMENT"` | `"ADMIN_GRANT"` — derived from whether a `SubscriptionPayment` exists or `note`), `note`, `created_at`) ordered `-created_at, -id`, bounded `limit` (`1..100`, default `50`), `offset` (`>= 0`).
   - Note: Because `apps/venues` must not import `apps/billing`, `VenueSubscription` reverse relation or `source` resolution can either be exposed from a billing endpoint (`GET /api/v1/billing/subscriptions/venues/{venue_id}/history/`) OR derived in `apps/billing` where `SubscriptionPayment` lives! **Decision:** Place the history endpoint under `apps/billing/api.py` (`GET /api/v1/billing/subscriptions/venues/{venue_id}/history/`) so `apps/venues` keeps zero dependency on `apps/billing`, while `apps/billing` joins `VenueSubscription` with `SubscriptionPayment` (`select_related("plan", "payment", "created_by")`) cleanly.

3. **Admin SubscriptionPlan CRUD (`apps/venues/api.py`):**
   - Authorization in `apps/venues/services.py`: `UserRole.ADMIN` (strict `getattr(user, "role", None) == UserRole.ADMIN`, matching `admin/financial-report` or `user.is_staff or user.role == UserRole.ADMIN` matching `approve_venue` — **Decision:** enforce `user.role == UserRole.ADMIN` OR `user.is_staff` consistently with `list_admin_venues` / `approve_venue` in `apps/venues/services.py`; wait: for financial report keep strict `UserRole.ADMIN`). Actually, to be clean and uniform across the Next.js `/admin` panel, require `getattr(user, "role", None) == UserRole.ADMIN or getattr(user, "is_staff", False)` in `apps/venues` admin plan/subscription services, and keep strict `UserRole.ADMIN` in `apps/billing/services/report.py` so existing `test_admin_financial_report.py` tests remain 100% green.
   - `GET /api/v1/venues/admin/subscription-plans/` -> `list[SubscriptionPlanOut]` (all plans, active and inactive, ordered by `duration_days`, `name`).
   - `POST /api/v1/venues/admin/subscription-plans/` -> `201 SubscriptionPlanOut`
     - `SubscriptionPlanCreateIn`: `name` (non-blank, max 100, unique case-insensitive or exact — catch `IntegrityError` and map to `409` `DomainError` `SubscriptionPlanAlreadyExistsError`), `duration_days` (`StrictInt`, `> 0`, `<= 3650`), `price_toman` (`StrictInt`, `>= 0`), `is_active: bool = True`.
   - `PUT /api/v1/venues/admin/subscription-plans/{plan_id}/` -> `200 SubscriptionPlanOut`
     - `SubscriptionPlanUpdateIn`: `name`, `duration_days`, `price_toman`, `is_active` (full replacement, matching `DesignAddonUpdateIn` pattern). Updating a plan's `price_toman` or `duration_days` does NOT retroactively alter existing `VenueSubscription` windows or `SubscriptionPayment.amount_toman` snapshots.

4. **Admin manual venue subscription activation (`apps/venues/api.py`):**
   - `POST /api/v1/venues/admin/venues/{venue_id}/subscription/activate/` -> `201 VenueSubscriptionActivationOut`
   - `VenueSubscriptionActivateIn`: `plan_id: StrictInt > 0`, `note: str = ""` (max 500 chars).
   - Delegates inside `transaction.atomic()` to existing `activate_subscription(venue=venue_id, plan=plan_id, activated_by=admin_user, note=note)` (enforces `InactiveSubscriptionPlanError`, stacking onto active `expires_at`, and cache invalidation on commit).
   - Returns `{id, venue_id, plan_id, plan_name, starts_at, expires_at, jalali_expires_at, note, created_at}` plus triggers `VenueSubscriptionOut`-compatible fields if needed.

### 6.2 Subscription Purchase & Callback Endpoints (`apps/billing/api.py` + `apps/billing/services/subscription_payment.py`)

1. **Initiate subscription purchase:**
   - `POST /api/v1/billing/subscriptions/initiate/` (and no-slash alias) -> `201 SubscriptionPaymentInitiateOut`
   - Auth: `auth`. Caller must be `VENUE_OWNER` or `ADMIN`/`is_staff` and own the target venue (checked via `get_owner_venue(user, payload.venue_id)`).
   - Input (`SubscriptionPaymentInitiateIn`):
     - `venue_id: StrictInt > 0`
     - `plan_id: StrictInt > 0`
     - `idempotency_key: str` (`min_length=1, max_length=100`)
     - `callback_url: str` (validated with existing `validate_callback_url(payload.callback_url, request=request)`)
   - Behavior (`initiate_subscription_payment(...)`):
     - Idempotency fast-path: if `SubscriptionPayment` exists with `idempotency_key`:
       - Verify caller owns the `SubscriptionPayment` (`owner_id == user.id` or `ADMIN`/`is_staff`), else `PermissionDenied`.
       - Return existing `(sub_pay, sub_pay.redirect_url)` with HTTP `200` or `201` (keep `201` matching `initiate_payment` in `apps/billing/api.py`).
     - Inside `transaction.atomic()`:
       - Lock `Venue` (`select_for_update()`), check ownership (`PermissionDenied` / `Http404`).
       - Approval guard: if `not locked_venue.is_approved`, raise `VenueNotApprovedForSubscriptionError` (`error_code="VENUE_NOT_APPROVED_FOR_SUBSCRIPTION"`, `status_code=409`). (Admin manual activation via `/admin/venues/{venue_id}/subscription/activate/` does NOT enforce `is_approved`, allowing admins to pre-activate if desired.)
       - Fetch `SubscriptionPlan` (`Http404` if missing; `InactiveSubscriptionPlanError` if `not plan.is_active`).
       - Re-check `idempotency_key` under lock.
       - **Zero-Toman plan (`plan.price_toman == 0`):**
         - One-time per venue guard (under `Venue` lock): if `VenueSubscription.objects.filter(venue=locked_venue, plan=plan).exists()`, raise `FreePlanAlreadyClaimedError` (`error_code="FREE_PLAN_ALREADY_CLAIMED"`, `status_code=409`).
         - Create `SubscriptionPayment` directly in `SUCCESS` status (`provider_name="direct"`, `verified_at=now`), immediately call `activate_subscription(locked_venue, plan=plan, activated_by=user, note=f"Direct plan #{plan.id}")`, link `sub_pay.venue_subscription = sub`, and return `(sub_pay, "")` (no gateway redirect needed; `activated_immediately=True`).
       - **Paid plan (`plan.price_toman > 0`):** Create `SubscriptionPayment` in `INITIATED` status with `amount_toman=plan.price_toman`.
     - Outside `transaction.atomic()` (paid plan only):
       - Call `gateway.initiate(PaymentInitiateRequest(amount_toman=tx.amount_toman, callback_url=validated_callback_url, description=..., order_id=f"sub-{tx.id}", customer_phone=..., metadata={"subscription_payment_id": tx.id, "venue_id": venue_id, "plan_id": plan_id}))`.
       - Handle `PaymentGatewayTimeoutError` -> `TIMEOUT`, unexpected errors / `not result.success` -> `FAILED`, success -> `PENDING` with `provider_reference=result.authority`, `redirect_url=result.redirect_url`.
     - Response (`SubscriptionPaymentInitiateOut`):
       - `transaction_id`, `venue_id`, `plan_id`, `amount_toman`, `currency`, `status`, `provider_name`, `provider_reference`, `redirect_url`, `activated_immediately: bool`, `subscription_id: int | None`.

2. **Subscription gateway callback:**
   - `GET|POST /api/v1/billing/subscriptions/callback/` (and no-slash alias), `auth=None` (public gateway/browser callback, matching `/api/v1/billing/callback/`).
   - Behavior (`handle_subscription_payment_callback(...)`):
     - Extract untrusted params with `_extract_callback_params(request)`.
     - Use `gateway.extract_reference(params)` to resolve `provider_reference` -> lookup `SubscriptionPayment` (`Http404` if missing).
     - Idempotency fast-path: if `status == SUCCESS` and `venue_subscription_id is not None`, return stored `SubscriptionPaymentCallbackOut`; if `status in (FAILED, TIMEOUT)`, return stored failure result.
     - Outside `transaction.atomic()`: call `gateway.verify(PaymentVerifyRequest(authority=reference, amount_toman=tx.amount_toman, callback_params=params))`. Check exact `result.amount_toman == tx.amount_toman` (`PaymentAmountMismatchError` -> `FAILED`). Record `SUCCESS`, `tracking_code`, `card_pan_masked`, `verified_at`.
     - Inside `transaction.atomic()`:
       - Lock `SubscriptionPayment` (`select_for_update()`) and `Venue` (`select_for_update()`).
       - Guard against concurrent replay (`if tx_locked.venue_subscription_id is not None: return existing`).
       - Call `activate_subscription(locked_venue, plan=tx_locked.plan_id, activated_by=tx_locked.owner, note=f"Online payment #{tx_locked.id}")` (note: re-reads plan; even if admin deactivated the plan *after* payment was initiated, wait — **critical edge case!** What if an admin deactivates a plan while the owner is on the bank gateway page? `activate_subscription` currently raises `InactiveSubscriptionPlanError` if `not plan.is_active`! Wait: if the owner ALREADY paid money at the gateway for an in-flight `SubscriptionPayment`, failing to activate the subscription after taking their money would be a bug. **Decision:** `activate_subscription()` should accept an internal keyword flag `allow_inactive_plan: bool = False` used ONLY by the payment callback settlement path after money has been verified, OR mark `refund_required`? Allowing settlement of an already-paid `SubscriptionPayment` via `allow_inactive_plan=True` ensures paid owners are never left without their subscription if a plan was retired mid-checkout!).
       - Link `tx_locked.venue_subscription = sub` and save.
     - Browser redirect in `DEBUG` mode: when `DEBUG=True`, `GET`, and `"text/html"` in `Accept`, redirect to validated `callback_url` (preferring stored sandbox `callback_url`) with query params `venue_id`, `subscription_payment_id`, `payment_status`, `subscription_id`, `tracking_code`.

3. **Owner & Admin Subscription History (`apps/billing/api.py`):**
   - `GET /api/v1/billing/subscriptions/venues/{venue_id}/history/` -> `list[VenueSubscriptionHistoryOut]`
     - Auth: `auth` + `get_owner_venue(user, venue_id)` (covers both venue owner and admin).
     - Returns `VenueSubscription` rows for that venue (`select_related("plan", "payment", "created_by")`), ordered `-created_at, -id`, with `id`, `venue_id`, `plan_id`, `plan_name`, `duration_days`, `price_toman`, `starts_at`, `expires_at`, `jalali_starts_at`, `jalali_expires_at`, `is_active_window`, `source` (`"ONLINE_PAYMENT"` | `"ADMIN_GRANT"`), `amount_paid_toman` (`payment.amount_toman` if online else `0`), `payment_status` (`payment.status` if online else `None`), `tracking_code` (`""` or masked/shown? Wait: `tracking_code` is safe for the paying owner and admin — include `tracking_code` for owner/admin history, never in financial report), `note`, `created_at`.
   - Also expose owner's pending/failed `SubscriptionPayment` attempts? Or return recent `SubscriptionPayment` list via `GET /api/v1/billing/subscriptions/venues/{venue_id}/payments/`? Returning `VenueSubscription` history (activated windows) + `SubscriptionPayment` attempts (or a unified list / separate payments list) lets owners see failed/timed-out attempts too. Let's include `GET /api/v1/billing/subscriptions/venues/{venue_id}/payments/` -> `list[SubscriptionPaymentOut]` (`id`, `venue_id`, `plan_id`, `plan_name`, `amount_toman`, `status`, `provider_name`, `tracking_code`, `venue_subscription_id`, `created_at`, `verified_at`).

4. **Sandbox Support (`apps/billing/views.py` & `sandbox_pay.html`):**
   - `sandbox_pay_view(request, authority)` currently only checks `PaymentTransaction`. Update it to look up `PaymentTransaction` first, and if absent, look up `SubscriptionPayment` (`select_related("venue", "plan")`).
   - Pass `form_action` (`/api/v1/billing/callback/` for bookings, `/api/v1/billing/subscriptions/callback/` for subscriptions), `item_label` (`"شماره رزرو"` vs `"شماره پرداخت اشتراک"`), `item_value` (`#<booking_id>` vs `#<tx_id> — <plan.name>`), `venue_name`, `amount_toman`, and `callback_url` to `sandbox_pay.html`.

5. **Admin Financial Report (`apps/billing/services/report.py` & `apps/billing/schemas.py`):**
   - Update `FinancialReportSubscriptionsSectionOut.rows` from `list[Any]` to `list[FinancialReportSubscriptionRowOut]`:
     - `id: int` (`SubscriptionPayment.id`)
     - `venue_id: int`
     - `plan_id: int`
     - `plan_name: str`
     - `owner_id: int`
     - `provider_name: str`
     - `amount_toman: int`
     - `status: str`
     - `venue_subscription_id: int | None`
     - `created_at: datetime`
   - Privacy: strictly NO `phone`, `email`, `card_pan_masked`, or `tracking_code` (matching `REQ-REP-004` / `REQ-REP-005`).
   - Aggregation in `get_financial_report()`:
     - Filter `SubscriptionPayment.objects.filter(**date_filters)` (same Tehran-to-UTC range).
     - `subscriptions.total_toman`: DB `Sum("amount_toman")` for `status=PaymentStatus.SUCCESS` (coalesced to `0`), unaffected by `payment_status` filter or pagination.
     - `subscriptions.count`: count over `list_sub_qs` (filtered by `payment_status` if provided, or all statuses if omitted, matching `payments.count` semantics).
     - `subscriptions.rows`: ordered `-created_at, -id`, paginated with `clamped_limit`/`clamped_offset`.

---

## 7. Frontend Design (`frontend/src/`)

### 7.1 Owner Panel
- **`/owner/venues/[id]` (`OwnerVenueDashboard.tsx`):**
  - Replace the read-only `"وضعیت اشتراک (فقط نمایش)"` card with an interactive **مدیریت و خرید اشتراک** section:
    - Current subscription status summary (badge, active plan name, remaining days, Jalali expiry date).
    - **Plan picker & Buy/Renew CTA:** Fetches `GET /api/v1/venues/subscription-plans/`.
      - If `!venue.is_approved`, displays a Persian notice that subscription purchase unlocks after admin approval (disables purchase buttons).
      - Displays active plans as selectable cards (name, duration in days, formatted Toman price or "رایگان"). For 0-Toman plans already present in the venue's `VenueSubscription` history, marks the plan as "قبلاً استفاده شده" and disables re-claiming. Clicking "خرید / تمدید اشتراک" (uses stable `idempotency_key` per attempt) calls `POST /api/v1/billing/subscriptions/initiate/`:
      - If `activated_immediately` (0-Toman plan), refreshes subscription status & history immediately and shows success alert.
      - Otherwise redirects to `res.redirect_url` (with `callback_url = ${window.location.origin}/owner/subscriptions/callback?venue_id=${venueId}`).
    - **Subscription history list/table:** Shows activated `VenueSubscription` windows (plan, Jalali start/expiry, source badge: پرداخت آنلاین / فعال‌سازی مدیر) and recent payment attempts (status, amount, tracking code).
- **`/owner/subscriptions/callback` (`frontend/src/app/owner/subscriptions/callback/page.tsx`):**
  - Handles gateway redirect return (`venue_id`, `subscription_payment_id`, `payment_status`, `subscription_id`, `tracking_code`).
  - Fetches fresh venue subscription status (`getOwnerVenueSubscription(venueId)`) to verify authoritative DB state (not trusting query params alone), displays success (new Jalali expiry + tracking code) or failure/timeout message with retry/back-to-venue links.

### 7.2 Admin Panel
- **`AdminNav.tsx`:** Add `"اشتراک‌ها"` tab (`key: "subscriptions"`, `href: "/admin/subscriptions"`).
- **`/admin/subscriptions` (`frontend/src/app/admin/subscriptions/page.tsx`):**
  - **Subscription Plans Management:**
    - Table/cards listing all `SubscriptionPlan`s (active & inactive) with name, duration (days), price (Toman), active status badge, and Edit / Activate-Deactivate actions.
    - Form/panel to create a new plan or edit an existing plan (`POST` / `PUT`).
  - **Manual Venue Subscription Activation:**
    - Venue selector (from `listAdminVenues`) + active plan selector + optional note -> `"فعال‌سازی / تمدید اشتراک"` button calling `POST /api/v1/venues/admin/venues/{venueId}/subscription/activate/`.
    - Displays selected venue's current subscription status & history immediately after activation.
- **`/admin/venues/[id]/page.tsx`:**
  - Add a quick link or inline "فعال‌سازی اشتراک" shortcut linking to `/admin/subscriptions?venue_id=${venue.id}` (or inline modal/form) alongside the subscription status card.
- **`/admin/financial-report/page.tsx`:**
  - Update the existing `اشتراک‌ها` card to render the `report.subscriptions.rows` table (ID, venue ID, plan name, owner ID, provider, amount in Toman, status, subscription ID, Jalali timestamp) and include `subscriptionRows` in `"نمایش ردیف‌های بیشتر"` pagination.

---

## 8. Error Handling & Edge Cases

- New `DomainError`s in `core/exceptions.py`:
  - `SubscriptionPlanAlreadyExistsError` (`error_code="SUBSCRIPTION_PLAN_ALREADY_EXISTS"`, `status_code=409`).
  - `VenueNotApprovedForSubscriptionError` (`error_code="VENUE_NOT_APPROVED_FOR_SUBSCRIPTION"`, `status_code=409`).
  - `FreePlanAlreadyClaimedError` (`error_code="FREE_PLAN_ALREADY_CLAIMED"`, `status_code=409`).
- Reused `DomainError`s:
  - `InactiveSubscriptionPlanError` (`400`, when initiating purchase or admin-activating an inactive plan).
  - `PaymentGatewayError` (`502`), `PaymentGatewayTimeoutError` (`504`), `PaymentVerificationFailedError` (`400`), `PaymentAmountMismatchError` (`400`), `PaymentAlreadyProcessedError` (`409`).
- Edge cases handled:
  - **Plan retired mid-checkout:** Callback settlement passes `allow_inactive_plan=True` to `activate_subscription()` so verified payments always grant the purchased window.
  - **Duplicate callback / concurrent replay:** `SubscriptionPayment` row lock + `venue_subscription_id is not None` check prevents double-activating or double-stacking a single payment.
  - **Active subscription stacking:** Renewing while active stacks onto `latest.expires_at` (already implemented and tested in `activate_subscription()`).
  - **Zero-Toman plans:** Skip gateway redirect and activate atomically in `initiate_subscription_payment`.

---

## 9. Verification Strategy (What's Left to Builder/Planner)

- Backend pytest suites (PostgreSQL):
  - `SubscriptionPayment` model constraints, state transitions, idempotency, gateway timeout/failure/amount-mismatch, concurrent callback replay, plan-retired-mid-checkout, 0-Toman direct activation, stacking on active subscription.
  - Admin plan CRUD + manual activation authorization (`401`/`403`/`409`/`422`), `SubscriptionPlan` validation.
  - `get_financial_report()` with `SubscriptionPayment` aggregations, `payment_status` filtering, pagination, and PII-free assertions.
  - `sandbox_pay_view` rendering for subscription authorities.
- OpenAPI contract update & `./check-contract.sh`.
- Frontend Vitest unit/component tests + Next.js `npm run build` / `lint` / `typecheck` (as configured in `frontend/package.json`).

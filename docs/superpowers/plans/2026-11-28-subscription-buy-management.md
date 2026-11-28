# Subscription Purchase & Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver end-to-end self-serve venue subscription purchasing/renewal (with gateway & 0-Toman support) and full Next.js admin plan/subscription management plus financial report integration.

**Architecture:** Introduce a dedicated `SubscriptionPayment` model in `apps/billing` (Approach A) that reuses `get_gateway()` and delegates verified settlement to `apps.venues.services.activate_subscription()`. Keep `apps/venues` independent of `apps/billing` (admin plan CRUD and manual activation live in `apps/venues`; purchase, callback, history, and financial reporting live in `apps/billing`). Expose typed Next.js API clients and UI across `/owner/venues/[id]`, `/owner/subscriptions/callback`, `/admin/subscriptions`, and `/admin/financial-report`.

**Tech Stack:** Django 5.2, Django Ninja, PostgreSQL, pytest, Ruff, mypy, Next.js 16 (App Router), TypeScript, Tailwind CSS 4, Vitest, Testing Library.

**Spec:** [2026-11-28-subscription-buy-management-design.md](file:///C:/Users/erfan/.gemini/antigravity/worktrees/mizban-backend/buy_management_subscription/docs/superpowers/specs/2026-11-28-subscription-buy-management-design.md)

## Global Constraints

- **ARCH-001:** Ninja views only authenticate, validate schemas, and call services; no raw ORM writes or gateway calls in views.
- **ARCH-002:** State-affecting DB writes execute inside `transaction.atomic()` with `select_for_update()`.
- **ARCH-004:** `activate_subscription()` invalidates venue metadata caches via `transaction.on_commit()`.
- **ARCH-005:** Gateway calls run through `apps.billing.services.gateway.get_gateway()` strictly outside `transaction.atomic()`.
- **ARCH-006:** All timestamps stored in aware UTC (`timezone.now()`); Jalali formatting via `core.jalali.format_jalali()` and Tehran-local date filtering via `core.jalali.TEHRAN`.
- **Money:** Always integer Toman (`BigIntegerField`, `StrictInt`, `>= 0`); never floats.
- **Schemas & Errors:** Every Ninja schema sets `ConfigDict(extra="forbid")`; expected errors raise `core.exceptions.DomainError` subclasses.
- **Protected Paths & Sizing:** `apps/billing/migrations/**` and `api/openapi.snapshot.json` require human review before shared apply; keep each task's diff <= ~400 changed lines.

## Review Focus

- **Plan deactivated mid-checkout:** Owner initiates paid checkout while plan is active, admin sets `is_active=False` before gateway callback returns -> callback settlement passes `allow_inactive_plan=True` to `activate_subscription()` so paid owners still receive their subscription.
- **Concurrent / duplicate gateway callbacks:** Two simultaneous callbacks arrive for the same `provider_reference` -> `SubscriptionPayment` row lock + `venue_subscription_id is not None` check ensures `activate_subscription()` runs exactly once.
- **Unapproved venue self-serve purchase:** Venue has `is_approved=False` (`DRAFT`, `PENDING_REVIEW`, or `REJECTED`) -> `initiate_subscription_payment()` rejects with `409 VENUE_NOT_APPROVED_FOR_SUBSCRIPTION`, while admin manual activation still succeeds.
- **Repeated 0-Toman plan claim:** Owner tries to claim the same 0-Toman plan twice for the same venue with different `idempotency_key`s -> rejected with `409 FREE_PLAN_ALREADY_CLAIMED`.
- **PII isolation in admin financial report & callback URL open-redirect prevention:** `FinancialReportSubscriptionRowOut` omits `phone`, `email`, `card_pan_masked`, and `tracking_code`; `callback_url` passes `validate_callback_url()`.

---

### Task 1: Domain Exceptions & `SubscriptionPayment` Model + Migration

**Files:**
- Modify: `core/exceptions.py`
- Modify: `apps/billing/models.py`
- Create: `apps/billing/migrations/0004_subscriptionpayment.py` (generated via `makemigrations`)
- Modify: `apps/billing/tests/factories.py`
- Test: `apps/billing/tests/test_subscription_payment_model.py`

**Interfaces:**
- Produces in `core/exceptions.py`:
  - `SubscriptionPlanAlreadyExistsError(DomainError)` (`error_code="SUBSCRIPTION_PLAN_ALREADY_EXISTS"`, `status_code=409`)
  - `VenueNotApprovedForSubscriptionError(DomainError)` (`error_code="VENUE_NOT_APPROVED_FOR_SUBSCRIPTION"`, `status_code=409`)
  - `FreePlanAlreadyClaimedError(DomainError)` (`error_code="FREE_PLAN_ALREADY_CLAIMED"`, `status_code=409`)
- Produces in `apps/billing/models.py`:
  - `SubscriptionPayment(models.Model)` with fields `venue`, `plan`, `owner`, `venue_subscription`, `amount_toman`, `currency`, `status`, `provider_name`, `provider_reference`, `idempotency_key`, `redirect_url`, `tracking_code`, `card_pan_masked`, `error_message`, `created_at`, `updated_at`, `verified_at`, and method `transition_to(self, new_status: str, **kwargs: Any) -> None`
- Produces in `apps/billing/tests/factories.py`:
  - `SubscriptionPaymentFactory`

- [ ] **Step 1: Write the failing model and exception tests**

Create `apps/billing/tests/test_subscription_payment_model.py` testing:
1. `test_subscription_payment_constraints_and_defaults`: non-negative `amount_toman` (`IntegrityError` on `-1`), unique non-null `provider_reference` (allows multiple `NULL`s, rejects duplicate non-null), unique `idempotency_key`, default `currency == "TOMAN"`, default `status == PaymentStatus.INITIATED`.
2. `test_subscription_payment_transitions`: `INITIATED -> PENDING -> SUCCESS` succeeds; `SUCCESS -> FAILED` raises `InvalidStatusTransitionError`.
3. `test_subscription_domain_exceptions_metadata`: verifies `error_code` and `status_code` for `SubscriptionPlanAlreadyExistsError`, `VenueNotApprovedForSubscriptionError`, and `FreePlanAlreadyClaimedError`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pytest apps/billing/tests/test_subscription_payment_model.py -v`
Expected: FAIL with `ImportError` for `SubscriptionPayment` and new exceptions.

- [ ] **Step 3: Implement domain exceptions in `core/exceptions.py` and `SubscriptionPayment` in `apps/billing/models.py`**

- Add `SubscriptionPlanAlreadyExistsError`, `VenueNotApprovedForSubscriptionError`, and `FreePlanAlreadyClaimedError` subclasses of `DomainError` in `core/exceptions.py`.
- Add `SubscriptionPayment` in `apps/billing/models.py` mirroring `PaymentTransaction`'s state machine (`VALID_PAYMENT_TRANSITIONS`), `amount_toman__gte=0` `CheckConstraint`, partial `UniqueConstraint(fields=["provider_reference"], condition=Q(provider_reference__isnull=False), name="unique_sub_pay_provider_reference")`, `OneToOneField("venues.VenueSubscription", null=True, blank=True, on_delete=models.PROTECT, related_name="payment")`, and composite indexes on `["venue", "status"]`, `["owner", "status"]`, `["created_at"]`, `["status", "created_at"]`.

- [ ] **Step 4: Generate migration and add `SubscriptionPaymentFactory`**

Run: `python manage.py makemigrations billing`
Add `SubscriptionPaymentFactory` in `apps/billing/tests/factories.py` using `VenueFactory`, `SubscriptionPlanFactory`, and `LazyAttribute` for `owner` and `amount_toman`.

- [ ] **Step 5: Run tests and checks to verify pass**

Run: `pytest apps/billing/tests/test_subscription_payment_model.py -v && python manage.py check`
Expected: 3 passed, `System check identified no issues`.

- [ ] **Step 6: Commit**

```bash
git add core/exceptions.py apps/billing/models.py apps/billing/migrations/ apps/billing/tests/factories.py apps/billing/tests/test_subscription_payment_model.py
git commit -m "feat(billing): add SubscriptionPayment model and subscription domain exceptions"
```

---

### Task 2: `SubscriptionPlan` CRUD & Admin Manual Activation (`apps/venues`)

**Files:**
- Modify: `apps/venues/schemas.py`
- Modify: `apps/venues/services.py:417-482` (and append new plan/admin subscription services)
- Modify: `apps/venues/api.py`
- Test: `apps/venues/tests/test_subscription_management_api.py`

**Interfaces:**
- Consumes: `SubscriptionPlanAlreadyExistsError` from `core/exceptions.py`, `InactiveSubscriptionPlanError` from `core/exceptions.py`, `activate_subscription` in `apps/venues/services.py`
- Produces in `apps/venues/services.py`:
  - `activate_subscription(venue, *, plan, activated_by, note="", now=None, allow_inactive_plan=False) -> VenueSubscription`
  - `list_active_subscription_plans(user: Any) -> list[SubscriptionPlan]`
  - `list_admin_subscription_plans(admin_user: Any) -> list[SubscriptionPlan]`
  - `create_subscription_plan(admin_user: Any, *, name: str, duration_days: int, price_toman: int, is_active: bool = True) -> SubscriptionPlan`
  - `update_subscription_plan(admin_user: Any, plan_id: int, *, name: str, duration_days: int, price_toman: int, is_active: bool) -> SubscriptionPlan`
  - `admin_activate_venue_subscription(admin_user: Any, venue_id: int, *, plan_id: int, note: str = "") -> dict[str, Any]`
- Produces HTTP endpoints in `apps/venues/api.py`:
  - `GET /api/v1/venues/subscription-plans/` -> `200 list[SubscriptionPlanOut]`
  - `GET /api/v1/venues/admin/subscription-plans/` -> `200 list[SubscriptionPlanOut]`
  - `POST /api/v1/venues/admin/subscription-plans/` -> `201 SubscriptionPlanOut`
  - `PUT /api/v1/venues/admin/subscription-plans/{plan_id}/` -> `200 SubscriptionPlanOut`
  - `POST /api/v1/venues/admin/venues/{venue_id}/subscription/activate/` -> `201 VenueSubscriptionActivationOut`

- [ ] **Step 1: Write the failing API & service tests**

Create `apps/venues/tests/test_subscription_management_api.py` testing:
1. `test_list_active_subscription_plans_role_and_filtering`: `401` unauthenticated, `403` for `CUSTOMER`, `200` for `VENUE_OWNER` and `ADMIN` returning only `is_active=True` plans ordered by `duration_days, name`.
2. `test_admin_subscription_plan_crud_and_validation`: `403` for `VENUE_OWNER`/`CUSTOMER`; `ADMIN` creates plan (`201`), lists all plans including inactive (`200`), updates plan & toggles `is_active=False` (`200`), duplicate name raises `409 SUBSCRIPTION_PLAN_ALREADY_EXISTS`, invalid `duration_days <= 0` or `price_toman < 0` returns `422`.
3. `test_admin_activate_venue_subscription_stacks_and_allows_unapproved`: `ADMIN` activates active plan for unapproved venue (`201`, stacks on subsequent activation), rejects inactive plan (`400 INACTIVE_SUBSCRIPTION_PLAN`), rejects `VENUE_OWNER` (`403`), returns `404` on unknown venue/plan.
4. `test_activate_subscription_allow_inactive_plan_flag`: `activate_subscription(..., allow_inactive_plan=True)` succeeds on `is_active=False` plan while default `allow_inactive_plan=False` still raises `InactiveSubscriptionPlanError`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pytest apps/venues/tests/test_subscription_management_api.py -v`
Expected: FAIL with `404` / `TypeError` / `ImportError`.

- [ ] **Step 3: Implement schemas, services, and Ninja endpoints in `apps/venues/`**

- In `apps/venues/schemas.py`: add `SubscriptionPlanOut`, `SubscriptionPlanCreateIn`, `SubscriptionPlanUpdateIn`, `VenueSubscriptionActivateIn`, `VenueSubscriptionActivationOut` (all with `ConfigDict(extra="forbid")`, `StrictInt` for `duration_days`/`price_toman`/`plan_id`, trimmed non-blank `name`, `note` max 500 chars).
- In `apps/venues/services.py`:
  - Add `allow_inactive_plan: bool = False` keyword param to `activate_subscription()`.
  - Add `_require_admin(user)` helper (`user.is_staff or user.role == UserRole.ADMIN`).
  - Implement `list_active_subscription_plans`, `list_admin_subscription_plans`, `create_subscription_plan`, `update_subscription_plan` (catching `IntegrityError` on unique `name` -> `SubscriptionPlanAlreadyExistsError`), and `admin_activate_venue_subscription` (calling `activate_subscription` and returning serialized `VenueSubscriptionActivationOut` dict with `format_jalali(sub.expires_at)`).
- In `apps/venues/api.py`: mount all 5 endpoints with trailing-slash and no-trailing-slash (`include_in_schema=False`) routes.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pytest apps/venues/tests/test_subscription_management_api.py apps/venues/tests/test_subscriptions.py -v`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add apps/venues/schemas.py apps/venues/services.py apps/venues/api.py apps/venues/tests/test_subscription_management_api.py
git commit -m "feat(venues): add subscription plan CRUD and admin activation API"
```

---

### Task 3: Subscription Purchase, Gateway Callback, History & Sandbox (`apps/billing`)

**Files:**
- Create: `apps/billing/services/subscription_payment.py`
- Modify: `apps/billing/services/__init__.py`
- Modify: `apps/billing/schemas.py`
- Modify: `apps/billing/api.py`
- Modify: `apps/billing/views.py`
- Modify: `apps/billing/templates/billing/sandbox_pay.html`
- Test: `apps/billing/tests/test_subscription_payments.py`

**Interfaces:**
- Consumes: `SubscriptionPayment` (`apps/billing/models.py`), `get_gateway()` (`apps/billing/services/gateway.py`), `get_owner_venue()` & `activate_subscription()` (`apps/venues/services.py`), `VenueNotApprovedForSubscriptionError` & `FreePlanAlreadyClaimedError` (`core/exceptions.py`), `validate_callback_url` & `_extract_callback_params` (`apps/billing/api.py`)
- Produces in `apps/billing/services/subscription_payment.py`:
  - `SubscriptionCallbackResult` dataclass (`venue_id`, `subscription_payment_id`, `payment_status`, `subscription_id`, `tracking_code`, `message`)
  - `initiate_subscription_payment(*, user, venue_id: int, plan_id: int, idempotency_key: str, callback_url: str, gateway_name: str | None = None) -> tuple[SubscriptionPayment, str, bool]`
  - `verify_subscription_payment_transaction(*, provider_reference: str, callback_params: dict[str, Any] | None = None, gateway_name: str | None = None) -> SubscriptionPayment`
  - `handle_subscription_payment_callback(*, callback_params: dict[str, Any], gateway_name: str | None = None) -> SubscriptionCallbackResult`
  - `list_venue_subscription_history(user: Any, venue_id: int, *, limit: int = 50, offset: int = 0) -> list[dict[str, Any]]`
  - `list_venue_subscription_payments(user: Any, venue_id: int, *, limit: int = 50, offset: int = 0) -> list[SubscriptionPayment]`
- Produces HTTP endpoints in `apps/billing/api.py`:
  - `POST /api/v1/billing/subscriptions/initiate/` -> `201 SubscriptionPaymentInitiateOut`
  - `GET|POST /api/v1/billing/subscriptions/callback/` -> `200 SubscriptionPaymentCallbackOut` (or `302` redirect in `DEBUG` HTML GET)
  - `GET /api/v1/billing/subscriptions/venues/{venue_id}/history/` -> `200 list[VenueSubscriptionHistoryOut]`
  - `GET /api/v1/billing/subscriptions/venues/{venue_id}/payments/` -> `200 list[SubscriptionPaymentOut]`

- [ ] **Step 1: Write the failing subscription payment & sandbox tests**

Create `apps/billing/tests/test_subscription_payments.py` testing:
1. `test_initiate_subscription_payment_guards`:
   - Rejects `CUSTOMER` (`403`) and other owner's venue (`403` IDOR).
   - Rejects unapproved venue (`is_approved=False` -> `409 VENUE_NOT_APPROVED_FOR_SUBSCRIPTION`).
   - Rejects inactive plan (`400 INACTIVE_SUBSCRIPTION_PLAN`).
   - Rejects invalid `callback_url` (`422`).
2. `test_initiate_zero_toman_plan_direct_and_one_time_claim`:
   - Approved venue + active 0-Toman plan -> `201` with `activated_immediately=True`, `status="SUCCESS"`, `provider_name="direct"`, `subscription_id != None`, `Venue.has_active_subscription() == True`.
   - Re-initiating same `idempotency_key` returns same `SubscriptionPayment` idempotently.
   - Re-initiating with a *new* `idempotency_key` for the same 0-Toman plan raises `409 FREE_PLAN_ALREADY_CLAIMED`.
3. `test_paid_subscription_initiate_gateway_and_callback_flow`:
   - Paid plan (`500_000`) -> `201` with `PENDING`, `redirect_url`, `activated_immediately=False`.
   - `sandbox_pay_view` renders `200` for pending `SubscriptionPayment` authority with `/api/v1/billing/subscriptions/callback/` form action in `DEBUG=True` and `404` when `DEBUG=False`.
   - `GET /api/v1/billing/subscriptions/callback/?authority=...&outcome=success` verifies server-side, sets `SUCCESS`, activates/stacks `VenueSubscription`, invalidates venue cache, and returns `subscription_id != None` (or `302` redirect with query params when `Accept: text/html` in `DEBUG=True`).
   - Replaying callback is idempotent (creates only 1 `VenueSubscription`).
4. `test_callback_activates_even_if_plan_deactivated_mid_checkout`:
   - Initiate paid plan while `is_active=True`, set `plan.is_active=False`, then deliver success callback -> still activates `VenueSubscription` (`status=SUCCESS`, `subscription_id != None`).
5. `test_callback_gateway_failures_and_amount_mismatch`:
   - Sandbox `failure` mode -> `FAILED`, no `VenueSubscription` created.
   - Sandbox `timeout` mode -> `TIMEOUT`, no `VenueSubscription` created.
   - Gateway verify amount mismatch -> `FAILED`, no `VenueSubscription` created.
6. `test_venue_subscription_history_and_payments_endpoints`:
   - Returns both `ONLINE_PAYMENT` and `ADMIN_GRANT` windows in `history/`, plus `PENDING`/`FAILED`/`SUCCESS` rows in `payments/`, enforcing owner IDOR (`403`).

- [ ] **Step 2: Run tests to verify they fail**

Run: `pytest apps/billing/tests/test_subscription_payments.py -v`
Expected: FAIL with `ImportError` / `404`.

- [ ] **Step 3: Implement `subscription_payment.py`, schemas, API endpoints, and sandbox view updates**

- Create `apps/billing/services/subscription_payment.py`:
  - Implement `initiate_subscription_payment` (idempotency fast-path with owner check, `transaction.atomic()` locking `Venue`, `is_approved` check, active `SubscriptionPlan` check, 0-Toman `FreePlanAlreadyClaimedError` check + immediate `activate_subscription`, paid path creating `INITIATED` row then calling `get_gateway(provider).initiate()` outside `transaction.atomic()`).
  - Implement `verify_subscription_payment_transaction` and `handle_subscription_payment_callback` (lookup by `provider_reference`, replay fast-paths, server-to-server `gateway.verify()` outside `transaction.atomic()`, exact amount match, then `transaction.atomic()` locking `SubscriptionPayment` + `Venue` and calling `activate_subscription(..., allow_inactive_plan=True)`).
  - Implement `list_venue_subscription_history` and `list_venue_subscription_payments` using `get_owner_venue()` for uniform role/IDOR checks.
- Export new service symbols in `apps/billing/services/__init__.py`.
- Add schemas to `apps/billing/schemas.py`.
- Mount the 4 endpoints in `apps/billing/api.py`, reusing `_extract_callback_params` and `validate_callback_url`, plus a `_resolve_safe_sub_dev_redirect_url` & `_append_sub_callback_query` helper for `DEBUG` HTML redirects.
- Update `sandbox_pay_view` (`apps/billing/views.py`) and `sandbox_pay.html` to fall back to `SubscriptionPayment` when no `PaymentTransaction` matches `authority`, passing `form_action`, `item_label`, and `item_value`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pytest apps/billing/tests/test_subscription_payments.py apps/billing/tests/test_billing_initiate_and_sandbox.py apps/billing/tests/test_payment_callback.py -v`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add apps/billing/services/subscription_payment.py apps/billing/services/__init__.py apps/billing/schemas.py apps/billing/api.py apps/billing/views.py apps/billing/templates/billing/sandbox_pay.html apps/billing/tests/test_subscription_payments.py
git commit -m "feat(billing): implement subscription payment initiation, callback, history, and sandbox support"
```

---

### Task 4: Admin Financial Report Subscriptions Integration & OpenAPI Contract

**Files:**
- Modify: `apps/billing/schemas.py:148-156`
- Modify: `apps/billing/services/report.py`
- Modify: `apps/billing/tests/test_admin_financial_report.py`
- Update: `api/openapi.snapshot.json` (human-gated protected path)

**Interfaces:**
- Consumes: `SubscriptionPayment` (`apps/billing/models.py`), `PaymentStatus` (`apps/billing/models.py`)
- Produces in `apps/billing/schemas.py`:
  - `FinancialReportSubscriptionRowOut(Schema)` (`id`, `venue_id`, `plan_id`, `plan_name`, `owner_id`, `provider_name`, `amount_toman`, `status`, `venue_subscription_id`, `created_at`)
  - `FinancialReportSubscriptionsSectionOut.rows: list[FinancialReportSubscriptionRowOut]`
- Produces in `apps/billing/services/report.py`:
  - `get_financial_report(...)["subscriptions"]` populated from `SubscriptionPayment`

- [ ] **Step 1: Write the failing financial report subscription tests**

Append tests to `apps/billing/tests/test_admin_financial_report.py`:
1. `test_admin_financial_report_subscriptions_totals_and_filter`: creates `SubscriptionPayment` rows (`SUCCESS` 300_000, `SUCCESS` 500_000, `FAILED` 200_000); verifies `subscriptions.total_toman == 800_000` even when `?payment_status=FAILED&limit=1`, `subscriptions.count == 1`, `len(subscriptions.rows) == 1`.
2. `test_admin_financial_report_subscriptions_tehran_date_boundary_and_no_pii`: verifies Tehran date filtering (`from_date`/`to_date`) includes/excludes `SubscriptionPayment` rows on exact Tehran midnight boundaries and asserts no `phone`, `email`, `card_pan_masked`, or `tracking_code` appears anywhere in `subscriptions.rows`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pytest apps/billing/tests/test_admin_financial_report.py -v`
Expected: FAIL on new subscription tests (`total_toman == 0 != 800_000`).

- [ ] **Step 3: Update `apps/billing/schemas.py` and `apps/billing/services/report.py`**

- Add `FinancialReportSubscriptionRowOut` and type `FinancialReportSubscriptionsSectionOut.rows: list[FinancialReportSubscriptionRowOut]`.
- In `get_financial_report()`, aggregate `SubscriptionPayment.objects.filter(**date_filters)` (`Sum("amount_toman")` for `SUCCESS` coalesced to `0`, optional `payment_status` filter for `count` & `rows` ordered `-created_at, -id`, `select_related("plan")` / `.values(...)` with `plan__name` mapped to `plan_name`, paginated by `clamped_limit`/`clamped_offset`).

- [ ] **Step 4: Regenerate OpenAPI snapshot & run full backend verification**

Regenerate `api/openapi.snapshot.json` from `/api/v1/openapi.json` (note: flag `api/openapi.snapshot.json` for human gate review), then run:
`python manage.py check && pytest && ruff check . && mypy .`
(and `./check-contract.sh` in bash/WSL if available, or verify snapshot exact match via Python test client `/api/v1/openapi.json`).

- [ ] **Step 5: Commit**

```bash
git add apps/billing/schemas.py apps/billing/services/report.py apps/billing/tests/test_admin_financial_report.py api/openapi.snapshot.json
git commit -m "feat(billing): populate subscriptions section in admin financial report and update OpenAPI snapshot"
```

---

### Task 5: Frontend API Client + Owner Subscription Purchase, History & Callback UI

**Files:**
- Modify: `frontend/src/lib/api.ts`
- Modify: `frontend/src/lib/owner.ts`
- Modify: `frontend/src/components/OwnerVenueDashboard.tsx`
- Create: `frontend/src/app/owner/subscriptions/callback/page.tsx`
- Modify: `frontend/src/lib/__tests__/OwnerVenueDashboard.test.tsx`
- Modify: `frontend/src/lib/__tests__/OwnerAdminF03.test.tsx`
- Create: `frontend/src/lib/__tests__/OwnerSubscriptionFlow.test.tsx`

**Interfaces:**
- Produces in `frontend/src/lib/api.ts`:
  - Types: `SubscriptionPlanOut`, `SubscriptionPlanCreateIn`, `SubscriptionPlanUpdateIn`, `VenueSubscriptionActivateIn`, `VenueSubscriptionActivationOut`, `SubscriptionPaymentInitiateIn`, `SubscriptionPaymentInitiateOut`, `SubscriptionPaymentOut`, `VenueSubscriptionHistoryOut`, `FinancialReportSubscriptionRowOut` (replacing `unknown[]` on `FinancialReportSubscriptionsSectionOut.rows`)
  - Functions: `listSubscriptionPlans()`, `listAdminSubscriptionPlans()`, `createAdminSubscriptionPlan(payload)`, `updateAdminSubscriptionPlan(planId, payload)`, `activateAdminVenueSubscription(venueId, payload)`, `initiateSubscriptionPayment(payload)`, `listVenueSubscriptionHistory(venueId, params?)`, `listVenueSubscriptionPayments(venueId, params?)`
- Produces in `frontend/src/lib/owner.ts`:
  - `mapSubscriptionErrorToPersian(err: unknown): string`
  - `getSubscriptionPaymentStatusLabel(status: string): string`
  - `getSubscriptionSourceLabel(source: string): string`

- [ ] **Step 1: Write the failing Vitest tests for owner subscription flow & callback**

Create `frontend/src/lib/__tests__/OwnerSubscriptionFlow.test.tsx` testing:
1. Unapproved venue (`is_approved=false`): displays Persian notice that approval is required before purchase and disables buy buttons.
2. Approved venue with active paid + 0-Toman plans: shows plans; claiming a 0-Toman plan already in history shows `"قبلاً استفاده شده"` and disables re-claim; clicking buy on paid plan calls `initiateSubscriptionPayment` with `callback_url` pointing to `/owner/subscriptions/callback?venue_id=...` and redirects to `redirect_url`.
3. Direct 0-Toman activation (`activated_immediately: true`): refreshes subscription badge and history without redirecting.
4. `OwnerSubscriptionCallbackPage`: reads `venue_id`, `payment_status`, `tracking_code` from query, fetches live `getOwnerVenueSubscription(venueId)`, displays active expiry on success and error/retry guidance on `FAILED`/`TIMEOUT`.

- [ ] **Step 2: Run Vitest to verify new tests fail**

Run: `cd frontend && npm test -- src/lib/__tests__/OwnerSubscriptionFlow.test.tsx`
Expected: FAIL (`listSubscriptionPlans` / callback page not defined).

- [ ] **Step 3: Implement `api.ts`, `owner.ts`, `OwnerVenueDashboard.tsx`, and `owner/subscriptions/callback/page.tsx`**

- Update `frontend/src/lib/api.ts` with all subscription types and functions, and update `FinancialReportSubscriptionsSectionOut`.
- Update `frontend/src/lib/owner.ts` with Persian labels/error mapper (`VENUE_NOT_APPROVED_FOR_SUBSCRIPTION`, `FREE_PLAN_ALREADY_CLAIMED`, `INACTIVE_SUBSCRIPTION_PLAN`, `PAYMENT_GATEWAY_TIMEOUT`, `PAYMENT_GATEWAY_ERROR`).
- Update `OwnerVenueDashboard.tsx`: load `listSubscriptionPlans()`, `listVenueSubscriptionHistory(venueId)`, and `listVenueSubscriptionPayments(venueId)` alongside existing sections; render interactive **مدیریت و خرید اشتراک** card with plan cards, stable `idempotency_key` ref per attempt, approval gate, claimed 0-Toman indicator, and history/payments tabs or tables.
- Create `frontend/src/app/owner/subscriptions/callback/page.tsx` wrapped in `<Suspense>` matching `bookings/callback/page.tsx` styling.
- Update mocked `@/lib/api` defaults in `OwnerVenueDashboard.test.tsx` and `OwnerAdminF03.test.tsx` so existing dashboard tests provide resolved `[]` for the new list calls.

- [ ] **Step 4: Run Vitest to verify all owner tests pass**

Run: `cd frontend && npm test -- src/lib/__tests__/OwnerSubscriptionFlow.test.tsx src/lib/__tests__/OwnerVenueDashboard.test.tsx src/lib/__tests__/OwnerAdminF03.test.tsx`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/api.ts frontend/src/lib/owner.ts frontend/src/components/OwnerVenueDashboard.tsx frontend/src/app/owner/subscriptions/callback/page.tsx frontend/src/lib/__tests__/OwnerVenueDashboard.test.tsx frontend/src/lib/__tests__/OwnerAdminF03.test.tsx frontend/src/lib/__tests__/OwnerSubscriptionFlow.test.tsx
git commit -m "feat(frontend): add owner subscription purchase, history, and callback UI"
```

---

### Task 6: Frontend Admin Subscription Management & Financial Report UI

**Files:**
- Modify: `frontend/src/components/AdminNav.tsx`
- Create: `frontend/src/app/admin/subscriptions/page.tsx`
- Modify: `frontend/src/app/admin/venues/[id]/page.tsx`
- Modify: `frontend/src/app/admin/financial-report/page.tsx`
- Modify: `frontend/src/lib/__tests__/AdminFinancialReport.test.tsx`
- Create: `frontend/src/lib/__tests__/AdminSubscriptions.test.tsx`

**Interfaces:**
- Consumes: `listAdminSubscriptionPlans`, `createAdminSubscriptionPlan`, `updateAdminSubscriptionPlan`, `listAdminVenues`, `activateAdminVenueSubscription`, `getOwnerVenueSubscription`, `listVenueSubscriptionHistory`, `getFinancialReport` from `frontend/src/lib/api.ts`
- Produces:
  - `AdminNavProps["current"]` extended with `"subscriptions"`
  - `/admin/subscriptions` Next.js page (supports optional `?venue_id=` query pre-selection)
  - Updated `/admin/financial-report` subscriptions table + pagination

- [ ] **Step 1: Write failing Vitest tests for `/admin/subscriptions` and `/admin/financial-report`**

- Create `frontend/src/lib/__tests__/AdminSubscriptions.test.tsx` testing:
  1. Non-admin sees Persian forbidden alert.
  2. Admin sees existing plans, creates a new plan (`createAdminSubscriptionPlan`), edits/toggles plan active state (`updateAdminSubscriptionPlan`).
  3. Admin selects a venue + active plan, enters optional note, activates subscription (`activateAdminVenueSubscription`), and sees updated venue subscription status/history.
- Add test in `frontend/src/lib/__tests__/AdminFinancialReport.test.tsx` verifying `report.subscriptions.rows` renders table columns (ID, venue ID, plan name, owner ID, provider, Toman amount, Persian status, Jalali timestamp) and appends rows on `"نمایش ردیف‌های بیشتر"`.

- [ ] **Step 2: Run Vitest to verify tests fail**

Run: `cd frontend && npm test -- src/lib/__tests__/AdminSubscriptions.test.tsx src/lib/__tests__/AdminFinancialReport.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `AdminNav.tsx`, `/admin/subscriptions/page.tsx`, `/admin/venues/[id]/page.tsx`, and `/admin/financial-report/page.tsx`**

- Update `AdminNav.tsx` to include `{ key: "subscriptions", href: "/admin/subscriptions", label: "اشتراک‌ها", icon: CreditCard }`.
- Create `frontend/src/app/admin/subscriptions/page.tsx` (wrapped in `<Suspense>` if using `useSearchParams` for `?venue_id=`) with:
  - **مدیریت طرح‌های اشتراک:** table of plans, create/edit form (`name`, `duration_days`, `price_toman`, `is_active`), toggle active shortcut.
  - **فعال‌سازی دستی اشتراک مجموعه:** venue dropdown, active plan dropdown, note input, submit button, live status + history preview for the selected venue.
- Update `frontend/src/app/admin/venues/[id]/page.tsx` subscription card with a link to `/admin/subscriptions?venue_id=${venue.id}` (`مدیریت / فعال‌سازی اشتراک`).
- Update `frontend/src/app/admin/financial-report/page.tsx` to store `subscriptionRows`, render the `اشتراک‌ها` table when `subscriptionRows.length > 0`, and include `data.subscriptions.rows` in `hasMore` and `handleShowMore()`.

- [ ] **Step 4: Run full frontend & backend verification suite**

Run:
- `cd frontend && npm test && npm run lint && npm run typecheck && npm run build`
- `python manage.py check && pytest && ruff check . && mypy .`

Expected: all tests, linters, typechecks, and Next.js production build pass with 0 errors.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/AdminNav.tsx frontend/src/app/admin/subscriptions/page.tsx frontend/src/app/admin/venues/[id]/page.tsx frontend/src/app/admin/financial-report/page.tsx frontend/src/lib/__tests__/AdminSubscriptions.test.tsx frontend/src/lib/__tests__/AdminFinancialReport.test.tsx
git commit -m "feat(frontend): add admin subscription management page and financial report table"
```

---

## Self-Review Checklist (Verified)
- **Spec coverage:** Every requirement from Sections 5–8 of the design doc maps 1-to-1 to Tasks 1–6 (`SubscriptionPayment` model, `SubscriptionPlan` CRUD + admin activation, owner `initiate`/`callback`/`history`/`payments`, `sandbox_pay_view`, `FinancialReportOut.subscriptions`, owner dashboard + callback UI, `/admin/subscriptions` + `/admin/financial-report` UI).
- **Type consistency:** `SubscriptionPayment` fields, `SubscriptionPlanOut`, `SubscriptionPaymentInitiateOut`, `SubscriptionPaymentCallbackOut`, `VenueSubscriptionHistoryOut`, and `FinancialReportSubscriptionRowOut` match across backend schemas and `frontend/src/lib/api.ts`.
- **Review Focus coverage:** All 5 edge cases (plan deactivated mid-checkout, duplicate callback, unapproved venue, repeated 0-Toman claim, PII omission + callback URL validation) have explicit tests in Tasks 2, 3, and 4.

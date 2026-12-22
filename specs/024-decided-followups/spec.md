# Spec 024 - Decided Follow-Ups (T-047: m1, M3, m4)
Status: Implemented | Lane: Backend | Implements: T-047

## Scope
Three decided backend follow-ups implemented with reproducing tests first:

1. **Financial report `payments.count` (`m1`):**
   - `apps/billing/services/report.py`: `payments.count` is computed over the full Tehran-local date range (`pay_range_qs.count()`), before applying the optional `payment_status` filter, matching `counts_by_status`. `payments.rows` remains filtered and paginated.
2. **Explicit panorama publish (`M3`):**
   - `apps/panoramas/services.py`: removed the fallback to newest `READY` panorama in `get_public_panorama_for_space`; public reads return only `space.active_panorama` when `READY` with `webp_file`, otherwise `404`.
   - Added owner endpoints under `/api/v1/panoramas/` protected by `authorize_space_owner`:
     - `GET /api/v1/panoramas/spaces/{space_id}/panoramas` (`id`, `status`, `created_at`, `is_active`, newest first)
     - `POST /api/v1/panoramas/spaces/{space_id}/panoramas/{panorama_id}/publish` (`409` non-READY, `404` other space/missing, `403` non-owner; publishing an older READY panorama rolls back).
   - Verified `apps/panoramas/tasks.py` never mutates `space.active_panorama`.
   - Verified venue cache payload in `apps/venues/services.py` does not include `active_panorama`, so publishing does not invalidate venue cache.
3. **User `first_name` (`m4`):**
   - Added `first_name = models.CharField(max_length=100, blank=True, default="")` to `apps.accounts.models.User` (`0002_user_first_name`).
   - Added `first_name: str = ""` to `OtpVerifyOut` (returned by `/api/v1/auth/me/` and `/api/v1/auth/otp/verify/`).
   - Added `PATCH /api/v1/accounts/me/` (strips whitespace, max 100 chars else `422`, empty clears).
   - Verified review `reviewer_name` displays `first_name` when set and `"Customer"` when blank.

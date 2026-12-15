---
name: otp-sms
description: >-
  Use when modifying OTP login, SMS.ir integration, Redis OTP rate limiting,
  or session authentication in apps/accounts (TD-006).
---

# OTP over SMS (TD-006)

Passwordless login using a 5-digit code in Redis, dual rate limits, and async SMS.ir delivery.

## Rules

- **Issue (`apps/accounts/services.py`).** Normalize and validate the mobile number against `^09\d{9}$`. Check both Redis rate keys, `otp:rate:{mobile}` and `otp:rate:ip:{ip}`, capped at 3 sends per 10 minutes each. Exceeding either raises HTTP 429 `OTP_RATE_LIMITED`.
- **Code storage.** Generate a 5-digit code with `secrets`. Store it in Redis at `otp:code:{mobile}` with a 120-second TTL, alongside `otp:attempts:{mobile}` capped at 5 verification attempts per code.
- **Async SMS delivery.** Enqueue `send_sms_task` in Celery; never call the SMS provider inside a web request. The SMS.ir Verify call posts to `https://api.sms.ir/v1/send/verify` with header `X-API-KEY: <SMSIR_API_KEY>` and body `{"mobile": ..., "templateId": <SMSIR_OTP_TEMPLATE_ID>, "parameters": [{"name": "<SMSIR_OTP_PARAM_NAME>", "value": "<code>"}]}` (default param name `CODE`). Treat HTTP 200 with `status == 1` as success; map failures to HTTP 502 `SMS_SEND_FAILED`. Use a 5-second timeout and up to 3 Celery retries with exponential backoff.
- **Configuration.** Read `SMS_PROVIDER`, `SMSIR_API_KEY`, and `SMSIR_OTP_TEMPLATE_ID` from environment variables. `SMS_PROVIDER=console` is for local development only and never the production default.
- **Verify.** Fetch `otp:code:{mobile}` and compare with `secrets.compare_digest`. Return HTTP 400 `OTP_INVALID` for missing, expired, or wrong codes so callers cannot enumerate phone numbers. Increment attempts, delete the code on success (single-use), get-or-create the user with role `CUSTOMER` (never trust a client-supplied role), and call `auth.login`.
- **Sessions.** Use Django session cookies (`HttpOnly`, `Secure` in production, `SameSite=Lax`). Do not add JWTs or localStorage tokens.
- **No secret logging.** Never log OTP codes, raw phone lists, or API keys.

## Avoid

- Logging OTP codes while debugging (use `SMS_PROVIDER=console` locally instead).
- Rate limiting only by mobile or only by IP.
- Storing OTP codes in PostgreSQL.
- Returning different errors for unknown phone vs wrong code.

## Verification

Test mobile and IP rate limits (4th request in 10 minutes returns 429), constant-time verification, single-use deletion after login, and 5-attempt lockout.

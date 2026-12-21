# گزارش ممیزی امنیت و حریم خصوصی - میزبان (MIZBAN-69)

این گزارش کنترل‌های امنیتی و حریم خصوصی پیاده‌سازی‌شده در بک‌اند میزبان را بر اساس بازبینی مستقیم کد و مجموعه تست‌های رگرسیون امنیتی ثبت می‌کند.

## ۱. دامنه ممیزی

فایل‌های بررسی‌شده در این ممیزی:

- احراز هویت، نشست و OTP: `apps/accounts/auth.py`، `apps/accounts/services.py`
- تنظیمات محیط تولید و هدرهای امنیتی: `config/settings/base.py`، `config/settings/production.py`
- لاگ‌گذاری ساختاریافته و حذف PII: `core/observability.py`
- پرداخت، بازگشت درگاه و رسید دوگانه: `apps/billing/api.py`، `apps/bookings/services.py`
- دفترکل کیف پول و پنل ادمین: `apps/wallets/models.py`، `apps/wallets/admin.py`
- آپلود و اعتبارسنجی تصاویر ۳۶۰ درجه: `apps/panoramas/services.py`
- تست‌های رگرسیون امنیتی: `apps/accounts/tests/test_security_audit_t030.py`

## ۲. کنترل‌های تاییدشده

### احراز هویت، نشست و CSRF

- کلاس `ActiveSessionAuth` در `apps/accounts/auth.py` از `ninja.security.SessionAuth` ارث‌بری می‌کند و فقط کاربران دارای نشست معتبر و `is_active=True` را می‌پذیرد؛ درخواست‌های تغییردهنده وضعیت تحت بررسی CSRF جنگو هستند.
- در `config/settings/base.py` کوکی نشست با `SESSION_COOKIE_HTTPONLY = True`، `SESSION_COOKIE_SAMESITE = "Lax"` و `SESSION_COOKIE_SECURE = True` تنظیم شده است.
- فایل `config/settings/production.py` به شکل fail-closed عمل می‌کند: `DEBUG = False` اجباری است و در نبود `SECRET_KEY` یا `ALLOWED_HOSTS` خطای `ImproperlyConfigured` صادر می‌شود و سرویس بالا نمی‌آید.
- در محیط تولید، `SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")`، `SECURE_SSL_REDIRECT = True`، `CSRF_COOKIE_SECURE = True` و HSTS یک‌ساله (`SECURE_HSTS_SECONDS = 31_536_000` با `INCLUDE_SUBDOMAINS` و `PRELOAD`) فعال هستند.

### امنیت OTP و محدودسازی نرخ اتمیک در Redis

- تولید کد ۵ رقمی در `apps/accounts/services.py` با `secrets.randbelow(10**5)` (CSPRNG) انجام می‌شود و هرگز از ماژول `random` استفاده نمی‌شود.
- کد خام هرگز در Redis ذخیره یا لاگ نمی‌شود؛ تنها هش SHA-256 آن تحت کلید `otp:{phone}` با `OTP_DEFAULT_TTL_SECONDS = 120` نگهداری می‌شود.
- اسکریپت اتمیک Lua (`_OTP_RATE_LIMIT_LUA`) حداکثر ۳ درخواست در هر ۶۰۰ ثانیه به ازای هر شماره تلفن (`otp:rate:phone:{phone}`) و به ازای هر IP (`otp:rate:ip:{ip}`) را اعمال می‌کند و در صورت عبور، خطای `OTP_RATE_LIMITED` (HTTP 429) برمی‌گرداند.
- اسکریپت اتمیک Lua (`_OTP_VERIFY_LUA`) یک‌بارمصرف بودن کد را تضمین می‌کند (حذف فوری پس از تایید موفق) و پس از ۵ تلاش ناموفق (`OTP_MAX_ATTEMPTS = 5`) کد را می‌سوزاند. در مسیر نبود یا انقضای کد نیز مقایسه زمان-ثابت `hmac.compare_digest` با یک هش ساختگی اجرا می‌شود تا تفاوت زمان پاسخ کاهش یابد.
- تایید OTP نقش کاربران موجود (`VENUE_OWNER` یا `ADMIN`) را به `CUSTOMER` تنزل نمی‌دهد.

### حذف PII و اسرار از لاگ‌ها، پاسخ‌های API و Sentry

- `RequestIdMiddleware` در `core/observability.py` شناسه `X-Request-ID` را اعتبارسنجی یا تولید کرده و در `contextvars` قرار می‌دهد.
- `PiiScrubbingFilter` روی تمام لاگ‌ها اعمال می‌شود و شماره‌های موبایل ایران را با `[REDACTED_PHONE]` و جفت‌های حساس (`otp`، `code`، `token`، `secret`، `password`، `sessionid`، `csrftoken`) را با `[REDACTED]` جایگزین می‌کند.
- در محیط تولید، `JsonLogFormatter` لاگ‌های تک‌خطی JSON تولید می‌کند و پیام و `exc_info` را پیش از چاپ پاک‌سازی می‌کند.
- تابع `init_sentry` در `core/observability.py` جمع‌آوری `user_info`، کوکی‌ها، هدرهای درخواست، پارامترهای کوئری، داده کوئری‌های دیتابیس و صف‌ها را غیرفعال می‌کند و هوک `scrub_sentry_event` را روی `before_send` و `before_send_transaction` ثبت می‌کند تا کلیدهای حساس (`phone`، `otp`، `card_pan`، `raw_payload`، `callback_params`، `api_key` و غیره) به شکل بازگشتی حذف شوند.
- کاتالوگ عمومی مکان‌ها در `apps/venues/api.py` هرگز شماره مالک را برنمی‌گرداند و فهرست رزروهای مالک شماره مشتری را فقط به شکل ماسک‌شده (`customer_phone_masked`) نمایش می‌دهد.

### کنترل دسترسی مبتنی بر نقش (RBAC) و جلوگیری از IDOR

- مسیرهای محافظت‌شده بدون نشست معتبر پاسخ `401` برمی‌گردانند.
- تفکیک نقش بین `CUSTOMER`، `VENUE_OWNER` و `ADMIN` در لایه سرویس و نما اعمال می‌شود و دسترسی بین‌نقشی با `403` رد می‌شود.
- بررسی مالکیت در سطح آبجکت (`authorize_venue_owner`، `authorize_space_owner`، `authorize_pin_owner` و تطبیق `booking_obj.customer_id == actor.id`) مانع دسترسی یا ویرایش منابع سایر کاربران (IDOR) شده و پاسخ `403` یا `404` برمی‌گرداند.
- مسیرهای عمومی مکان، فضا و پانوراما برای مکان‌های تاییدنشده یا دارای اشتراک منقضی پاسخ `404` می‌دهند تا وجود رکوردهای داخلی افشا نشود.

### امنیت آپلود تصاویر ۳۶۰ درجه

- در `apps/panoramas/services.py` سقف حجم ۲۰ مگابایت (`MAX_PANORAMA_FILE_SIZE = 20 * 1024 * 1024`) هم روی متادیتای فایل و هم روی بایت‌های خوانده‌شده اعمال می‌شود.
- تابع `detect_image_type_from_magic_bytes` نوع تصویر را از بایت‌های ابتدایی فایل (از طریق `python-magic` با fallback بررسی امضای باینری JPEG/PNG/WebP) تشخیص می‌دهد و به پسوند یا `Content-Type` ارسال‌شده از کلاینت اعتماد نمی‌کند.
- تابع `validate_image_with_pillow` یکپارچگی فایل را با `Image.verify()` بررسی می‌کند و خطای `Image.DecompressionBombError` را به `ImageDecompressionBombError` نگاشت می‌دهد.
- نام فایل در ذخیره‌سازی فقط بر پایه UUID سمت سرور (`panoramas/{venue_id}/{uuid}{ext}`) ساخته می‌شود و امکان path traversal را از بین می‌برد. در صورت خطای دیتابیس، فایل ذخیره‌شده پاک‌سازی می‌شود.
- تبدیل سنگین به WebP و ساخت بندانگشتی خارج از چرخه درخواست HTTP و در Celery انجام می‌شود (`ARCH-003`).

### امنیت پرداخت و فهرست مجاز `callback_url`

- تابع `validate_callback_url` در `apps/billing/api.py` فقط مسیرهای نسبی امن (شروع با `/` و نه `//`) یا originهای موجود در فهرست مجاز (دامنه خود سرور، `FRONTEND_ORIGIN` و `CSRF_TRUSTED_ORIGINS`) را می‌پذیرد و مانع open redirect می‌شود.
- در `initiate_payment` مبلغ پرداخت آنلاین (`amount_toman`) صرفا از سمت سرور و از فیلد `booking.amount_online_toman` خوانده می‌شود (مبلغ ارسالی کلاینت پذیرفته نمی‌شود).
- تابع `_extract_callback_params` ساختار ورودی را اعتبارسنجی می‌کند (رد JSON خراب یا مرجع غیرعددی/غیررشته‌ای با HTTP 422) و محتوای خام را لاگ نمی‌کند.
- سرویس `get_split_receipt` در `apps/bookings/services.py` فقط `provider_name` و `card_pan_masked` را نمایش می‌دهد و هرگز `provider_reference`، شماره کارت کامل یا پاسخ خام درگاه را افشا نمی‌کند.

### دفترکل فقط-افزودنی کیف پول

- در `apps/wallets/models.py` قیدهای دیتابیسی `wallet_balance_non_negative` (`balance_toman >= 0`)، `wallet_tx_amount_positive` (`amount_toman > 0`) و `wallet_tx_balance_after_non_negative` از موجودی منفی جلوگیری می‌کنند.
- متدهای `WalletTransaction.save()` (برای رکورد موجود) و `WalletTransaction.delete()` خطای `PermissionDenied` صادر می‌کنند؛ کلید خارجی `wallet` دارای `on_delete=models.PROTECT` است و یکتایی `idempotency_key` از ثبت تکراری واریز یا برداشت جلوگیری می‌کند.
- در پنل ادمین، `WalletAdmin` افزودن و حذف را مسدود کرده و `WalletTransactionAdmin` به شکل کامل فقط-خواندنی است (بدون اجازه add/change/delete).

## ۳. نگاشت تست‌های رگرسیون امنیتی

| تست یا فایل تست | کنترل بررسی‌شده |
| :--- | :--- |
| `apps/accounts/tests/test_security_audit_t030.py::test_unauthenticated_requests_rejected_401` | رد درخواست‌های بدون احراز هویت روی مسیرهای مشتری، مالک و ادمین با کد 401 |
| `apps/accounts/tests/test_security_audit_t030.py::test_role_enforcement_blocks_cross_role_access` | جلوگیری از دسترسی متقابل بین نقش‌های `CUSTOMER`، `VENUE_OWNER` و `ADMIN` (کد 403) |
| `apps/accounts/tests/test_security_audit_t030.py::test_cross_user_idor_probes_rejected` | مسدودسازی دسترسی IDOR مشتری یا مالک دیگر به رزرو، رسید، پرداخت، مکان و اسلات مسدودشده (403/404) |
| `apps/accounts/tests/test_security_audit_t030.py::test_privacy_no_phone_or_otp_leak_in_responses_and_logs` | نبود شماره مالک در کاتالوگ عمومی، ماسک شماره مشتری در پنل مالک، نبود کد OTP و شماره کامل در لاگ‌ها |
| `apps/accounts/tests/test_security_audit_t030.py::test_wallet_admin_is_strictly_read_only` | فقط-خواندنی بودن `WalletAdmin` و `WalletTransactionAdmin` در پنل ادمین |
| `apps/accounts/tests/test_otp.py` و `test_otp_race_t046.py` | هش SHA-256، انقضای ۱۲۰ ثانیه‌ای، محدودیت نرخ Lua و سوختن کد پس از ۵ خطا |
| `apps/accounts/tests/test_session_auth.py` | نشست جنگو، خروج و بررسی `ActiveSessionAuth` |
| `apps/accounts/tests/test_observability_t031.py` | پاک‌سازی PII در لاگ، فرمت JSON تولید، `X-Request-ID` و هوک Sentry |
| `apps/billing/tests/test_callback_url_t046.py` | مسدودسازی دامنه‌های غیرمجاز در `validate_callback_url` |
| `apps/panoramas/tests/test_panorama_upload_api.py` | سقف ۲۰ مگابایت، بررسی magic bytes، محافظت بمب فشرده‌سازی و کنترل مالکیت فضا |
| `apps/wallets/tests/test_wallet_ledger.py` | تغییرناپذیری دفترکل، `idempotency_key` و جلوگیری از موجودی منفی |

## ۴. یافته‌های باقی‌مانده و توصیه‌های پیش از انتشار

1. **محدودسازی نرخ در لایه لبه (Reverse Proxy / WAF).** در حال حاضر محدودیت نرخ در Redis فقط روی درخواست OTP (`apps/accounts/services.py`) اعمال می‌شود. پیش از انتشار عمومی، محدودیت نرخ عمومی روی مسیرهای کاتالوگ، ایجاد رزرو و بازگشت درگاه باید در Nginx/Traefik یا CDN فعال شود.
2. **حذف originهای لوکال از `validate_callback_url` در محیط تولید.** در `apps/billing/api.py` خطوط ۱۲۵ و ۱۲۶، دو مقدار `http://127.0.0.1:3000` و `http://localhost:3000` به صورت ثابت به `allowed_origins` اضافه می‌شوند. در محیط تولید بهتر است این دو مقدار فقط زمانی مجاز باشند که `settings.DEBUG` برابر `True` است.
3. **سیاست امنیتی محتوا (CSP) و `Permissions-Policy`.** این هدرها در میان‌افزار جنگو تنظیم نشده‌اند و باید در لایه reverse proxy یا تنظیمات هدر Next.js (با در نظر گرفتن نیاز WebGL در Pannellum) اعمال شوند.
4. **پایش خودکار آسیب‌پذیری وابستگی‌ها در CI.** افزودن اسکن دوره‌ای بسته‌های پایتون و جاوااسکریپت (`pip-audit` و `npm audit`) و اسکن اسرار پیش از استقرار نهایی توصیه می‌شود.

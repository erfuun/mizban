# گزارش ارزیابی و بنچمارک کارایی - میزبان (MIZBAN-68)

این گزارش نتایج واقعی بنچمارک بک‌اند (`scripts/benchmark_perf.py`)، نتایج تست هم‌زمانی PostgreSQL (`specs/001-booking-lock/spike-t014.md`) و بنچمارک نمایشگر ۳۶۰ درجه Pannellum روی پروفایل‌های موبایل (`specs/004-panoramas/spike-t019.md`) را مستند می‌کند. تمام اعداد زیر از اجراهای واقعی استخراج شده‌اند.

## ۱. محیط اجرای بنچمارک بک‌اند

- **اسکریپت:** `scripts/benchmark_perf.py` (بدون وابستگی جدید؛ مبتنی بر `time.perf_counter()`، `tracemalloc` و `CaptureQueriesContext`)
- **زمان اجرا (UTC):** `2026-12-21T23:10:00Z`
- **نسخه پایتون و جنگو:** Python `3.14.7`، Django `5.2.19`
- **سیستم‌عامل:** `Windows-11-10.0.26300-SP0`
- **حالت دیتابیس و کش:** `in-memory sqlite3 (Django test DB) + LocMemCache`
- **وضعیت Redis محلی:** آفلاین (`redis_reachable=False`)؛ بنابراین در مسیر `/api/v1/healthz` کوئری `SELECT 1` به صورت واقعی اجرا شده و فقط `ping()` ردیس stub شده است.
- **حافظه پایتون (`tracemalloc`):** جاری `7,906.48 KiB`، اوج مصرف `8,001.32 KiB` (`7.814 MiB`)

## ۲. نتایج اندازه‌گیری بک‌اند

| عملیات | تعداد تکرار | p50 (ms) | p95 (ms) | p99 (ms) | میانگین (ms) | تعداد کوئری SQL | توضیح |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `GET /api/v1/healthz` | 50 | 1.702 | 2.528 | 7.555 | 1.916 | 1 | `SELECT 1` واقعی؛ پینگ Redis stub شده |
| `generate_slots() [09:00-23:00]` | 500 | 0.078 | 0.118 | 0.147 | 0.076 | - | محاسبه خالص پایتون؛ ۷ اسلات ۹۰+۳۰ دقیقه‌ای |
| `generate_slots() [18:00-02:00 cross-midnight]` | 500 | 0.056 | 0.097 | 0.107 | 0.059 | - | محاسبه خالص پایتون؛ ۴ اسلات عبوری از نیمه‌شب |
| `GET /api/v1/venues/` | 50 | 10.188 | 13.201 | 14.055 | 10.429 | 1 | ۲۵ مکان عمومی + ۵ مکان مخفی (فیلتر `BR-07`) |
| `get_split_receipt()` | 50 | 10.606 | 13.976 | 14.778 | 11.121 | 3 | رزرو تاییدشده + ۳ افزونه دیزاین + پرداخت موفق |

### نکات کلیدی کوئری و حافظه

- **نبود مشکل N+1 در فهرست مکان‌ها:** `GET /api/v1/venues/` با وجود ۲۵ مکان فعال و ۵ مکان تاییدنشده/منقضی، کل لیست را در دقیقا `1` کوئری SQL برمی‌گرداند.
- **تعداد کوئری ثابت در رسید دوگانه:** `get_split_receipt()` مستقل از تعداد افزونه‌های دیزاین، دقیقا `3` کوئری SQL اجرا می‌کند (`Booking+Venue+TablePin` با `select_related` و دو `prefetch_related` برای `BookingAddon` و `PaymentTransaction`).
- **سربار تولید اسلات:** محاسبه اسلات‌ها زیر `0.15 ms` در صدک ۹۹ باقی می‌ماند و بدون نیاز به کش (`ARCH-004`) پاسخ‌گو است.
- **مصرف حافظه پایتون:** اوج تخصیص حافظه در کل بنچمارک `7.814 MiB` است.

## ۳. خلاصه بنچمارک نمایشگر ۳۶۰ درجه Pannellum روی موبایل

مرجع خام: `specs/004-panoramas/spike-t019.md` و `specs/004-panoramas/spike/results.json` (۳۶ اجرای خودکار روی Chrome 157 با شبیه‌سازی CDP و کاهش سرعت CPU).

| پروفایل | تصویر مرجع (`primary_4096x2048_q82.webp`، 1.39 MB) | میانگین FPS | صدک ۱٪ پایین FPS | اولین رندر (First Paint) | حافظه JS Heap | فریم‌های افت‌کرده (< 30 FPS) |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| Desktop Unthrottled (`1920x1080`, DPR 1.0) | 4K Q82 | 59.9 | 59.5 | 248.4 ms | 2.36 MB | 0.00% |
| Mid-Tier Mobile (`412x915`, DPR 2.625, 4x CPU) | 4K Q82 | 46.6 | 29.9 | 754.2 ms | 2.85 MB | 11.94% |
| Low-End Mobile (`360x800`, DPR 2.0, 6x CPU) | 4K Q82 | 59.1 | 30.0 | 1,107.5 ms | 0.92 MB | 0.75% |

- **کیفیت بهینه WebP:** کیفیت `82` (`1.39 MB`، `PSNR 37.90 dB`) زیر سقف عملیاتی `1.5 MB` قرار می‌گیرد و از نظر بصری نسبت به `Q80` (`1.22 MB`، `PSNR 36.46 dB`) بدون باندینگ در سایه‌ها است، در حالی که `Q85` (`1.57 MB`) از سقف `1.5 MB` عبور می‌کند.
- **مصرف VRAM گرافیکی:** تکسچر بازشده `4096x2048` RGBA دقیقا `32.0 MB` VRAM مصرف می‌کند و JS Heap در تمام ۳۶ اجرا زیر `3.1 MB` باقی مانده است.
- **محدودیت و راهکارهای پیاده‌سازی فرانت‌اند:** بررسی `MAX_TEXTURE_SIZE < 4096` برای چیپست‌های قدیمی، بارگذاری دومرحله‌ای با بندانگشتی `512x256` (`thumbnail_url`، `4.6 KB`)، محدودسازی `devicePixelRatio` به حداکثر `2.0` در موبایل، و مدیریت رویدادهای `webglcontextlost`/`webglcontextrestored`. توجه: اندازه‌گیری با شبیه‌سازی CDP انجام شده و تست نهایی روی گوشی فیزیکی میان‌رده/اقتصادی اندروید پیش از انتشار توصیه می‌شود.

## ۴. یافته‌های هم‌زمانی و قفل رزرو روی PostgreSQL

مرجع کامل: `specs/001-booking-lock/spike-t014.md` (PostgreSQL `16.15`، ۲۵۰ تراکنش هم‌زمان در ۴۰ راند رقابت با `ThreadPoolExecutor` و `threading.Barrier`).

| سناریوی رقابت | تعداد درخواست | برنده (`PENDING_PAYMENT` / 201) | تعارض (`409 SLOT_ALREADY_RESERVED`) | Deadlock | p50 (ms) | p95 (ms) | max (ms) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| رقابت ۵-طرفه لایه سرویس (۲۰ راند) | 100 | 20 (دقیقا ۱ برنده/راند) | 80 | 0 | 55.26 | 75.76 | 78.66 |
| رقابت ۱۰-طرفه لایه سرویس (۱۰ راند) | 100 | 10 (دقیقا ۱ برنده/راند) | 90 | 0 | 100.76 | 143.12 | 149.38 |
| رقابت ۵-طرفه لایه HTTP API (۱۰ راند) | 50 | 10 (HTTP 201) | 40 (HTTP 409) | 0 | 73.69 | 421.47 | 432.80 |
| ۵ میز مجزا به صورت موازی | 5 | 5 (۱۰۰٪ موفق) | 0 | 0 | 44.97 | 57.39 | 57.39 |
| **انفجار ۱۰۰ درخواستی تک‌اسلات (`NFR-15` / `TC-01`، ۱۰ راند × ۱۰۰ درخواست، ۵۰ کارگر هم‌زمان)** | **1,000** | **10 (دقیقا ۱ برنده/راند)** | **990 (دقیقا ۹۹ تعارض/راند)** | **0** | **579.00** | **775.51** | **923.96** |

- **اثبات `NFR-15` و `TC-01` (تست `test_100_requests_single_slot_burst_exactly_one_winner_and_99_conflicts`):** در ۱۰ اجرای متوالی روی `postgres:16-alpine` (با `MIZBAN_CONCURRENCY_ROUNDS=10` و `ThreadPoolExecutor(max_workers=50)` + `threading.Barrier(50)` بدون عبور از سقف پیش‌فرض `max_connections=100`)، در هر ۱۰ راند دقیقا `1` برنده، `99` تعارض `SLOT_ALREADY_RESERVED`، `0` خطای پیش‌بینی‌نشده، `0` Deadlock و دقیقا `1` ردیف فعال در دیتابیس ثبت شد (`p90=703.21 ms`، `p95=775.51 ms`، `p99=863.88 ms`، `max=923.96 ms` — تماما زیر سقف `1000 ms`).
- **تضمین نبود Deadlock:** مسیر قفل تک‌میز همیشه قفل انحصاری را روی یک ردیف `TablePin` می‌گیرد (`select_for_update()`) و تماس‌های درگاه پرداخت هرگز داخل `transaction.atomic()` اجرا نمی‌شوند (`ARCH-001` و `ARCH-002`).
- **سیاست تایم‌اوت در `config/settings/base.py`:** `lock_timeout=5000` (۵ ثانیه) و `statement_timeout=10000` (۱۰ ثانیه) روی اتصال PostgreSQL فعال است.

## ۵. تست بار ۵۰ کاربر هم‌زمان و مصرف منابع (`NFR-10` / `NFR-11`)

اسکریپت `scripts/load_test.py` (بدون وابستگی جدید؛ مبتنی بر `concurrent.futures`، `threading.Barrier`، `tracemalloc` و متریک‌های RSS/CPU سیستم‌عامل) با ۵۰ کارگر هم‌زمان روی `postgres:16-alpine` و `redis:8` اجرا شد (`2026-12-22T20:16:26Z`، Python `3.14.7`، Django `5.2.20`، `Windows-11-10.0.26300-SP0`):

| سناریو (۵۰ کارگر هم‌زمان) | نتیجه | p50 (ms) | p95 (ms) | p99 (ms) | max (ms) | هدف `NFR-10` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `GET /api/v1/healthz` | 50/50 OK | 299.22 | 380.72 | 397.10 | 397.10 | `p95 < 500 ms` (قبول) |
| `GET /api/v1/venues/` (۲۵ مکان فعال، `BR-07`) | 50/50 OK | 639.63 | 963.96 | 1040.21 | 1040.21 | `p95 < 500 ms` (تک‌پردازه با GIL) |
| `GET /api/v1/scheduling/venues/{id}/slots` (بدون کش، `ARCH-004`) | 50/50 OK | 474.79 | 704.05 | 798.74 | 798.74 | `p95 < 500 ms` (تک‌پردازه با GIL) |
| `create_booking_lock()` (رقابت ۵۰-طرفه روی یک اسلات) | 1 برنده / 49 تعارض / 0 خطا | 728.80 | 1021.18 | 1047.50 | 1047.50 | `p95 < 1000 ms` (تک‌پردازه با GIL) |

### مصرف منابع و اندازه ایمیج داکر (`NFR-11`)

- **حافظه پشته پایتون (`tracemalloc`):** جاری `10,544.98 KiB`، اوج `12,544.75 KiB` (`12.251 MiB`)
- **حافظه فیزیکی پردازه (Process RSS):** جاری `129.062 MiB`، اوج `140.363 MiB`
- **زمان CPU در برابر زمان واقعی:** `cpu=4.375s` در `wall=4.675s` (میانگین `93.6%` اشغال یک هسته)
- **توضیح فنی درباره GIL در تست تک‌پردازه:** اسکریپت `scripts/load_test.py` هر ۵۰ نخ را داخل یک پردازه CPython همراه با ردیابی `tracemalloc` اجرا می‌کند؛ بنابراین صف‌شدن روی GIL تاخیر p95 را نسبت به استقرار واقعی Gunicorn (`--workers 3` چندپردازه‌ای) افزایش می‌دهد. در اجرای تک‌کاربر بدون صف GIL (بخش ۲)، `p95` مسیرهای خواندنی بین `2.5 ms` تا `13.2 ms` است.
- **اندازه ایمیج Docker بک‌اند (`NFR-11`، هدف `< 200 MB`):** ایمیج `mizban-backend:bench` از روی `Dockerfile` پروژه (`python:3.14-slim` + `libmagic1` + `uv sync --frozen --no-dev`) با Docker `29.9.2` ساخته و اندازه‌گیری شد:
  - **`mizban-backend:bench`: `176 MB`** (قبول — کمتر از سقف `200 MB`)

## ۶. راهنمای بازاجرا روی PostgreSQL یا محیط Staging

برای تکرار بنچمارک در محیط محلی (حالت پیش‌فرض SQLite در حافظه):

```powershell
uv run python scripts/benchmark_perf.py
```

برای خروجی JSON یا تغییر تعداد تکرارها:

```powershell
uv run python scripts/benchmark_perf.py --iterations 100 --slot-iterations 1000 --json
```

برای اجرا روی PostgreSQL واقعی (با ساخت و پاک‌سازی خودکار دیتابیس تست موقت و بدون تغییر در دیتابیس اصلی):

```powershell
$env:DATABASE_URL = "postgres://<user>:<password>@localhost:5432/mizban"
$env:REDIS_URL = "redis://localhost:6379/0"
uv run python scripts/benchmark_perf.py --use-live-db
```

برای تکرار تست رقابت رزرو و اثبات ۱۰-رانده `NFR-15` روی PostgreSQL:

```powershell
$env:DATABASE_URL = "postgres://<user>:<password>@localhost:5432/mizban"
$env:MIZBAN_CONCURRENCY_ROUNDS = "10"
uv run pytest -v -s apps/bookings/tests/test_booking_race.py apps/bookings/tests/test_concurrency_spike.py
```

برای اجرای تست بار ۵۰ کاربر هم‌زمان (`NFR-10` / `NFR-11`):

```powershell
$env:DATABASE_URL = "postgres://<user>:<password>@localhost:5432/mizban"
$env:REDIS_URL = "redis://localhost:6379/0"
uv run python scripts/load_test.py --use-live-db
```

برای بررسی اندازه ایمیج Docker و مصرف منابع لحظه‌ای کانتینرها (برای ثبت اسکرین‌شات تحویل):

```powershell
docker build -t mizban-backend:bench .
docker images mizban-backend:bench --format "{{.Repository}}:{{.Tag}} {{.Size}}"
docker stats --no-stream
```

## ۷. تصویر مصرف منابع کانتینر (Docker Stats)

برای ثبت مصرف منابع واقعی در زمان اجرا (`NFR-11`)، ایمیج بک‌اند با تگ `mizban-backend:stats` از روی `Dockerfile` پروژه روی Docker Engine `28.0.0` ساخته شد و سه کانتینر `web` (Gunicorn با ۳ ورکر)، `db` (`postgres:16-alpine`) و `redis` (`redis:8`) روی شبکه ایزوله بالا آمدند. پس از تایید سلامت سرویس (`GET /api/v1/healthz` با پاسخ `200 {"status": "ok", "db": true, "redis": true}`)، خروجی زیر مستقیما ثبت شد و سپس کانتینرها و ایمیج موقت پاک‌سازی شدند.

خروجی واقعی `docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}\t{{.PIDs}}"`:

```text
NAME                 CPU %     MEM USAGE / LIMIT     MEM %     PIDS
mizban-stats-web     0.02%     229.1MiB / 7.391GiB   3.03%     5
mizban-stats-db      0.05%     32.78MiB / 7.391GiB   0.43%     7
mizban-stats-redis   0.20%     7.539MiB / 7.391GiB   0.10%     6
```

خروجی واقعی `docker images mizban-backend:stats`:

```text
IMAGE                  ID             DISK USAGE   CONTENT SIZE   EXTRA
mizban-backend:stats   124e9618d701        173MB             0B
```

- **مجموع حافظه سه کانتینر در حالت آماده به کار:** حدود `269.4 MiB` (`229.1 MiB` برای بک‌اند با ۳ ورکر Gunicorn، `32.78 MiB` برای PostgreSQL 16 و `7.539 MiB` برای Redis 8).
- **حجم ایمیج بک‌اند:** `173 MB` (کمتر از سقف `200 MB` تعریف‌شده در `NFR-11`).


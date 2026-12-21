# گزارش نهایی پروژه میزبان (Miz Ban)

این سند گزارش جامع فاز نهایی پروژه **میزبان (Miz Ban)** است که معماری سیستم، قوانین دامنه، تصمیمات معماری، جزئیات پیاده‌سازی بک‌اند و فرانت‌اند، شواهد کیفیت و عملکرد، و ساختار استقرار را به صورت یکپارچه مستند می‌کند.

---

## ۱. خلاصه اجرایی و محدوده محصول

**میزبان** یک بازارگاه دوطرفه (Two-Sided Marketplace) برای رزرو تصویری میز در کافه‌ها و رستوران‌هاست. مشتریان به جای انتخاب کورکورانه میز یا تماس تلفنی، فضای داخلی مجموعه را در نمای ۳۶۰ درجه مرور می‌کنند، پین میز دلخواه خود را می‌بینند و همان میز مشخص را برای تاریخ جلالی و بازه زمانی معین رزرو می‌کنند.

محدوده محصول سه نقش کاربری را پوشش می‌دهد:
- **مشتری (`CUSTOMER`):** ورود با OTP پیامکی، جستجو و فیلتر مجموعه‌های فعال، پیمایش ۳۶۰ درجه با Pannellum، انتخاب میز و اسلات، افزودن اقلام دیزاین اختیاری (پرداخت در محل)، پرداخت آنلاین یا با کیف پول داخلی، دریافت رسید تفکیک‌شده، لغو رزرو با بازگشت وجه به کیف پول و ثبت نظر.
- **صاحب مجموعه (`VENUE_OWNER`):** ثبت مجموعه و ساعات کاری، ساخت فضا و آپلود تصویر ۳۶۰ درجه، جای‌گذاری پین میزها روی نمایشگر Pannellum، تعریف اقلام دیزاین، مسدودسازی دستی بازه‌های زمانی میز (`BlockedSlot`)، پیگیری رزروها و اعلان‌ها و خرید یا تمدید اشتراک.
- **ادمین پلتفرم (`ADMIN`):** بررسی و تایید/رد مجموعه‌ها با ثبت دلیل، مدیریت پلن‌های اشتراک و فعال‌سازی دستی، گزارش‌گیری مالی (`FR-40`)، پالایش نظرات و ممیزی جدول‌های مالی در پنل Django Unfold فارسی.

---

## ۲. معماری سیستم و پشته فناوری

پروژه به صورت یک **Modular Monolith** در بک‌اند با ۹ اپلیکیشن دامنه مستقل و یک فرانت‌اند جداگانه مبتنی بر Next.js App Router طراحی شده است. وابستگی بین اپ‌های بک‌اند یک‌طرفه و به سمت لایه‌های پایه (`core/` و `apps/accounts/`) جریان دارد. تمام منطق کسب‌وکار در فایل `services.py` هر اپ متمرکز است و لایه API (`api.py`) صرفاً احراز هویت، اعتبارسنجی اسکیما و فراخوانی سرویس‌ها را انجام می‌دهد.

### پشته فناوری
- **بک‌اند:** Python 3.14، Django 5.2 LTS، Django Ninja (OpenAPI 3.1)، Django Unfold Farsi (`unfold_farsi`)
- **پایگاه داده و کش:** PostgreSQL 16 (`postgres:16-alpine`) به عنوان مرجع انحصاری وضعیت رزرو و قفل‌ها؛ Redis 8 برای OTP، صف Celery و کش متادیتای غیرحساس
- **پردازش غیرهمزمان:** Celery Worker و Celery Beat (تبدیل تصاویر ۳۶۰ درجه با Pillow به WebP، ارسال پیامک و کارهای دوره‌ای)
- **فرانت‌اند:** Next.js 16 (App Router)، TypeScript، Tailwind CSS 4، Pannellum 2.5.7

### نمودار معماری سیستم

```mermaid
flowchart LR
    Client["Browser / Mobile Web (Next.js 16 + Pannellum 2.5.7)"]
    NextSSR["Next.js App Server (Customer / Owner / Admin UI)"]
    API["Django 5.2 + Django Ninja API (/api/v1/)"]
    Admin["Django Unfold Farsi Admin (/admin/)"]
    PG[("PostgreSQL 16 (Source of Truth + Row Locks)")]
    Redis[("Redis 8 (OTP + Celery Broker)")]
    Celery["Celery Worker & Beat (Pillow WebP + Periodic Tasks)"]
    Media[("Media Storage (4K WebP + 512x256 LQIP)")]
    SMS["SMS.ir Gateway"]
    IPG["Iranian Payment Gateway (Shaparak / Zarinpal / Sandbox)"]

    Client --> NextSSR
    Client --> API
    NextSSR --> API
    Client --> Admin
    API --> PG
    API --> Redis
    API --> SMS
    API --> IPG
    Admin --> PG
    Redis --> Celery
    Celery --> PG
    Celery --> Media
    API --> Media
```

### نمودار توالی قفل اتمیک رزرو و پرداخت (`ARCH-001`، `ARCH-002`، `ADR-006`)

```mermaid
sequenceDiagram
    participant C as Customer UI
    participant API as Ninja API
    participant SVC as Booking & Billing Services
    participant DB as PostgreSQL
    participant IPG as Payment Gateway

    C->>API: POST /api/v1/bookings/initiate
    API->>SVC: create_booking_lock()
    SVC->>DB: BEGIN atomic + SELECT TablePin FOR UPDATE
    DB-->>SVC: Row lock acquired (lazy expire stale locks)
    SVC->>DB: INSERT Booking (PENDING_PAYMENT, lock 10m) + COMMIT
    DB-->>SVC: Booking created
    SVC-->>C: 201 Created (countdown 10m)

    C->>API: POST /api/v1/billing/payments/initiate
    API->>SVC: initiate_payment() (outside DB lock)
    SVC->>IPG: Request payment token (table fee only)
    IPG-->>SVC: Authority + Redirect URL
    SVC-->>C: Redirect to Gateway

    C->>IPG: Complete payment
    IPG-->>C: Redirect to /bookings/callback
    C->>API: Verify callback
    API->>SVC: verify_and_confirm()
    SVC->>IPG: Server-to-server verify (exact amount)
    IPG-->>SVC: SUCCESS
    SVC->>DB: BEGIN atomic + SELECT TablePin FOR UPDATE
    alt Slot still held or free
        SVC->>DB: Transition Booking -> CONFIRMED + COMMIT
        SVC-->>C: Split Receipt (online fee + in-person add-ons)
    else Late callback & slot taken by another booking
        SVC->>DB: Keep EXPIRED + flag tx.refund_required=True + COMMIT
        SVC-->>C: Bank refund required notice (no double-booking)
    end
```

---

## ۳. گاردریل‌های معماری، قوانین کسب‌وکار و تصمیمات معماری (ADRs)

### گاردریل‌های غیرقابل نقض معماری (`ARCH-001` تا `ARCH-006`)
- **`ARCH-001`:** هیچ View در Django Ninja مستقیماً رزرو نمی‌سازد و درگاه پرداخت را صدا نمی‌زند؛ تمام جریان‌ها از `services.py` عبور می‌کنند.
- **`ARCH-002`:** هیچ کوئری خام SQL و هیچ نوشتن مؤثر بر ظرفیت خارج از `transaction.atomic()` همراه با `select_for_update()` انجام نمی‌شود. قفل رزرو در سطح پایگاه داده و با اعتبار ۱۰ دقیقه‌ای است.
- **`ARCH-003`:** هیچ پردازش سنگین تصویری در چرخه Request/Response اجرا نمی‌شود؛ تبدیل پانوراما به WebP (`<= 4096x2048`) و ساخت thumbnail (`512x256`) در Celery انجام می‌شود.
- **`ARCH-004`:** وضعیت خالی یا پر بودن اسلات‌ها و قفل‌ها هرگز کش نمی‌شود؛ PostgreSQL تنها مرجع معتبر ظرفیت است.
- **`ARCH-005`:** درگاه آنلاین فقط هزینه رزرو میز (سهم پلتفرم) را دریافت می‌کند؛ هزینه اقلام دیزاین در رسید به عنوان «قابل پرداخت حضوری» ثبت می‌شود.
- **`ARCH-006`:** هیچ تاریخ جلالی یا زمان محلی در پایگاه داده ذخیره نمی‌شود؛ تمام زمان‌ها به صورت UTC (`timezone.now()`) ذخیره و در لایه نمایش با `core/jalali.py` به جلالی تبدیل می‌شوند.

### قوانین کلیدی کسب‌وکار (`BR-01` تا `BR-08`)
- **`BR-01` و `BR-02`:** طول هر اسلات دقیقاً ۹۰ دقیقه است و پس از آن ۳۰ دقیقه بافر نظافت روی همان میز اعمال می‌شود (چرخه کامل ۱۲۰ دقیقه).
- **`BR-03`:** رزرو یک اسلات فقط زمانی مجاز است که حداقل ۲۴ ساعت تا زمان شروع آن باقی مانده باشد.
- **`BR-04`:** پرداخت آنلاین شامل ۱۰۰ درصد هزینه رزرو میز است و هزینه اقلام دیزاین در محل به مجموعه پرداخت می‌شود.
- **`BR-05` و `BR-06`:** لغو رزرو فقط تا ۳۶ ساعت پیش از شروع اسلات مجاز است و ۱۰۰ درصد هزینه رزرو میز صرفاً به کیف پول داخلی (غیرقابل برداشت نقدی و قابل مصرف در رزروهای بعدی) بازگردانده می‌شود.
- **`BR-07`:** نمایش عمومی و امکان رزرو یک مجموعه منوط به تایید ادمین و داشتن اشتراک فعال است.
- **`BR-08`:** پس از انقضای اشتراک، پروفایل مجموعه از جستجوی عمومی پنهان می‌شود اما رزروهای تاییدشده قبلی همچنان معتبر و قابل مشاهده باقی می‌مانند.

### تصمیمات معماری ثبت‌شده (ADRs)
- **[ADR-005: مالکیت دامنه Space و سیاست حذف TablePin](adr/0005-space-ownership.md):** مدل `Space` به صورت رسمی در `apps/panoramas` نگهداری می‌شود تا جریان وابستگی یک‌طرفه به `apps/venues` حفظ شود و از وابستگی چرخه‌ای جلوگیری گردد. همچنین رابطه `Booking.table_pin` با `on_delete=models.PROTECT` تعریف شده است؛ میزهایی که سابقه رزرو دارند به جای حذف فیزیکی، از طریق `is_active = False` غیرفعال می‌شوند.
- **[ADR-006: سیاست بازگشت دیرهنگام درگاه پرداخت و بازبینی اتمیک اسلات](adr/0006-late-payment-callback-policy.md):** اگر تایید بانک پس از اتمام قفل ۱۰ دقیقه‌ای برسد، سرویس تایید پس از احراز پرداخت در سرور درگاه، مجدداً با قفل ردیف `TablePin` وضعیت اسلات را بررسی می‌کند. اگر اسلات هنوز آزاد باشد (حتی با وضعیت `EXPIRED`) رزرو تایید می‌شود؛ اگر توسط کاربر دیگری تصرف شده باشد، از رزرو مضاعف جلوگیری شده و تراکنش با `refund_required = True` برای بازگشت وجه به کارت بانکی ثبت می‌شود (و هرگز به کیف پول بسته منتقل نمی‌گردد).

---

## ۴. نمای کلی پیاده‌سازی

### اپلیکیشن‌های بک‌اند (`apps/`)
تمام ۹ اپلیکیشن دامنه به همراه روترهای نسخه ۱ در `config/api.py` تحت پیشوند `/api/v1/` ثبت شده‌اند:

| اپلیکیشن | مسیر API | مسئولیت اصلی |
| :--- | :--- | :--- |
| `accounts` | `/api/v1/auth` | مدل کاربر، ارسال و تایید OTP پیامکی (SMS.ir + محدودیت نرخ Redis)، نقش‌های کاربری و احراز هویت |
| `venues` | `/api/v1/venues` | پروفایل مجموعه، ساعات کاری، اقلام دیزاین، جریان بررسی ادمین، پلن‌ها و اشتراک‌های مجموعه |
| `panoramas` | `/api/v1/panoramas` و `/api/v1/spaces` | مدیریت فضاها (`Space`)، آپلود و پردازش غیرهمزمان WebP در Celery و مدیریت پین‌های ۳۶۰ درجه (`TablePin`) |
| `scheduling` | `/api/v1/scheduling` | موتور تولید اسلات ۹۰+۳۰ دقیقه، پشتیبانی از ساعات عبوری از نیمه‌شب، قانون ۲۴ ساعت و مسدودسازی دستی (`BlockedSlot`) |
| `bookings` | `/api/v1/bookings` | قفل اتمیک ۱۰ دقیقه‌ای، ماشین وضعیت رزرو، لغو تا ۳۶ ساعت قبل، تکمیل خودکار رزرو و رسید تفکیک‌شده |
| `billing` | `/api/v1/billing` | ارتباط با درگاه پرداخت، بررسی Idempotency، تایید سمت سرور، گزارش مالی ادمین (`FR-40`) و پرداخت اشتراک |
| `wallets` | `/api/v1/wallets` | کیف پول یک‌سویه و ممیزی‌شده با قید غیرمنفی در پایگاه داده (`CheckConstraint` + `select_for_update`) |
| `reviews` | `/api/v1/reviews` | ثبت نظر برای رزروهای تکمیل‌شده (`BR-09`)، محاسبه میانگین امتیاز و پالایش ادمین (`BR-13`) |
| `notifications` | `/api/v1/notifications` | اعلان‌های درون‌برنامه‌ای برای رویدادهای رزرو و تایید/رد مجموعه |

### مشخصات و قرارداد API
- توسعه سامانه در ۲۲ بسته مشخصات و پیاده‌سازی (`specs/001-booking-lock` تا `specs/022-backend-minors-3`) پیش رفته است.
- قرارداد API در فایل `api/openapi.snapshot.json` قفل شده و با اسکریپت `./check-contract.sh` در برابر خروجی زنده Django Ninja کنترل می‌شود تا از تغییرات شکسته‌کننده ناخواسته جلوگیری شود.
- خطاهای دامنه از طریق زیرکلاس‌های `core.exceptions.DomainError` و با قالب یکسان `{"error_code", "message", "details"}` بازگردانده می‌شوند.

### پنل‌های فرانت‌اند (`frontend/src/app/`)
- **بخش مشتری:** صفحه اصلی (`/`)، ورود (`/login`)، فهرست و فیلتر مجموعه‌ها (`/venues`)، نمایشگر ۳۶۰ درجه و رزرو (`/venues/[slug]`)، بازگشت از درگاه و رسید تفکیک‌شده (`/bookings/callback`) و پنل رزروها و کیف پول (`/my-bookings`).
- **بخش صاحب مجموعه:** پیشخوان (`/owner`)، ثبت مجموعه جدید (`/owner/venues/new`)، داشبورد مجموعه شامل پروفایل، ساعات کاری، دیزاین، مسدودسازی دستی، رزروها و اشتراک (`/owner/venues/[id]`)، ویرایشگر پانوراما و پین میز (`/owner/venues/[id]/spaces/[spaceId]`) و بازگشت پرداخت اشتراک (`/owner/subscriptions/callback`).
- **بخش ادمین:** داشبورد (`/admin`)، بررسی مجموعه‌ها (`/admin/venues` و `/admin/venues/[id]`)، مدیریت اشتراک‌ها (`/admin/subscriptions`)، گزارش مالی (`/admin/financial-report`) و مدیریت نظرات (`/admin/reviews`).

---

## ۵. شواهد کیفیت، امنیت، عملکرد و پذیرش

### اسپایک‌های فنی تاییدشده
- **اسپایک همزمانی قفل رزرو روی PostgreSQL (`specs/001-booking-lock/spike-t014.md`):**
  - اجرای **۲۵۰ تراکنش همزمان** در ۴۰ دور رقابت (رقابت ۵تایی و ۱۰تایی در لایه سرویس و ۵تایی در لایه کامل HTTP API) روی PostgreSQL 16.15.
  - نتیجه: **صفر رزرو مضاعف**، **صفر Deadlock**، دقیقاً ۱ برنده در هر دور و بازگشت قطعی خطای `409 SLOT_ALREADY_RESERVED` برای درخواست‌های بازنده.
  - زمان پاسخ در رقابت ۵تایی سرویس: `p50 = 55.26ms` و `p95 = 75.76ms`؛ در رقابت ۱۰تایی: `p50 = 100.76ms` و `p95 = 143.12ms`.
  - اعمال سیاست timeout در سطح پایگاه داده (`lock_timeout = 5000ms` و `statement_timeout = 10000ms`).
- **اسپایک عملکرد WebGL و Pannellum 2.5.7 (`specs/004-panoramas/spike-t019.md`):**
  - اجرای **۳۶ آزمون خودکار** روی سه پروفایل (دسکتاپ، موبایل میان‌رده با محدودیت 4x CPU و موبایل اقتصادی با محدودیت 6x CPU).
  - نتیجه: میانگین **59.1 FPS** در شبیه‌سازی موبایل اقتصادی (6x) و **46.6 FPS** در موبایل میان‌رده (4x)، بالاتر از کف ۳۰ فریم بر ثانیه.
  - تایید نقطه بهینه فشرده‌سازی WebP با `PANORAMA_QUALITY = 82` (حجم `1.39 MB`، کیفیت `37.90 dB PSNR`، مصرف حافظه گرافیکی قطعی `32.0 MB` و پیش‌نمایش LQIP `512x256` با حجم `4.6 KB`).

### پوشش تست و دروازه‌های کیفیت
- **تست‌های خودکار بک‌اند:** ۴۸ فایل تست `pytest` در شاخه `apps/` (شامل تست‌های واحد، یکپارچگی، قفل همزمان PostgreSQL، ماشین وضعیت، کیف پول و دسترسی نقش‌ها).
- **تست‌های خودکار فرانت‌اند:** ۲۲ فایل تست `Vitest` در شاخه `frontend/src/`.
- **کنترل‌های ایستا و قرارداد:** بررسی سبک کد با `ruff`، بررسی نوع با `mypy` و تطابق اسکیمای OpenAPI با `./check-contract.sh`.

### گزارش‌های تکمیلی فاز پذیرش (PR #11)
گزارش‌های تفصیلی ارزیابی عملکرد، ممیزی امنیتی و تطابق با SRS در PR #11 به مخزن اضافه شده‌اند:
- گزارش عملکرد سامانه: `docs/performance-report.md`
- گزارش ممیزی امنیتی: `docs/security-audit-report.md`
- گزارش پذیرش و تطابق SRS: `docs/srs-acceptance-report.md`

---

## ۶. استقرار، عملیات و راهنماهای کاربری

### ساختار استقرار و کانتینرسازی
- **`Dockerfile`:** ساخت ایمیج بک‌اند مبتنی بر `python:3.14-slim` و مدیریت بسته `uv` همراه با کتابخانه `libmagic1` برای بررسی بایت‌های جادویی فایل‌های آپلودی.
- **`docker-compose.prod.yml`:** اجرای کامل ۵ سرویس تولیدی شامل `db` (`postgres:16-alpine`)، `redis` (`redis:8`)، `web` (Gunicorn با ۳ ورکر)، `worker` (Celery) و `frontend` (Next.js production build). نمونه رشته اتصال پایگاه داده در متغیر محیطی به شکل `postgres://<user>:<password>@db:5432/<dbname>` تنظیم می‌شود و هیچ رمز واقعی در مخزن قرار نمی‌گیرد.
- **`gerdoo.json` و `.github/workflows/deploy.yml`:** پیکربندی استقرار خودکار روی پلتفرم Gerdoo. هنگام push به شاخه `main`، گردش‌کار CI مسیر فایل‌های تغییریافته را بررسی می‌کند و بسته به تغییرات، سرویس بک‌اند (`mizban-api`) و/یا فرانت‌اند (`mizban-web`) را مستقر می‌کند (تغییرات صرفاً مستندات در `docs/` و `specs/` باعث استقرار غیرضروری نمی‌شوند).
- **`docs/settings-checklist.md`:** چک‌لیست تنظیمات محیطی، امنیت کلیدها، سرویس‌های پایه و بررسی سلامت (`/api/v1/healthz`).

### راهنماهای کاربری
راهنماهای گام‌به‌گام برای هر سه نقش کاربری در پوشه `docs/user-guides/` قرار دارند:
- [راهنمای کاربری مشتری](user-guides/customer-guide.md)
- [راهنمای کاربری صاحب مجموعه](user-guides/owner-guide.md)
- [راهنمای کاربری ادمین پلتفرم](user-guides/admin-guide.md)

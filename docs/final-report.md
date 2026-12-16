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

### نمودار موارد کاربرد (`Use Case Diagram`، `UC-01` تا `UC-11`)

```mermaid
flowchart LR
    Guest["مهمان (Guest)"]
    Customer["مشتری (Customer)"]
    Owner["صاحب مجموعه (Venue Owner)"]
    Admin["ادمین پلتفرم (Admin)"]
    SMS["سرویس پیامک (SMS.ir)"]
    IPG["درگاه پرداخت (Shaparak / Zarinpal)"]

    UC01["UC-01: ورود و احراز هویت OTP"]
    UC02["UC-02: جستجو و فیلتر مجموعه‌ها"]
    UC03["UC-03: گشت ۳۶۰ درجه و انتخاب پین میز"]
    UC04["UC-04: انتخاب اسلات، دیزاین و قفل ۱۰ دقیقه‌ای"]
    UC05["UC-05: پرداخت آنلاین یا کیف پول و رسید تفکیک‌شده"]
    UC06["UC-06: لغو رزرو و بازگشت وجه به کیف پول"]
    UC07["UC-07: ثبت نظر برای رزرو تکمیل‌شده"]
    UC08["UC-08: ثبت مجموعه، ارتقای نقش و ویرایش ساعات/سیاست‌ها"]
    UC09["UC-09: آپلود پانوراما ۳۶۰، پین میز، دیزاین و مسدودسازی دستی"]
    UC10["UC-10: بررسی ادمین، اشتراک‌ها و گزارش مالی"]
    UC11["UC-11: پالایش نظرات و اعلان‌های درون‌برنامه‌ای"]

    Guest --> UC01
    Guest --> UC02
    Guest --> UC03

    Customer --> UC01
    Customer --> UC02
    Customer --> UC03
    Customer --> UC04
    Customer --> UC05
    Customer --> UC06
    Customer --> UC07
    Customer --> UC08

    Owner --> UC01
    Owner --> UC08
    Owner --> UC09
    Owner --> UC11

    Admin --> UC10
    Admin --> UC11

    UC01 --> SMS
    UC05 --> IPG
    UC10 --> IPG
```

### نمودار کلاس‌های دامنه (`Class Diagram`)

```mermaid
classDiagram
    class User {
        +int id
        +str phone_number
        +str full_name
        +UserRole role
        +bool is_active
    }
    class Venue {
        +int id
        +str name
        +str slug
        +str city
        +VenueType venue_type
        +bool is_approved
        +VenueReviewStatus review_status
        +ReservationPolicyMode booking_lead_policy
        +int booking_lead_hours
        +ReservationPolicyMode cancellation_policy
        +int cancellation_hours
    }
    class OperatingHours {
        +int weekday
        +time open_time
        +time close_time
        +bool is_closed
    }
    class DesignAddon {
        +int id
        +str name
        +int price_toman
        +str image
        +bool is_active
    }
    class SubscriptionPlan {
        +int id
        +str name
        +int duration_days
        +int price_toman
        +bool is_active
    }
    class VenueSubscription {
        +int id
        +datetime starts_at
        +datetime expires_at
    }
    class Space {
        +int id
        +str name
        +bool is_active
    }
    class PanoramaImage {
        +int id
        +PanoramaStatus status
        +str webp_file
        +str thumbnail_file
        +int width
        +int height
    }
    class TablePin {
        +int id
        +str table_number
        +int capacity
        +float pitch
        +float yaw
        +int reservation_fee_toman
        +bool is_active
    }
    class BlockedSlot {
        +int id
        +datetime start_at
        +datetime end_at
        +str reason
    }
    class Booking {
        +int id
        +BookingStatus status
        +datetime start_at
        +datetime end_at
        +datetime lock_expires_at
        +int amount_online_toman
        +int amount_in_person_toman
        +ReservationPolicyMode cancellation_policy_snapshot
        +int cancellation_hours_snapshot
    }
    class BookingAddon {
        +int id
        +str addon_name_snapshot
        +int unit_price_toman_snapshot
        +int quantity
    }
    class PaymentTransaction {
        +int id
        +int amount_toman
        +PaymentStatus status
        +str idempotency_key
        +bool refund_required
    }
    class SubscriptionPayment {
        +int id
        +int amount_toman
        +PaymentStatus status
        +str idempotency_key
    }
    class Wallet {
        +int id
        +int balance_toman
    }
    class WalletTransaction {
        +int id
        +WalletTransactionType type
        +int amount_toman
        +int balance_after_toman
        +str idempotency_key
    }
    class Review {
        +int id
        +int rating
        +str text
        +bool is_visible
    }
    class Notification {
        +int id
        +NotificationType type
        +bool is_read
    }

    User "1" --> "0..*" Venue : owns
    User "1" --> "0..1" Wallet : has
    User "1" --> "0..*" Booking : makes
    User "1" --> "0..*" Notification : receives
    Venue "1" --> "0..7" OperatingHours : defines
    Venue "1" --> "0..*" DesignAddon : offers
    Venue "1" --> "0..*" VenueSubscription : subscribes
    SubscriptionPlan "1" --> "0..*" VenueSubscription : defines
    Venue "1" --> "0..*" SubscriptionPayment : pays
    SubscriptionPlan "1" --> "0..*" SubscriptionPayment : billed_for
    Venue "1" --> "0..*" Space : contains
    Space "1" --> "0..*" PanoramaImage : displays
    Space "1" --> "0..*" TablePin : hosts
    PanoramaImage "1" --> "0..*" TablePin : anchors
    TablePin "1" --> "0..*" BlockedSlot : blocked_by
    TablePin "1" --> "0..*" Booking : reserved_in
    Booking "1" --> "0..*" BookingAddon : includes
    DesignAddon "0..1" --> "0..*" BookingAddon : referenced_by
    Booking "1" --> "0..*" PaymentTransaction : paid_by
    Booking "1" --> "0..1" Review : rated_by
    Wallet "1" --> "0..*" WalletTransaction : records
    Booking "0..1" --> "0..*" WalletTransaction : triggers
```

### نمودار موجودیت-رابطه پایگاه داده (`Database ERD`)

قیود کلیدی پایگاه داده در سطح PostgreSQL اعمال می‌شوند:
- قید `wallet_balance_non_negative` روی `Wallet` (`balance_toman >= 0`) و تغییرناپذیری ردیف‌های `WalletTransaction` (فقط-افزودنی، `on_delete=PROTECT`).
- قید یکتایی جزئی `unique_active_booking_table_slot_start` روی `(table_pin_id, start_at)` با شرط `status IN ('CONFIRMED', 'PENDING_PAYMENT')` و `on_delete=PROTECT` روی `Booking.table_pin`.
- قید یکتایی `unique_review_per_booking` (رابطه ۱ به ۱ برای هر رزرو تکمیل‌شده) و `review_rating_between_1_and_5`.
- قیدهای محدوده سیاست پویا روی `Venue` (`0 <= booking_lead_hours <= 168` و `0 <= cancellation_hours <= 168`).

```mermaid
erDiagram
    USER ||--o{ VENUE : "owns"
    USER ||--o| WALLET : "has (1:1)"
    USER ||--o{ BOOKING : "places"
    USER ||--o{ NOTIFICATION : "receives"
    USER ||--o{ BLOCKED_SLOT : "creates"
    VENUE ||--o{ OPERATING_HOURS : "has weekday rows"
    VENUE ||--o{ DESIGN_ADDON : "offers"
    VENUE ||--o{ VENUE_SUBSCRIPTION : "holds"
    SUBSCRIPTION_PLAN ||--o{ VENUE_SUBSCRIPTION : "templates"
    VENUE ||--o{ SUBSCRIPTION_PAYMENT : "pays"
    SUBSCRIPTION_PLAN ||--o{ SUBSCRIPTION_PAYMENT : "prices"
    VENUE ||--o{ SPACE : "contains"
    SPACE ||--o{ PANORAMA_IMAGE : "stores"
    SPACE ||--o{ TABLE_PIN : "contains"
    PANORAMA_IMAGE ||--o{ TABLE_PIN : "projects"
    TABLE_PIN ||--o{ BLOCKED_SLOT : "blocks (unique pin+start_at)"
    TABLE_PIN ||--o{ BOOKING : "PROTECT + partial unique lock"
    BOOKING ||--o{ BOOKING_ADDON : "snapshots qty+price"
    DESIGN_ADDON ||--o{ BOOKING_ADDON : "optional FK"
    BOOKING ||--o{ PAYMENT_TRANSACTION : "settles online"
    BOOKING ||--o| REVIEW : "unique_review_per_booking (1:1)"
    WALLET ||--o{ WALLET_TRANSACTION : "append-only (balance>=0)"
    BOOKING ||--o{ WALLET_TRANSACTION : "refund/debit ref"
    PAYMENT_TRANSACTION ||--o{ WALLET_TRANSACTION : "optional ref"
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

### قوانین کلیدی کسب‌وکار (`BR-01` تا `BR-08`) و درخواست تغییر `CR-01`
- **`BR-01` و `BR-02`:** طول هر اسلات دقیقاً ۹۰ دقیقه است و پس از آن ۳۰ دقیقه بافر نظافت روی همان میز اعمال می‌شود (چرخه کامل ۱۲۰ دقیقه).
- **`BR-03` (مبنای SRS و ارتقا در `CR-01`):** در مشخصات اولیه فاز ۱، پیش‌رزرو حداقل ۲۴ ساعت پیش از شروع اسلات بود. در `CR-01` (PR #13، فایل `core/policy.py`) این قانون به سیاست پویای قابل تنظیم در سطح هر مجموعه ارتقا یافت (`HOURS_BEFORE` بین ۰ تا ۱۶۸ ساعت یا `PREVIOUS_MIDNIGHT` تا ساعت ۰۰:۰۰ به وقت تهران در روز اسلات).
- **`BR-04`:** پرداخت آنلاین شامل ۱۰۰ درصد هزینه رزرو میز است و هزینه اقلام دیزاین در محل به مجموعه پرداخت می‌شود.
- **`BR-05` و `BR-06` (مبنای SRS و ارتقا در `CR-01`):** در مبنای SRS، لغو رزرو تا ۳۶ ساعت پیش از شروع اسلات با بازپرداخت ۱۰۰ درصد به کیف پول داخلی مجاز بود. در `CR-01` (PR #13) مهلت لغو نیز به ازای هر مجموعه قابل تنظیم شد و هنگام ثبت رزرو در فیلدهای `cancellation_policy_snapshot` و `cancellation_hours_snapshot` روی رکورد `Booking` ذخیره می‌شود تا تغییر بعدی تنظیمات مجموعه به رزروهای قبلی آسیب نزند. بازپرداخت همچنان ۱۰۰ درصد هزینه رزرو میز و صرفاً به کیف پول داخلی (غیرقابل برداشت نقدی و قابل مصرف در رزروهای بعدی) است.
- **`BR-07`:** نمایش عمومی و امکان رزرو یک مجموعه منوط به تایید ادمین و داشتن اشتراک فعال است.
- **`BR-08`:** پس از انقضای اشتراک، پروفایل مجموعه از جستجوی عمومی پنهان می‌شود اما رزروهای تاییدشده قبلی همچنان معتبر و قابل مشاهده باقی می‌مانند.

#### درخواست تغییر ثبت‌شده (`CR-01`، بخش ۳.۴ گزارش فاز ۱)
- **شناسه و مرجع:** `CR-01` (پیاده‌سازی‌شده در PR #13، ماژول `core/policy.py` و مدل‌های `Venue` و `Booking`).
- **دلیل تغییر:** در بررسی عملیاتی کافه‌ها مشخص شد برخی مجموعه‌ها برای رزروهای همان روز یا روز قبل به سیاست‌های متفاوت از ۲۴ ساعت و ۳۶ ساعت ثابت نیاز دارند.
- **دامنه پیاده‌سازی:** افزودن `ReservationPolicyMode` با دو حالت `HOURS_BEFORE` (مقدار `0..168` ساعت پیش از شروع اسلات، با پیش‌فرض کد ۱۲ ساعت و قابلیت تنظیم به ۲۴ و ۳۶ ساعت یا هر مقدار مجاز) و `PREVIOUS_MIDNIGHT` (تا ساعت `00:00` به وقت `Asia/Tehran` در روز اسلات با تبدیل به UTC آگاه مطابق `ARCH-006`). تمام محاسبات صرفاً در UTC انجام می‌شوند و اسنپ‌شات سیاست لغو روی هر `Booking` قفل می‌شود.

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

### مستندات آزمون‌های بحرانی (`TC-01` تا `TC-12`، صفحات ۴۷ تا ۴۹ گزارش فاز ۱)

| شناسه | سناریوی آزمون بحرانی | نیازمندی / قانون | تست خودکار متناظر | نتیجه تاییدشده |
| :--- | :--- | :--- | :--- | :--- |
| `TC-01` | ارسال هم‌زمان ۱۰۰ درخواست رزرو برای یک میز و اسلات واحد | `FR-13`, `NFR-15`, `ARCH-002` | `apps/bookings/tests/test_concurrency_spike.py::test_100_requests_single_slot_burst_exactly_one_winner_and_99_conflicts` (PR #16) | در ۱۰ راند روی PostgreSQL 16: `1000 requests \| 10 winners \| 990 conflicts \| 0 deadlocks \| 0 errors \| p95=775.51ms` |
| `TC-02` | تولید دو اسلات متوالی با بافر نظافت ۳۰ دقیقه‌ای | `FR-10`, `BR-02` | `apps/scheduling/tests/test_slot_rules.py::test_slots_are_90_minutes_with_30_minute_buffer` | پاس (چرخه ۱۲۰ دقیقه‌ای بدون هم‌پوشانی) |
| `TC-03` | طول دقیق ۹۰ دقیقه‌ای هر اسلات رزرو | `BR-01` | `apps/scheduling/tests/test_slot_rules.py::test_slots_are_90_minutes_with_30_minute_buffer`, `apps/bookings/tests/test_booking_models.py` | پاس (`end_at - start_at == 90m` و قید `booking_end_after_start`) |
| `TC-04` | لغو رزرو در مرز زمانی سیاست لغو (۳۶ ساعت مبنای SRS / سیاست پویای `CR-01`: دقیقاً روی مرز مجاز و بازگشت به کیف پول، یک دقیقه بعد رد با `409`) | `FR-21`, `NFR-14`, `BR-05`, `CR-01` | `apps/bookings/tests/test_cancellation.py::test_boundary_cancellation_exactly_12h_ahead_allowed_and_refunds`, `test_boundary_cancellation_11h59m_ahead_rejected_with_window_error` | پاس (مرز دقیق مجاز با واریز ۱۰۰٪ به کیف پول؛ ۱ دقیقه پس از مرز خطای `409`) |
| `TC-05` | تکرار درخواست مالی با `idempotency_key` یکسان (پرداخت، بازگشت درگاه و لغو تکراری) | `FR-16`, `FR-21`, `NFR-16` | `apps/billing/tests/test_payment_gateway.py::test_initiate_payment_idempotency_returns_existing`, `test_verify_payment_idempotent_replay`, `apps/bookings/tests/test_cancellation.py::test_double_cancellation_is_idempotent`, `apps/wallets/tests/test_wallet_ledger.py::test_duplicate_credit_with_same_idempotency_key_is_safe` | پاس (دقیقاً یک تراکنش مالی و صفر واریز یا برداشت تکراری) |
| `TC-06` | بازگشت تراکنش (Rollback) در خطا و حفظ سازگاری موجودی کیف پول | `FR-17`, `NFR-16`, `TD-005` | `apps/wallets/tests/test_wallet_ledger.py::test_debit_exceeding_balance_raises_error_and_leaves_ledger_untouched`, `test_db_check_constraint_prevents_negative_wallet_balance`, `test_ledger_entries_are_append_only_cannot_be_updated_or_deleted` | پاس (موجودی منفی در سطح سرویس و DB مسدود؛ دفترکل فقط-افزودنی) |
| `TC-07` | رد آپلود پانورامای نامعتبر با پیام خطای فارسی و صفر فایل باقی‌مانده روی دیسک | `FR-29`, `NFR-30` | `apps/panoramas/tests/test_panorama_upload_api.py::test_upload_decompression_bomb_rejected`, `test_upload_failure_cleanup_deletes_orphaned_file` | پاس (بررسی magic bytes، سقف ۲۰ مگابایت، پاک‌سازی فایل یتیم در خطا) |
| `TC-08` | دقت رفت‌وبرگشت مختصات کروی پین (`pitch`/`yaw`) زیر `0.01°` مستقل از تغییر اندازه صفحه | `FR-31`, `NFR-18` | `apps/panoramas/tests/test_table_pins_api.py::test_create_pin_pitch_bounds`, `test_create_pin_yaw_bounds`, `frontend/src/lib/__tests__/panorama.test.ts` | پاس (ذخیره `FloatField` دقیق در بازه `[-90, 90]` و `[-180, 180]` بدون تغییر در resize) |
| `TC-09` | مسدودسازی دسترسی نقش غیرمجاز/IDOR (`403`/`404`) و نادیده‌گرفتن Mass Assignment فیلد `is_approved` | `FR-04`, `NFR-29` | `apps/accounts/tests/test_security_audit_t030.py::test_role_enforcement_blocks_cross_role_access`, `test_cross_user_idor_probes_rejected`, `apps/venues/tests/test_owner_api.py::test_owner_cannot_self_approve_venue_via_update` | پاس (`401`/`403`/`404` قطعی و رد فیلدهای اضافی با `422`) |
| `TC-10` | مدیریت ایمن قطعی سرویس پیامک یا درگاه پرداخت همراه با timeout و ثبت وضعیت خطا | `FR-01`, `FR-16`, `NFR-31` | `apps/billing/tests/test_payment_gateway.py::test_gateway_timeout_during_initiate_marks_timeout`, `test_verify_gateway_timeout_marks_timeout`, `apps/accounts/tests/test_otp.py::test_sms_sender_factory_and_console_debug_guard` | پاس (بدون کرش یا قفل ماندن تراکنش؛ ثبت وضعیت `TIMEOUT`/`FAILED`) |
| `TC-11` | آزاد شدن میز پس از انقضای قفل ۱۰ دقیقه‌ای بدون نیاز به کارگر پس‌زمینه (Lazy Expiry) | `FR-18`, `TD-004` | `apps/bookings/tests/test_booking_api.py::test_expired_lock_frees_slot_for_another_customer`, `apps/bookings/tests/test_booking_models.py::test_expired_booking_does_not_block_rebooking` | پاس (انقضای تنبل داخل `select_for_update()`، آزادسازی فوری میز) |
| `TC-12` | صفر نشت شماره تماس مشتری در پاسخ‌های عمومی و فهرست نظرات (نمایش شماره فقط برای مالک در رزرو تاییدشده طبق `BR-13`) | `NFR-28`, `BR-13` | `apps/reviews/tests/test_reviews.py::test_public_venue_reviews_privacy_no_pii_or_internal_fields`, `apps/accounts/tests/test_security_audit_t030.py::test_privacy_no_phone_or_otp_leak_in_responses_and_logs` | پاس (صفر افشای PII در کاتالوگ عمومی، نظرات و لاگ‌ها) |

#### خروجی واقعی اجرای تست‌ها
خروجی زیر از اجرای مستقیم مجموعه تست‌های بدون وابستگی به Redis/PostgreSQL در شاخه کاری (`uv run pytest`) به دست آمده است:

```text
$ uv run pytest apps/scheduling/tests/test_slot_rules.py apps/bookings/tests/test_cancellation.py apps/bookings/tests/test_booking_models.py apps/wallets/tests/test_wallet_ledger.py apps/billing/tests/test_payment_gateway.py apps/reviews/tests/test_reviews.py -k "not concurrency_race" -q
........................................................................ [ 62%]
...........................................                              [100%]
115 passed, 2 deselected in 3.64s
```

تست‌های هم‌زمانی (`TC-01` و تست‌های `concurrency_race`) و تست‌های وابسته به Redis روی `postgres:16-alpine` و `redis:8` در CI و PR #16 اجرا و تایید شده‌اند:

```text
TC-01 (10 rounds x 100 concurrent requests on PostgreSQL 16):
1000 requests | 10 winners | 990 conflicts | 0 deadlocks | 0 errors | p95=775.51ms
```

### نگاشت معیارهای هفت‌گانه کیفیت درس و نیازمندی‌های غیرکارکردی (`NFR-01` تا `NFR-33`، صفحه ۴۹ گزارش فاز ۱)

| معیار کیفیت | شناسه‌های NFR | شواهد عینی و اندازه‌گیری‌شده در پروژه |
| :--- | :--- | :--- |
| **۱. کاربردپذیری (Usability)** | `NFR-01` تا `NFR-06` | رابط کاربری کاملاً فارسی و راست‌به‌چپ با تقویم جلالی؛ تفکیک ۳ وضعیت پین روی نمای ۳۶۰ درجه (`آزاد`، `رزروشده`، `مسدود`) و اهداف لمسی حداقل `44x44px` در موبایل (PR #14)؛ جریان انتخاب تعداد و تصویر اقلام دیزاین و ارتقای خودخدمت مشتری به مالک با دکمه «ثبت کافه من» (PR #15). |
| **۲. کارایی (Efficiency)** | `NFR-07` تا `NFR-12` | بنچمارک بک‌اند بدون N+1 (`GET /api/v1/venues/` در ۱ کوئری با `p95=13.20ms`، تولید اسلات زیر `0.15ms`)؛ آزمون بار ۵۰ کاربر هم‌زمان با `scripts/load_test.py` (PR #16)؛ نمایشگر ۳۶۰ درجه با میانگین `59.1 FPS` در موبایل اقتصادی و `46.6 FPS` در موبایل میان‌رده؛ حجم ایمیج Docker بک‌اند `176 MB` (کمتر از سقف `200 MB`، PR #16). |
| **۳. دقت (Accuracy)** | `NFR-13` تا `NFR-18` | محاسبه تمام مبالغ با عدد صحیح تومان (صفر float مالی)؛ نگهداری تمام زمان‌ها به صورت UTC آگاه (`ARCH-006`)؛ مرز دقیق سیاست لغو (`TC-04`)؛ صفر رزرو مضاعف در ۱۰۰۰ درخواست هم‌زمان (`TC-01`، PR #16)؛ Idempotency کامل در پرداخت و کیف پول (`TC-05`، `TC-06`)؛ دقت کروی پین زیر `0.01°` (`TC-08`). |
| **۴. نگهداری‌پذیری (Maintainability)** | `NFR-19` تا `NFR-21` | معماری Modular Monolith با ۹ اپلیکیشن دامنه و وابستگی یک‌طرفه؛ تفکیک کامل `api.py` و `services.py` (`ARCH-001`)؛ ثبت تصمیمات معماری (`ADR-005`، `ADR-006`) و درخواست تغییر (`CR-01`)؛ قفل قرارداد OpenAPI با `./check-contract.sh`. |
| **۵. استفاده مجدد (Reusability)** | `NFR-22` | لایه مشترک `core/` شامل `core/policy.py`، `core/jalali.py`، `core/exceptions.py` و `core/pagination.py`، الگوی Adapter برای درگاه پرداخت (`apps/billing/gateways/`) و سرویس پیامک (`apps/accounts/sms.py`)، و کامپوننت‌های مشترک فرانت‌اند در `frontend/src/components/`. |
| **۶. خوانایی (Readability)** | `NFR-23` تا `NFR-24` | رعایت یکپارچه سبک کد و تایپ‌هینت با `ruff check .` (صفر خطا) و `mypy .` روی تمام فایل‌های منبع پایتون (صفر خطا)، همراه با TypeScript strict در فرانت‌اند و نام‌گذاری یکسان دامنه‌ای. |
| **۷. آزمون‌پذیری (Testability)** | `NFR-25` تا `NFR-26` | پوشش تست خودکار با بیش از ۴۸ فایل `pytest` در بک‌اند و ۲۲ فایل `Vitest` در فرانت‌اند، امکان اجرای مستقل درگاه آزمایشی (Sandbox) و تفکیک تست‌های واحد، یکپارچگی، امنیت و هم‌زمانی PostgreSQL. |
| **امنیت، قابلیت اطمینان و سازگاری** | `NFR-27` تا `NFR-33` | احراز هویت نشست HttpOnly/CSRF، هش SHA-256 برای OTP با محدودیت نرخ Lua در Redis، پاک‌سازی PII در لاگ و Sentry (`docs/security-audit-report.md`)، اعتبارسنجی magic bytes در آپلود پانوراما، تحمل قطعی سرویس بیرونی (`TC-10`) و سازگاری WebGL با fallback در موبایل و دسکتاپ. |

#### جدول ثبت ارزیابی کاربردپذیری حضوری (آماده تکمیل برای اهداف `O-2` و `O-3`)
برای ثبت زمان‌بندی واقعی کاربران آزمایشی در جلسه ارائه نهایی (هدف `O-2`: تکمیل اولین رزرو مشتری زیر ۳ دقیقه؛ هدف `O-3`: راه‌اندازی اولیه کافه توسط مالک زیر ۱۵ دقیقه):

| ردیف | کد شرکت‌کننده | نقش آزمایشی | سناریو و هدف | زمان اندازه‌گیری‌شده (دقیقه:ثانیه) | نتیجه (`Pass / Fail`) | یادداشت و مشاهده کلیدی |
| :---: | :--- | :--- | :--- | :---: | :---: | :--- |
| ۱ | `U-01` | مشتری | `O-2`: جستجو، انتخاب میز ۳۶۰ درجه و پرداخت (< ۳ دقیقه) | `__:__` | `___` | |
| ۲ | `U-02` | مشتری | `O-2`: جستجو، انتخاب میز ۳۶۰ درجه و پرداخت (< ۳ دقیقه) | `__:__` | `___` | |
| ۳ | `U-03` | مشتری | `O-2`: جستجو، انتخاب میز ۳۶۰ درجه و پرداخت (< ۳ دقیقه) | `__:__` | `___` | |
| ۴ | `O-01` | صاحب مجموعه | `O-3`: ثبت کافه، آپلود پانوراما، پین میز و ساعات کاری (< ۱۵ دقیقه) | `__:__` | `___` | |
| ۵ | `O-02` | صاحب مجموعه | `O-3`: ثبت کافه، آپلود پانوراما، پین میز و ساعات کاری (< ۱۵ دقیقه) | `__:__` | `___` | |

### پوشش تست و دروازه‌های کیفیت
- **تست‌های خودکار بک‌اند:** ۴۸+ فایل تست `pytest` در شاخه `apps/` (شامل تست‌های واحد، یکپارچگی، قفل همزمان PostgreSQL تا ۱۰۰ درخواست موازی در PR #16، ماشین وضعیت، کیف پول و دسترسی نقش‌ها).
- **تست‌های خودکار فرانت‌اند:** ۲۲+ فایل تست `Vitest` در شاخه `frontend/src/`.
- **کنترل‌های ایستا و قرارداد:** بررسی سبک کد با `ruff`، بررسی نوع با `mypy` و تطابق اسکیمای OpenAPI با `./check-contract.sh`.

### گزارش‌های تکمیلی فاز پذیرش (PR #11 تا PR #16)
گزارش‌های تفصیلی ارزیابی عملکرد، ممیزی امنیتی و تطابق با SRS در مخزن نگهداری می‌شوند:
- گزارش عملکرد سامانه (شامل آزمون ۱۰۰ درخواست هم‌زمان و بار ۵۰ کاربره در PR #16): `docs/performance-report.md`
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

# تست‌های بار و هم‌زمانی میزبان (`k6`)

این پوشه شامل اسکریپت‌های استاندارد **[k6](https://k6.io/)** برای بررسی عملکرد، مقاومت و کنترل هم‌زمانی API میزبان است.
> **توجه:** تست‌های واحد، منطق، امنیت و کامپوننت همچنان در `pytest` و `Vitest` باقی می‌مانند و با `k6` جایگزین نمی‌شوند.

## پیش‌نیاز
یا `k6` را نصب کنید:
```powershell
winget install k6 --source winget
```
یا از ایمیج رسمی Docker استفاده کنید (`grafana/k6`).

## اسکریپت‌ها

### ۱) بار خواندنی مسیرهای عمومی (`public-read-load.js`)
بررسی سرعت `GET /api/v1/venues/`، جزئیات مجموعه، فضاها و پانورامای ۳۶۰ درجه زیر فشار تا ۵۰ کاربر هم‌زمان:
```powershell
k6 run -e BASE_URL=http://127.0.0.1:8000 -e VUS=50 load-tests/public-read-load.js
```
متغیرهای اختیاری: `VENUE_SLUG`، `SPACE_ID`، `RAMP_UP`، `STEADY`، `RAMP_DOWN`.

### ۲) رقابت روی قفل رزرو (`booking-lock-spike.js`)
ارسال هم‌زمان ۵۰ درخواست `POST /api/v1/bookings/initiate/` روی **یک میز و یک اسلات مشترک** و بررسی اینکه دقیقاً **۱ درخواست** `201` بگیرد و بقیه بدون خطای `5xx` پاسخ `409` دریافت کنند:
```powershell
k6 run `
  -e BASE_URL=http://127.0.0.1:8000 `
  -e AUTH_TOKEN=<sessionid> `
  -e VENUE_ID=<venue_id> `
  -e TABLE_PIN_ID=<table_pin_id> `
  -e SLOT_DATE=<YYYY-MM-DD> `
  -e SLOT_START_TIME=<HH:MM> `
  -e CONCURRENT_VUS=50 `
  load-tests/booking-lock-spike.js
```
همهٔ متغیرهای `AUTH_TOKEN`، `VENUE_ID`، `TABLE_PIN_ID` (یا `SLOT_ID`)، `SLOT_DATE` و `SLOT_START_TIME` الزامی هستند و در صورت نبودن، اسکریپت قبل از اجرا خطا می‌دهد. `CSRF_TOKEN` اختیاری است (اگر داده نشود از `/api/v1/auth/csrf/` گرفته می‌شود).

### ۳) تست محدودیت نرخ OTP (`otp-ratelimit.js`)
بررسی فعال‌شدن صحیح `429` روی `POST /api/v1/auth/otp/request/` بدون خطای `5xx` (متغیر `PHONE` الزامی است و پیش‌فرض ندارد):
```powershell
k6 run -e BASE_URL=http://127.0.0.1:8000 -e PHONE=<09xxxxxxxxx> -e BURST_REQUESTS=15 load-tests/otp-ratelimit.js
```

## اجرا با Docker (بدون نصب `k6`)
```powershell
docker run --rm -i -v "${PWD}/load-tests:/scripts" grafana/k6 run `
  -e BASE_URL=http://host.docker.internal:8000 `
  /scripts/public-read-load.js
```

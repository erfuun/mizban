# Miz Ban

Two-sided visual table-reservation platform for cafes and restaurants. Customers explore 360-degree panoramas, check live table pin availability, pick a specific table, add optional design items, and reserve a time slot. Venue owners manage spaces, panoramas, table pins, operating hours, blocked slots, and subscriptions. Platform admins approve venues, moderate reviews, manage subscriptions, and inspect financial reports.

## Tech stack

- **Backend.** Django 5.2, Django Ninja, Python 3.12+ managed with `uv`, PostgreSQL 16, Redis 8, Celery and Celery Beat, Django Unfold with `django-unfold-farsi`, and optional S3-compatible media storage via `django-storages`.
- **Frontend.** Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4, Pannellum 2.5.7, and Bun under `frontend/`.

## Repository layout

```text
config/          Django settings (base, development, production), Ninja API router, Celery, URLs
core/            Shared helpers: domain exceptions and error envelope, Jalali conversion, pagination, observability
apps/
  accounts/      Phone-based User model, OTP login via SMS.ir or console/fake sender, role permissions
  venues/        Venues, operating hours, per-venue reservation policies, design add-ons, subscriptions
  panoramas/     Spaces, 360-degree panoramas, table pins, Celery WebP and thumbnail conversion pipeline
  scheduling/    90-minute slot and 30-minute cleaning buffer engine, owner blocked slots
  bookings/      Reservations, 10-minute DB row lock, cancellation, split receipts
  billing/       Payment gateway adapter (sandbox and Zarinpal), payment transactions, idempotent callbacks
  wallets/       Non-withdrawable internal wallet and append-only refund ledger
  reviews/       Post-completion customer ratings, reviews, and admin moderation
  notifications/ In-app notifications for booking and venue lifecycle events
frontend/        Next.js app: venue directory, 360 panorama explorer, booking flow, customer bookings and wallet, owner studio, admin panels
api/             OpenAPI contract snapshot verified against the live schema by check-contract.sh
docs/            User guides (customer, owner, admin), ADRs, performance, security, and SRS acceptance reports
scripts/         Performance benchmark and 50-user load test scripts
specs/           Feature specifications, design docs, and task checklists
```

## Local setup

### Backend

```bash
uv sync
cp .env.example .env
uv run python manage.py migrate
uv run python manage.py runserver
```

Re-run `uv sync` after pulling new commits.

When `DATABASE_URL` is unset, `config.settings.development` falls back to SQLite so `manage.py check` and unit tests can run without external services. Booking concurrency and row-lock tests require PostgreSQL because SQLite does not support `select_for_update()`.

### Frontend

```bash
cd frontend
bun install
bun run dev
```

The frontend proxies API calls to `BACKEND_INTERNAL_URL`, which defaults to `http://127.0.0.1:8000`, and serves on `http://127.0.0.1:3000`.

### Local endpoints

- Web app: `http://127.0.0.1:3000`
- OpenAPI docs: `http://127.0.0.1:8000/api/v1/docs`
- Health check: `http://127.0.0.1:8000/api/v1/healthz`
- Django admin: `http://127.0.0.1:8000/admin/`

## Docker Compose

### Development stack

`docker-compose.yml` starts PostgreSQL 16 on host port `5433` and Redis 8 on port `6379` by default. The `web`, `worker`, and `beat` services sit behind Compose profiles so you can run the backend on the host or inside containers.

Start only PostgreSQL and Redis:

```bash
docker compose up -d
```

Start the full backend stack in containers, including Gunicorn, Celery worker, and Celery Beat:

```bash
cp .env.example .env
docker compose --profile web --profile worker up --build
```

### Production-mode stack

`docker-compose.prod.yml` builds and runs PostgreSQL, Redis, Gunicorn `web`, Celery `worker`, Celery `beat`, and the Next.js `frontend` on port `3000`. `SECRET_KEY` and `ALLOWED_HOSTS` are required in the environment.

```bash
docker compose -f docker-compose.prod.yml up --build -d
docker compose -f docker-compose.prod.yml exec web python manage.py migrate --noinput
```

## Testing and quality checks

### Backend

```bash
uv run ruff check .
uv run mypy .
uv run python manage.py check
uv run pytest
bash check-contract.sh
```

Run with coverage using `uv run pytest --cov --cov-report=term-missing -q`.

### Frontend

```bash
cd frontend
bun run lint
bun run typecheck
bun run test
bun run build
```

## Architecture and business rules

- Business logic lives in each app's `services.py`. Django Ninja views authenticate requests, validate schemas, and call services.
- All timestamps are stored in UTC. Jalali dates exist only at presentation through `core/jalali.py` and `frontend/src/lib/jalali.ts`.
- Money is stored as integer Toman. Online payments charge only the table reservation fee, while design add-ons appear on the split receipt as payable in person.
- Slot availability and 10-minute booking locks are never cached. PostgreSQL is the authority via `transaction.atomic()` and `select_for_update()`.
- Scheduling, cancellation, and refund defaults follow canonical SRS rules `BR-01` through `BR-17`, covering 90-minute slots, 30-minute cleaning buffers, 24-hour booking lead time, and 36-hour cancellation with a 100% refund to the non-withdrawable in-app wallet, with per-venue policy overrides where configured.

Full architectural guardrails, `ARCH-001` through `ARCH-006`, and canonical business rules are documented in [AGENTS.md](AGENTS.md).

## Documentation

- User guides: [Customer](docs/user-guides/customer-guide.md), [Owner](docs/user-guides/owner-guide.md), and [Admin](docs/user-guides/admin-guide.md)
- Verification reports: [SRS acceptance](docs/srs-acceptance-report.md), [Performance](docs/performance-report.md), and [Security audit](docs/security-audit-report.md)
- Reference: [Final project report](docs/final-report.md) and [Settings checklist](docs/settings-checklist.md)

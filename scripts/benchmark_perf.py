"""Performance benchmark script for Miz Ban backend (MIZBAN-68).

Measures real latency (p50/p95/p99), SQL query counts (CaptureQueriesContext),
and peak Python heap allocation (tracemalloc) using zero external dependencies.

Default mode runs against an isolated in-memory SQLite database and LocMemCache
so it can be executed anywhere without live PostgreSQL/Redis services.
Pass ``--use-live-db`` to create and tear down a temporary test database using
the configured ``DATABASE_URL`` (e.g. PostgreSQL in Docker or staging).
"""
from __future__ import annotations

import argparse
import json
import math
import os
import platform
import statistics
import sys
import time
import tracemalloc
from collections.abc import Callable
from dataclasses import asdict, dataclass
from datetime import UTC, date, datetime, timedelta
from datetime import time as dt_time
from pathlib import Path
from typing import Any
from unittest.mock import patch

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


@dataclass(frozen=True)
class BenchmarkResult:
    name: str
    iterations: int
    p50_ms: float
    p95_ms: float
    p99_ms: float
    mean_ms: float
    min_ms: float
    max_ms: float
    sql_queries_per_call: int | None
    notes: str = ""


def percentile(sorted_values: list[float], pct: float) -> float:
    """Compute nearest-rank percentile on an already-sorted non-empty list."""
    if not sorted_values:
        return 0.0
    rank = max(1, math.ceil((pct / 100.0) * len(sorted_values)))
    return sorted_values[min(rank - 1, len(sorted_values) - 1)]


def measure_operation(
    name: str,
    fn: Callable[[], Any],
    *,
    iterations: int,
    warmup: int = 3,
    count_sql: bool = False,
    notes: str = "",
) -> BenchmarkResult:
    """Warm up and benchmark a callable, optionally capturing SQL query count."""
    from django.db import connection
    from django.test.utils import CaptureQueriesContext

    for _ in range(warmup):
        fn()

    sql_count: int | None = None
    if count_sql:
        with CaptureQueriesContext(connection) as ctx:
            fn()
        sql_count = len(ctx)

    samples_ms: list[float] = []
    for _ in range(iterations):
        t0 = time.perf_counter()
        fn()
        samples_ms.append((time.perf_counter() - t0) * 1000.0)

    samples_ms.sort()
    return BenchmarkResult(
        name=name,
        iterations=iterations,
        p50_ms=round(percentile(samples_ms, 50), 3),
        p95_ms=round(percentile(samples_ms, 95), 3),
        p99_ms=round(percentile(samples_ms, 99), 3),
        mean_ms=round(statistics.fmean(samples_ms), 3),
        min_ms=round(samples_ms[0], 3),
        max_ms=round(samples_ms[-1], 3),
        sql_queries_per_call=sql_count,
        notes=notes,
    )


def _bootstrap_django(*, use_live_db: bool) -> dict[str, Any]:
    """Configure Django settings and an isolated test database for benchmarking."""
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.development")
    os.environ.setdefault("SMS_SENDER", "fake")

    if not use_live_db:
        os.environ.pop("DATABASE_URL", None)

    import django
    from django.conf import settings
    from django.test.utils import setup_databases

    django.setup()

    if not use_live_db:
        settings.CACHES = {
            "default": {
                "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
                "LOCATION": "mizban-benchmark-cache",
            }
        }
        db_mode = "in-memory sqlite3 (Django test DB) + LocMemCache"
    else:
        db_mode = f"live-test-db ({settings.DATABASES['default']['ENGINE']})"

    old_config = setup_databases(verbosity=0, interactive=False)
    return {"db_mode": db_mode, "old_config": old_config}


def _check_redis_reachable() -> bool:
    """Return True if the configured Redis instance answers PING quickly."""
    from django.conf import settings

    try:
        import redis as redis_lib

        client = redis_lib.Redis.from_url(
            settings.REDIS_URL,
            socket_connect_timeout=0.25,
            socket_timeout=0.25,
        )
        return bool(client.ping())
    except Exception:
        return False


def _seed_benchmark_data() -> dict[str, Any]:
    """Seed realistic venues, subscriptions, space, pin, booking, add-ons, and payment."""
    from django.contrib.auth import get_user_model

    from apps.accounts.models import UserRole
    from apps.billing.models import PaymentStatus, PaymentTransaction
    from apps.bookings.models import Booking, BookingAddon, BookingStatus
    from apps.panoramas.models import Space, TablePin
    from apps.venues.models import (
        DesignAddon,
        OperatingHours,
        SubscriptionPlan,
        Venue,
        VenueReviewStatus,
        VenueSubscription,
        VenueType,
    )

    user_model = get_user_model()
    now_utc = datetime.now(UTC)

    owner = user_model.objects.create_user(phone="09120007001", role=UserRole.VENUE_OWNER)
    customer = user_model.objects.create_user(phone="09120007002", role=UserRole.CUSTOMER)
    plan = SubscriptionPlan.objects.create(
        name="Benchmark Monthly",
        duration_days=30,
        price_toman=1_500_000,
    )

    # 25 publicly visible venues (approved + active subscription)
    primary_venue: Venue | None = None
    for idx in range(1, 26):
        venue = Venue.objects.create(
            owner=owner,
            name=f"کافه بنچمارک {idx:02d}",
            slug=f"bench-venue-{idx:02d}",
            city="تهران" if idx % 2 == 0 else "اصفهان",
            venue_type=VenueType.CAFE if idx % 3 != 0 else VenueType.RESTAURANT,
            address=f"خیابان ولیعصر، پلاک {idx}",
            description="فضای تست کارایی میزبان",
            is_approved=True,
            review_status=VenueReviewStatus.APPROVED,
        )
        VenueSubscription.objects.create(
            venue=venue,
            plan=plan,
            starts_at=now_utc - timedelta(days=1),
            expires_at=now_utc + timedelta(days=29),
            created_by=owner,
        )
        if primary_venue is None:
            primary_venue = venue

    # 5 hidden venues (unapproved or expired subscription) to exercise BR-07 filter
    for idx in range(1, 6):
        hidden_venue = Venue.objects.create(
            owner=owner,
            name=f"کافه مخفی {idx:02d}",
            slug=f"hidden-venue-{idx:02d}",
            city="تهران",
            venue_type=VenueType.CAFE,
            address=f"خیابان آزادی، پلاک {idx}",
            is_approved=(idx % 2 == 0),
            review_status=VenueReviewStatus.APPROVED if idx % 2 == 0 else VenueReviewStatus.DRAFT,
        )
        if idx % 2 == 0:
            VenueSubscription.objects.create(
                venue=hidden_venue,
                plan=plan,
                starts_at=now_utc - timedelta(days=40),
                expires_at=now_utc - timedelta(days=10),
                created_by=owner,
            )

    assert primary_venue is not None
    OperatingHours.objects.create(
        venue=primary_venue,
        weekday=0,
        open_time=dt_time(9, 0),
        close_time=dt_time(23, 0),
    )
    space = Space.objects.create(venue=primary_venue, name="سالن اصلی", display_order=0)
    pin = TablePin.objects.create(
        venue=primary_venue,
        space=space,
        table_number="B-01",
        capacity=4,
        reservation_fee_toman=120_000,
    )

    addons = [
        DesignAddon.objects.create(venue=primary_venue, title="گل‌آرایی میز", fee=250_000),
        DesignAddon.objects.create(venue=primary_venue, title="شمع‌آرایی", fee=100_000),
        DesignAddon.objects.create(venue=primary_venue, title="کیک تولد کوچک", fee=450_000),
    ]
    total_in_person = sum(addon.fee for addon in addons)

    slot_start = now_utc + timedelta(days=3)
    booking = Booking.objects.create(
        customer=customer,
        venue=primary_venue,
        table_pin=pin,
        start_at=slot_start,
        end_at=slot_start + timedelta(minutes=90),
        status=BookingStatus.CONFIRMED,
        amount_online_toman=pin.reservation_fee_toman,
        amount_in_person_toman=total_in_person,
    )
    for addon in addons:
        BookingAddon.objects.create(
            booking=booking,
            design_addon=addon,
            price_snapshot_toman=addon.fee,
        )

    PaymentTransaction.objects.create(
        booking=booking,
        customer=customer,
        amount_toman=pin.reservation_fee_toman,
        status=PaymentStatus.SUCCESS,
        provider_name="sandbox",
        provider_reference="BENCH-REF-001",
        idempotency_key="bench-idemp-001",
        card_pan_masked="6037-99**-****-1234",
        verified_at=now_utc,
    )

    return {
        "customer": customer,
        "booking": booking,
        "public_venues_count": 25,
        "hidden_venues_count": 5,
    }


class _StubRedisClient:
    def ping(self) -> bool:
        return True


def run_benchmarks(*, iterations: int, slot_iterations: int, use_live_db: bool) -> dict[str, Any]:
    """Execute all Miz Ban backend benchmarks and return structured metrics."""
    boot = _bootstrap_django(use_live_db=use_live_db)
    old_config = boot["old_config"]

    try:
        from django import get_version as django_version
        from django.test import Client

        from apps.bookings.services import get_split_receipt
        from apps.scheduling.services import generate_slots

        fixtures = _seed_benchmark_data()
        client = Client()
        redis_reachable = _check_redis_reachable()

        tracemalloc.start()
        results: list[BenchmarkResult] = []

        # 1. GET /api/v1/healthz
        def _call_healthz() -> None:
            resp = client.get("/api/v1/healthz")
            if resp.status_code != 200:
                raise RuntimeError(f"Expected 200 from /api/v1/healthz, got {resp.status_code}")

        if redis_reachable:
            results.append(
                measure_operation(
                    "GET /api/v1/healthz",
                    _call_healthz,
                    iterations=iterations,
                    count_sql=True,
                    notes="Live Redis ping + SELECT 1",
                )
            )
        else:
            with patch("redis.Redis.from_url", return_value=_StubRedisClient()):
                results.append(
                    measure_operation(
                        "GET /api/v1/healthz",
                        _call_healthz,
                        iterations=iterations,
                        count_sql=True,
                        notes="SQL SELECT 1 live; Redis ping stubbed (local Redis offline)",
                    )
                )

        # 2. generate_slots() deterministic 90+30 slot generation (standard + cross-midnight)
        bench_now = datetime(2026, 6, 1, 8, 0, tzinfo=UTC)
        bench_date = date(2026, 6, 5)

        def _call_generate_slots_standard() -> None:
            slots = generate_slots(
                open_time=dt_time(9, 0),
                close_time=dt_time(23, 0),
                on_date=bench_date,
                now=bench_now,
            )
            if len(slots) != 7:
                raise RuntimeError(f"Expected 7 slots for 09:00-23:00, got {len(slots)}")

        results.append(
            measure_operation(
                "generate_slots() [09:00-23:00]",
                _call_generate_slots_standard,
                iterations=slot_iterations,
                count_sql=False,
                notes="Pure Python; 7 slots (90m + 30m buffer)",
            )
        )

        def _call_generate_slots_midnight() -> None:
            slots = generate_slots(
                open_time=dt_time(18, 0),
                close_time=dt_time(2, 0),
                on_date=bench_date,
                now=bench_now,
            )
            if len(slots) != 4:
                raise RuntimeError(f"Expected 4 slots for 18:00-02:00, got {len(slots)}")

        results.append(
            measure_operation(
                "generate_slots() [18:00-02:00 cross-midnight]",
                _call_generate_slots_midnight,
                iterations=slot_iterations,
                count_sql=False,
                notes="Pure Python; 4 cross-midnight slots",
            )
        )

        # 3. GET /api/v1/venues/ (public venue list)
        def _call_public_venues() -> None:
            resp = client.get("/api/v1/venues/")
            if resp.status_code != 200:
                raise RuntimeError(f"Expected 200 from /api/v1/venues/, got {resp.status_code}")
            payload = resp.json()
            if len(payload) != fixtures["public_venues_count"]:
                raise RuntimeError(
                    f"Expected {fixtures['public_venues_count']} public venues, got {len(payload)}"
                )

        results.append(
            measure_operation(
                "GET /api/v1/venues/",
                _call_public_venues,
                iterations=iterations,
                count_sql=True,
                notes="25 public + 5 hidden venues (BR-07 filter)",
            )
        )

        # 4. get_split_receipt() service call
        booking_id = fixtures["booking"].id
        customer = fixtures["customer"]

        def _call_split_receipt() -> None:
            receipt = get_split_receipt(booking_id, actor=customer)
            if receipt.grand_total_toman != 920_000:
                raise RuntimeError(f"Unexpected grand_total_toman: {receipt.grand_total_toman}")

        results.append(
            measure_operation(
                "get_split_receipt()",
                _call_split_receipt,
                iterations=iterations,
                count_sql=True,
                notes="Confirmed booking + 3 add-ons + SUCCESS payment",
            )
        )

        current_bytes, peak_bytes = tracemalloc.get_traced_memory()
        tracemalloc.stop()

        return {
            "timestamp_utc": datetime.now(UTC).isoformat(),
            "environment": {
                "python": platform.python_version(),
                "django": django_version(),
                "platform": platform.platform(),
                "db_mode": boot["db_mode"],
                "redis_reachable": redis_reachable,
            },
            "memory": {
                "current_kib": round(current_bytes / 1024.0, 2),
                "peak_kib": round(peak_bytes / 1024.0, 2),
                "peak_mib": round(peak_bytes / (1024.0 * 1024.0), 3),
            },
            "results": [asdict(r) for r in results],
        }
    finally:
        if old_config is not None:
            from django.test.utils import teardown_databases

            teardown_databases(old_config, verbosity=0)


def _print_report(report: dict[str, Any]) -> None:
    env = report["environment"]
    mem = report["memory"]

    print("Miz Ban Backend Performance Benchmark (MIZBAN-68)")
    print("=" * 80)
    print(f"Timestamp (UTC): {report['timestamp_utc']}")
    print(f"Python:          {env['python']}")
    print(f"Django:          {env['django']}")
    print(f"Platform:        {env['platform']}")
    print(f"DB/Cache Mode:   {env['db_mode']}")
    print(f"Redis Reachable: {env['redis_reachable']}")
    print(
        f"Python Memory:   current={mem['current_kib']:.2f} KiB, "
        f"peak={mem['peak_kib']:.2f} KiB ({mem['peak_mib']:.3f} MiB)"
    )
    print("-" * 80)
    header = (
        f"{'Operation':<44} {'Iters':>6} {'p50(ms)':>9} {'p95(ms)':>9} "
        f"{'p99(ms)':>9} {'Mean(ms)':>9} {'SQL':>5}"
    )
    print(header)
    print("-" * len(header))
    for item in report["results"]:
        sql_str = "-" if item["sql_queries_per_call"] is None else str(item["sql_queries_per_call"])
        print(
            f"{item['name']:<44} {item['iterations']:>6} {item['p50_ms']:>9.3f} "
            f"{item['p95_ms']:>9.3f} {item['p99_ms']:>9.3f} {item['mean_ms']:>9.3f} {sql_str:>5}"
        )
    print("-" * len(header))
    for item in report["results"]:
        if item["notes"]:
            print(f"  * {item['name']}: {item['notes']}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Run Miz Ban backend performance benchmarks.")
    parser.add_argument(
        "--iterations",
        type=int,
        default=50,
        help="Number of timed iterations for HTTP/DB operations (default: 50).",
    )
    parser.add_argument(
        "--slot-iterations",
        type=int,
        default=500,
        help="Number of timed iterations for pure-Python generate_slots (default: 500).",
    )
    parser.add_argument(
        "--use-live-db",
        action="store_true",
        help="Create/teardown a temporary test DB using DATABASE_URL instead of in-memory SQLite.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Emit raw JSON report instead of the formatted table.",
    )
    args = parser.parse_args()

    report = run_benchmarks(
        iterations=args.iterations,
        slot_iterations=args.slot_iterations,
        use_live_db=args.use_live_db,
    )
    if args.json:
        print(json.dumps(report, indent=2, ensure_ascii=False))
    else:
        _print_report(report)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

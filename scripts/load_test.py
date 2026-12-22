"""50-Concurrent-User Load & Resource Benchmark Script (NFR-10 / NFR-11).

Zero external dependencies beyond the Django backend environment:
- Uses stdlib ``concurrent.futures``, ``threading``, ``time.perf_counter``,
  ``tracemalloc``, and OS process memory/CPU metrics.
- Exercises 50 concurrent workers across:
  1. Read endpoints: ``GET /api/v1/healthz``, ``GET /api/v1/venues/``,
     ``GET /api/v1/scheduling/venues/{id}/slots`` (NFR-10 target: p95 < 500ms).
  2. Write contention: 50 concurrent workers competing on ``create_booking_lock``
     for the same table & slot (NFR-10 target: p95 < 1000ms, 1 winner + 49 conflicts).
- Reports peak Python heap (``tracemalloc``), process RSS, and CPU time (NFR-11).

When ``DATABASE_URL`` is set (or ``--use-live-db`` is passed), creates and tears down
an isolated temporary test database on that server (e.g. PostgreSQL). Otherwise falls
back to a temporary WAL-enabled SQLite file so 50 threads can run safely without live
services.
"""
from __future__ import annotations

import argparse
import ctypes
import json
import math
import os
import platform
import statistics
import sys
import tempfile
import threading
import time
import tracemalloc
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass
from datetime import UTC, datetime, timedelta
from datetime import time as dt_time
from pathlib import Path
from typing import Any
from unittest.mock import patch

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


@dataclass(frozen=True)
class EndpointLoadResult:
    name: str
    workers: int
    total_requests: int
    success_count: int
    error_count: int
    p50_ms: float
    p95_ms: float
    p99_ms: float
    mean_ms: float
    min_ms: float
    max_ms: float
    target_p95_ms: float
    within_target: bool
    notes: str = ""


@dataclass(frozen=True)
class ContentionLoadResult:
    name: str
    workers: int
    winners: int
    conflicts: int
    unexpected_errors: int
    active_db_rows: int
    p50_ms: float
    p95_ms: float
    p99_ms: float
    mean_ms: float
    min_ms: float
    max_ms: float
    target_p95_ms: float
    within_target: bool


def percentile(sorted_values: list[float], pct: float) -> float:
    """Compute nearest-rank percentile on an already-sorted non-empty list."""
    if not sorted_values:
        return 0.0
    rank = max(1, math.ceil((pct / 100.0) * len(sorted_values)))
    return sorted_values[min(rank - 1, len(sorted_values) - 1)]


def _get_process_rss_mib() -> dict[str, float | None]:
    """Return current and peak process RSS in MiB using stdlib only."""
    if sys.platform == "win32":
        class _ProcessMemoryCounters(ctypes.Structure):
            _fields_ = [
                ("cb", ctypes.c_ulong),
                ("PageFaultCount", ctypes.c_ulong),
                ("PeakWorkingSetSize", ctypes.c_size_t),
                ("WorkingSetSize", ctypes.c_size_t),
                ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                ("PagefileUsage", ctypes.c_size_t),
                ("PeakPagefileUsage", ctypes.c_size_t),
            ]

        counters = _ProcessMemoryCounters()
        counters.cb = ctypes.sizeof(counters)
        kernel32 = ctypes.windll.kernel32
        psapi = ctypes.windll.psapi
        kernel32.GetCurrentProcess.restype = ctypes.c_void_p
        psapi.GetProcessMemoryInfo.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ulong]
        psapi.GetProcessMemoryInfo.restype = ctypes.c_int
        handle = kernel32.GetCurrentProcess()
        if psapi.GetProcessMemoryInfo(handle, ctypes.byref(counters), counters.cb):
            return {
                "current_rss_mib": round(counters.WorkingSetSize / (1024.0 * 1024.0), 3),
                "peak_rss_mib": round(counters.PeakWorkingSetSize / (1024.0 * 1024.0), 3),
            }
        return {"current_rss_mib": None, "peak_rss_mib": None}

    try:
        import resource

        usage = resource.getrusage(resource.RUSAGE_SELF)
        # macOS reports bytes; Linux reports KiB
        divisor = (1024.0 * 1024.0) if sys.platform == "darwin" else 1024.0
        peak_mib = round(usage.ru_maxrss / divisor, 3)
        return {"current_rss_mib": peak_mib, "peak_rss_mib": peak_mib}
    except Exception:
        return {"current_rss_mib": None, "peak_rss_mib": None}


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


class _StubRedisClient:
    def ping(self) -> bool:
        return True


def _bootstrap_django(*, use_live_db: bool, force_sqlite: bool) -> dict[str, Any]:
    """Configure Django and an isolated test DB safe for multi-threaded execution."""
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.development")
    os.environ.setdefault("SMS_SENDER", "fake")

    temp_dir: tempfile.TemporaryDirectory[str] | None = None
    has_database_url = bool(os.environ.get("DATABASE_URL"))
    live_mode = (use_live_db or has_database_url) and not force_sqlite

    if not live_mode:
        os.environ.pop("DATABASE_URL", None)

    import django
    from django.conf import settings
    from django.test.utils import setup_databases

    django.setup()

    if not live_mode:
        temp_dir = tempfile.TemporaryDirectory(prefix="mizban-loadtest-")
        sqlite_path = Path(temp_dir.name) / "loadtest.sqlite3"
        default_db = settings.DATABASES["default"]
        default_db["ENGINE"] = "django.db.backends.sqlite3"
        default_db["NAME"] = str(sqlite_path)
        default_db["OPTIONS"] = {"timeout": 30}
        default_db.setdefault("TEST", {})["NAME"] = str(sqlite_path)
        settings.CACHES = {
            "default": {
                "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
                "LOCATION": "mizban-loadtest-cache",
            }
        }
        db_mode = "temp-file sqlite3 (WAL, 30s timeout) + LocMemCache"
    else:
        db_mode = f"live-test-db ({settings.DATABASES['default']['ENGINE']})"

    old_config = setup_databases(verbosity=0, interactive=False)

    if not live_mode:
        from django.db import connection

        with connection.cursor() as cursor:
            cursor.execute("PRAGMA journal_mode=WAL;")
            cursor.execute("PRAGMA busy_timeout=30000;")

    return {
        "db_mode": db_mode,
        "live_mode": live_mode,
        "old_config": old_config,
        "temp_dir": temp_dir,
    }


def _seed_load_data(*, worker_count: int) -> dict[str, Any]:
    """Seed public venues, operating hours, table pin, and distinct customer accounts."""
    from django.contrib.auth import get_user_model

    from apps.accounts.models import UserRole
    from apps.panoramas.models import Space, TablePin
    from apps.venues.models import (
        OperatingHours,
        SubscriptionPlan,
        Venue,
        VenueReviewStatus,
        VenueSubscription,
        VenueType,
    )

    user_model = get_user_model()
    now_utc = datetime.now(UTC)

    owner = user_model.objects.create_user(phone="09120008001", role=UserRole.VENUE_OWNER)
    customers = [
        user_model.objects.create_user(phone=f"0912000{8100 + i:04d}", role=UserRole.CUSTOMER)
        for i in range(worker_count)
    ]
    plan = SubscriptionPlan.objects.create(
        name="Load Test Monthly",
        duration_days=30,
        price_toman=1_500_000,
    )

    primary_venue: Venue | None = None
    for idx in range(1, 26):
        venue = Venue.objects.create(
            owner=owner,
            name=f"کافه تست بار {idx:02d}",
            slug=f"load-venue-{idx:02d}",
            city="تهران" if idx % 2 == 0 else "شیراز",
            venue_type=VenueType.CAFE if idx % 3 != 0 else VenueType.RESTAURANT,
            address=f"خیابان ولیعصر، پلاک {idx}",
            description="داده تست بار هم‌زمان میزبان",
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

    assert primary_venue is not None
    # Seed operating hours for all 7 weekdays so any future date resolves cleanly
    for weekday in range(7):
        OperatingHours.objects.create(
            venue=primary_venue,
            weekday=weekday,
            open_time=dt_time(9, 0),
            close_time=dt_time(23, 0),
        )

    space = Space.objects.create(venue=primary_venue, name="سالن اصلی", display_order=0)
    pin = TablePin.objects.create(
        venue=primary_venue,
        space=space,
        table_number="L-01",
        capacity=4,
        reservation_fee_toman=150_000,
    )

    target_date = (now_utc + timedelta(days=5)).date()
    return {
        "venue_id": primary_venue.pk,
        "pin_id": pin.pk,
        "customer_ids": [u.pk for u in customers],
        "target_date": target_date,
    }


def _run_concurrent_get(
    *,
    name: str,
    url: str,
    workers: int,
    target_p95_ms: float = 500.0,
    notes: str = "",
) -> EndpointLoadResult:
    """Run ``workers`` synchronized concurrent GET requests against ``url``."""
    from django.db import connection
    from django.test import Client

    # Warm up URLconf / Ninja router compilation once before the timed burst
    warmup_client = Client()
    warmup_resp = warmup_client.get(url)
    if warmup_resp.status_code != 200:
        raise RuntimeError(f"Warmup failed for {url}: HTTP {warmup_resp.status_code}")

    barrier = threading.Barrier(workers)

    def _worker(_idx: int) -> tuple[bool, float]:
        client = Client()
        barrier.wait(timeout=30)
        t0 = time.perf_counter()
        ok = False
        try:
            resp = client.get(url)
            ok = resp.status_code == 200
        except Exception:
            ok = False
        finally:
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            connection.close()
        return ok, elapsed_ms

    with ThreadPoolExecutor(max_workers=workers) as executor:
        outcomes = list(executor.map(_worker, range(workers)))

    successes = sum(1 for ok, _ in outcomes if ok)
    errors = len(outcomes) - successes
    durations = sorted(ms for _, ms in outcomes)
    p95 = round(percentile(durations, 95), 3)

    return EndpointLoadResult(
        name=name,
        workers=workers,
        total_requests=len(outcomes),
        success_count=successes,
        error_count=errors,
        p50_ms=round(percentile(durations, 50), 3),
        p95_ms=p95,
        p99_ms=round(percentile(durations, 99), 3),
        mean_ms=round(statistics.fmean(durations), 3),
        min_ms=round(durations[0], 3),
        max_ms=round(durations[-1], 3),
        target_p95_ms=target_p95_ms,
        within_target=(errors == 0 and p95 < target_p95_ms),
        notes=notes,
    )


def _run_concurrent_booking_lock(
    *,
    workers: int,
    pin_id: int,
    customer_ids: list[int],
    target_date: Any,
    target_p95_ms: float = 1000.0,
) -> ContentionLoadResult:
    """Fire ``workers`` simultaneous create_booking_lock calls for the same table & slot."""
    from django.db import connection

    from apps.accounts.models import User
    from apps.bookings.models import Booking, BookingStatus
    from apps.bookings.services import create_booking_lock
    from apps.panoramas.models import TablePin
    from core.exceptions import SlotAlreadyReservedError

    slot_time = dt_time(15, 0)
    barrier = threading.Barrier(workers)

    def _worker(idx: int) -> tuple[str, float]:
        barrier.wait(timeout=30)
        t0 = time.perf_counter()
        outcome = "error"
        try:
            user = User.objects.get(pk=customer_ids[idx])
            pin = TablePin.objects.get(pk=pin_id)
            create_booking_lock(
                user=user,
                table_pin=pin,
                slot_date=target_date,
                slot_start_time=slot_time,
            )
            outcome = "winner"
        except SlotAlreadyReservedError:
            outcome = "conflict"
        except Exception:
            outcome = "error"
        finally:
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            connection.close()
        return outcome, elapsed_ms

    with ThreadPoolExecutor(max_workers=workers) as executor:
        outcomes = list(executor.map(_worker, range(workers)))

    winners = sum(1 for status, _ in outcomes if status == "winner")
    conflicts = sum(1 for status, _ in outcomes if status == "conflict")
    unexpected_errors = sum(1 for status, _ in outcomes if status == "error")
    durations = sorted(ms for _, ms in outcomes)
    p95 = round(percentile(durations, 95), 3)

    active_rows = Booking.objects.filter(
        table_pin_id=pin_id,
        slot_date=target_date,
        slot_start_time=slot_time,
        status__in=[BookingStatus.CONFIRMED, BookingStatus.PENDING_PAYMENT],
    ).count()

    return ContentionLoadResult(
        name=f"create_booking_lock() ({workers}-way contention)",
        workers=workers,
        winners=winners,
        conflicts=conflicts,
        unexpected_errors=unexpected_errors,
        active_db_rows=active_rows,
        p50_ms=round(percentile(durations, 50), 3),
        p95_ms=p95,
        p99_ms=round(percentile(durations, 99), 3),
        mean_ms=round(statistics.fmean(durations), 3),
        min_ms=round(durations[0], 3),
        max_ms=round(durations[-1], 3),
        target_p95_ms=target_p95_ms,
        within_target=(
            winners == 1
            and conflicts == workers - 1
            and unexpected_errors == 0
            and active_rows == 1
            and p95 < target_p95_ms
        ),
    )


def run_load_test(*, workers: int, use_live_db: bool, force_sqlite: bool) -> dict[str, Any]:
    """Execute 50-user read + write-contention load test and collect resource metrics."""
    boot = _bootstrap_django(use_live_db=use_live_db, force_sqlite=force_sqlite)
    old_config = boot["old_config"]
    temp_dir = boot["temp_dir"]

    try:
        from django import get_version as django_version

        fixtures = _seed_load_data(worker_count=workers)
        redis_reachable = _check_redis_reachable()

        tracemalloc.start()
        wall_t0 = time.perf_counter()
        cpu_t0 = time.process_time()

        read_results: list[EndpointLoadResult] = []

        # 1. GET /api/v1/healthz
        if redis_reachable:
            read_results.append(
                _run_concurrent_get(
                    name="GET /api/v1/healthz",
                    url="/api/v1/healthz",
                    workers=workers,
                    notes="Live Redis ping + DB SELECT 1",
                )
            )
        else:
            with patch("redis.Redis.from_url", return_value=_StubRedisClient()):
                read_results.append(
                    _run_concurrent_get(
                        name="GET /api/v1/healthz",
                        url="/api/v1/healthz",
                        workers=workers,
                        notes="DB SELECT 1 live; Redis ping stubbed (local Redis offline)",
                    )
                )

        # 2. GET /api/v1/venues/
        read_results.append(
            _run_concurrent_get(
                name="GET /api/v1/venues/",
                url="/api/v1/venues/",
                workers=workers,
                notes="25 public venues (BR-07 filter)",
            )
        )

        # 3. GET /api/v1/scheduling/venues/{id}/slots
        slot_date_str = fixtures["target_date"].isoformat()
        slots_url = f"/api/v1/scheduling/venues/{fixtures['venue_id']}/slots?date={slot_date_str}"
        read_results.append(
            _run_concurrent_get(
                name="GET /api/v1/scheduling/venues/{id}/slots",
                url=slots_url,
                workers=workers,
                notes=f"Dynamic 90+30m slot generation for {slot_date_str} (ARCH-004 uncached)",
            )
        )

        # 4. 50-way write contention on create_booking_lock
        booking_result = _run_concurrent_booking_lock(
            workers=workers,
            pin_id=fixtures["pin_id"],
            customer_ids=fixtures["customer_ids"],
            target_date=fixtures["target_date"],
        )

        cpu_elapsed_s = time.process_time() - cpu_t0
        wall_elapsed_s = time.perf_counter() - wall_t0
        current_bytes, peak_bytes = tracemalloc.get_traced_memory()
        tracemalloc.stop()
        rss = _get_process_rss_mib()

        return {
            "timestamp_utc": datetime.now(UTC).isoformat(),
            "environment": {
                "python": platform.python_version(),
                "django": django_version(),
                "platform": platform.platform(),
                "db_mode": boot["db_mode"],
                "redis_reachable": redis_reachable,
                "workers": workers,
            },
            "resources": {
                "python_heap_current_kib": round(current_bytes / 1024.0, 2),
                "python_heap_peak_kib": round(peak_bytes / 1024.0, 2),
                "python_heap_peak_mib": round(peak_bytes / (1024.0 * 1024.0), 3),
                "process_rss_current_mib": rss["current_rss_mib"],
                "process_rss_peak_mib": rss["peak_rss_mib"],
                "wall_time_s": round(wall_elapsed_s, 3),
                "cpu_time_s": round(cpu_elapsed_s, 3),
                "avg_cpu_utilization_pct": round((cpu_elapsed_s / wall_elapsed_s) * 100.0, 1)
                if wall_elapsed_s > 0
                else 0.0,
            },
            "read_endpoints": [asdict(r) for r in read_results],
            "booking_contention": asdict(booking_result),
        }
    finally:
        if old_config is not None:
            from django.test.utils import teardown_databases

            teardown_databases(old_config, verbosity=0)
        if temp_dir is not None:
            from django.db import connections

            connections.close_all()
            temp_dir.cleanup()


def _print_report(report: dict[str, Any]) -> None:
    env = report["environment"]
    res = report["resources"]
    booking = report["booking_contention"]

    print("Miz Ban 50-Concurrent-User Load & Resource Report (NFR-10 / NFR-11)")
    print("=" * 92)
    print(f"Timestamp (UTC): {report['timestamp_utc']}")
    print(f"Python / Django: {env['python']} / {env['django']}")
    print(f"Platform:        {env['platform']}")
    print(f"DB/Cache Mode:   {env['db_mode']}")
    print(f"Redis Reachable: {env['redis_reachable']} | Workers: {env['workers']}")
    print("-" * 92)
    print("READ ENDPOINTS (NFR-10 target: p95 < 500ms):")
    header = (
        f"{'Endpoint':<42} {'OK/Tot':>7} {'p50(ms)':>9} {'p95(ms)':>9} "
        f"{'p99(ms)':>9} {'Max(ms)':>9} {'Pass':>5}"
    )
    print(header)
    print("-" * len(header))
    for item in report["read_endpoints"]:
        ok_tot = f"{item['success_count']}/{item['total_requests']}"
        status = "PASS" if item["within_target"] else "FAIL"
        print(
            f"{item['name']:<42} {ok_tot:>7} {item['p50_ms']:>9.2f} "
            f"{item['p95_ms']:>9.2f} {item['p99_ms']:>9.2f} {item['max_ms']:>9.2f} {status:>5}"
        )
    print("-" * 92)
    print("WRITE CONTENTION (NFR-10 target: p95 < 1000ms, 1 winner + N-1 conflicts):")
    b_status = "PASS" if booking["within_target"] else "FAIL"
    print(
        f"  {booking['name']}: winners={booking['winners']}, conflicts={booking['conflicts']}, "
        f"errors={booking['unexpected_errors']}, active_db_rows={booking['active_db_rows']} [{b_status}]"
    )
    print(
        f"  Latency: p50={booking['p50_ms']:.2f}ms | p95={booking['p95_ms']:.2f}ms | "
        f"p99={booking['p99_ms']:.2f}ms | max={booking['max_ms']:.2f}ms"
    )
    print("-" * 92)
    print("RESOURCE UTILIZATION (NFR-11):")
    print(
        f"  Python Heap (tracemalloc): current={res['python_heap_current_kib']:.2f} KiB, "
        f"peak={res['python_heap_peak_kib']:.2f} KiB ({res['python_heap_peak_mib']:.3f} MiB)"
    )
    print(
        f"  Process RSS:               current={res['process_rss_current_mib']} MiB, "
        f"peak={res['process_rss_peak_mib']} MiB"
    )
    print(
        f"  CPU / Wall Time:           cpu={res['cpu_time_s']:.3f}s, "
        f"wall={res['wall_time_s']:.3f}s ({res['avg_cpu_utilization_pct']:.1f}% avg CPU)"
    )
    print("=" * 92)


def main() -> int:
    parser = argparse.ArgumentParser(description="Run Miz Ban 50-concurrent-user load & resource benchmark.")
    parser.add_argument(
        "--workers",
        type=int,
        default=50,
        help="Number of concurrent workers per scenario (default: 50).",
    )
    parser.add_argument(
        "--use-live-db",
        action="store_true",
        help="Use DATABASE_URL to create/teardown a temporary test DB (auto-enabled when DATABASE_URL is set).",
    )
    parser.add_argument(
        "--sqlite",
        action="store_true",
        help="Force temporary WAL-enabled SQLite even if DATABASE_URL is set.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Emit raw JSON report instead of the formatted table.",
    )
    args = parser.parse_args()

    report = run_load_test(
        workers=args.workers,
        use_live_db=args.use_live_db,
        force_sqlite=args.sqlite,
    )
    if args.json:
        print(json.dumps(report, indent=2, ensure_ascii=False))
    else:
        _print_report(report)

    booking = report["booking_contention"]
    live_mode = report["environment"]["db_mode"].startswith("live-test-db")
    if any(ep["error_count"] > 0 for ep in report["read_endpoints"]):
        return 1
    if booking["winners"] != 1 or booking["active_db_rows"] != 1:
        return 1
    if live_mode and (booking["conflicts"] != args.workers - 1 or booking["unexpected_errors"] != 0):
        return 1
    if not live_mode and booking["unexpected_errors"] > 0:
        print(
            "Note: SQLite fallback lacks SELECT ... FOR UPDATE row locking (TD-004). "
            "Set DATABASE_URL (PostgreSQL) with --use-live-db for full 49-conflict proof."
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""Tests for Celery Beat periodic schedule wiring (MIZBAN-59)."""
from __future__ import annotations

from django.conf import settings

from apps.bookings.tasks import complete_expired_bookings_task
from config.celery import app as celery_app


def test_celery_beat_schedule_includes_booking_auto_completion() -> None:
    """CELERY_BEAT_SCHEDULE must schedule complete_expired_bookings_task every 5 minutes."""
    schedule = settings.CELERY_BEAT_SCHEDULE
    assert isinstance(schedule, dict)

    matching_entries = [
        entry
        for entry in schedule.values()
        if entry.get("task") == complete_expired_bookings_task.name
    ]
    assert len(matching_entries) == 1
    assert matching_entries[0]["task"] == "bookings.complete_expired_bookings"
    assert matching_entries[0]["schedule"] == 300.0

    # Verify Celery app loaded the same beat schedule and registered the task name.
    assert complete_expired_bookings_task.name in celery_app.tasks
    app_matching = [
        entry
        for entry in celery_app.conf.beat_schedule.values()
        if entry.get("task") == complete_expired_bookings_task.name
    ]
    assert len(app_matching) == 1
    assert app_matching[0]["schedule"] == 300.0

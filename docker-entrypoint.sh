#!/usr/bin/env bash
set -euo pipefail

mkdir -p /app/media /app/staticfiles
python manage.py migrate --noinput
python manage.py collectstatic --noinput

celery -A config worker --loglevel=info --concurrency=1 --max-tasks-per-child=20 --without-gossip --without-mingle &
WORKER_PID=$!

celery -A config beat --loglevel=info --schedule=/tmp/celerybeat-schedule &
BEAT_PID=$!

gunicorn config.wsgi:application --bind "0.0.0.0:${PORT:-8000}" --workers 2 --threads 8 --worker-class gthread --max-requests 1000 --max-requests-jitter 100 --timeout 60 &
WEB_PID=$!

cleanup() {
  kill "$WORKER_PID" "$BEAT_PID" "$WEB_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

wait -n "$WORKER_PID" "$BEAT_PID" "$WEB_PID"

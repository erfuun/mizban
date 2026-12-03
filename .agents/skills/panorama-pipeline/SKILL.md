---
name: panorama-pipeline
description: >-
  Use when modifying 360-degree panorama uploads, validation, Celery WebP
  conversion, thumbnails, or TablePin storage in apps/panoramas (TD-003, ARCH-003).
---

# Panorama pipeline (TD-003, ARCH-003)

Convert uploaded 360-degree photos into 4K WebP assets and thumbnails asynchronously in Celery.

## Rules

- **Upload validation (`apps/panoramas`).** Validate file type by magic bytes (`python-magic`), never by extension or `Content-Type`. Enforce the upload size cap and rename immediately to a UUIDv4 filename so user filenames never touch disk paths.
- **Async handoff (ARCH-003).** Save the original under `media/panoramas/{venue_id}/{uuid}.<ext>`, create a `PanoramaImage` row with status `UPLOADED`, enqueue `process_panorama_image(image_id)`, and return HTTP 202 Accepted. Do no Pillow work in the request cycle.
- **Worker processing (`apps/panoramas/tasks.py`).** Set status `PROCESSING`, open with Pillow, verify the equirectangular 2:1 aspect ratio, convert to RGB, resize to at most `4096x2048`, save `{uuid}.webp` at quality 82, and generate `{uuid}_thumb.webp` at `512x256` (quality 60).
- **Cleanup and failure (TR-002).** On success, save the output paths, set status `READY`, and delete the original file. On failure, set status `FAILED` with a safe error summary; never expose stack traces to venue owners.
- **Idempotency.** Re-running `process_panorama_image` for the same `image_id` overwrites the same output paths and never creates duplicate rows.
- **Delivery and pins.** Serve `media/` directly from Nginx or object storage with immutable cache headers, never through Django views. Store pin coordinates (`pitch`, `yaw`) on `TablePin` rows.

## Avoid

- Running image conversion inside the upload view.
- Trusting file extensions or `Content-Type` headers.
- Building multi-resolution tiling for MVP (rejected in TD-003).
- Keeping original uploads after conversion finishes.

## Verification

Test invalid magic-byte rejection, 202 response on upload, WebP + thumbnail dimensions and cleanup in the Celery task, and `FAILED` status handling on corrupt images.

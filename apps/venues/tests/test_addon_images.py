"""Tests for Design Add-on Photo Upload & Display (FR-32)."""
from __future__ import annotations

import io

import pytest
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client
from PIL import Image

from apps.accounts.models import UserRole
from apps.venues.services import MAX_ADDON_IMAGE_FILE_SIZE, get_venue_slug_cache_key
from apps.venues.tests.factories import (
    DesignAddonFactory,
    UserFactory,
    VenueFactory,
    activate_test_subscription,
)
from core.testing import authenticate_client

pytestmark = pytest.mark.django_db


def _make_image_bytes(fmt: str = "PNG", size: tuple[int, int] = (32, 32)) -> bytes:
    buf = io.BytesIO()
    img = Image.new("RGB", size, color=(200, 120, 80))
    img.save(buf, format=fmt)
    return buf.getvalue()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize(
    ("fmt", "expected_ext"),
    [
        ("PNG", ".png"),
        ("JPEG", ".jpg"),
        ("WEBP", ".webp"),
    ],
)
def test_owner_uploads_addon_image_and_exposes_url_and_invalidates_cache(
    tmp_path, settings, fmt, expected_ext
):
    settings.MEDIA_ROOT = str(tmp_path)
    cache.clear()

    owner = UserFactory(role=UserRole.VENUE_OWNER)
    venue = VenueFactory(owner=owner, is_approved=True, slug=f"addon-img-{fmt.lower()}")
    activate_test_subscription(venue)
    addon = DesignAddonFactory(venue=venue, title="گل‌آرایی ویژه", fee=200_000, is_active=True)

    # Prime public cache before upload
    public_client = Client()
    pub_before = public_client.get(f"/api/v1/venues/{venue.slug}")
    assert pub_before.status_code == 200
    assert pub_before.json()["design_addons"][0]["image_url"] is None
    assert cache.get(get_venue_slug_cache_key(venue.slug)) is not None

    owner_client = authenticate_client(Client(), owner)
    upload = SimpleUploadedFile(
        "../../evil-name.exe",
        _make_image_bytes(fmt),
        content_type="application/octet-stream",
    )
    resp = owner_client.post(
        f"/api/v1/venues/owner/venues/{venue.id}/addons/{addon.id}/image/",
        data={"file": upload},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["id"] == addon.id
    assert body["image_url"] is not None
    assert body["image_url"].endswith(expected_ext)
    assert "evil-name" not in body["image_url"]

    # Cache invalidated on commit
    assert cache.get(get_venue_slug_cache_key(venue.slug)) is None

    # Public detail now exposes image_url
    pub_after = public_client.get(f"/api/v1/venues/{venue.slug}")
    assert pub_after.status_code == 200
    assert pub_after.json()["design_addons"][0]["image_url"] == body["image_url"]


def test_addon_image_upload_rejects_oversized_and_invalid_files(tmp_path, settings):
    settings.MEDIA_ROOT = str(tmp_path)
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    venue = VenueFactory(owner=owner)
    addon = DesignAddonFactory(venue=venue)
    client = authenticate_client(Client(), owner)
    url = f"/api/v1/venues/owner/venues/{venue.id}/addons/{addon.id}/image/"

    # > 5MB rejected
    big_file = SimpleUploadedFile(
        "big.png",
        b"\x89PNG\r\n\x1a\n" + b"0" * (MAX_ADDON_IMAGE_FILE_SIZE + 10),
        content_type="image/png",
    )
    resp_big = client.post(url, data={"file": big_file})
    assert resp_big.status_code == 400
    assert resp_big.json()["error_code"] == "FILE_TOO_LARGE"

    # Non-image magic bytes rejected
    fake_file = SimpleUploadedFile("fake.jpg", b"<html>not an image</html>", content_type="image/jpeg")
    resp_fake = client.post(url, data={"file": fake_file})
    assert resp_fake.status_code == 400
    assert resp_fake.json()["error_code"] == "INVALID_IMAGE"

    # Valid PNG magic bytes but corrupt body rejected by Pillow im.verify()
    corrupt_file = SimpleUploadedFile("corrupt.png", b"\x89PNG\r\n\x1a\ncorrupted-bytes", content_type="image/png")
    resp_corrupt = client.post(url, data={"file": corrupt_file})
    assert resp_corrupt.status_code == 400
    assert resp_corrupt.json()["error_code"] == "INVALID_IMAGE"


def test_addon_image_upload_authz_and_idor(tmp_path, settings):
    settings.MEDIA_ROOT = str(tmp_path)
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    other_owner = UserFactory(role=UserRole.VENUE_OWNER)
    customer = UserFactory(role=UserRole.CUSTOMER)
    venue = VenueFactory(owner=owner)
    addon = DesignAddonFactory(venue=venue)
    url = f"/api/v1/venues/owner/venues/{venue.id}/addons/{addon.id}/image/"
    img_bytes = _make_image_bytes("PNG")

    # 401 unauthenticated
    anon = Client()
    assert anon.post(url, data={"file": SimpleUploadedFile("a.png", img_bytes)}).status_code == 401

    # 403 customer
    c_client = authenticate_client(Client(), customer)
    assert c_client.post(url, data={"file": SimpleUploadedFile("a.png", img_bytes)}).status_code == 403

    # 403 other owner (IDOR)
    o_client = authenticate_client(Client(), other_owner)
    assert o_client.post(url, data={"file": SimpleUploadedFile("a.png", img_bytes)}).status_code == 403

    # 404 nonexistent addon
    owner_client = authenticate_client(Client(), owner)
    assert (
        owner_client.post(
            f"/api/v1/venues/owner/venues/{venue.id}/addons/999999/image/",
            data={"file": SimpleUploadedFile("a.png", img_bytes)},
        ).status_code
        == 404
    )

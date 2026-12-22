"""T-047 M3 tests: explicit panorama publish and no public fallback."""
from __future__ import annotations

from datetime import timedelta

import pytest
from django.core.files.base import ContentFile
from django.test import Client
from django.utils import timezone

from apps.accounts.models import UserRole
from apps.panoramas.models import PanoramaImage, PanoramaStatus
from apps.panoramas.tests.factories import SpaceFactory
from apps.venues.services import activate_subscription
from apps.venues.tests.factories import SubscriptionPlanFactory, UserFactory, VenueFactory

pytestmark = pytest.mark.django_db


def _make_ready_panorama(space, *, created_at=None):
    pano = PanoramaImage.objects.create(
        space=space,
        status=PanoramaStatus.READY,
        width=4096,
        height=2048,
        file_size_bytes=1234,
    )
    pano.webp_file.save(f"{pano.id}.webp", ContentFile(b"fake-webp"), save=False)
    pano.thumb_file.save(f"{pano.id}_thumb.webp", ContentFile(b"fake-thumb"), save=False)
    pano.processed_at = timezone.now()
    pano.save()
    if created_at is not None:
        PanoramaImage.objects.filter(pk=pano.pk).update(created_at=created_at)
        pano.refresh_from_db()
    return pano


def _setup_public_space():
    owner = UserFactory(role=UserRole.VENUE_OWNER)
    admin = UserFactory(role=UserRole.ADMIN)
    venue = VenueFactory(owner=owner, is_approved=True)
    plan = SubscriptionPlanFactory(duration_days=30, price_toman=100_000, is_active=True)
    activate_subscription(venue, plan=plan, activated_by=admin)
    space = SpaceFactory(venue=venue, is_active=True)
    return owner, venue, space


def test_public_panorama_does_not_fallback_when_active_panorama_unset():
    _, _, space = _setup_public_space()
    _make_ready_panorama(space)
    assert space.active_panorama_id is None

    client = Client()
    resp = client.get(f"/api/v1/panoramas/spaces/{space.id}/panorama")
    assert resp.status_code == 404


def test_public_panorama_does_not_fallback_when_active_panorama_not_ready():
    _, _, space = _setup_public_space()
    _make_ready_panorama(space)
    processing_pano = PanoramaImage.objects.create(space=space, status=PanoramaStatus.PROCESSING)
    space.active_panorama = processing_pano
    space.save(update_fields=["active_panorama"])

    client = Client()
    resp = client.get(f"/api/v1/panoramas/spaces/{space.id}/panorama")
    assert resp.status_code == 404


def test_owner_list_and_publish_panorama_including_rollback():
    owner, venue, space = _setup_public_space()
    other_owner = UserFactory(role=UserRole.VENUE_OWNER)
    other_space = SpaceFactory(venue=VenueFactory(owner=other_owner, is_approved=True))

    now = timezone.now()
    older = _make_ready_panorama(space, created_at=now - timedelta(hours=2))
    newer = _make_ready_panorama(space, created_at=now - timedelta(hours=1))
    not_ready = PanoramaImage.objects.create(space=space, status=PanoramaStatus.PROCESSING)
    foreign = _make_ready_panorama(other_space)

    client = Client()

    # Non-owner forbidden (403)
    client.force_login(other_owner)
    assert client.get(f"/api/v1/panoramas/spaces/{space.id}/panoramas").status_code == 403
    assert (
        client.post(f"/api/v1/panoramas/spaces/{space.id}/panoramas/{newer.id}/publish").status_code
        == 403
    )

    client.force_login(owner)

    # List returns newest first with is_active=False initially
    list_resp = client.get(f"/api/v1/panoramas/spaces/{space.id}/panoramas")
    assert list_resp.status_code == 200
    items = list_resp.json()
    assert [i["id"] for i in items] == [str(not_ready.id), str(newer.id), str(older.id)]
    assert all(i["is_active"] is False for i in items)
    assert set(items[0].keys()) == {"id", "status", "created_at", "is_active"}

    # Non-READY panorama -> 409
    assert (
        client.post(
            f"/api/v1/panoramas/spaces/{space.id}/panoramas/{not_ready.id}/publish"
        ).status_code
        == 409
    )

    # Panorama from another space -> 404
    assert (
        client.post(
            f"/api/v1/panoramas/spaces/{space.id}/panoramas/{foreign.id}/publish"
        ).status_code
        == 404
    )

    # Publish newer -> public read returns newer
    pub_newer = client.post(
        f"/api/v1/panoramas/spaces/{space.id}/panoramas/{newer.id}/publish"
    )
    assert pub_newer.status_code == 200
    assert pub_newer.json()["is_active"] is True
    assert pub_newer.json()["id"] == str(newer.id)

    public_resp = client.get(f"/api/v1/panoramas/spaces/{space.id}/panorama")
    assert public_resp.status_code == 200
    assert public_resp.json()["panorama_image_id"] == str(newer.id)

    # Rollback: publish older -> public read returns older
    pub_older = client.post(
        f"/api/v1/panoramas/spaces/{space.id}/panoramas/{older.id}/publish"
    )
    assert pub_older.status_code == 200
    assert pub_older.json()["is_active"] is True
    public_resp2 = client.get(f"/api/v1/panoramas/spaces/{space.id}/panorama")
    assert public_resp2.status_code == 200
    assert public_resp2.json()["panorama_image_id"] == str(older.id)

    # List reflects active flag on older only
    list_after = client.get(f"/api/v1/panoramas/spaces/{space.id}/panoramas").json()
    active_ids = [i["id"] for i in list_after if i["is_active"]]
    assert active_ids == [str(older.id)]

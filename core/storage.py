"""Custom media storage backends (S3/MinIO with same-origin /media/ URLs)."""
from django.conf import settings
from storages.backends.s3boto3 import S3Boto3Storage


class MediaS3Storage(S3Boto3Storage):
    """Store uploaded media in S3/MinIO while returning same-origin /media/ URLs."""

    def url(self, name, parameters=None, expire=None, http_method=None):
        clean_name = name.lstrip("/")
        media_url = getattr(settings, "MEDIA_URL", "/media/")
        if not media_url.startswith("/"):
            media_url = f"/{media_url}"
        if not media_url.endswith("/"):
            media_url = f"{media_url}/"
        return f"{media_url}{clean_name}"

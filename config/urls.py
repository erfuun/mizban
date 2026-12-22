"""Root URL configuration: Django Admin plus the versioned Ninja API."""
import mimetypes

from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.core.files.storage import default_storage
from django.http import FileResponse, Http404
from django.urls import include, path, re_path
from django.views.static import serve

from apps.billing.views import sandbox_pay_view

from .api import api

_MEDIA_CONTENT_TYPES = {
    ".webp": "image/webp",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
}


def _serve_media(request, path: str):
    """Stream media files from the configured default_storage (filesystem or S3/MinIO)."""
    clean_path = (path or "").lstrip("/")
    if not clean_path or ".." in clean_path.split("/"):
        raise Http404("Media not found.")
    try:
        file_obj = default_storage.open(clean_path, "rb")
    except Exception as exc:
        raise Http404("Media not found.") from exc
    ext = "." + clean_path.rsplit(".", 1)[-1].lower() if "." in clean_path else ""
    content_type = _MEDIA_CONTENT_TYPES.get(ext) or mimetypes.guess_type(clean_path)[0]
    response = FileResponse(
        file_obj,
        content_type=content_type or "application/octet-stream",
    )
    if ext == ".webp":
        response["Cache-Control"] = "public, max-age=31536000, immutable"
    return response


urlpatterns = [
    path("i18n/", include("django.conf.urls.i18n")),
    path("admin/", admin.site.urls),
    path("api/v1/", api.urls),
    path("billing/sandbox/pay/<str:authority>/", sandbox_pay_view, name="billing-sandbox-pay"),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
else:
    if getattr(settings, "SERVE_STATIC", False):
        urlpatterns += [
            re_path(r"^static/(?P<path>.*)$", serve, {"document_root": settings.STATIC_ROOT}),
        ]
    if getattr(settings, "SERVE_MEDIA", False):
        urlpatterns += [
            re_path(r"^media/(?P<path>.*)$", _serve_media),
        ]

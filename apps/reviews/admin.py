"""Django Unfold Admin registration for customer Review moderation."""
from __future__ import annotations

from django.contrib import admin
from django.db.models import QuerySet
from django.http import HttpRequest
from django.utils.translation import gettext_lazy as _
from unfold.contrib.filters.admin import BooleanRadioFilter
from unfold.decorators import display
from unfold_farsi.admin import JalaliDateListFilter, ModelAdmin

from apps.reviews.models import Review


@admin.register(Review)
class ReviewAdmin(ModelAdmin):
    list_display = ("id", "booking", "display_rating", "is_visible", "created_at")
    list_filter = (("is_visible", BooleanRadioFilter), "rating", ("created_at", JalaliDateListFilter))
    list_filter_submit = True
    search_fields = ("text", "booking__venue__name", "booking__customer__phone")
    readonly_fields = ("booking", "rating", "text", "created_at")
    actions = ["hide_selected_reviews", "show_selected_reviews"]

    @display(
        description=_("امتیاز"),
        ordering="rating",
        label={
            1: "danger",
            2: "danger",
            3: "warning",
            4: "info",
            5: "success",
        },
    )
    def display_rating(self, obj: Review) -> tuple[int, str]:
        return obj.rating, f"{obj.rating} / 5"

    @admin.action(description=_("مخفی‌سازی نظرات انتخاب‌شده"))
    def hide_selected_reviews(self, request: HttpRequest, queryset: QuerySet[Review]) -> None:
        updated = queryset.update(is_visible=False)
        self.message_user(request, _("%(count)d نظر مخفی شد.") % {"count": updated})

    @admin.action(description=_("انتشار نظرات انتخاب‌شده"))
    def show_selected_reviews(self, request: HttpRequest, queryset: QuerySet[Review]) -> None:
        updated = queryset.update(is_visible=True)
        self.message_user(request, _("%(count)d نظر منتشر شد.") % {"count": updated})

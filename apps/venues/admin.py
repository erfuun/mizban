"""Venue catalogue admin (Unfold + django-unfold-farsi with approval actions & cache invalidation)."""
from __future__ import annotations

from django import forms
from django.contrib import admin
from django.db import transaction
from django.http import HttpRequest
from django.utils.translation import gettext_lazy as _
from unfold.contrib.filters.admin import (
    BooleanRadioFilter,
    ChoicesDropdownFilter,
    RelatedDropdownFilter,
)
from unfold.decorators import display
from unfold_farsi.admin import JalaliDateListFilter, ModelAdmin, TabularInline

from .models import (
    DesignAddon,
    OperatingHours,
    SubscriptionPlan,
    Venue,
    VenueReviewStatus,
    VenueSubscription,
    VenueType,
)
from .services import activate_subscription, invalidate_venue_cache


class OperatingHoursInline(TabularInline):
    model = OperatingHours
    extra = 0
    tab = True


class DesignAddonInline(TabularInline):
    model = DesignAddon
    extra = 0
    tab = True
    fields = ("title", "fee", "image", "is_active")


class VenueSubscriptionInline(TabularInline):
    model = VenueSubscription
    extra = 0
    max_num = 0
    can_delete = False
    tab = True
    readonly_fields = ("plan", "starts_at", "expires_at", "created_by", "note", "created_at")


@admin.register(Venue)
class VenueAdmin(ModelAdmin):
    list_display = (
        "name",
        "city",
        "display_venue_type",
        "owner",
        "display_review_status",
        "is_approved",
        "has_active_subscription_display",
        "created_at",
    )
    list_filter = (
        ("venue_type", ChoicesDropdownFilter),
        ("review_status", ChoicesDropdownFilter),
        ("is_approved", BooleanRadioFilter),
        "city",
        ("created_at", JalaliDateListFilter),
    )
    list_filter_submit = True
    compressed_fields = True
    search_fields = ("name", "slug", "city", "owner__phone")
    prepopulated_fields = {"slug": ("name",)}
    readonly_fields = ("submitted_for_review_at", "created_at", "updated_at")
    autocomplete_fields = ("owner",)
    actions = ["approve_selected_venues", "reject_selected_venues"]
    inlines = [OperatingHoursInline, DesignAddonInline, VenueSubscriptionInline]
    fieldsets = (
        (
            _("اطلاعات پایه"),
            {"fields": ("owner", "name", "slug", "venue_type", "city", "address", "description")},
        ),
        (
            _("بررسی و انتشار"),
            {
                "classes": ("tab",),
                "fields": ("is_approved", "review_status", "rejection_reason", "submitted_for_review_at"),
            },
        ),
        (
            _("زمان‌بندی ثبت"),
            {"classes": ("tab",), "fields": ("created_at", "updated_at")},
        ),
    )

    @display(
        description=_("نوع مجموعه"),
        ordering="venue_type",
        label={VenueType.CAFE: "info", VenueType.RESTAURANT: "warning"},
    )
    def display_venue_type(self, obj: Venue) -> tuple[str, str]:
        return obj.venue_type, obj.get_venue_type_display()

    @display(
        description=_("وضعیت بررسی"),
        ordering="review_status",
        label={
            VenueReviewStatus.DRAFT: "info",
            VenueReviewStatus.PENDING_REVIEW: "warning",
            VenueReviewStatus.APPROVED: "success",
            VenueReviewStatus.REJECTED: "danger",
        },
    )
    def display_review_status(self, obj: Venue) -> tuple[str, str]:
        return obj.review_status, obj.get_review_status_display()

    @display(boolean=True, description=_("اشتراک فعال"))
    def has_active_subscription_display(self, obj: Venue) -> bool:
        return obj.has_active_subscription()

    def save_model(self, request, obj, form, change):
        super().save_model(request, obj, form, change)
        vid, vslug = obj.id, obj.slug
        transaction.on_commit(lambda: invalidate_venue_cache(vid, vslug))

    def delete_model(self, request, obj):
        vid, vslug = obj.id, obj.slug
        super().delete_model(request, obj)
        transaction.on_commit(lambda: invalidate_venue_cache(vid, vslug))

    @admin.action(description="Approve selected venues (is_approved=True)")
    def approve_selected_venues(self, request, queryset):
        from apps.notifications.models import NotificationType
        from apps.notifications.services import create_notification

        count = 0
        with transaction.atomic():
            for venue in queryset.select_related("owner"):
                venue.is_approved = True
                venue.review_status = VenueReviewStatus.APPROVED
                venue.rejection_reason = ""
                venue.save(update_fields=["is_approved", "review_status", "rejection_reason", "updated_at"])
                create_notification(
                    recipient=venue.owner,
                    type=NotificationType.VENUE_APPROVED,
                    venue=venue,
                )
                vid, vslug = venue.id, venue.slug
                transaction.on_commit(lambda vid=vid, vslug=vslug: invalidate_venue_cache(vid, vslug))
                count += 1
        self.message_user(request, f"{count} venue(s) approved.")

    @admin.action(description="Reject selected venues (is_approved=False)")
    def reject_selected_venues(self, request, queryset):
        from apps.notifications.models import NotificationType
        from apps.notifications.services import create_notification

        count = 0
        with transaction.atomic():
            for venue in queryset.select_related("owner"):
                venue.is_approved = False
                venue.review_status = VenueReviewStatus.REJECTED
                venue.save(update_fields=["is_approved", "review_status", "updated_at"])
                create_notification(
                    recipient=venue.owner,
                    type=NotificationType.VENUE_REJECTED,
                    venue=venue,
                )
                vid, vslug = venue.id, venue.slug
                transaction.on_commit(lambda vid=vid, vslug=vslug: invalidate_venue_cache(vid, vslug))
                count += 1
        self.message_user(request, f"{count} venue(s) rejected.")


@admin.register(OperatingHours)
class OperatingHoursAdmin(ModelAdmin):
    list_display = ("venue", "weekday", "open_time", "close_time")
    list_filter = (("weekday", ChoicesDropdownFilter), ("venue", RelatedDropdownFilter))
    list_filter_submit = True
    autocomplete_fields = ("venue",)

    def save_model(self, request, obj, form, change):
        super().save_model(request, obj, form, change)
        vid, vslug = obj.venue_id, obj.venue.slug
        transaction.on_commit(lambda vid=vid, vslug=vslug: invalidate_venue_cache(vid, vslug))

    def delete_model(self, request, obj):
        vid, vslug = obj.venue_id, obj.venue.slug
        super().delete_model(request, obj)
        transaction.on_commit(lambda vid=vid, vslug=vslug: invalidate_venue_cache(vid, vslug))


@admin.register(DesignAddon)
class DesignAddonAdmin(ModelAdmin):
    list_display = ("title", "venue", "display_fee", "is_active")
    list_filter = (("is_active", BooleanRadioFilter), ("venue", RelatedDropdownFilter))
    list_filter_submit = True
    search_fields = ("title", "venue__name")
    autocomplete_fields = ("venue",)

    @display(description=_("مبلغ حضوری"), ordering="fee")
    def display_fee(self, obj: DesignAddon) -> str:
        return f"{obj.fee:,} تومان"

    def save_model(self, request, obj, form, change):
        super().save_model(request, obj, form, change)
        vid, vslug = obj.venue_id, obj.venue.slug
        transaction.on_commit(lambda vid=vid, vslug=vslug: invalidate_venue_cache(vid, vslug))

    def delete_model(self, request, obj):
        vid, vslug = obj.venue_id, obj.venue.slug
        super().delete_model(request, obj)
        transaction.on_commit(lambda vid=vid, vslug=vslug: invalidate_venue_cache(vid, vslug))


@admin.register(SubscriptionPlan)
class SubscriptionPlanAdmin(ModelAdmin):
    list_display = ("name", "duration_days", "display_price", "is_active", "created_at")
    list_filter = (("is_active", BooleanRadioFilter), ("created_at", JalaliDateListFilter))
    list_filter_submit = True
    search_fields = ("name",)

    @display(description=_("قیمت پلن"), ordering="price_toman")
    def display_price(self, obj: SubscriptionPlan) -> str:
        return f"{obj.price_toman:,} تومان"


class VenueSubscriptionAddForm(forms.ModelForm):
    class Meta:
        model = VenueSubscription
        fields = ("venue", "plan", "note")


@admin.register(VenueSubscription)
class VenueSubscriptionAdmin(ModelAdmin):
    """Add-only admin delegating all window computation to activate_subscription."""

    form = VenueSubscriptionAddForm
    list_display = ("venue", "plan", "starts_at", "expires_at", "created_by", "created_at")
    list_filter = (
        ("venue", RelatedDropdownFilter),
        ("plan", RelatedDropdownFilter),
        ("expires_at", JalaliDateListFilter),
    )
    list_filter_submit = True
    readonly_fields = ("starts_at", "expires_at", "created_by", "created_at")

    def has_change_permission(self, request: HttpRequest, obj=None) -> bool:
        return False

    def has_delete_permission(self, request: HttpRequest, obj=None) -> bool:
        return False

    def save_model(self, request, obj, form, change):
        created = activate_subscription(
            venue=form.cleaned_data["venue"],
            plan=form.cleaned_data["plan"],
            activated_by=request.user,
            note=form.cleaned_data.get("note", ""),
        )
        obj.pk = created.pk
        obj.starts_at = created.starts_at
        obj.expires_at = created.expires_at
        obj.created_by = created.created_by
        obj.created_at = created.created_at

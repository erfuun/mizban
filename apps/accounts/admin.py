"""Django Unfold Admin registrations for accounts (User, Group)."""
from __future__ import annotations

from django.contrib import admin
from django.contrib.auth.admin import GroupAdmin as BaseGroupAdmin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.contrib.auth.models import Group
from django.utils.translation import gettext_lazy as _
from unfold.contrib.filters.admin import BooleanRadioFilter, ChoicesDropdownFilter
from unfold.decorators import display
from unfold.forms import AdminPasswordChangeForm
from unfold.forms import UserChangeForm as UnfoldUserChangeForm
from unfold.forms import UserCreationForm as UnfoldUserCreationForm
from unfold_farsi.admin import JalaliDateListFilter, ModelAdmin

from .models import User, UserRole


class UserCreationForm(UnfoldUserCreationForm):
    class Meta:
        model = User
        fields = ("phone", "role")


class UserChangeForm(UnfoldUserChangeForm):
    class Meta:
        model = User
        fields = "__all__"


if admin.site.is_registered(User):
    admin.site.unregister(User)

if admin.site.is_registered(Group):
    admin.site.unregister(Group)


@admin.register(User)
class UserAdmin(BaseUserAdmin, ModelAdmin):
    form = UserChangeForm
    add_form = UserCreationForm
    change_password_form = AdminPasswordChangeForm

    list_display = ("phone", "display_role", "is_active", "is_staff", "date_joined")
    list_filter = (
        ("role", ChoicesDropdownFilter),
        ("is_active", BooleanRadioFilter),
        ("is_staff", BooleanRadioFilter),
        ("date_joined", JalaliDateListFilter),
    )
    list_filter_submit = True
    search_fields = ("phone",)
    ordering = ("id",)
    readonly_fields = ("last_login", "date_joined")
    filter_horizontal = ("groups", "user_permissions")
    compressed_fields = True
    fieldsets = (
        (
            _("اطلاعات حساب"),
            {"fields": ("phone", "password", "role", "is_active", "is_staff", "is_superuser")},
        ),
        (
            _("دسترسی‌ها و گروه‌ها"),
            {"classes": ("tab",), "fields": ("groups", "user_permissions")},
        ),
        (
            _("تاریخ‌ها"),
            {"classes": ("tab",), "fields": ("last_login", "date_joined")},
        ),
    )
    add_fieldsets = (
        (
            _("اطلاعات حساب"),
            {
                "classes": ("wide",),
                "fields": ("phone", "role", "usable_password", "password1", "password2"),
            },
        ),
    )

    @display(
        description=_("نقش"),
        ordering="role",
        label={
            UserRole.CUSTOMER: "info",
            UserRole.VENUE_OWNER: "warning",
            UserRole.ADMIN: "success",
        },
    )
    def display_role(self, obj: User) -> tuple[str, str]:
        return obj.role, obj.get_role_display()


@admin.register(Group)
class GroupAdmin(BaseGroupAdmin, ModelAdmin):
    pass

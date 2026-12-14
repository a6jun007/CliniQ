from rest_framework.permissions import SAFE_METHODS, BasePermission

STAFF_ROLES = {"clinic_admin", "platform_admin"}


def is_staff_user(user):
    return bool(user and user.is_authenticated and
                (user.role in STAFF_ROLES or user.is_superuser))


class StaffWriteElseReadOnly(BasePermission):
    """Anyone can read; only clinic/platform admins can write."""

    def has_permission(self, request, view):
        return request.method in SAFE_METHODS or is_staff_user(request.user)
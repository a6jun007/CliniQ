from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import SAFE_METHODS, BasePermission


def is_platform_admin(user):
    return bool(user and user.is_authenticated and
                (user.is_superuser or user.role == "platform_admin"))


def managed_clinic_ids(user):
    """Set of clinic ids the user may manage, or None meaning every clinic."""
    if is_platform_admin(user):
        return None
    if user and user.is_authenticated and user.role == "clinic_admin":
        return set(user.clinic_staff.values_list("clinic_id", flat=True))
    return set()


class PlatformAdminWrite(BasePermission):
    """Anyone can read. Only platform admins can write."""

    def has_permission(self, request, view):
        return request.method in SAFE_METHODS or is_platform_admin(request.user)


class ClinicStaffWrite(BasePermission):
    """Anyone can read. Writes need a platform admin, or a clinic admin working on their own clinic."""

    def has_permission(self, request, view):
        if request.method in SAFE_METHODS:
            return True
        user = request.user
        if not (user and user.is_authenticated):
            return False
        if request.method in getattr(view, "platform_only_methods", ()):
            return is_platform_admin(user)
        return is_platform_admin(user) or user.role == "clinic_admin"

    def has_object_permission(self, request, view, obj):
        if request.method in SAFE_METHODS:
            return True
        ids = managed_clinic_ids(request.user)
        return ids is None or view.clinic_id_of(obj) in ids


class ClinicScopedMixin:
    """Put before ModelViewSet. Define clinic_id_of(obj) and clinic_id_from_data(data)."""
    permission_classes = [ClinicStaffWrite]
    platform_only_methods = ()

    def clinic_id_of(self, obj):
        raise NotImplementedError

    def clinic_id_from_data(self, data):
        return None

    def _check_target(self, serializer):
        clinic_id = self.clinic_id_from_data(serializer.validated_data)
        ids = managed_clinic_ids(self.request.user)
        if clinic_id is not None and ids is not None and clinic_id not in ids:
            raise PermissionDenied("You can only manage your own clinic.")

    def perform_create(self, serializer):
        self._check_target(serializer)
        serializer.save()

    def perform_update(self, serializer):
        self._check_target(serializer)   # stops moving a record into someone else's clinic
        serializer.save()
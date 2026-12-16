from rest_framework import viewsets, generics
from accounts.permissions import StaffWriteElseReadOnly
from .models import Clinic, Doctor, DoctorClinic, Specialty, ClinicHoliday, Leave, Schedule, Slot
from .serializers import (ClinicSerializer, DoctorClinicSerializer,DoctorSerializer, SpecialtySerializer, ClinicHolidaySerializer, LeaveSerializer,ScheduleSerializer, SlotSerializer, DoctorSearchSerializer)
from django.utils import timezone
from rest_framework.permissions import AllowAny
from .permissions import ClinicScopedMixin, PlatformAdminWrite
from django.db.models import F, OuterRef, Q, Subquery

# Create your views here.
class SpecialtyViewSet(viewsets.ModelViewSet):
    queryset = Specialty.objects.order_by("name")
    serializer_class = SpecialtySerializer
    permission_classes = [PlatformAdminWrite]


class ClinicViewSet(ClinicScopedMixin, viewsets.ModelViewSet):
    queryset = Clinic.objects.filter(is_active=True).order_by("name")
    serializer_class = ClinicSerializer
    platform_only_methods = ("POST", "DELETE")    # clinic admins can edit but not create or delete

    def clinic_id_of(self, obj):
        return obj.id

    def get_queryset(self):
        qs = super().get_queryset()
        city = self.request.query_params.get("city")
        return qs.filter(city__iexact=city) if city else qs

class DoctorViewSet(viewsets.ModelViewSet):
    queryset = Doctor.objects.select_related("user", "specialty").order_by("id")
    serializer_class = DoctorSerializer
    permission_classes = [PlatformAdminWrite]


class DoctorClinicViewSet(ClinicScopedMixin, viewsets.ModelViewSet):
    queryset = DoctorClinic.objects.order_by("id")
    serializer_class = DoctorClinicSerializer

    def clinic_id_of(self, obj):
        return obj.clinic_id

    def clinic_id_from_data(self, data):
        return data["clinic"].id if "clinic" in data else None


class ClinicHolidayViewSet(ClinicScopedMixin, viewsets.ModelViewSet):
    queryset = ClinicHoliday.objects.order_by("date")
    serializer_class = ClinicHolidaySerializer

    def clinic_id_of(self, obj):
        return obj.clinic_id

    def clinic_id_from_data(self, data):
        return data["clinic"].id if "clinic" in data else None


class LeaveViewSet(viewsets.ModelViewSet):
    queryset = Leave.objects.order_by("date")
    serializer_class = LeaveSerializer
    permission_classes = [PlatformAdminWrite]


class ScheduleViewSet(ClinicScopedMixin, viewsets.ModelViewSet):
    queryset = Schedule.objects.select_related("doctor_clinic").order_by(
        "doctor_clinic", "weekday", "start_time")
    serializer_class = ScheduleSerializer

    def clinic_id_of(self, obj):
        return obj.doctor_clinic.clinic_id

    def clinic_id_from_data(self, data):
        return data["doctor_clinic"].clinic_id if "doctor_clinic" in data else None


class SlotViewSet(viewsets.ReadOnlyModelViewSet):
    """Open future slots. Filter with ?doctor_clinic=<id>&date=YYYY-MM-DD."""
    serializer_class = SlotSerializer
    permission_classes = [AllowAny]

    def get_queryset(self):
        qs = Slot.objects.filter(status=Slot.Status.AVAILABLE, start__gt=timezone.now())
        p = self.request.query_params
        if p.get("doctor_clinic"):
            qs = qs.filter(doctor_clinic_id=p["doctor_clinic"])
        if p.get("date"):
            qs = qs.filter(start__date=p["date"])
        return qs.order_by("start")


class DoctorSearchView(generics.ListAPIView):
    permission_classes = [AllowAny]
    serializer_class = DoctorSearchSerializer

    def get_queryset(self):
        p = self.request.query_params
        slot_filters = {
            "doctor_clinic": OuterRef("pk"),
            "status": Slot.Status.AVAILABLE,
            "start__gt": timezone.now(),
        }
        if p.get("date"):
            slot_filters["start__date"] = p["date"]

        first_open = Slot.objects.filter(**slot_filters).order_by("start")

        qs = (
            DoctorClinic.objects
            .select_related("doctor__user", "doctor__specialty", "clinic")
            .filter(clinic__is_active=True)
            .annotate(
                earliest_slot_id=Subquery(first_open.values("id")[:1]),
                earliest=Subquery(first_open.values("start")[:1]),
            )
        )
        if p.get("all") != "1":
            qs = qs.filter(earliest_slot_id__isnull=False)
        if p.get("specialty"):
            qs = qs.filter(doctor__specialty__name__icontains=p["specialty"])
        if p.get("city"):
            qs = qs.filter(clinic__city__icontains=p["city"])
        if p.get("clinic"):
            qs = qs.filter(clinic_id=p["clinic"])
        if p.get("q"):
            qs = qs.filter(
                Q(doctor__user__first_name__icontains=p["q"]) |
                Q(doctor__user__last_name__icontains=p["q"])
            )
        return qs.order_by(F("earliest").asc(nulls_last=True))
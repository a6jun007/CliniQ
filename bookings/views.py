from django.db.models import Q
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from clinics.models import ClinicStaff
from .models import Appointment, WaitlistEntry
from .serializers import (
    AppointmentCreateSerializer,
    AppointmentSerializer,
    SlotInputSerializer,
    VisitNoteSerializer,
    VitalsSerializer,
    WaitlistSerializer,
)
from .services import (
    BookingError,
    book_slot,
    cancel_appointment,
    check_in_appointment,
    complete_appointment,
    mark_no_show,
    record_vitals,
    reschedule_appointment,
)


def _assert_staff_for_appointment(user, appointment: Appointment):
    if getattr(user, "is_superuser", False) or getattr(user, "role", "") == "platform_admin":
        return
    dc = appointment.slot.doctor_clinic
    if getattr(user, "role", "") == "doctor" and dc.doctor.user_id == user.id:
        return
    if getattr(user, "role", "") == "clinic_admin" and ClinicStaff.objects.filter(
        user=user, clinic_id=dc.clinic_id
    ).exists():
        return
    raise PermissionDenied("You are not authorized to manage this appointment.")


class AppointmentViewSet(
    mixins.CreateModelMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    serializer_class = AppointmentSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        u = self.request.user
        qs = Appointment.objects.select_related(
            "patient",
            "slot__doctor_clinic__doctor__user",
            "slot__doctor_clinic__clinic",
            "intake",
            "vitals",
            "vitals__recorded_by",
            "visit_note",
        )
        if getattr(u, "is_superuser", False) or getattr(u, "role", "") == "platform_admin":
            return qs
        if getattr(u, "role", "") == "clinic_admin":
            clinic_ids = ClinicStaff.objects.filter(user=u).values_list("clinic_id", flat=True)
            return qs.filter(Q(slot__doctor_clinic__clinic_id__in=clinic_ids) | Q(patient=u))
        if getattr(u, "role", "") == "doctor":
            return qs.filter(Q(slot__doctor_clinic__doctor__user=u) | Q(patient=u))
        return qs.filter(patient=u)

    def create(self, request, *args, **kwargs):
        ser = AppointmentCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        try:
            appt = book_slot(
                patient=request.user,
                slot_id=ser.validated_data["slot"],
                reason=ser.validated_data.get("reason", ""),
                intake_data=ser.validated_data.get("intake"),
            )
        except BookingError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_409_CONFLICT)

        appt = self.get_queryset().get(pk=appt.pk)
        return Response(self.get_serializer(appt).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        appt = self.get_object()
        try:
            appt = cancel_appointment(appt, by_user=request.user)
        except BookingError as e:
            return Response({"detail": str(e)}, status=status.HTTP_409_CONFLICT)
        appt = self.get_queryset().get(pk=appt.pk)
        return Response(self.get_serializer(appt).data)

    @action(detail=True, methods=["post"])
    def reschedule(self, request, pk=None):
        appt = self.get_object()
        data = SlotInputSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        try:
            new_appt = reschedule_appointment(
                appt, data.validated_data["slot"], by_user=request.user
            )
        except BookingError as e:
            return Response({"detail": str(e)}, status=status.HTTP_409_CONFLICT)
        new_appt = self.get_queryset().get(pk=new_appt.pk)
        return Response(self.get_serializer(new_appt).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="check-in")
    def check_in(self, request, pk=None):
        appt = self.get_object()
        _assert_staff_for_appointment(request.user, appt)
        appt = check_in_appointment(appt)
        appt = self.get_queryset().get(pk=appt.pk)
        return Response(self.get_serializer(appt).data)

    @action(detail=True, methods=["post"], url_path="no-show")
    def no_show(self, request, pk=None):
        appt = self.get_object()
        _assert_staff_for_appointment(request.user, appt)
        appt = mark_no_show(appt)
        appt = self.get_queryset().get(pk=appt.pk)
        return Response(self.get_serializer(appt).data)

    @action(detail=True, methods=["post"], url_path="complete")
    def complete(self, request, pk=None):
        appt = self.get_object()
        _assert_staff_for_appointment(request.user, appt)
        note_ser = VisitNoteSerializer(data=request.data)
        note_ser.is_valid(raise_exception=True)
        appt = complete_appointment(
            appt,
            diagnosis=note_ser.validated_data["diagnosis"],
            prescription=note_ser.validated_data.get("prescription", ""),
            follow_up_days=note_ser.validated_data.get("follow_up_days"),
        )
        appt = self.get_queryset().get(pk=appt.pk)
        return Response(self.get_serializer(appt).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=["post"], url_path="vitals")
    def vitals(self, request, pk=None):
        appt = self.get_object()
        _assert_staff_for_appointment(request.user, appt)
        v_ser = VitalsSerializer(data=request.data)
        v_ser.is_valid(raise_exception=True)
        appt = record_vitals(
            appt,
            recorded_by=request.user,
            blood_pressure=v_ser.validated_data.get("blood_pressure", ""),
            temperature=v_ser.validated_data.get("temperature"),
            pulse=v_ser.validated_data.get("pulse"),
            weight=v_ser.validated_data.get("weight"),
        )
        appt = self.get_queryset().get(pk=appt.pk)
        return Response(self.get_serializer(appt).data, status=status.HTTP_200_OK)


class WaitlistViewSet(
    mixins.CreateModelMixin,
    mixins.ListModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    serializer_class = WaitlistSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return WaitlistEntry.objects.filter(patient=self.request.user)

    def perform_create(self, serializer):
        serializer.save(patient=self.request.user)
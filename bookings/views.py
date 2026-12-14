from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from django.db.models import Q
from clinics.permissions import is_platform_admin, managed_clinic_ids
from .models import Appointment,WaitlistEntry
from .serializers import AppointmentSerializer, SlotInputSerializer, WaitlistSerializer
from .services import BookingError, book_slot, cancel_appointment, reschedule_appointment


class AppointmentViewSet(mixins.CreateModelMixin, mixins.ListModelMixin,
                         mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    serializer_class = AppointmentSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        qs = Appointment.objects.select_related(
            "patient", "slot__doctor_clinic__doctor__user", "slot__doctor_clinic__clinic"
        ).order_by("-slot__start")
        user = self.request.user
        if is_platform_admin(user):
            return qs
        scope = Q(patient=user)                                          # everyone sees their own
        if user.role == "clinic_admin":
            scope |= Q(slot__doctor_clinic__clinic_id__in=managed_clinic_ids(user))
        if user.role == "doctor":
            scope |= Q(slot__doctor_clinic__doctor__user=user)
        return qs.filter(scope)

    def create(self, request, *args, **kwargs):
        data = SlotInputSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        try:
            appt = book_slot(request.user, data.validated_data["slot"])
        except BookingError as e:
            return Response({"detail": str(e)}, status=status.HTTP_409_CONFLICT)
        if data.validated_data.get("reason"):
            appt.reason = data.validated_data["reason"]
            appt.save(update_fields=["reason"])
        return Response(AppointmentSerializer(appt).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        appt = self.get_object()   # patients can only reach their own
        try:
            appt = cancel_appointment(appt.pk)
        except BookingError as e:
            return Response({"detail": str(e)}, status=status.HTTP_409_CONFLICT)
        return Response(AppointmentSerializer(appt).data)

    @action(detail=True, methods=["post"])
    def reschedule(self, request, pk=None):
        appt = self.get_object()
        data = SlotInputSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        try:
            new_appt = reschedule_appointment(appt.pk, data.validated_data["slot"])
        except BookingError as e:
            return Response({"detail": str(e)}, status=status.HTTP_409_CONFLICT)
        return Response(AppointmentSerializer(new_appt).data, status=status.HTTP_201_CREATED)

class WaitlistViewSet(mixins.CreateModelMixin, mixins.ListModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    serializer_class = WaitlistSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return WaitlistEntry.objects.filter(patient=self.request.user)

    def perform_create(self, serializer):
        serializer.save(patient=self.request.user)
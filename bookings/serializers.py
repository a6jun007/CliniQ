from rest_framework import serializers
from django.utils import timezone
from clinics.models import Slot
from .models import Appointment, WaitlistEntry


class AppointmentSerializer(serializers.ModelSerializer):
    doctor = serializers.CharField(source="slot.doctor_clinic.doctor.display_name", read_only=True)
    doctor_clinic = serializers.IntegerField(source="slot.doctor_clinic_id", read_only=True)
    clinic = serializers.CharField(source="slot.doctor_clinic.clinic.name", read_only=True)
    patient_name = serializers.SerializerMethodField()
    start = serializers.DateTimeField(source="slot.start", read_only=True)
    end = serializers.DateTimeField(source="slot.end", read_only=True)

    class Meta:
        model = Appointment
        fields = [
            "id", "patient", "patient_name", "slot", "doctor_clinic",
            "doctor", "clinic", "start", "end", "status", "reason", "created_at",
        ]
        read_only_fields = fields

    def get_patient_name(self, obj):
        return obj.patient.get_full_name() or obj.patient.username


class SlotInputSerializer(serializers.Serializer):
    slot = serializers.IntegerField()
    reason = serializers.CharField(required=False, allow_blank=True, max_length=300)

class WaitlistSerializer(serializers.ModelSerializer):
    doctor = serializers.CharField(source="doctor_clinic.doctor.display_name", read_only=True)
    clinic = serializers.CharField(source="doctor_clinic.clinic.name", read_only=True)

    class Meta:
        model = WaitlistEntry
        fields = ["id", "doctor_clinic", "doctor", "clinic", "date", "status", "created_at"]
        read_only_fields = ["id", "doctor", "clinic", "status", "created_at"]

    def validate(self, data):
        dc, day = data["doctor_clinic"], data["date"]
        user = self.context["request"].user

        if day < timezone.localdate():
            raise serializers.ValidationError("Date is in the past.")

        slots = Slot.objects.filter(doctor_clinic=dc, start__date=day)
        if not slots.exists():
            raise serializers.ValidationError("This doctor has no slots on that day.")
        if slots.filter(status=Slot.Status.AVAILABLE, start__gt=timezone.now()).exists():
            raise serializers.ValidationError("Slots are still available that day. Book one instead.")
        if WaitlistEntry.objects.filter(patient=user, doctor_clinic=dc, date=day,status=WaitlistEntry.Status.WAITING).exists():
            raise serializers.ValidationError("You are already on the waitlist for that day.")
        return data
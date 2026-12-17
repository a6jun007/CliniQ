from rest_framework import serializers
from django.utils import timezone
from clinics.models import Slot
from .models import Appointment, WaitlistEntry, VisitNote, IntakeChecklist, Vitals

class VisitNoteSerializer(serializers.ModelSerializer):
    follow_up_days = serializers.IntegerField(
        required=False, allow_null=True, min_value=1, max_value=365
    )

    class Meta:
        model = VisitNote
        fields = ["diagnosis", "prescription", "follow_up_days", "created_at", "updated_at"]
        read_only_fields = ["created_at", "updated_at"]


class IntakeChecklistSerializer(serializers.ModelSerializer):
    class Meta:
        model = IntakeChecklist
        fields = [
            "allergies",
            "current_medications",
            "symptom_duration",
            "specialty_answers",
            "created_at",
        ]
        read_only_fields = ["created_at"]

    def validate_specialty_answers(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("specialty_answers must be a JSON object.")
        if len(value) > 20:
            raise serializers.ValidationError("Too many intake answers (max 20).")
        cleaned = {}
        for k, v in value.items():
            if not isinstance(k, str) or not isinstance(v, str):
                raise serializers.ValidationError("Each question and answer must be text.")
            key, ans = k.strip(), v.strip()
            if not key or not ans:
                continue
            if len(key) > 150 or len(ans) > 300:
                raise serializers.ValidationError(
                    "Questions must be under 150 characters and answers under 300 characters."
                )
            cleaned[key] = ans
        return cleaned

class AppointmentCreateSerializer(serializers.Serializer):
    slot = serializers.IntegerField()
    reason = serializers.CharField(required=False, allow_blank=True, max_length=300, default="")
    intake = IntakeChecklistSerializer(required=False, allow_null=True)


class VitalsSerializer(serializers.ModelSerializer):
    recorded_by_name = serializers.SerializerMethodField()

    class Meta:
        model = Vitals
        fields = [
            "blood_pressure",
            "temperature",
            "pulse",
            "weight",
            "recorded_by_name",
            "recorded_at",
        ]
        read_only_fields = ["recorded_by_name", "recorded_at"]

    def get_recorded_by_name(self, obj):
        if not obj.recorded_by:
            return None
        return obj.recorded_by.get_full_name() or obj.recorded_by.username

    def validate_blood_pressure(self, value):
        value = value.strip()
        if not value:
            return ""
        parts = value.split("/")
        if len(parts) != 2 or not all(p.isdigit() for p in parts):
            raise serializers.ValidationError("Use systolic/diastolic format, e.g. 120/80.")
        systolic, diastolic = int(parts[0]), int(parts[1])
        if not (50 <= systolic <= 300) or not (30 <= diastolic <= 200) or systolic <= diastolic:
            raise serializers.ValidationError(
                "Enter realistic values with systolic higher than diastolic (e.g. 120/80)."
            )
        return f"{systolic}/{diastolic}"

    def validate(self, attrs):
        has_any = any(
            attrs.get(f) not in (None, "")
            for f in ("blood_pressure", "temperature", "pulse", "weight")
        )
        if not has_any:
            raise serializers.ValidationError("Enter at least one vital sign.")
        return attrs


class AppointmentSerializer(serializers.ModelSerializer):
    doctor = serializers.CharField(source="slot.doctor_clinic.doctor.display_name", read_only=True)
    doctor_clinic = serializers.IntegerField(source="slot.doctor_clinic_id", read_only=True)
    clinic = serializers.CharField(source="slot.doctor_clinic.clinic.name", read_only=True)
    patient_name = serializers.SerializerMethodField()
    start = serializers.DateTimeField(source="slot.start", read_only=True)
    end = serializers.DateTimeField(source="slot.end", read_only=True)
    intake = IntakeChecklistSerializer(read_only=True)
    vitals = VitalsSerializer(read_only=True)
    visit_note = VisitNoteSerializer(read_only=True)

    class Meta:
        model = Appointment
        fields = [
            "id", "patient", "patient_name", "slot", "doctor_clinic",
            "doctor", "clinic", "start", "end", "status", "reason",
            "intake", "vitals", "visit_note", "created_at",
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
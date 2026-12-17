from rest_framework import serializers
from .models import Clinic, Doctor, DoctorClinic, Specialty, ClinicHoliday, Leave, Schedule, Slot


class SpecialtySerializer(serializers.ModelSerializer):
    class Meta:
        model = Specialty
        fields = "__all__"
        intake_questions = serializers.JSONField(
            source="doctor_clinic.doctor.specialty.intake_questions", read_only=True
        )


class ClinicSerializer(serializers.ModelSerializer):
    class Meta:
        model = Clinic
        fields = "__all__"


class DoctorSerializer(serializers.ModelSerializer):
    display_name = serializers.CharField(read_only=True)
    specialty_name = serializers.CharField(source="specialty.name", read_only=True)

    class Meta:
        model = Doctor
        fields = ["id", "user", "display_name", "specialty", "specialty_name", "qualification"]


class DoctorClinicSerializer(serializers.ModelSerializer):
    class Meta:
        model = DoctorClinic
        fields = "__all__"


class ClinicHolidaySerializer(serializers.ModelSerializer):
    class Meta:
        model = ClinicHoliday
        fields = "__all__"


class LeaveSerializer(serializers.ModelSerializer):
    class Meta:
        model = Leave
        fields = "__all__"


class ScheduleSerializer(serializers.ModelSerializer):
    class Meta:
        model = Schedule
        fields = "__all__"

    def validate(self, data):
        if data["start_time"] >= data["end_time"]:
            raise serializers.ValidationError("start_time must be before end_time.")
        if not 0 <= data["weekday"] <= 6:
            raise serializers.ValidationError("weekday must be 0 (Mon) to 6 (Sun).")
        return data


class SlotSerializer(serializers.ModelSerializer):
    specialty_name = serializers.CharField(
        source="doctor_clinic.doctor.specialty.name", read_only=True
    )
    intake_questions = serializers.JSONField(
        source="doctor_clinic.doctor.specialty.intake_questions", read_only=True
    )
    class Meta:
        model = Slot
        fields = [
            "id",
            "doctor_clinic",
            "start",
            "end",
            "status",
            "specialty_name",
            "intake_questions",
        ]


class DoctorSearchSerializer(serializers.ModelSerializer):
    doctor_name = serializers.CharField(source="doctor.display_name")
    specialty = serializers.CharField(source="doctor.specialty.name")
    clinic_name = serializers.CharField(source="clinic.name")
    city = serializers.CharField(source="clinic.city")
    earliest_slot_id = serializers.IntegerField()
    earliest_start = serializers.DateTimeField(source="earliest")

    class Meta:
        model = DoctorClinic
        fields = ["id", "doctor_name", "specialty", "clinic_name", "city",
                  "fee", "earliest_slot_id", "earliest_start"]
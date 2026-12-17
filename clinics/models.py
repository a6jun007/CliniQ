from django.conf import settings
from django.db import models


class Specialty(models.Model):
    name = models.CharField(max_length=100, unique=True)
    intake_questions = models.JSONField(
    default=list,
    blank=True,
    help_text='Optional list of specialty-specific intake prompts, e.g. ["Fever duration?", "Recent travel?"]',
    )

    class Meta:
        verbose_name_plural = "specialties"

    def __str__(self):
        return self.name


class Clinic(models.Model):
    name = models.CharField(max_length=150)
    city = models.CharField(max_length=100, db_index=True)
    address = models.TextField()
    phone = models.CharField(max_length=20, blank=True)
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return f"{self.name} ({self.city})"


class Doctor(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="doctor_profile")
    specialty = models.ForeignKey(Specialty, on_delete=models.PROTECT, related_name="doctors")
    qualification = models.CharField(max_length=200, blank=True)
    clinics = models.ManyToManyField(Clinic, through="DoctorClinic", related_name="doctors")

    @property
    def display_name(self):
        return self.user.get_full_name() or self.user.username

    def __str__(self):
        return f"Dr. {self.display_name}"


class DoctorClinic(models.Model):
    doctor = models.ForeignKey(Doctor, on_delete=models.CASCADE, related_name="placements")
    clinic = models.ForeignKey(Clinic, on_delete=models.CASCADE, related_name="placements")
    fee = models.DecimalField(max_digits=8, decimal_places=2, default=0)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["doctor", "clinic"], name="uniq_doctor_clinic"),
        ]

    def __str__(self):
        return f"{self.doctor} @ {self.clinic.name}"

class ClinicHoliday(models.Model):
    clinic = models.ForeignKey(Clinic, on_delete=models.CASCADE, related_name="holidays")
    date = models.DateField()
    reason = models.CharField(max_length=200, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["clinic", "date"], name="uniq_clinic_holiday"),
        ]


class Leave(models.Model):
    doctor = models.ForeignKey(Doctor, on_delete=models.CASCADE, related_name="leaves")
    date = models.DateField()
    reason = models.CharField(max_length=200, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["doctor", "date"], name="uniq_doctor_leave"),
        ]


class Schedule(models.Model):
    """Weekly recurring working hours for a doctor at a clinic."""
    doctor_clinic = models.ForeignKey(DoctorClinic, on_delete=models.CASCADE, related_name="schedules")
    weekday = models.PositiveSmallIntegerField(help_text="0=Monday ... 6=Sunday")
    start_time = models.TimeField()
    end_time = models.TimeField()
    slot_minutes = models.PositiveSmallIntegerField(default=15)


class Slot(models.Model):
    class Status(models.TextChoices):
        AVAILABLE = "available", "Available"
        BOOKED = "booked", "Booked"

    doctor_clinic = models.ForeignKey(DoctorClinic, on_delete=models.CASCADE,
                                      related_name="slots")
    start = models.DateTimeField()
    end = models.DateTimeField()
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.AVAILABLE)

    class Meta:
        ordering = ["start"]
        constraints = [
            models.UniqueConstraint(fields=["doctor_clinic", "start"], name="uniq_slot_start"),
        ]
        indexes = [
            models.Index(fields=["doctor_clinic", "start", "status"], name="slot_lookup_idx"),
        ]

class ClinicStaff(models.Model):
    """Which clinics a clinic admin is allowed to manage."""
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="clinic_staff")
    clinic = models.ForeignKey(Clinic, on_delete=models.CASCADE, related_name="staff")

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "clinic"], name="uniq_clinic_staff"),
        ]
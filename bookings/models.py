from django.conf import settings
from django.db import models
from decimal import Decimal
from django.db.models import Q
from clinics.models import Slot, DoctorClinic
from django.core.validators import MaxValueValidator, MinValueValidator, RegexValidator


class Appointment(models.Model):
    class Status(models.TextChoices):
        BOOKED = "booked", "Booked"
        CHECKED_IN = "checked_in", "Checked In"
        COMPLETED = "completed", "Completed"
        NO_SHOW = "no_show", "No Show"
        CANCELLED = "cancelled", "Cancelled"

    patient = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="appointments",
    )
    slot = models.ForeignKey(
        Slot,
        on_delete=models.PROTECT,
        related_name="appointments",
    )
    status = models.CharField(
        max_length=15,
        choices=Status.choices,
        default=Status.BOOKED,
        db_index=True,
    )
    reason = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-slot__start"]

    def __str__(self):
        return f"Appt #{self.pk} ({self.get_status_display()})"


class VisitNote(models.Model):
    appointment = models.OneToOneField(
        Appointment,
        on_delete=models.CASCADE,
        related_name="visit_note",
    )
    diagnosis = models.TextField()
    prescription = models.TextField(blank=True)
    follow_up_days = models.PositiveSmallIntegerField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"VisitNote for Appt #{self.appointment_id}"

class WaitlistEntry(models.Model):
    class Status(models.TextChoices):
        WAITING = "waiting", "Waiting"
        FULFILLED = "fulfilled", "Fulfilled"

    patient = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE,related_name="waitlist")
    doctor_clinic = models.ForeignKey(DoctorClinic, on_delete=models.CASCADE, related_name="waitlist")
    date = models.DateField()
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.WAITING)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]
        constraints = [
            # a patient can wait only once per doctor/clinic/day
            models.UniqueConstraint(fields=["patient", "doctor_clinic", "date"],condition=Q(status="waiting"),name="one_waiting_entry_per_day"),
        ]


class IntakeChecklist(models.Model):
    appointment = models.OneToOneField(
        Appointment,
        on_delete=models.CASCADE,
        related_name="intake",
    )
    allergies = models.TextField(blank=True)
    current_medications = models.TextField(blank=True)
    symptom_duration = models.CharField(max_length=120, blank=True)
    specialty_answers = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"Intake for Appt #{self.appointment_id}"


BP_VALIDATOR = RegexValidator(
    regex=r"^\d{2,3}/\d{2,3}$",
    message="Enter blood pressure as systolic/diastolic, e.g. 120/80.",
)


class Vitals(models.Model):
    appointment = models.OneToOneField(
        Appointment,
        on_delete=models.CASCADE,
        related_name="vitals",
    )
    blood_pressure = models.CharField(max_length=20, blank=True, validators=[BP_VALIDATOR])
    temperature = models.DecimalField(
        max_digits=4,
        decimal_places=1,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("90.0")), MaxValueValidator(Decimal("110.0"))],
        help_text="Body temperature in °F",
    )
    pulse = models.PositiveSmallIntegerField(
        null=True,
        blank=True,
        validators=[MinValueValidator(30), MaxValueValidator(250)],
        help_text="Heart rate in bpm",
    )
    weight = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.5")), MaxValueValidator(Decimal("500.0"))],
        help_text="Weight in kg",
    )
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="recorded_vitals",
    )
    recorded_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Vitals for Appt #{self.appointment_id}"
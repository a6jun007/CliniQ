from django.conf import settings
from django.db import models
from django.db.models import Q
from clinics.models import Slot, DoctorClinic


class Appointment(models.Model):
    class Status(models.TextChoices):
        BOOKED = "booked", "Booked"
        CANCELLED = "cancelled", "Cancelled"
        COMPLETED = "completed", "Completed"
        NO_SHOW = "no_show", "No show"

    patient = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE,related_name="appointments")
    slot = models.ForeignKey(Slot, on_delete=models.PROTECT, related_name="appointments")
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.BOOKED)
    reason = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            # a slot can have at most ONE active booking
            models.UniqueConstraint(fields=["slot"], condition=Q(status="booked"),name="one_active_booking_per_slot"),
        ]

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
from .models import Appointment, WaitlistEntry
from django.db import transaction
from django.utils import timezone

from clinics.models import Doctor, Slot


class BookingError(Exception):
    pass


@transaction.atomic
def book_slot(patient, slot_id):
    try:
        slot = Slot.objects.select_related("doctor_clinic").get(pk=slot_id)
    except Slot.DoesNotExist:
        raise BookingError("Slot not found.")

    # Lock the doctor's row. Everyone booking this doctor now queues up here.
    Doctor.objects.select_for_update().get(pk=slot.doctor_clinic.doctor_id)
    slot.refresh_from_db()   # re-read: it may have changed while we waited

    if slot.status != Slot.Status.AVAILABLE:
        raise BookingError("Slot is no longer available.")
    if slot.start <= timezone.now():
        raise BookingError("Slot is in the past.")

    clashes = Appointment.objects.filter(
        status=Appointment.Status.BOOKED,
        slot__start__lt=slot.end,
        slot__end__gt=slot.start,
    )
    if clashes.filter(slot__doctor_clinic__doctor_id=slot.doctor_clinic.doctor_id).exists():
        raise BookingError("Doctor is already booked at that time.")
    if clashes.filter(patient=patient).exists():
        raise BookingError("You already have an appointment at that time.")

    appt = Appointment.objects.create(patient=patient, slot=slot)
    slot.status = Slot.Status.BOOKED
    slot.save(update_fields=["status"])
    return appt


@transaction.atomic
def cancel_appointment(appointment_id):
    appt = Appointment.objects.select_for_update().select_related("slot").get(pk=appointment_id)
    if appt.status != Appointment.Status.BOOKED:
        raise BookingError("Only booked appointments can be cancelled.")
    appt.status = Appointment.Status.CANCELLED
    appt.save(update_fields=["status"])

    slot = appt.slot
    slot.status = Slot.Status.AVAILABLE
    slot.save(update_fields=["status"])
    # step 6 will call promote_waitlist(slot) here
    return appt


@transaction.atomic
def reschedule_appointment(appointment_id, new_slot_id):
    old = Appointment.objects.get(pk=appointment_id)
    new = book_slot(old.patient, new_slot_id)   # book first: if it fails, nothing changes
    cancel_appointment(old.pk)
    return new

def promote_waitlist(slot):
    """Give a freed slot to the longest-waiting patient for that doctor, clinic and day."""
    if slot.start <= timezone.now():
        return None
    entries = WaitlistEntry.objects.select_for_update().filter(
        doctor_clinic=slot.doctor_clinic,
        date=timezone.localtime(slot.start).date(),
        status=WaitlistEntry.Status.WAITING,
    )
    for entry in entries:
        try:
            with transaction.atomic():
                appt = book_slot(entry.patient, slot.pk)
        except BookingError:
            continue          # e.g. this patient has a clash; try the next person
        entry.status = WaitlistEntry.Status.FULFILLED
        entry.save(update_fields=["status"])
        return appt
    return None
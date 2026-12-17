from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from clinics.models import Doctor, Slot
from .models import Appointment, VisitNote, WaitlistEntry, IntakeChecklist, Vitals


class BookingError(Exception):
    pass


def _get_pk(appointment_or_id) -> int:
    return appointment_or_id.pk if isinstance(appointment_or_id, Appointment) else int(appointment_or_id)


@transaction.atomic
def book_slot(patient, slot_id, reason: str = "", intake_data: dict | None = None) -> Appointment:
    try:
        slot = Slot.objects.select_related("doctor_clinic").get(pk=slot_id)
    except Slot.DoesNotExist:
        raise BookingError("Slot not found.")

    Doctor.objects.select_for_update().get(pk=slot.doctor_clinic.doctor_id)
    slot.refresh_from_db()

    if slot.status != Slot.Status.AVAILABLE:
        raise BookingError("Slot is no longer available.")
    if slot.start <= timezone.now():
        raise BookingError("Slot is in the past.")

    active_statuses = [Appointment.Status.BOOKED, Appointment.Status.CHECKED_IN]
    clashes = Appointment.objects.filter(
        status__in=active_statuses,
        slot__start__lt=slot.end,
        slot__end__gt=slot.start,
    )
    if clashes.filter(slot__doctor_clinic__doctor_id=slot.doctor_clinic.doctor_id).exists():
        raise BookingError("Doctor is already booked at that time.")
    if clashes.filter(patient=patient).exists():
        raise BookingError("You already have an appointment at that time.")

    appt = Appointment.objects.create(patient=patient, slot=slot, reason=reason)
    slot.status = Slot.Status.BOOKED
    slot.save(update_fields=["status"])

    if intake_data:
        allergies = (intake_data.get("allergies") or "").strip()
        meds = (intake_data.get("current_medications") or "").strip()
        duration = (intake_data.get("symptom_duration") or "").strip()
        answers = intake_data.get("specialty_answers") or {}
        if allergies or meds or duration or answers:
            IntakeChecklist.objects.create(
                appointment=appt,
                allergies=allergies,
                current_medications=meds,
                symptom_duration=duration,
                specialty_answers=answers,
            )
    return appt


@transaction.atomic
def cancel_appointment(appointment_or_id, by_user=None) -> Appointment:
    pk = _get_pk(appointment_or_id)
    base = Appointment.objects.select_related("slot__doctor_clinic").get(pk=pk)

    # Acquire Doctor lock before Appointment/Slot to match book_slot() lock order
    Doctor.objects.select_for_update().get(pk=base.slot.doctor_clinic.doctor_id)
    appt = Appointment.objects.select_for_update(of=("self",)).select_related("slot").get(pk=pk)

    if appt.status != Appointment.Status.BOOKED:
        raise ValidationError(
            f"Cannot cancel an appointment with status '{appt.get_status_display()}'."
        )

    if by_user is not None and appt.patient_id == by_user.id and appt.slot.start <= timezone.now():
        raise ValidationError("Past appointments cannot be cancelled.")

    appt.status = Appointment.Status.CANCELLED
    appt.save(update_fields=["status"])

    slot = Slot.objects.select_for_update().get(pk=appt.slot_id)
    slot.status = Slot.Status.AVAILABLE
    slot.save(update_fields=["status"])
    promote_waitlist(slot)
    return appt


@transaction.atomic
def check_in_appointment(appointment_or_id) -> Appointment:
    pk = _get_pk(appointment_or_id)
    appt = Appointment.objects.select_for_update().get(pk=pk)
    if appt.status != Appointment.Status.BOOKED:
        raise ValidationError(
            f"Only booked appointments can be checked in (current status: {appt.get_status_display()})."
        )
    appt.status = Appointment.Status.CHECKED_IN
    appt.save(update_fields=["status"])
    return appt


@transaction.atomic
def mark_no_show(appointment_or_id) -> Appointment:
    pk = _get_pk(appointment_or_id)
    appt = Appointment.objects.select_for_update().get(pk=pk)
    if appt.status != Appointment.Status.BOOKED:
        raise ValidationError(
            f"Only booked appointments can be marked as no-show (current status: {appt.get_status_display()})."
        )
    appt.status = Appointment.Status.NO_SHOW
    appt.save(update_fields=["status"])
    return appt


@transaction.atomic
def complete_appointment(
    appointment_or_id,
    diagnosis: str,
    prescription: str = "",
    follow_up_days: int | None = None,
) -> Appointment:
    pk = _get_pk(appointment_or_id)
    appt = Appointment.objects.select_for_update().get(pk=pk)
    allowed = {Appointment.Status.BOOKED, Appointment.Status.CHECKED_IN, Appointment.Status.COMPLETED}
    if appt.status not in allowed:
        raise ValidationError(
            f"Cannot complete an appointment with status '{appt.get_status_display()}'."
        )

    if appt.status != Appointment.Status.COMPLETED:
        appt.status = Appointment.Status.COMPLETED
        appt.save(update_fields=["status"])

    VisitNote.objects.update_or_create(
        appointment=appt,
        defaults={
            "diagnosis": diagnosis.strip(),
            "prescription": prescription.strip(),
            "follow_up_days": follow_up_days,
        },
    )
    return appt


@transaction.atomic
def reschedule_appointment(appointment_or_id, new_slot_id, by_user=None) -> Appointment:
    pk = _get_pk(appointment_or_id)
    old = Appointment.objects.select_related("slot", "intake").get(pk=pk)

    if old.status != Appointment.Status.BOOKED:
        raise ValidationError(
            f"Cannot reschedule an appointment with status '{old.get_status_display()}'."
        )
    if old.slot_id == int(new_slot_id):
        raise ValidationError("Please select a different time slot.")

    intake_data = None
    try:
        old_intake = old.intake
        intake_data = {
            "allergies": old_intake.allergies,
            "current_medications": old_intake.current_medications,
            "symptom_duration": old_intake.symptom_duration,
            "specialty_answers": old_intake.specialty_answers,
        }
    except IntakeChecklist.DoesNotExist:
        pass

    new = book_slot(old.patient, new_slot_id, reason=old.reason, intake_data=intake_data)
    cancel_appointment(old, by_user=by_user)
    return new


def promote_waitlist(slot: Slot):
    """Give a freed slot to the longest-waiting patient for that doctor, clinic, and day."""
    if slot.start <= timezone.now():
        return None
    entries = (
        WaitlistEntry.objects.select_for_update()
        .filter(
            doctor_clinic=slot.doctor_clinic,
            date=timezone.localtime(slot.start).date(),
            status=WaitlistEntry.Status.WAITING,
        )
        .order_by("created_at", "id")
    )
    for entry in entries:
        try:
            with transaction.atomic():
                appt = book_slot(entry.patient, slot.pk)
        except BookingError:
            continue
        entry.status = WaitlistEntry.Status.FULFILLED
        entry.save(update_fields=["status"])
        return appt
    return None

@transaction.atomic
def record_vitals(
    appointment_or_id,
    recorded_by,
    blood_pressure: str = "",
    temperature=None,
    pulse=None,
    weight=None,
) -> Appointment:
    pk = _get_pk(appointment_or_id)
    appt = Appointment.objects.select_for_update().get(pk=pk)
    if appt.status != Appointment.Status.CHECKED_IN:
        raise ValidationError(
            f"Vitals can only be recorded while the patient is checked in "
            f"(current status: {appt.get_status_display()})."
        )

    Vitals.objects.update_or_create(
        appointment=appt,
        defaults={
            "blood_pressure": blood_pressure.strip(),
            "temperature": temperature,
            "pulse": pulse,
            "weight": weight,
            "recorded_by": recorded_by,
        },
    )
    return appt
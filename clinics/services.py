from datetime import datetime, timedelta

from django.utils import timezone

from .models import ClinicHoliday, Leave, Schedule, Slot


def generate_slots(days=30, today=None):
    """Create slots for the next `days` days from every weekly schedule.

    Safe to run repeatedly. Skips clinic holidays, doctor leaves and the past.
    Returns the number of new slots created.
    """
    tz = timezone.get_current_timezone()
    now = timezone.now()
    today = today or timezone.localdate()
    last = today + timedelta(days=days)

    holidays = set(ClinicHoliday.objects
                   .filter(date__gte=today, date__lt=last)
                   .values_list("clinic_id", "date"))
    leaves = set(Leave.objects
                 .filter(date__gte=today, date__lt=last)
                 .values_list("doctor_id", "date"))

    new_slots = []
    for sched in Schedule.objects.select_related("doctor_clinic"):
        dc = sched.doctor_clinic
        step = timedelta(minutes=sched.slot_minutes)

        for offset in range(days):
            day = today + timedelta(days=offset)
            if day.weekday() != sched.weekday:
                continue
            if (dc.clinic_id, day) in holidays or (dc.doctor_id, day) in leaves:
                continue

            cur = timezone.make_aware(datetime.combine(day, sched.start_time), tz)
            end = timezone.make_aware(datetime.combine(day, sched.end_time), tz)
            while cur + step <= end:
                if cur > now:
                    new_slots.append(Slot(doctor_clinic=dc, start=cur, end=cur + step))
                cur += step

    before = Slot.objects.count()
    Slot.objects.bulk_create(new_slots, ignore_conflicts=True, batch_size=1000)
    return Slot.objects.count() - before
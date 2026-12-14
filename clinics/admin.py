from django.contrib import admin

from .models import (Clinic, ClinicHoliday, ClinicStaff, Doctor, DoctorClinic, Leave, Schedule, Slot, Specialty)

for m in (Specialty, Clinic, ClinicHoliday, ClinicStaff, Doctor, DoctorClinic, Schedule, Leave, Slot):
    admin.site.register(m)
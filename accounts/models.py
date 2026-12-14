from django.db import models
from django.contrib.auth.models import AbstractUser

# Create your models here.
class User(AbstractUser):
    class Role(models.TextChoices):
        PATIENT = "patient", "Patient"
        DOCTOR = "doctor", "Doctor"
        CLINIC_ADMIN = "clinic_admin", "Clinic admin"
        PLATFORM_ADMIN = "platform_admin", "Platform admin"

    role = models.CharField(max_length=20, choices = Role.choices, default = Role.PATIENT)
    phone = models.CharField(max_length=15, blank = True)
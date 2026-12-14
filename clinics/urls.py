from django.urls import path, include
from rest_framework.routers import SimpleRouter
from .views import ClinicViewSet, DoctorClinicViewSet, DoctorViewSet, SpecialtyViewSet, ClinicHolidayViewSet, LeaveViewSet, ScheduleViewSet, SlotViewSet, DoctorSearchView

router = SimpleRouter()
router.register("specialties", SpecialtyViewSet)
router.register("clinics", ClinicViewSet)
router.register("doctors", DoctorViewSet)
router.register("doctor-clinics", DoctorClinicViewSet)
router.register("clinic-holidays", ClinicHolidayViewSet)
router.register("leaves", LeaveViewSet)
router.register("schedules", ScheduleViewSet)
router.register("slots", SlotViewSet, basename="slot")

urlpatterns = [
    path("search/doctors/", DoctorSearchView.as_view(), name="doctor-search"),
] + router.urls
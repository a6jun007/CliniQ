from rest_framework.routers import SimpleRouter

from .views import AppointmentViewSet, WaitlistViewSet

router = SimpleRouter()
router.register("appointments", AppointmentViewSet, basename="appointment")
router.register("waitlist", WaitlistViewSet, basename="waitlist")
urlpatterns = router.urls
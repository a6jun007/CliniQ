from django.contrib import admin
from django.urls import include, path
from django.views.generic import TemplateView

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include("accounts.urls")),
    path("api/", include("clinics.urls")),
    path("api/", include("bookings.urls")),
    path("", TemplateView.as_view(template_name="clinics/home.html"), name="home"),
    path("find-doctor/", TemplateView.as_view(template_name="clinics/find_doctor.html"), name="find-doctor"),
    path("manage/", TemplateView.as_view(template_name="clinics/manage.html"), name="manage"),
    path("appointments/", TemplateView.as_view(template_name="bookings/appointments.html"), name="appointments"),
    path("book/", TemplateView.as_view(template_name="bookings/book.html"), name="book"),
    path("reschedule/", TemplateView.as_view(template_name="bookings/reschedule.html"), name="reschedule"),
    path("waitlist/", TemplateView.as_view(template_name="bookings/waitlist.html"), name="waitlist"),
    path("login/", TemplateView.as_view(template_name="accounts/login.html"), name="login"),
]
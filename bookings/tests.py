import threading
from datetime import timedelta
from unittest import skipUnless

from django.db import connection
from django.test import TestCase, TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from bookings.services import BookingError, book_slot, cancel_appointment
from clinics.models import Clinic, Doctor, DoctorClinic, Slot, Specialty


class WorldMixin:
    def setUp(self):
        spec = Specialty.objects.create(name="General")
        duser = User.objects.create_user("dr", password="x", role="doctor")
        self.doctor = Doctor.objects.create(user=duser, specialty=spec)
        c1 = Clinic.objects.create(name="A", city="Kannur", address="x")
        c2 = Clinic.objects.create(name="B", city="Kannur", address="y")
        self.dc1 = DoctorClinic.objects.create(doctor=self.doctor, clinic=c1)
        self.dc2 = DoctorClinic.objects.create(doctor=self.doctor, clinic=c2)
        self.p1 = User.objects.create_user("p1", password="x")
        self.p2 = User.objects.create_user("p2", password="x")
        self.start = timezone.now() + timedelta(days=2)

    def slot(self, dc, start=None, minutes=30):
        start = start or self.start
        return Slot.objects.create(doctor_clinic=dc, start=start,
                                   end=start + timedelta(minutes=minutes))


class BookingTests(WorldMixin, TestCase):
    def test_slot_cannot_be_double_booked(self):
        s = self.slot(self.dc1)
        book_slot(self.p1, s.pk)
        with self.assertRaises(BookingError):
            book_slot(self.p2, s.pk)

    def test_doctor_cannot_be_at_two_clinics_at_once(self):
        s1, s2 = self.slot(self.dc1), self.slot(self.dc2)
        book_slot(self.p1, s1.pk)
        with self.assertRaises(BookingError):
            book_slot(self.p2, s2.pk)

    def test_cancel_frees_the_slot_for_rebooking(self):
        s = self.slot(self.dc1)
        appt = book_slot(self.p1, s.pk)
        cancel_appointment(appt.pk)
        book_slot(self.p2, s.pk)   # works now

    def test_api_flow_and_conflict_status(self):
        s = self.slot(self.dc1)
        c1, c2 = APIClient(), APIClient()
        c1.force_authenticate(self.p1)
        c2.force_authenticate(self.p2)
        self.assertEqual(c1.post("/api/appointments/", {"slot": s.pk}).status_code, 201)
        self.assertEqual(c2.post("/api/appointments/", {"slot": s.pk}).status_code, 409)
        self.assertEqual(len(c2.get("/api/appointments/").data["results"]), 0)


@skipUnless(connection.vendor == "postgresql", "needs PostgreSQL row locking")
class ConcurrencyTests(WorldMixin, TransactionTestCase):
    def test_only_one_of_many_simultaneous_bookings_wins(self):
        s = self.slot(self.dc1)
        patients = [User.objects.create_user(f"x{i}", password="x") for i in range(8)]
        results = []

        def worker(patient):
            try:
                book_slot(patient, s.pk)
                results.append("ok")
            except BookingError:
                results.append("fail")
            finally:
                connection.close()   # each thread has its own DB connection

        threads = [threading.Thread(target=worker, args=(p,)) for p in patients]
        for t in threads: t.start()
        for t in threads: t.join()

        self.assertEqual(results.count("ok"), 1)
        self.assertEqual(results.count("fail"), 7)
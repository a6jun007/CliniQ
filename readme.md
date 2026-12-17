# CliniQ — Multi-Clinic Doctor Booking & Queue Platform

CliniQ is an API-first, multi-clinic doctor appointment and queue management platform built with **Django** and **Django REST Framework (DRF)**. It connects independent clinics onto a unified booking platform with real-time slot availability, strict role-based access control (RBAC), atomic concurrency protection, pre-visit triage intake, check-in vitals, and a full clinical visit lifecycle.

## Key Features

### Patient Experience

* **Earliest-Available Doctor Search:** Search across all clinics by doctor name, specialty, city, clinic, or date, ordered by earliest open slot.
* **Single-Screen 2-Column Booking Flow (`/book/`):** Compact booking layout featuring slot summary and visit reason alongside an optional **Pre-Visit Intake Checklist** (`symptom_duration`, `allergies`, `current_medications`, plus dynamic specialty-specific questions configured on `Specialty.intake_questions`).
* **Atomic Booking & Conflict Prevention:** Book slots safely with database-level locking (`select_for_update()`) to prevent double-booking and overlapping cross-clinic appointments (checking both `booked` and `checked_in` statuses).
* **Rescheduling & Waitlist Auto-Promotion:** Reschedule booked visits in a single atomic transaction (carrying over `reason` and `intake` data, booking the new slot before cancelling the old one). When a slot is cancelled, the longest-waiting patient on the waitlist for that doctor, clinic, and day is automatically promoted.
* **Consultation Notes & Follow-Ups:** View post-visit diagnoses, prescriptions, and recommended follow-up windows with one-tap rebooking.

### Clinic Operations & Clinical Workflow

* **Visit Lifecycle State Machine:** Supports the full consultation lifecycle:
  `booked` → `checked_in` → `completed` / `no_show` (or `cancelled`).
* **Check-In Vitals (`Vitals`):** During the `checked_in` step, doctors and clinic admins can record blood pressure (validated for `systolic > diastolic`), temperature (°F), pulse (bpm), and weight (kg) via the inline `#crud-panel` on `/manage/`.
* **Doctor Consultation Notes (`VisitNote`):** Doctors and authorized clinic admins see the patient's pre-visit intake and check-in vitals as read-only triage context when recording diagnoses, prescriptions, and follow-up days. Once checked in, patients can no longer cancel or reschedule the appointment.
* **Clinic & Network Management Portal (`/manage/`):** Dedicated, role-aware portal with inline form panels for managing appointment queues, vitals, visit notes, weekly schedules, doctor–clinic assignments, clinic holidays, doctor leaves, and specialties.

## Tech Stack & Architecture

* **Backend:** Python 3, Django, Django REST Framework (DRF)
* **Authentication:** JWT (`djangorestframework-simplejwt`) with access/refresh token rotation
* **Frontend:** Lightweight vanilla JS modular architecture (`api.js`, `clinics.js`, `bookings.js`, `accounts.js`) with domain-grouped Django templates (`clinics/`, `bookings/`, `accounts/`) and zero modal dialogs
* **Database:** SQLite (development) / PostgreSQL (recommended for production row-level locking)

### Project Structure

```text
CliniQ/
├── CliniQ/                     # Project settings & URL routing
├── accounts/                   # Custom User model, roles, JWT auth, registration, UserAdmin
├── clinics/                    # Specialties (with intake_questions), Clinics, Doctors, DoctorClinic, Schedules, Holidays, Leaves, Slots
├── bookings/                   # Appointments, IntakeChecklist, Vitals, VisitNote, WaitlistEntry, atomic booking services
├── templates/                  # Domain-grouped HTML templates
│   ├── base.html
│   ├── 404.html
│   ├── 500.html
│   ├── partials/               # Shared header.html & footer.html
│   ├── clinics/                # home.html, find_doctor.html, manage.html
│   ├── bookings/               # appointments.html, book.html, reschedule.html, waitlist.html
│   └── accounts/               # login.html
└── static/
    ├── css/style.css
    ├── img/hero.png            # 4:3 hero illustration
    └── js/                     # api.js, clinics.js, bookings.js, accounts.js
```

## Backend Design Highlights (For Reviewers)

* **Thin Views, Fat Services (`bookings/services.py`):** Business logic and state transitions live in dedicated service functions (`book_slot`, `cancel_appointment`, `reschedule_appointment`, `check_in_appointment`, `record_vitals`, `mark_no_show`, `complete_appointment`, `promote_waitlist`).
* **Deadlock-Safe Lock Ordering:** Both `book_slot()` and `cancel_appointment()` acquire a row-level lock on the `Doctor` record *before* locking `Appointment` or `Slot` rows, preventing circular wait deadlocks under concurrent requests.
* **No-Show Slot Preservation:** Marking an appointment as `no_show` intentionally does *not* release the slot back into open inventory or promote the waitlist, since the time window was held for the patient.
* **Safe ViewSet Mixins:** `AppointmentViewSet` uses `CreateModelMixin`, `ListModelMixin`, `RetrieveModelMixin`, and `GenericViewSet` instead of `ModelViewSet` so appointments cannot be hard-deleted via `DELETE`, preserving clinical history (`IntakeChecklist`, `Vitals`, `VisitNote`).
* **Object-Level Role-Based Access Control (RBAC):** Supports four roles (`patient`, `doctor`, `clinic_admin`, `platform_admin`) enforced at the API queryset and action layers.
* **N+1 Query Prevention:** `AppointmentViewSet.get_queryset()` eagerly loads related `patient`, `slot__doctor_clinic__doctor__user`, `clinic`, `intake`, `vitals`, `vitals__recorded_by`, and `visit_note` via `select_related()`.

## API Endpoints Overview

### Authentication (`/api/auth/`)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/auth/register/` | Register a new patient account |
| `POST` | `/api/auth/token/` | Obtain JWT access & refresh tokens |
| `POST` | `/api/auth/token/refresh/` | Refresh JWT access token |
| `GET` | `/api/auth/me/` | Fetch the current authenticated user's profile |

### Clinics & Search (`/api/`)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/search/doctors/` | Search doctors by `q`, `specialty`, `city`, `clinic`, `date`, `all` |
| `GET` | `/api/slots/` | List available open slots (includes `specialty_name` and `intake_questions`) |
| `CRUD` | `/api/specialties/` | Manage medical specialties and optional `intake_questions` |
| `CRUD` | `/api/clinics/` | Manage clinics |
| `CRUD` | `/api/doctors/` | Manage doctor profiles |
| `CRUD` | `/api/doctor-clinics/` | Manage doctor–clinic assignments and fees |
| `CRUD` | `/api/schedules/` | Manage weekly recurring schedules |
| `CRUD` | `/api/clinic-holidays/` | Manage clinic holidays |
| `CRUD` | `/api/leaves/` | Manage doctor leaves |

### Bookings, Triage & Visit Lifecycle (`/api/`)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET`, `POST` | `/api/appointments/` | List scoped appointments or book a new slot (with optional `intake`) |
| `POST` | `/api/appointments/<id>/cancel/` | Cancel a booked appointment and promote the waitlist |
| `POST` | `/api/appointments/<id>/reschedule/` | Atomically move a booked appointment (carrying over `reason` and `intake`) |
| `POST` | `/api/appointments/<id>/check-in/` | Check in a patient (staff/doctor only) |
| `POST` | `/api/appointments/<id>/vitals/` | Record/update check-in vitals while `checked_in` (staff/doctor only) |
| `POST` | `/api/appointments/<id>/no-show/` | Mark a booked appointment as no-show (staff/doctor only) |
| `POST` | `/api/appointments/<id>/complete/` | Complete visit and create/update `VisitNote` (staff/doctor only) |
| `GET`, `POST`, `DELETE` | `/api/waitlist/` | View, join, or leave a waitlist |

## Local Setup

1. **Clone the repository and create a virtual environment:**

   ```bash
   git clone <your-repo-url>
   cd CliniQ
   python -m venv venv
   # Windows:
   venv\Scripts\activate
   # macOS/Linux:
   source venv/bin/activate
   ```

2. **Install dependencies:**

   ```bash
   pip install -r requirements.txt
   ```

3. **Run migrations:**

   ```bash
   python manage.py makemigrations clinics bookings
   python manage.py migrate
   ```

4. **Create a superuser (for `/admin/` and `platform_admin` access):**

   ```bash
   python manage.py createsuperuser
   ```

5. **Run the development server:**

   ```bash
   python manage.py runserver
   ```

6. **Run tests:**

   ```bash
   python manage.py test
   ```

## Page Routes

| Route | Description |
| :--- | :--- |
| `/` | Home page with hero illustration, quick doctor finder & next visit card |
| `/find-doctor/` | Full customizable doctor & slot search |
| `/login/` | Login & patient registration |
| `/book/` | Single-screen 2-column slot confirmation & pre-visit intake page |
| `/waitlist/` | Join waitlist for a fully booked day |
| `/reschedule/` | Reschedule an existing booked visit |
| `/appointments/` | Patient appointments, intake details, vitals, prescriptions & waitlist |
| `/manage/` | Staff & admin portal (queue, check-in vitals, visit notes & CRUD management) |

## Planned Improvements

* Interactive OpenAPI / Swagger documentation via `drf-spectacular` (`/api/docs/`)
* `HttpOnly` cookie storage for refresh JWTs and DRF rate throttling
* Docker & `docker-compose.yml` setup with PostgreSQL
* Verified patient reviews, prescription PDF export & ICS calendar invites
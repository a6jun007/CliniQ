/* ---------- My appointments & waitlist (templates/bookings/appointments.html) ---------- */
let nextMine = null;

async function loadMine(append = false) {
  if (!state.access) {
    redirectWithToast("/login/?next=%2Fappointments%2F", "Log in to see your appointments.");
    return;
  }
  const box = $("#mine");
  const path = append && nextMine ? nextMine : "/appointments/";
  if (!append) {
    box.replaceChildren(h("p", { class: "empty" }, "Loading…"));
    loadWaitlist();
  }
  const { ok, data } = await api(path);
  if (!append) box.replaceChildren();
  if (!ok) { box.append(h("p", { class: "empty" }, errText(data))); return; }

  const uid = String(myId());
  const mineOnly = data.results.filter(a => String(a.patient) === uid);
  if (!append && !mineOnly.length && !data.next) {
    box.append(h("p", { class: "empty" }, "No appointments yet. Search for a doctor to book one."));
  }
  mineOnly.forEach(a => box.append(appointmentCard(a, false, () => loadMine())));
  nextMine = data.next ? rel(data.next) : null;
  $("#more-mine").hidden = !nextMine;
}

async function loadWaitlist() {
  const box = $("#wait");
  const items = await fetchAll("/waitlist/", true);
  box.replaceChildren();
  if (!items.length) {
    box.append(h("p", { class: "empty" }, "You aren't on any waitlist."));
    return;
  }
  items.forEach(w => {
    const dc = cache.doctorClinics.find(x => x.id === w.doctor_clinic);
    const docName = w.doctor || (dc ? doctorName(dc.doctor) : `#${w.doctor_clinic}`);
    const clinicName = w.clinic || (dc ? clinicNameById(dc.clinic) : "");
    box.append(h("article", { class: "row" },
      h("div", { class: "head" },
        h("div", { class: "info" },
          h("div", { class: "dname" }, "Dr. " + docName),
          h("div", { class: "meta" }, `${clinicName ? clinicName + ", " : ""}${fmtDay(w.date + "T00:00:00+05:30")}`)),
        h("span", { class: "status" }, w.status === "fulfilled" ? "booked for you" : "waiting"),
        w.status === "waiting" && h("button", { class: "btn line sm", onclick: async () => {
          const r = await api(`/waitlist/${w.id}/`, { method: "DELETE" });
          toast(r.ok ? "Removed from the waitlist." : errText(r.data));
          loadWaitlist();
        } }, "Leave"))
    ));
  });
}

/* ---------- Confirm booking page (templates/bookings/book.html) ---------- */
async function initBookPage() {
  const qp = new URLSearchParams(location.search);
  const slotId = qp.get("slot");
  if (!slotId) { window.location.href = "/find-doctor/"; return; }
  if (!state.access) {
    redirectWithToast("/login/?next=" + encodeURIComponent(location.pathname + location.search), "Log in to book an appointment.");
    return;
  }

  const slotRes = await api(`/slots/${slotId}/`, { auth: false });
  if (!slotRes.ok) {
    $("#book-summary").textContent = "This time slot is no longer available. Please pick another slot.";
    $("#confirm-ok").disabled = true;
    return;
  }

  const start = slotRes.data.start;
  const doctor = qp.get("doctor");
  const specialty = qp.get("specialty") || slotRes.data.specialty_name;
  const clinic = qp.get("clinic"), city = qp.get("city"), fee = qp.get("fee");

  $("#book-summary").replaceChildren(
    h("div", { class: "dname" }, doctor ? `Dr. ${doctor}` : `Slot #${slotId}`),
    (specialty || clinic) && h("div", { class: "meta" }, [specialty, clinic, city].filter(Boolean).join(", ")),
    h("div", { class: "meta" }, `${fmtDay(start)} at ${fmtTime(start)}`),
    fee && h("div", { class: "meta" }, `Consultation fee: ₹${Number(fee).toLocaleString("en-IN")}`)
  );

  // Render specialty-specific questions if configured on the Specialty
  const specBox = $("#specialty-intake-fields");
  const questions = Array.isArray(slotRes.data.intake_questions) ? slotRes.data.intake_questions : [];
  specBox.replaceChildren();
  if (questions.length) {
    specBox.append(h("div", { class: "spec-intake-title" }, `${specialty || "Specialty"} questions`));
    questions.forEach((q, idx) => {
      const id = `i-spec-${idx}`;
      specBox.append(
        h("div", { class: "field" },
          h("label", { for: id }, q),
          h("input", { id, maxlength: "300", "data-question": q, placeholder: "Optional answer" })
        )
      );
    });
  }

  $("#confirm-form").onsubmit = async e => {
    e.preventDefault();
    const okBtn = $("#confirm-ok");
    okBtn.disabled = true;

    const specialty_answers = {};
    specBox.querySelectorAll("[data-question]").forEach(el => {
      const ans = el.value.trim();
      if (ans) specialty_answers[el.dataset.question] = ans;
    });

    const intake = {
      symptom_duration: $("#i-duration").value.trim(),
      allergies: $("#i-allergies").value.trim(),
      current_medications: $("#i-meds").value.trim(),
      specialty_answers,
    };
    const hasIntake =
      intake.symptom_duration ||
      intake.allergies ||
      intake.current_medications ||
      Object.keys(specialty_answers).length > 0;

    const body = {
      slot: Number(slotId),
      reason: $("#c-reason").value.trim(),
      ...(hasIntake ? { intake } : {}),
    };

    const { ok, status, data } = await api("/appointments/", { method: "POST", body });
    okBtn.disabled = false;
    if (ok) {
      redirectWithToast("/appointments/", `Booked${doctor ? ": Dr. " + doctor : ""}, ${fmtDay(start)} at ${fmtTime(start)}.`);
      return;
    }
    $("#confirm-err").textContent = status === 409 ? errText(data) + " Go back and pick another time." : errText(data);
  };
}

/* ---------- Reschedule page (templates/bookings/reschedule.html) ---------- */
async function initReschedulePage() {
  const qp = new URLSearchParams(location.search);
  const apptId = qp.get("appointment");
  const returnUrl = safeNextUrl(qp.get("return"), "/appointments/");
  $("#resched-back").href = returnUrl;

  if (!apptId) { window.location.href = returnUrl; return; }
  if (!state.access) {
    redirectWithToast("/login/?next=" + encodeURIComponent(location.pathname + location.search), "Log in to reschedule.");
    return;
  }

  const { ok, data: a } = await api(`/appointments/${apptId}/`);
  if (!ok) { $("#resched-summary").textContent = errText(a); return; }

  $("#resched-summary").replaceChildren(
    h("div", { class: "dname" }, `Dr. ${a.doctor}`),
    h("div", { class: "meta" }, `${a.clinic} · Current time: ${fmtDay(a.start)} at ${fmtTime(a.start)}`)
  );

  const q = a.doctor_clinic ? `?doctor_clinic=${a.doctor_clinic}` : "";
  await loadSlots($("#resched-slots"), {}, `/slots/${q}`, async s => {
    const res = await api(`/appointments/${a.id}/reschedule/`, { method: "POST", body: { slot: s.id } });
    if (res.ok) redirectWithToast(returnUrl, "Appointment moved.");
    else $("#resched-err").textContent = errText(res.data);
  });
}

/* ---------- Join waitlist page (templates/bookings/waitlist.html) ---------- */
function initWaitlistPage() {
  const qp = new URLSearchParams(location.search);
  const dcId = qp.get("dc");
  if (!dcId) { window.location.href = "/find-doctor/"; return; }
  if (!state.access) {
    redirectWithToast("/login/?next=" + encodeURIComponent(location.pathname + location.search), "Log in to join a waitlist.");
    return;
  }

  const doctor = qp.get("doctor"), clinic = qp.get("clinic"), city = qp.get("city");
  $("#wl-summary").replaceChildren(
    h("div", { class: "dname" }, doctor ? `Dr. ${doctor}` : `Clinic assignment #${dcId}`),
    (clinic || city) && h("div", { class: "meta" }, [clinic, city].filter(Boolean).join(", ")),
    h("div", { class: "meta" }, "Pick a fully booked day. If a slot opens up, it will be booked for you automatically.")
  );

  $("#wl-date").min = ymd(new Date());
  $("#wl-form").onsubmit = async e => {
    e.preventDefault();
    const btn = $("#wl-submit");
    btn.disabled = true;
    const { ok, data } = await api("/waitlist/", {
      method: "POST",
      body: { doctor_clinic: Number(dcId), date: $("#wl-date").value },
    });
    btn.disabled = false;
    if (ok) redirectWithToast("/appointments/", "You're on the waitlist.");
    else $("#wl-err").textContent = errText(data);
  };
}

window.appReady.then(async () => {
  if ($("#view-mine")) {
    $("#more-mine").onclick = () => loadMine(true);
    await loadMine();
  } else if ($("#view-book")) {
    await initBookPage();
  } else if ($("#view-resched")) {
    await initReschedulePage();
  } else if ($("#view-wl")) {
    initWaitlistPage();
  }
});
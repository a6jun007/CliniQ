/* ---------- homepage preview (templates/clinics/home.html) ---------- */
let nextResults = null, availCard = null, myNext = null;

function inText(ms) {
  if (ms <= 0 || ms >= 864e5) return "";
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const m = Math.max(1, Math.round(ms / 6e4));
  return " (" + (m < 60 ? rtf.format(m, "minute") : rtf.format(Math.round(m / 60), "hour")) + ")";
}

function renderHeroCard() {
  const c = $("#hcard");
  if (!c) return;
  if (myNext) {
    const ms = new Date(myNext.start) - Date.now();
    $("#hc-title").textContent = "Your next visit";
    $("#hc-spec").textContent = `Dr. ${myNext.doctor}, ${myNext.clinic}`;
    $("#hc-time").textContent = `${dayLabel(myNext.start)} · ${fmtTime(myNext.start)}${inText(ms)}`;
    c.classList.toggle("soon", ms < 864e5);
    c.onclick = () => { window.location.href = "/appointments/"; };
    c.hidden = false;
  } else if (availCard) {
    const r = availCard;
    $("#hc-title").textContent = "Next available";
    $("#hc-spec").textContent = `${r.specialty}, ${r.clinic_name}`;
    $("#hc-time").textContent = `${dayLabel(r.earliest_start)} · ${fmtTime(r.earliest_start)}`;
    c.classList.remove("soon");
    c.onclick = () => goToBook({ id: r.earliest_slot_id, start: r.earliest_start }, r);
    c.hidden = false;
  } else {
    c.hidden = true;
  }
}

async function loadMyNext() {
  if (!$("#hcard") || !state.access) return;
  const uid = String(myId()), now = Date.now();
  let path = "/appointments/", pages = 5, best = null;
  while (path && pages-- > 0) {
    const r = await api(path);
    if (!r.ok) break;
    let pastSeen = false;
    for (const a of r.data.results) {
      if (new Date(a.start) <= now) { pastSeen = true; continue; }
      if (a.status === "booked" && String(a.patient) === uid && (!best || new Date(a.start) < new Date(best.start))) best = a;
    }
    path = !pastSeen && r.data.next ? rel(r.data.next) : null;
  }
  myNext = best;
  renderHeroCard();
}

async function searchHome(append = false) {
  const box = $("#results");
  if (!box) return;
  let path, filtered = false;
  if (append && nextResults) {
    path = nextResults;
  } else {
    const p = new URLSearchParams();
    [["specialty", "#f-specialty"], ["city", "#f-city"], ["date", "#f-date"]].forEach(([k, s]) => {
      const v = $(s).value.trim();
      if (v) { p.set(k, v); filtered = true; }
    });
    if ($("#f-all").checked) { p.set("all", "1"); filtered = true; }
    path = "/search/doctors/?" + p;
    box.replaceChildren(h("p", { class: "empty" }, "Searching…"));
  }
  const { ok, data } = await api(path, { auth: false });
  if (!ok) {
    box.replaceChildren(h("p", { class: "empty" }, "Could not load doctors. Is the server running?"));
    return;
  }
  if (!append) box.replaceChildren();
  if (!append && !data.results.length) {
    box.append(h("p", { class: "empty" }, "No doctors have open slots for these filters. Try another city or specialty."));
  }
  if (!append && !filtered) {
    const first = data.results[0];
    availCard = first && first.earliest_slot_id != null ? first : null;
    renderHeroCard();
  }
  const activeDate = $("#f-date")?.value || "";
  data.results.forEach(r => box.append(doctorRow(r, activeDate)));
  nextResults = data.next ? rel(data.next) : null;
  $("#more-results").hidden = !nextResults;
}

function initHomePage() {
  const cities = [...new Set(cache.clinics.map(c => c.city))].sort();
  $("#st-clinics").textContent = cache.clinics.length;
  $("#st-cities").textContent = cities.length;
  $("#st-specs").textContent = cache.specialties.length;

  $("#f-date").min = ymd(new Date());
  cache.specialties.forEach(s => $("#f-specialty").append(h("option", { value: s.name }, s.name)));
  cities.forEach(c => $("#f-city").append(h("option", { value: c }, c)));

  $("#filters").onsubmit = e => {
    e.preventDefault();
    window.location.href = buildUrl("/find-doctor/", {
      specialty: $("#f-specialty").value,
      city: $("#f-city").value,
      date: $("#f-date").value,
      all: $("#f-all").checked,
    });
  };
  $("#more-results").onclick = () => searchHome(true);
  $("#f-all").onchange = () => searchHome();

  $("#c-primary").onclick = () => {
    const opt = [...$("#f-specialty").options].find(o => /general|primary|family/i.test(o.value));
    window.location.href = buildUrl("/find-doctor/", { specialty: opt ? opt.value : "" });
  };
  $("#c-specialist").onclick = () => { window.location.href = buildUrl("/find-doctor/", { focus: "specialty" }); };
  $("#c-follow").onclick = () => {
    if (state.access) window.location.href = "/appointments/";
    else redirectWithToast("/login/?next=%2Fappointments%2F", "Log in to see your appointments.");
  };

  loadMyNext();
  searchHome();
}

/* ---------- Find a Doctor page (templates/clinics/find_doctor.html) ---------- */
let nextFullResults = null, loadedFullDoctors = [];

function syncClinicOptions() {
  const clinicSel = $("#s-clinic");
  const city = $("#s-city").value;
  const cur = clinicSel.value;
  const filtered = city ? cache.clinics.filter(c => c.city === city) : cache.clinics;
  clinicSel.replaceChildren(
    h("option", { value: "" }, city ? `All clinics in ${city}` : "All clinics"),
    ...filtered.map(c => h("option", { value: c.id }, `${c.name} (${c.city})`))
  );
  if (filtered.some(c => String(c.id) === cur)) clinicSel.value = cur;
}

function syncQuickDayPills() {
  const val = $("#s-date").value;
  const today = ymd(new Date());
  const tomorrow = ymd(new Date(Date.now() + 864e5));
  document.querySelectorAll(".quick-days .pill").forEach(btn => {
    const d = btn.dataset.day;
    btn.classList.toggle("active", (d === "any" && !val) || (d === "today" && val === today) || (d === "tomorrow" && val === tomorrow));
  });
}

function syncFindUrl() {
  history.replaceState(null, "", buildUrl("/find-doctor/", {
    q: $("#s-q").value.trim(),
    specialty: $("#s-specialty").value,
    city: $("#s-city").value,
    clinic: $("#s-clinic").value,
    date: $("#s-date").value,
    all: $("#s-all").checked,
  }));
}

function renderActiveFilterTags() {
  const box = $("#find-tags");
  box.replaceChildren();
  const tags = [];
  const q = $("#s-q").value.trim(), spec = $("#s-specialty").value, city = $("#s-city").value;
  const clinicId = $("#s-clinic").value, date = $("#s-date").value, maxFee = $("#s-fee").value;

  if (q) tags.push([`Doctor: "${q}"`, () => { $("#s-q").value = ""; searchFull(); }]);
  if (spec) tags.push([`Specialty: ${spec}`, () => { $("#s-specialty").value = ""; searchFull(); }]);
  if (city) tags.push([`City: ${city}`, () => { $("#s-city").value = ""; syncClinicOptions(); searchFull(); }]);
  if (clinicId) {
    const c = cache.clinics.find(x => String(x.id) === clinicId);
    tags.push([`Clinic: ${c ? c.name : clinicId}`, () => { $("#s-clinic").value = ""; searchFull(); }]);
  }
  if (date) tags.push([`Date: ${fmtDay(date + "T00:00:00+05:30")}`, () => { $("#s-date").value = ""; syncQuickDayPills(); searchFull(); }]);
  if (maxFee) tags.push([`Max fee: ₹${Number(maxFee).toLocaleString("en-IN")}`, () => { $("#s-fee").value = ""; renderFullList(); }]);
  if ($("#s-all").checked) tags.push(["Including fully booked", () => { $("#s-all").checked = false; searchFull(); }]);

  tags.forEach(([label, onRemove]) => {
    box.append(h("span", { class: "tag" }, label, h("button", { type: "button", "aria-label": `Remove ${label}`, onclick: onRemove }, "×")));
  });
}

function renderFullList() {
  const box = $("#find-results");
  box.replaceChildren();
  const maxFee = $("#s-fee").value ? Number($("#s-fee").value) : null;
  const sort = $("#s-sort").value;

  let list = [...loadedFullDoctors];
  if (maxFee != null) list = list.filter(r => Number(r.fee) <= maxFee);
  if (sort === "fee_asc") list.sort((a, b) => Number(a.fee) - Number(b.fee));
  else if (sort === "fee_desc") list.sort((a, b) => Number(b.fee) - Number(a.fee));
  else if (sort === "name_asc") list.sort((a, b) => a.doctor_name.localeCompare(b.doctor_name));

  $("#find-heading").textContent = $("#s-all").checked ? "All matching doctors" : "Doctors with open slots";
  $("#find-count").textContent = `${list.length} doctor${list.length === 1 ? "" : "s"} shown`;

  if (!list.length) {
    box.append(h("p", { class: "empty" }, "No doctors match your selected filters. Try widening your fee limit, date, or city."));
    return;
  }
  const activeDate = $("#s-date").value;
  list.forEach(r => box.append(doctorRow(r, activeDate)));
}

async function searchFull(append = false) {
  syncFindUrl();
  renderActiveFilterTags();
  const box = $("#find-results");
  let path;
  if (append && nextFullResults) {
    path = nextFullResults;
  } else {
    loadedFullDoctors = [];
    const p = new URLSearchParams();
    [["q", "#s-q"], ["specialty", "#s-specialty"], ["city", "#s-city"], ["clinic", "#s-clinic"], ["date", "#s-date"]].forEach(([k, sel]) => {
      const v = $(sel).value.trim();
      if (v) p.set(k, v);
    });
    if ($("#s-all").checked) p.set("all", "1");
    path = "/search/doctors/?" + p;
    box.replaceChildren(h("p", { class: "empty" }, "Searching doctors…"));
    $("#find-count").textContent = "";
  }

  const { ok, data } = await api(path, { auth: false });
  if (!ok) {
    box.replaceChildren(h("p", { class: "empty" }, "Could not load doctors. Is the server running?"));
    return;
  }
  loadedFullDoctors.push(...data.results);
  nextFullResults = data.next ? rel(data.next) : null;
  $("#find-more").hidden = !nextFullResults;
  renderFullList();
}

function initFindPage() {
  const cities = [...new Set(cache.clinics.map(c => c.city))].sort();
  $("#s-date").min = ymd(new Date());
  cache.specialties.forEach(s => $("#s-specialty").append(h("option", { value: s.name }, s.name)));
  cities.forEach(c => $("#s-city").append(h("option", { value: c }, c)));
  syncClinicOptions();

  const qp = new URLSearchParams(location.search);
  if (qp.get("q")) $("#s-q").value = qp.get("q");
  if (qp.get("specialty")) $("#s-specialty").value = qp.get("specialty");
  if (qp.get("city")) { $("#s-city").value = qp.get("city"); syncClinicOptions(); }
  if (qp.get("clinic")) $("#s-clinic").value = qp.get("clinic");
  if (qp.get("date")) { $("#s-date").value = qp.get("date"); syncQuickDayPills(); }
  if (qp.get("all") === "1") $("#s-all").checked = true;
  if (qp.get("focus") === "specialty") $("#s-specialty").focus({ preventScroll: true });

  $("#full-filters").onsubmit = e => { e.preventDefault(); searchFull(); };
  $("#find-more").onclick = () => searchFull(true);
  $("#s-city").onchange = () => { syncClinicOptions(); searchFull(); };
  $("#s-specialty").onchange = () => searchFull();
  $("#s-clinic").onchange = () => searchFull();
  $("#s-date").onchange = () => { syncQuickDayPills(); searchFull(); };
  $("#s-all").onchange = () => searchFull();
  $("#s-fee").onchange = () => { renderActiveFilterTags(); renderFullList(); };
  $("#s-sort").onchange = () => renderFullList();

  document.querySelectorAll(".quick-days .pill").forEach(btn => {
    btn.onclick = () => {
      const d = btn.dataset.day;
      if (d === "any") $("#s-date").value = "";
      else if (d === "today") $("#s-date").value = ymd(new Date());
      else if (d === "tomorrow") $("#s-date").value = ymd(new Date(Date.now() + 864e5));
      syncQuickDayPills();
      searchFull();
    };
  });

  $("#s-reset").onclick = () => {
    $("#full-filters").reset();
    syncClinicOptions();
    syncQuickDayPills();
    searchFull();
  };

  searchFull();
}

/* ---------- Manage Portal (templates/clinics/manage.html) ---------- */
let activeTab = "queue", nextManage = null, manageFilter = "", crudContext = null;

const MANAGE_TABS = [
  { id: "queue", label: "Appointments Queue", roles: ["doctor", "clinic_admin", "platform_admin"], canCreate: false },
  { id: "schedules", label: "Schedules", roles: ["doctor", "clinic_admin", "platform_admin"], canCreate: () => isClinicOrPlatformAdmin() },
  { id: "assignments", label: "Doctor–Clinic", roles: ["doctor", "clinic_admin", "platform_admin"], canCreate: () => isClinicOrPlatformAdmin() },
  { id: "holidays", label: "Clinic Holidays", roles: ["doctor", "clinic_admin", "platform_admin"], canCreate: () => isClinicOrPlatformAdmin() },
  { id: "clinics", label: "Clinics", roles: ["doctor", "clinic_admin", "platform_admin"], canCreate: () => isPlatformAdmin() },
  { id: "doctors", label: "Doctors", roles: ["doctor", "clinic_admin", "platform_admin"], canCreate: () => isPlatformAdmin() },
  { id: "leaves", label: "Doctor Leaves", roles: ["doctor", "clinic_admin", "platform_admin"], canCreate: () => isPlatformAdmin() },
  { id: "specialties", label: "Specialties", roles: ["doctor", "clinic_admin", "platform_admin"], canCreate: () => isPlatformAdmin() },
];

function closeCrudPanel() {
  crudContext = null;
  $("#crud-panel").hidden = true;
}

function renderManageTabs() {
  closeCrudPanel();
  const box = $("#manage-tabs");
  box.replaceChildren();
  const allowed = MANAGE_TABS.filter(t => t.roles.includes(state.profile.role));
  if (!allowed.some(t => t.id === activeTab)) activeTab = allowed[0].id;
  allowed.forEach(t => {
    box.append(h("button", {
      class: "tab" + (t.id === activeTab ? " active" : ""),
      onclick: () => { activeTab = t.id; manageFilter = ""; renderManageTabs(); renderManageList(); },
    }, t.label));
  });
  const current = allowed.find(t => t.id === activeTab);
  const canAdd = typeof current.canCreate === "function" ? current.canCreate() : current.canCreate;
  const addBtn = $("#manage-add");
  addBtn.hidden = !canAdd;
  addBtn.textContent = `+ Add ${current.label.replace(/s$/, "")}`;
  addBtn.onclick = () => openCrudPanel(activeTab, null);
}

function renderToolbar() {
  const bar = $("#manage-toolbar");
  bar.replaceChildren();
  if (activeTab === "clinics") {
    const cities = [...new Set(cache.clinics.map(c => c.city))].sort();
    bar.append(h("select", {
      onchange: e => { manageFilter = e.target.value; renderManageList(); },
    }, h("option", { value: "" }, "All cities"), ...cities.map(c => h("option", { value: c, selected: manageFilter === c }, c))));
    bar.hidden = false;
  } else {
    bar.hidden = true;
  }
}

async function renderManageList(append = false) {
  if (!append) renderToolbar();
  const box = $("#manage-list");
  if (!append) box.replaceChildren(h("p", { class: "empty" }, "Loading…"));

  const endpointMap = {
    queue: "/appointments/",
    schedules: "/schedules/",
    assignments: "/doctor-clinics/",
    holidays: "/clinic-holidays/",
    clinics: "/clinics/" + (manageFilter ? `?city=${encodeURIComponent(manageFilter)}` : ""),
    doctors: "/doctors/",
    leaves: "/leaves/",
    specialties: "/specialties/",
  };

  const path = append && nextManage ? nextManage : endpointMap[activeTab];
  const { ok, data } = await api(path);
  if (!append) box.replaceChildren();
  if (!ok) { box.append(h("p", { class: "empty" }, errText(data))); return; }

  const items = Array.isArray(data) ? data : (data.results || []);
  nextManage = data.next ? rel(data.next) : null;
  $("#more-manage").hidden = !nextManage;

  if (!append && !items.length) {
    box.append(h("p", { class: "empty" }, "No records found."));
    return;
  }
  items.forEach(item => box.append(renderManageRow(activeTab, item)));
}

function renderManageRow(tab, item) {
  if (tab === "queue") {
    return appointmentCard(
      item,
      true,
      () => renderManageList(),
      appt => openVisitNotePanel(appt),
      appt => openVitalsPanel(appt)
    );
  }

  const canEdit = {
    schedules: isClinicOrPlatformAdmin(),
    assignments: isClinicOrPlatformAdmin(),
    holidays: isClinicOrPlatformAdmin(),
    clinics: isClinicOrPlatformAdmin(),
    doctors: isPlatformAdmin(),
    leaves: isPlatformAdmin(),
    specialties: isPlatformAdmin(),
  }[tab];

  const canDelete = {
    schedules: isClinicOrPlatformAdmin(),
    assignments: isClinicOrPlatformAdmin(),
    holidays: isClinicOrPlatformAdmin(),
    clinics: isPlatformAdmin(),
    doctors: isPlatformAdmin(),
    leaves: isPlatformAdmin(),
    specialties: isPlatformAdmin(),
  }[tab];

  const delPaths = {
    schedules: `/schedules/${item.id}/`,
    assignments: `/doctor-clinics/${item.id}/`,
    holidays: `/clinic-holidays/${item.id}/`,
    clinics: `/clinics/${item.id}/`,
    doctors: `/doctors/${item.id}/`,
    leaves: `/leaves/${item.id}/`,
    specialties: `/specialties/${item.id}/`,
  };

  let title = "", line1 = "", line2 = "";
  if (tab === "schedules") {
    title = dcLabel(item.doctor_clinic);
    line1 = `${WEEKDAYS[item.weekday]} · ${fmtShortTime(item.start_time)} – ${fmtShortTime(item.end_time)}`;
    line2 = `Slot duration: ${item.slot_minutes} mins`;
  } else if (tab === "assignments") {
    title = `Dr. ${doctorName(item.doctor)}`;
    line1 = clinicNameById(item.clinic);
    line2 = `Consultation fee: ₹${Number(item.fee).toLocaleString("en-IN")}`;
  } else if (tab === "holidays") {
    title = clinicNameById(item.clinic);
    line1 = fmtDay(item.date + "T00:00:00+05:30") + ` (${item.date})`;
    line2 = item.reason ? `Reason: ${item.reason}` : "";
  } else if (tab === "clinics") {
    title = `${item.name} — ${item.city}`;
    line1 = item.address;
    line2 = item.phone ? `Phone: ${item.phone}` : "";
  } else if (tab === "doctors") {
    title = `Dr. ${item.display_name || item.user}`;
    line1 = `${item.specialty_name || specialtyNameById(item.specialty)} · User ID #${item.user}`;
    line2 = item.qualification ? `Qualification: ${item.qualification}` : "";
  } else if (tab === "leaves") {
    title = `Dr. ${doctorName(item.doctor)}`;
    line1 = fmtDay(item.date + "T00:00:00+05:30") + ` (${item.date})`;
    line2 = item.reason ? `Reason: ${item.reason}` : "";
  } else if (tab === "specialties") {
    title = item.name;
    line1 = `Specialty ID #${item.id}`;
  }

  return h("article", { class: "row" },
    h("div", { class: "head" },
      h("div", { class: "info" },
        h("div", { class: "dname" }, title),
        line1 && h("div", { class: "meta" }, line1),
        line2 && h("div", { class: "meta" }, line2))),
    (canEdit || canDelete) && h("div", { class: "actions" },
      canEdit && h("button", { class: "btn line sm", onclick: () => openCrudPanel(tab, item) }, "Edit"),
      canDelete && h("button", { class: "btn warn sm", onclick: async () => {
        if (!confirm("Delete this record?")) return;
        const r = await api(delPaths[tab], { method: "DELETE" });
        if (r.ok) {
          toast("Deleted.");
          await refreshLookups(true);
          renderManageList();
        } else {
          toast(errText(r.data));
        }
      } }, "Delete"))
  );
}

function fieldRow(label, inputEl) {
  return h("div", { class: "field" }, h("label", {}, label), inputEl);
}

function selectInput(name, options, currentVal) {
  return h("select", { name, required: true },
    h("option", { value: "" }, "Select…"),
    ...options.map(([val, text]) => h("option", { value: val, selected: String(val) === String(currentVal) }, text))
  );
}

function openVitalsPanel(appt) {
  crudContext = { tab: "vitals", item: appt };
  const box = $("#crud-fields");
  box.replaceChildren();
  $("#crud-err").textContent = "";
  const patientLabel = appt.patient_name || `Patient #${appt.patient}`;
  $("#crud-title").textContent = `${appt.vitals ? "Edit" : "Record"} Check-In Vitals — ${patientLabel}`;

  const intakeEl = renderIntakeBlock(appt.intake);
  if (intakeEl) box.append(intakeEl);

  box.append(
    h("div", { class: "vitals-form-grid" },
      fieldRow("Blood pressure (mmHg)", h("input", {
        name: "blood_pressure",
        placeholder: "e.g. 120/80",
        value: appt.vitals?.blood_pressure || "",
      })),
      fieldRow("Temperature (°F)", h("input", {
        type: "number",
        step: "0.1",
        min: "90",
        max: "110",
        name: "temperature",
        placeholder: "e.g. 98.6",
        value: appt.vitals?.temperature ?? "",
      })),
      fieldRow("Pulse (bpm)", h("input", {
        type: "number",
        min: "30",
        max: "250",
        name: "pulse",
        placeholder: "e.g. 76",
        value: appt.vitals?.pulse ?? "",
      })),
      fieldRow("Weight (kg)", h("input", {
        type: "number",
        step: "0.01",
        min: "0.5",
        max: "500",
        name: "weight",
        placeholder: "e.g. 68.5",
        value: appt.vitals?.weight ?? "",
      }))
    )
  );

  const panel = $("#crud-panel");
  panel.hidden = false;
  panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function openVisitNotePanel(appt) {
  crudContext = { tab: "visit_note", item: appt };
  const box = $("#crud-fields");
  box.replaceChildren();
  const intakeEl = renderIntakeBlock(appt.intake);
  const vitalsEl = renderVitalsBlock(appt.vitals);
  if (intakeEl || vitalsEl) {
    box.append(
      h("div", { class: "triage-context" },
        h("div", { class: "box-label" }, "Triage context"),
        intakeEl,
        vitalsEl
      )
    );
  }
  $("#crud-err").textContent = "";
  const patientLabel = appt.patient_name || `Patient #${appt.patient}`;
  $("#crud-title").textContent = `${appt.visit_note ? "Edit" : "Add"} Visit Note — ${patientLabel}`;

  box.append(
    fieldRow("Diagnosis", h("textarea", {
      name: "diagnosis",
      rows: 2,
      required: true,
      placeholder: "Primary clinical findings or diagnosis",
    }, appt.visit_note?.diagnosis || "")),
    fieldRow("Prescription & Advice (optional)", h("textarea", {
      name: "prescription",
      rows: 3,
      placeholder: "Medications, dosage, and care instructions",
    }, appt.visit_note?.prescription || "")),
    fieldRow("Follow-up after (days, optional)", h("input", {
      type: "number",
      min: "1",
      max: "365",
      name: "follow_up_days",
      placeholder: "e.g. 7",
      value: appt.visit_note?.follow_up_days ?? "",
    }))
  );

  const panel = $("#crud-panel");
  panel.hidden = false;
  panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function openCrudPanel(tab, item) {
  crudContext = { tab, item };
  const box = $("#crud-fields");
  box.replaceChildren();
  $("#crud-err").textContent = "";
  $("#crud-title").textContent = (item ? "Edit " : "Add ") + tab.replace(/s$/, "");

  const clinicOpts = cache.clinics.map(c => [c.id, `${c.name} (${c.city})`]);
  const doctorOpts = cache.doctors.map(d => [d.id, `Dr. ${d.display_name || d.user}`]);
  const specOpts = cache.specialties.map(s => [s.id, s.name]);
  const dcOpts = cache.doctorClinics.map(dc => [dc.id, dcLabel(dc.id)]);

  if (tab === "specialties") {
    box.append(fieldRow("Specialty name", h("input", { name: "name", required: true, value: item?.name || "" })));
  } else if (tab === "clinics") {
    box.append(
      fieldRow("Clinic name", h("input", { name: "name", required: true, value: item?.name || "" })),
      fieldRow("City", h("input", { name: "city", required: true, value: item?.city || "" })),
      fieldRow("Address", h("textarea", { name: "address", rows: 2, required: true }, item?.address || "")),
      fieldRow("Phone", h("input", { name: "phone", value: item?.phone || "" })),
      h("label", { class: "chk-inline" },
        h("input", { type: "checkbox", name: "is_active", checked: item ? item.is_active : true }),
        "Active clinic")
    );
  } else if (tab === "doctors") {
    box.append(
      fieldRow("User ID (existing account)", h("input", { type: "number", name: "user", required: true, value: item?.user || "" })),
      fieldRow("Specialty", selectInput("specialty", specOpts, item?.specialty)),
      fieldRow("Qualification", h("input", { name: "qualification", placeholder: "e.g. MBBS, MD", value: item?.qualification || "" }))
    );
  } else if (tab === "assignments") {
    box.append(
      fieldRow("Doctor", selectInput("doctor", doctorOpts, item?.doctor)),
      fieldRow("Clinic", selectInput("clinic", clinicOpts, item?.clinic)),
      fieldRow("Consultation fee (₹)", h("input", { type: "number", step: "0.01", min: "0", name: "fee", required: true, value: item?.fee ?? "500" }))
    );
  } else if (tab === "schedules") {
    box.append(
      fieldRow("Doctor & Clinic", selectInput("doctor_clinic", dcOpts, item?.doctor_clinic)),
      fieldRow("Day of week", selectInput("weekday", WEEKDAYS.map((w, i) => [i, w]), item?.weekday ?? 0)),
      fieldRow("Start time", h("input", { type: "time", name: "start_time", required: true, value: (item?.start_time || "09:00").slice(0, 5) })),
      fieldRow("End time", h("input", { type: "time", name: "end_time", required: true, value: (item?.end_time || "17:00").slice(0, 5) })),
      fieldRow("Slot duration (minutes)", h("input", { type: "number", min: "5", max: "120", name: "slot_minutes", required: true, value: item?.slot_minutes ?? 15 }))
    );
  } else if (tab === "holidays") {
    box.append(
      fieldRow("Clinic", selectInput("clinic", clinicOpts, item?.clinic)),
      fieldRow("Holiday date", h("input", { type: "date", name: "date", required: true, value: item?.date || "" })),
      fieldRow("Reason (optional)", h("input", { name: "reason", value: item?.reason || "" }))
    );
  } else if (tab === "leaves") {
    box.append(
      fieldRow("Doctor", selectInput("doctor", doctorOpts, item?.doctor)),
      fieldRow("Leave date", h("input", { type: "date", name: "date", required: true, value: item?.date || "" })),
      fieldRow("Reason (optional)", h("input", { name: "reason", value: item?.reason || "" }))
    );
  }

  const panel = $("#crud-panel");
  panel.hidden = false;
  panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function initManagePage() {
  if (!state.access || !isStaffRole()) {
    window.location.href = "/";
    return;
  }
  const roleNames = { doctor: "Doctor", clinic_admin: "Clinic Admin", platform_admin: "Platform Admin" };
  $("#manage-role-label").textContent = `Signed in as ${roleNames[state.profile.role] || state.profile.role}`;
  $("#more-manage").onclick = () => renderManageList(true);
  $("#crud-cancel").onclick = closeCrudPanel;

  $("#crud-form").onsubmit = async e => {
    e.preventDefault();
    const { tab, item } = crudContext;
    const body = Object.fromEntries(new FormData($("#crud-form")).entries());

    if (tab === "clinics") body.is_active = $("#crud-form [name=is_active]").checked;
    ["user", "specialty", "doctor", "clinic", "doctor_clinic", "weekday", "slot_minutes"].forEach(k => {
      if (body[k] !== undefined && body[k] !== "") body[k] = Number(body[k]);
    });

    if (tab === "visit_note") {
  const payload = {
    diagnosis: body.diagnosis || "",
    prescription: body.prescription || "",
    follow_up_days: body.follow_up_days ? Number(body.follow_up_days) : null,
  };
  const saveBtn = $("#crud-save");
  saveBtn.disabled = true;
  const { ok, data } = await api(`/appointments/${item.id}/complete/`, {
    method: "POST",
    body: payload,
  });
  saveBtn.disabled = false;
  if (ok) {
    closeCrudPanel();
    toast("Visit completed and note saved.");
    renderManageList();
  } else {
    $("#crud-err").textContent = errText(data);
  }
  return;
}

    const basePaths = {
      specialties: "/specialties/",
      clinics: "/clinics/",
      doctors: "/doctors/",
      assignments: "/doctor-clinics/",
      schedules: "/schedules/",
      holidays: "/clinic-holidays/",
      leaves: "/leaves/",
    };

    const url = item ? `${basePaths[tab]}${item.id}/` : basePaths[tab];
    const saveBtn = $("#crud-save");
    saveBtn.disabled = true;
    const { ok, data } = await api(url, { method: item ? "PATCH" : "POST", body });
    saveBtn.disabled = false;

    if (ok) {
      closeCrudPanel();
      toast(item ? "Updated." : "Created.");
      await refreshLookups(true);
      renderManageList();
    } else {
      $("#crud-err").textContent = errText(data);
    }
  };

  await refreshLookups(true);
  renderManageTabs();
  renderManageList();
}

window.appReady.then(async () => {
  if ($("#view-manage")) {
    await initManagePage();
    return;
  }
  await refreshLookups(false);
  if ($("#view-find")) initFindPage();
  else if ($("#view-search")) initHomePage();
});
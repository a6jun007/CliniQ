const API = "/api", TZ = "Asia/Kolkata";
const $ = s => document.querySelector(s);
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const state = {
  access: localStorage.getItem("access"),
  refresh: localStorage.getItem("refresh"),
  user: localStorage.getItem("user"),
  profile: null,
};

const cache = {
  specialties: [],
  clinics: [],
  doctors: [],
  doctorClinics: [],
};

/* ---------- DOM & formatting helpers ---------- */
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid);
  return e;
}

const ymd = d => new Date(d).toLocaleDateString("en-CA", { timeZone: TZ });
const fmtTime = d => new Date(d).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: TZ });
const fmtDay = d => new Date(d).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: TZ });
const fmtShortTime = t => {
  if (!t) return "";
  const [hh, mm] = t.split(":");
  return new Date(2000, 0, 1, Number(hh), Number(mm)).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
};

function dayLabel(d) {
  const now = new Date();
  if (ymd(d) === ymd(now)) return "Today";
  if (ymd(d) === ymd(new Date(now.getTime() + 864e5))) return "Tomorrow";
  return fmtDay(d);
}

const initials = n => (n || "?").split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join("");
const rel = url => { const u = new URL(url); return (u.pathname + u.search).replace(/^\/api/, ""); };
const errText = d => !d ? "Something went wrong." : d.detail || Object.entries(d).map(([k, v]) => `${k}: ${[].concat(v).join(" ")}`).join(" ");

let toastTimer;
function toast(msg) {
  const t = $("#toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 4000);
}

function redirectWithToast(url, msg) {
  if (msg) sessionStorage.setItem("flash", msg);
  window.location.href = url;
}

function safeNextUrl(raw, fallback = "/") {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return fallback;
  return raw;
}

function buildUrl(base, params = {}) {
  const p = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== "" && v != null && v !== false) p.set(k, v === true ? "1" : String(v));
  });
  const qs = p.toString();
  return base + (qs ? "?" + qs : "");
}

function go(id) {
  const el = document.getElementById(id);
  if (!el) { window.location.href = "/#" + id; return; }
  el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
}

/* ---------- API + auth ---------- */
function saveSession(access, refresh, user) {
  state.access = access;
  if (refresh) state.refresh = refresh;
  if (user) state.user = user;
  localStorage.setItem("access", access);
  if (refresh) localStorage.setItem("refresh", refresh);
  if (user) localStorage.setItem("user", user);
}

function logout() {
  state.access = state.refresh = state.user = state.profile = null;
  ["access", "refresh", "user"].forEach(k => localStorage.removeItem(k));
  redirectWithToast("/", "Signed out.");
}

async function refreshToken() {
  if (!state.refresh) return false;
  const r = await fetch(API + "/auth/token/refresh/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh: state.refresh }),
  });
  if (!r.ok) { logout(); return false; }
  saveSession((await r.json()).access);
  return true;
}

async function api(path, { method = "GET", body, auth = true } = {}) {
  const send = () => fetch(API + path, {
    method,
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      "Content-Type": "application/json",
      ...(auth && state.access ? { Authorization: "Bearer " + state.access } : {}),
    },
  });
  let res = await send();
  if (res.status === 401 && auth && await refreshToken()) res = await send();
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data };
}

async function fetchAll(path, auth = false, pages = 25) {
  const out = [];
  let p = path;
  while (p && pages-- > 0) {
    const r = await api(p, { auth });
    if (!r.ok || !r.data) break;
    if (Array.isArray(r.data)) { out.push(...r.data); break; }
    out.push(...(r.data.results || []));
    p = r.data.next ? rel(r.data.next) : null;
  }
  return out;
}

async function loadProfile() {
  if (!state.access) { state.profile = null; return; }
  const r = await api("/auth/me/");
  state.profile = r.ok ? r.data : null;
}

function myId() {
  if (state.profile?.id) return state.profile.id;
  try {
    const p = state.access.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(p.padEnd(Math.ceil(p.length / 4) * 4, "="))).user_id;
  } catch { return null; }
}

const isStaffRole = () => ["doctor", "clinic_admin", "platform_admin"].includes(state.profile?.role);
const isPlatformAdmin = () => state.profile?.role === "platform_admin";
const isClinicOrPlatformAdmin = () => ["clinic_admin", "platform_admin"].includes(state.profile?.role);

/* ---------- shared lookup helpers ---------- */
const doctorName = id => {
  const d = cache.doctors.find(x => x.id === id);
  return d ? (d.display_name || `Doctor #${id}`) : `Doctor #${id}`;
};
const clinicNameById = id => {
  const c = cache.clinics.find(x => x.id === id);
  return c ? `${c.name} (${c.city})` : `Clinic #${id}`;
};
const specialtyNameById = id => {
  const s = cache.specialties.find(x => x.id === id);
  return s ? s.name : `Specialty #${id}`;
};
const dcLabel = id => {
  const dc = cache.doctorClinics.find(x => x.id === id);
  return dc ? `Dr. ${doctorName(dc.doctor)} @ ${clinicNameById(dc.clinic)}` : `Assignment #${id}`;
};

async function refreshLookups(includePrivate = false) {
  const calls = [fetchAll("/specialties/", false), fetchAll("/clinics/", false)];
  if (includePrivate && state.access) {
    calls.push(fetchAll("/doctors/", true), fetchAll("/doctor-clinics/", true));
  }
  const [specs, clinics, docs, dcs] = await Promise.all(calls);
  cache.specialties = specs;
  cache.clinics = clinics;
  if (docs) cache.doctors = docs;
  if (dcs) cache.doctorClinics = dcs;
}

/* ---------- shared navigation redirects ---------- */
function goToBook(slot, r) {
  const bookUrl = buildUrl("/book/", {
    slot: slot.id,
    start: slot.start,
    doctor: r.doctor_name,
    specialty: r.specialty,
    clinic: r.clinic_name,
    city: r.city,
    fee: r.fee,
  });
  if (!state.access) {
    redirectWithToast("/login/?next=" + encodeURIComponent(bookUrl), "Log in to book an appointment.");
    return;
  }
  window.location.href = bookUrl;
}

function goToWaitlist(r) {
  const wlUrl = buildUrl("/waitlist/", {
    dc: r.id,
    doctor: r.doctor_name,
    clinic: r.clinic_name,
    city: r.city,
  });
  if (!state.access) {
    redirectWithToast("/login/?next=" + encodeURIComponent(wlUrl), "Log in to join a waitlist.");
    return;
  }
  window.location.href = wlUrl;
}

/* ---------- shared UI cards (doctors, slots, appointments) ---------- */
function doctorRow(r, activeDate = "") {
  const full = r.earliest_slot_id == null;
  const panel = h("div", { class: "slots", hidden: "" });
  const btn = h("button", { class: "btn line sm" }, "See all times");
  btn.onclick = async () => {
    if (!panel.hidden) { panel.hidden = true; btn.textContent = "See all times"; return; }
    panel.hidden = false;
    btn.textContent = "Hide times";
    if (!panel.dataset.loaded) {
      panel.dataset.loaded = "1";
      const slotPath = `/slots/?doctor_clinic=${r.id}` + (activeDate ? `&date=${activeDate}` : "");
      await loadSlots(panel, r, slotPath);
    }
  };
  return h("article", { class: "row" },
    h("div", { class: "head" },
      h("div", { class: "avatar", "aria-hidden": "true" }, initials(r.doctor_name)),
      h("div", { class: "info" },
        h("div", { class: "dname" }, "Dr. " + r.doctor_name),
        h("div", { class: "meta" }, `${r.specialty}, ${r.clinic_name}, ${r.city}`),
        h("div", { class: "meta" }, "Fee ₹" + Number(r.fee).toLocaleString("en-IN"))),
      full
        ? h("div", { class: "next full" }, h("small", {}, "Availability"), "Fully booked")
        : h("div", { class: "next" }, h("small", {}, "Next available"), `${dayLabel(r.earliest_start)}, ${fmtTime(r.earliest_start)}`)),
    h("div", { class: "actions" },
      !full && h("button", { class: "btn sm", onclick: () => goToBook({ id: r.earliest_slot_id, start: r.earliest_start }, r) }, "Book next slot"),
      !full && btn,
      h("button", { class: "btn line sm", onclick: () => goToWaitlist(r) }, "Join waitlist")),
    panel
  );
}

async function loadSlots(panel, r, path, pick) {
  panel.querySelector(".more-slots")?.remove();
  const { ok, data } = await api(path, { auth: false });
  if (!ok) { panel.append(h("p", { class: "meta" }, "Could not load times.")); return; }
  if (!data.results.length && !panel.children.length) panel.append(h("p", { class: "meta" }, "No open times right now."));
  let lastDay = panel.dataset.lastDay, chips;
  for (const s of data.results) {
    const day = fmtDay(s.start);
    if (day !== lastDay) {
      panel.append(h("div", { class: "day" }, day), chips = h("div", { class: "chips" }));
      lastDay = day;
    } else {
      chips = panel.querySelector(".chips:last-of-type");
    }
    chips.append(h("button", { class: "chip", onclick: () => (pick || goToBook)(s, r) }, fmtTime(s.start)));
  }
  panel.dataset.lastDay = lastDay || "";
  if (data.next) {
    panel.append(h("p", { class: "more-slots" }, h("button", { class: "btn line sm", onclick: () => loadSlots(panel, r, rel(data.next), pick) }, "More times")));
  }
}

function renderVisitNoteBlock(note, showPatient, doctorNameText) {
  if (!note) return null;
  return h("div", { class: "visit-note" },
    h("div", { class: "vn-row" }, h("strong", {}, "Diagnosis: "), note.diagnosis),
    note.prescription && h("div", { class: "vn-row" }, h("strong", {}, "Prescription: "), note.prescription),
    note.follow_up_days && h("div", { class: "vn-row" },
      h("strong", {}, "Follow-up: "),
      `Recommended in ${note.follow_up_days} day${note.follow_up_days === 1 ? "" : "s"}`,
      !showPatient && " · ",
      !showPatient && h("a", {
        class: "link",
        href: buildUrl("/find-doctor/", { q: doctorNameText }),
      }, "Book follow-up")
    )
  );
}

function appointmentCard(a, showPatient, onRefresh, onOpenNote = null, onOpenVitals = null) {
  const isBooked = a.status === "booked";
  const isCheckedIn = a.status === "checked_in";
  const isCompleted = a.status === "completed";
  const isFuture = new Date(a.start) > new Date();

  const title = showPatient ? (a.patient_name || `Patient #${a.patient}`) : `Dr. ${a.doctor}`;
  const sub = showPatient
    ? `Dr. ${a.doctor} · ${a.clinic} · ${fmtDay(a.start)} at ${fmtTime(a.start)}`
    : `${a.clinic}, ${fmtDay(a.start)} at ${fmtTime(a.start)}`;
  const returnPath = showPatient ? "/manage/" : "/appointments/";
  const reschedHref = buildUrl("/reschedule/", { appointment: a.id, return: returnPath });

  const postAction = async (endpoint, msg) => {
    const res = await api(`/appointments/${a.id}/${endpoint}/`, { method: "POST" });
    toast(res.ok ? msg : errText(res.data));
    if (res.ok && onRefresh) onRefresh();
    return res;
  };

  const actions = [];
  if (showPatient) {
    if (isBooked) {
      actions.push(h("button", {
        class: "btn sm",
        onclick: async () => {
          const res = await postAction("check-in", "Patient checked in.");
          if (res.ok && onOpenVitals) onOpenVitals(res.data);
        },
      }, "Check in"));
    }
    if (isCheckedIn && onOpenVitals) {
      actions.push(h("button", {
        class: "btn sm",
        onclick: () => onOpenVitals(a),
      }, a.vitals ? "Edit Vitals" : "Record Vitals"));
    }
    if ((isBooked || isCheckedIn) && onOpenNote) {
      actions.push(h("button", {
        class: "btn line sm",
        onclick: () => onOpenNote(a),
      }, "Complete & Add Note"));
    }
    if (isCompleted && onOpenNote) {
      actions.push(h("button", {
        class: "btn line sm",
        onclick: () => onOpenNote(a),
      }, "Edit Visit Note"));
    }
    if (isBooked) {
      actions.push(h("button", {
        class: "btn line sm",
        onclick: async () => {
          if (!confirm("Mark this patient as a no-show?")) return;
          await postAction("no-show", "Marked as no-show.");
        },
      }, "No-show"));
    }
    if (isBooked && isFuture) {
      actions.push(
        h("a", { class: "btn line sm", href: reschedHref }, "Reschedule"),
        h("button", {
          class: "btn warn sm",
          onclick: async () => {
            if (!confirm("Cancel this appointment?")) return;
            await postAction("cancel", "Appointment cancelled.");
          },
        }, "Cancel")
      );
    }
  } else if (isBooked && isFuture) {
    actions.push(
      h("a", { class: "btn line sm", href: reschedHref }, "Reschedule"),
      h("button", {
        class: "btn warn sm",
        onclick: async () => {
          if (!confirm("Cancel this appointment?")) return;
          await postAction("cancel", "Appointment cancelled.");
        },
      }, "Cancel appointment")
    );
  }

  return h("article", { class: "row" },
    h("div", { class: "head" },
      h("div", { class: "avatar", "aria-hidden": "true" }, initials(title)),
      h("div", { class: "info" },
        h("div", { class: "dname" }, title),
        h("div", { class: "meta" }, sub),
        a.reason && h("div", { class: "meta" }, "Reason: " + a.reason)),
      h("span", { class: "status " + a.status }, a.status.replace("_", " "))),
    renderIntakeBlock(a.intake),
    renderVitalsBlock(a.vitals),
    renderVisitNoteBlock(a.visit_note, showPatient, a.doctor),
    actions.length > 0 && h("div", { class: "actions" }, ...actions)
  );
}

/* ---------- navbar + footer ---------- */
function renderNav() {
  const a = $("#acts");
  if (!a) return;
  a.replaceChildren();
  if (state.access) {
    const items = [
      h("span", { class: "hi" }, "Hi, " + (state.profile?.first_name || state.user || "")),
      h("a", { class: "textbtn", href: "/appointments/" }, "My appointments"),
    ];
    if (isStaffRole()) {
      items.push(h("a", { class: "textbtn", href: "/manage/" }, "Manage"));
    }
    items.push(h("button", { class: "textbtn", onclick: logout }, "Log out"));
    a.append(...items);
  } else {
    a.append(h("a", { class: "textbtn", href: "/login/" }, "Log in"));
  }
  a.append(h("a", { class: "btn sm", href: "/find-doctor/" }, "Book a visit"));
}

const links = $("#nav-links"), menuBtn = $("#menu-btn");
if (menuBtn && links) {
  menuBtn.onclick = () => menuBtn.setAttribute("aria-expanded", links.classList.toggle("open"));
  links.querySelectorAll("button, a").forEach(b => b.addEventListener("click", () => {
    links.classList.remove("open");
    menuBtn.setAttribute("aria-expanded", "false");
  }));
}

document.querySelectorAll("[data-go]").forEach(b => {
  b.addEventListener("click", e => {
    if ($("#view-search")) { e.preventDefault(); go(b.dataset.go); }
  });
});

if ($("#f-mine")) {
  $("#f-mine").onclick = () => {
    if (state.access) window.location.href = "/appointments/";
    else redirectWithToast("/login/?next=%2Fappointments%2F", "Log in to see your appointments.");
  };
}

/* ---------- bootstrap shared session ---------- */
window.appReady = (async () => {
  const flash = sessionStorage.getItem("flash");
  if (flash) {
    sessionStorage.removeItem("flash");
    toast(flash);
  }
  await loadProfile();
  renderNav();
})();

function renderIntakeBlock(intake) {
  if (!intake) return null;
  const specEntries = Object.entries(intake.specialty_answers || {});
  if (
    !intake.symptom_duration &&
    !intake.allergies &&
    !intake.current_medications &&
    !specEntries.length
  ) {
    return null;
  }
  return h("div", { class: "intake-box" },
    h("div", { class: "box-label" }, "Pre-visit intake"),
    intake.symptom_duration && h("div", { class: "vn-row" }, h("strong", {}, "Symptom duration: "), intake.symptom_duration),
    intake.allergies && h("div", { class: "vn-row" }, h("strong", {}, "Allergies: "), intake.allergies),
    intake.current_medications && h("div", { class: "vn-row" }, h("strong", {}, "Medications: "), intake.current_medications),
    ...specEntries.map(([q, ans]) => h("div", { class: "vn-row" }, h("strong", {}, q + ": "), ans))
  );
}

function renderVitalsBlock(vitals) {
  if (!vitals) return null;
  const chips = [];
  if (vitals.blood_pressure) chips.push(h("span", { class: "vital-chip" }, h("strong", {}, "BP: "), vitals.blood_pressure + " mmHg"));
  if (vitals.temperature != null && vitals.temperature !== "") chips.push(h("span", { class: "vital-chip" }, h("strong", {}, "Temp: "), vitals.temperature + " °F"));
  if (vitals.pulse != null && vitals.pulse !== "") chips.push(h("span", { class: "vital-chip" }, h("strong", {}, "Pulse: "), vitals.pulse + " bpm"));
  if (vitals.weight != null && vitals.weight !== "") chips.push(h("span", { class: "vital-chip" }, h("strong", {}, "Weight: "), vitals.weight + " kg"));
  if (!chips.length) return null;

  return h("div", { class: "vitals-box" },
    h("div", { class: "box-label" },
      "Check-in vitals",
      vitals.recorded_by_name ? ` · recorded by ${vitals.recorded_by_name}` : ""
    ),
    h("div", { class: "vitals-grid" }, ...chips)
  );
}
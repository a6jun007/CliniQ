const API = "/api", TZ = "Asia/Kolkata";
const $ = s => document.querySelector(s);
const state = { access: localStorage.getItem("access"), refresh: localStorage.getItem("refresh"), user: localStorage.getItem("user") };

/* ---------- helpers ---------- */
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid);
  return e; // text goes in via append(), never innerHTML, so API data can't inject markup
}
const ymd = d => new Date(d).toLocaleDateString("en-CA", { timeZone: TZ });
const fmtTime = d => new Date(d).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: TZ });
const fmtDay = d => new Date(d).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: TZ });
function dayLabel(d) {
  const now = new Date();
  if (ymd(d) === ymd(now)) return "Today";
  if (ymd(d) === ymd(new Date(now.getTime() + 864e5))) return "Tomorrow";
  return fmtDay(d);
}
const initials = n => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join("");
const rel = url => { const u = new URL(url); return (u.pathname + u.search).replace(/^\/api/, ""); };
const errText = d => !d ? "Something went wrong." : d.detail || Object.entries(d).map(([k, v]) => `${k}: ${[].concat(v).join(" ")}`).join(" ");
let toastTimer;
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 4000); }
function go(id) {
  show("search");
  requestAnimationFrame(() => document.getElementById(id).scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }));
}

/* ---------- API + auth ---------- */
function saveSession(access, refresh, user) {
  state.access = access; if (refresh) state.refresh = refresh; if (user) state.user = user;
  localStorage.setItem("access", access);
  if (refresh) localStorage.setItem("refresh", refresh);
  if (user) localStorage.setItem("user", user);
}
function logout() {
  state.access = state.refresh = state.user = null;
  ["access", "refresh", "user"].forEach(k => localStorage.removeItem(k));
  myNext = null; renderHeroCard();
  renderNav(); show("search");
}
async function refreshToken() {
  if (!state.refresh) return false;
  const r = await fetch(API + "/auth/token/refresh/", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refresh: state.refresh }) });
  if (!r.ok) { logout(); return false; }
  saveSession((await r.json()).access); return true;
}
async function api(path, { method = "GET", body, auth = true } = {}) {
  const send = () => fetch(API + path, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { "Content-Type": "application/json", ...(auth && state.access ? { Authorization: "Bearer " + state.access } : {}) }
  });
  let res = await send();
  if (res.status === 401 && auth && await refreshToken()) res = await send();
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data };
}
async function fetchAll(path, pages = 5) {
  const out = []; let p = path;
  while (p && pages-- > 0) {
    const r = await api(p, { auth: false });
    if (!r.ok) break;
    out.push(...r.data.results); p = r.data.next ? rel(r.data.next) : null;
  }
  return out;
}

/* ---------- nav + views ---------- */
function renderNav() {
  const a = $("#acts"); a.replaceChildren();
  if (state.access) {
    a.append(h("span", { class: "hi" }, "Hi, " + (state.user || "")),
      h("button", { class: "textbtn", onclick: () => show("mine") }, "My appointments"),
      h("button", { class: "textbtn", onclick: logout }, "Log out"));
  } else a.append(h("button", { class: "textbtn", onclick: () => openAuth("login") }, "Log in"));
  a.append(h("button", { class: "btn sm", onclick: () => go("finder") }, "Book a visit"));
}
function show(view) {
  $("#view-search").hidden = view !== "search";
  $("#view-mine").hidden = view !== "mine";
  if (view === "mine") { window.scrollTo(0, 0); loadMine(); }
}
$("#home").onclick = () => { show("search"); window.scrollTo(0, 0); };
document.querySelectorAll("[data-go]").forEach(b => b.onclick = () => go(b.dataset.go));

/* care cards */
$("#c-primary").onclick = () => {
  const opt = [...$("#f-specialty").options].find(o => /general|primary|family/i.test(o.value));
  $("#f-specialty").value = opt ? opt.value : ""; search(); go("results-section");
};
$("#c-specialist").onclick = () => { $("#f-specialty").value = ""; go("finder"); $("#f-specialty").focus({ preventScroll: true }); };
$("#c-follow").onclick = () => { if (state.access) show("mine"); else { toast("Log in to see your appointments."); openAuth("login"); } };

/* ---------- search ---------- */
let nextResults = null;
async function search(append = false) {
  const box = $("#results");
  let path, filtered = false;
  if (append && nextResults) path = nextResults;
  else {
    const p = new URLSearchParams();
    [["specialty", "#f-specialty"], ["city", "#f-city"], ["date", "#f-date"]].forEach(([k, s]) => { const v = $(s).value.trim(); if (v) { p.set(k, v); filtered = true; } });
    if ($("#f-all").checked) p.set("all", "1");
    path = "/search/doctors/?" + p;
    box.replaceChildren(h("p", { class: "empty" }, "Searching…"));
  }
  const { ok, data } = await api(path, { auth: false });
  if (!ok) { box.replaceChildren(h("p", { class: "empty" }, "Could not load doctors. Is the server running?")); return; }
  if (!append) box.replaceChildren();
  if (!append && !data.results.length) box.append(h("p", { class: "empty" }, "No doctors have open slots for these filters. Try another city or specialty."));
  if (!append && !filtered) heroCard(data.results[0]);
  data.results.forEach(r => box.append(doctorRow(r)));
  nextResults = data.next ? rel(data.next) : null;
  $("#more-results").hidden = !nextResults;
}

let availCard = null, myNext = null;
function heroCard(r) { availCard = r && r.earliest_slot_id != null ? r : null; renderHeroCard(); }
function inText(ms) {
  if (ms <= 0 || ms >= 864e5) return "";
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const m = Math.max(1, Math.round(ms / 6e4));
  return " (" + (m < 60 ? rtf.format(m, "minute") : rtf.format(Math.round(m / 60), "hour")) + ")";
}
function renderHeroCard() {
  const c = $("#hcard");
  if (myNext) {                       // the signed-in patient's own upcoming visit
    const ms = new Date(myNext.start) - Date.now();
    $("#hc-title").textContent = "Your next visit";
    $("#hc-spec").textContent = `Dr. ${myNext.doctor}, ${myNext.clinic}`;
    $("#hc-time").textContent = `${dayLabel(myNext.start)} · ${fmtTime(myNext.start)}${inText(ms)}`;
    c.classList.toggle("soon", ms < 864e5);
    c.onclick = () => show("mine");
    c.hidden = false;
  } else if (availCard) {             // otherwise the earliest open slot in the network
    const r = availCard;
    $("#hc-title").textContent = "Next available";
    $("#hc-spec").textContent = `${r.specialty}, ${r.clinic_name}`;
    $("#hc-time").textContent = `${dayLabel(r.earliest_start)} · ${fmtTime(r.earliest_start)}`;
    c.classList.remove("soon");
    c.onclick = () => askToBook({ id: r.earliest_slot_id, start: r.earliest_start }, r);
    c.hidden = false;
  } else c.hidden = true;
}
function myId() {   // the user id is inside the JWT payload, so no extra API call is needed
  try {
    const p = state.access.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(p.padEnd(Math.ceil(p.length / 4) * 4, "="))).user_id;
  } catch { return null; }
}
async function loadMyNext() {
  myNext = null;
  if (state.access) {
    const uid = String(myId()), now = Date.now();
    let path = "/appointments/", pages = 5, best = null;
    while (path && pages-- > 0) {       // list is newest first, so stop once past visits appear
      const r = await api(path); if (!r.ok) break;
      let pastSeen = false;
      for (const a of r.data.results) {
        if (new Date(a.start) <= now) { pastSeen = true; continue; }
        if (a.status === "booked" && String(a.patient) === uid && (!best || new Date(a.start) < new Date(best.start))) best = a;
      }
      path = !pastSeen && r.data.next ? rel(r.data.next) : null;
    }
    myNext = best;
  }
  renderHeroCard();
}

function doctorRow(r) {
  const full = r.earliest_slot_id == null;
  const panel = h("div", { class: "slots", hidden: "" });
  const btn = h("button", { class: "btn line sm" }, "See all times");
  btn.onclick = async () => {
    if (!panel.hidden) { panel.hidden = true; btn.textContent = "See all times"; return; }
    panel.hidden = false; btn.textContent = "Hide times";
    if (!panel.dataset.loaded) { panel.dataset.loaded = "1"; await loadSlots(panel, r, `/slots/?doctor_clinic=${r.id}`); }
    if (!panel.dataset.loaded) {
  panel.dataset.loaded = "1";
  const date = $("#f-date").value;
  const slotPath = `/slots/?doctor_clinic=${r.id}` + (date ? `&date=${date}` : "");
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
      full ? h("div", { class: "next full" }, h("small", {}, "Availability"), "Fully booked")
           : h("div", { class: "next" }, h("small", {}, "Next available"), `${dayLabel(r.earliest_start)}, ${fmtTime(r.earliest_start)}`)),
    h("div", { class: "actions" },
      !full && h("button", { class: "btn sm", onclick: () => askToBook({ id: r.earliest_slot_id, start: r.earliest_start }, r) }, "Book next slot"),
      !full && btn,
      h("button", { class: "btn line sm", onclick: () => openWaitlist(r) }, "Join waitlist")),
    panel);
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
    } else chips = panel.querySelector(".chips:last-of-type");
    chips.append(h("button", { class: "chip", onclick: () => (pick || askToBook)(s, r) }, fmtTime(s.start)));
  }
  panel.dataset.lastDay = lastDay || "";
  if (data.next) panel.append(h("p", { class: "more-slots" }, h("button", { class: "btn line sm", onclick: () => loadSlots(panel, r, rel(data.next), pick) }, "More times")));
}

/* ---------- booking ---------- */
let pending = null;
function askToBook(slot, r) {
  if (!state.access) { toast("Log in to book an appointment."); openAuth("login"); return; }
  pending = { slot, r };
  $("#confirm-text").textContent = `Dr. ${r.doctor_name} at ${r.clinic_name}, ${r.city}. ${fmtDay(slot.start)} at ${fmtTime(slot.start)}. Fee ₹${Number(r.fee).toLocaleString("en-IN")}.`;
  $("#confirm-err").textContent = ""; $("#c-reason").value = "";
  $("#confirm").showModal();
}
$("#confirm-cancel").onclick = () => $("#confirm").close();
$("#confirm-form").onsubmit = async e => {
  e.preventDefault();
  const okBtn = $("#confirm-ok"); okBtn.disabled = true;
  const { slot, r } = pending;
  const { ok, status, data } = await api("/appointments/", { method: "POST", body: { slot: slot.id, reason: $("#c-reason").value.trim() } });
  okBtn.disabled = false;
  if (ok) { $("#confirm").close(); toast(`Booked: Dr. ${r.doctor_name}, ${fmtDay(slot.start)} at ${fmtTime(slot.start)}.`); search(); loadMyNext(); return; }
  $("#confirm-err").textContent = status === 404
    ? "The booking endpoint isn't built yet (step 5 of the backend)."
    : status === 409 ? errText(data) + " Close this and pick another time." : errText(data);
};

async function loadMine() {
  const box = $("#mine"); box.replaceChildren(h("p", { class: "empty" }, "Loading…"));
  loadWaitlist(); loadMyNext();
  const { ok, status, data } = await api("/appointments/");
  box.replaceChildren();
  if (!ok) { box.append(h("p", { class: "empty" }, status === 404 ? "Appointments aren't built yet (step 5 of the backend)." : errText(data))); return; }
  if (!data.results.length) { box.append(h("p", { class: "empty" }, "No appointments yet. Search for a doctor to book one.")); return; }
  data.results.forEach(a => {
    const canCancel = a.status === "booked" && new Date(a.start) > new Date();
    box.append(h("article", { class: "row" },
      h("div", { class: "head" },
        h("div", { class: "avatar", "aria-hidden": "true" }, initials(a.doctor)),
        h("div", { class: "info" },
          h("div", { class: "dname" }, "Dr. " + a.doctor),
          h("div", { class: "meta" }, `${a.clinic}, ${fmtDay(a.start)} at ${fmtTime(a.start)}`),
          a.reason && h("div", { class: "meta" }, "Reason: " + a.reason)),
        h("span", { class: "status " + a.status }, a.status.replace("_", " "))),
      canCancel && h("div", { class: "actions" }, h("button", { class: "btn line sm", onclick: () => openResched(a) }, "Reschedule"), h("button", { class: "btn warn sm", onclick: async () => {
        if (!confirm("Cancel this appointment?")) return;
        const res = await api(`/appointments/${a.id}/cancel/`, { method: "POST" });
        toast(res.ok ? "Appointment cancelled." : errText(res.data)); loadMine();
      } }, "Cancel appointment"))));
  });
}

/* ---------- reschedule ---------- */
async function openResched(a) {
  const box = $("#resched-slots"); box.replaceChildren(); delete box.dataset.lastDay;
  $("#resched-text").textContent = `Dr. ${a.doctor} at ${a.clinic}. Now: ${fmtDay(a.start)} at ${fmtTime(a.start)}. Pick a new time.`;
  $("#resched-err").textContent = "";
  $("#resched").showModal();
  await loadSlots(box, {}, `/slots/?doctor_clinic=${a.doctor_clinic}`, async s => {
    const res = await api(`/appointments/${a.id}/reschedule/`, { method: "POST", body: { slot: s.id } });
    if (res.ok) { $("#resched").close(); toast("Appointment moved."); loadMine(); }
    else $("#resched-err").textContent = errText(res.data);
  });
}
$("#resched-close").onclick = () => $("#resched").close();

/* ---------- waitlist ---------- */
let wlTarget = null;
function openWaitlist(r) {
  if (!state.access) { toast("Log in to join a waitlist."); openAuth("login"); return; }
  wlTarget = r;
  $("#wl-text").textContent = `Dr. ${r.doctor_name} at ${r.clinic_name}, ${r.city}. Pick a day that is fully booked. If a slot opens up, it is booked for you automatically.`;
  const d = $("#wl-date"); d.min = ymd(new Date()); d.value = ""; $("#wl-err").textContent = "";
  $("#wl").showModal();
}
$("#wl-cancel").onclick = () => $("#wl").close();
$("#wl-form").onsubmit = async e => {
  e.preventDefault();
  const day = $("#wl-date").value;
  const { ok, data } = await api("/waitlist/", { method: "POST", body: { doctor_clinic: wlTarget.id, date: day } });
  if (ok) { $("#wl").close(); toast("You're on the waitlist. See My appointments."); }
  else $("#wl-err").textContent = errText(data);
};
async function loadWaitlist() {
  const box = $("#wait");
  const { ok, data } = await api("/waitlist/");
  box.replaceChildren();
  if (!ok || !data.results.length) { box.append(h("p", { class: "empty" }, "You aren't on any waitlist.")); return; }
  data.results.forEach(w => box.append(h("article", { class: "row" },
    h("div", { class: "head" },
      h("div", { class: "info" },
        h("div", { class: "dname" }, "Dr. " + w.doctor),
        h("div", { class: "meta" }, `${w.clinic}, ${fmtDay(w.date + "T00:00:00+05:30")}`)),
      h("span", { class: "status" }, w.status === "fulfilled" ? "booked for you" : "waiting"),
      w.status === "waiting" && h("button", { class: "btn line sm", onclick: async () => {
        const r = await api(`/waitlist/${w.id}/`, { method: "DELETE" });
        toast(r.ok ? "Removed from the waitlist." : errText(r.data)); loadWaitlist();
      } }, "Leave")))));
}

/* ---------- login / register ---------- */
let mode = "login";
function openAuth(m) {
  mode = m;
  $("#auth-title").textContent = m === "login" ? "Log in" : "Create an account";
  $("#auth-submit").textContent = m === "login" ? "Log in" : "Create account";
  $("#auth-switch").textContent = m === "login" ? "Create an account" : "I already have an account";
  $("#reg-fields").hidden = m === "login";
  $("#a-pass").autocomplete = m === "login" ? "current-password" : "new-password";
  $("#auth-err").textContent = "";
  $("#auth").showModal();
}
$("#auth-switch").onclick = () => openAuth(mode === "login" ? "register" : "login");
$("#auth-cancel").onclick = () => $("#auth").close();
$("#auth-form").onsubmit = async e => {
  e.preventDefault();
  const username = $("#a-user").value.trim(), password = $("#a-pass").value;
  $("#auth-err").textContent = "";
  if (mode === "register") {
    const r = await api("/auth/register/", { method: "POST", auth: false, body: { username, password, first_name: $("#a-first").value.trim(), email: $("#a-email").value.trim(), phone: $("#a-phone").value.trim() } });
    if (!r.ok) { $("#auth-err").textContent = errText(r.data); return; }
  }
  const t = await api("/auth/token/", { method: "POST", auth: false, body: { username, password } });
  if (!t.ok) { $("#auth-err").textContent = errText(t.data); return; }
  saveSession(t.data.access, t.data.refresh, username);
  $("#auth").close(); $("#auth-form").reset(); renderNav(); loadMyNext();
  toast("Welcome, " + username + ".");
};

/* ---------- menu + footer ---------- */
const links = $("#nav-links"), menuBtn = $("#menu-btn");
function closeMenu() { links.classList.remove("open"); menuBtn.setAttribute("aria-expanded", "false"); }
menuBtn.onclick = () => menuBtn.setAttribute("aria-expanded", links.classList.toggle("open"));
links.querySelectorAll("button").forEach(b => b.addEventListener("click", closeMenu));
$("#f-mine").onclick = () => { if (state.access) { show("mine"); } else { toast("Log in to see your appointments."); openAuth("login"); } };

/* ---------- start ---------- */
$("#filters").onsubmit = e => { e.preventDefault(); search(); go("results-section"); };
$("#more-results").onclick = () => search(true);
$("#f-all").onchange = () => search();
(async () => {
  renderNav(); loadMyNext();
  $("#f-date").min = ymd(new Date());
  const [specs, clinics] = await Promise.all([fetchAll("/specialties/"), fetchAll("/clinics/")]);
  const cities = [...new Set(clinics.map(c => c.city))];
  $("#st-clinics").textContent = clinics.length; $("#st-cities").textContent = cities.length; $("#st-specs").textContent = specs.length;
  specs.forEach(s => $("#f-specialty").append(h("option", { value: s.name }, s.name)));
  [...new Set(clinics.map(c => c.city))].sort().forEach(c => $("#f-city").append(h("option", { value: c }, c)));
  search();
})();
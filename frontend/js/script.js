/* ==========================================================
   MindTrack AI - Frontend logic
   - Builds the country list
   - Validates the form
   - Sends a POST request to the FastAPI backend
   - Animates and displays the predicted score
   ========================================================== */
"use strict";

/* ---------- Configuration ---------- */
const API_URL = "https://mental-health-score-1lqg.onrender.com/predict"; // FastAPI endpoint
const REQUEST_TIMEOUT_MS = 20000;                // abort slow requests
const GAUGE_MAX = 10;                            // display-only: ring is drawn on a 0-10 scale
const CONTACT_EMAIL = "you@example.com";        // TODO: replace with your real contact address

/* Countries. "USA" and "UK" are spelled exactly as in the backend's top_countries list;
   any other country is grouped as "Other" by the backend. */
const COUNTRIES = [
  "Afghanistan", "Albania", "Algeria", "Andorra", "Angola", "Argentina", "Armenia", "Australia",
  "Austria", "Azerbaijan", "Bahamas", "Bahrain", "Bangladesh", "Belarus", "Belgium", "Bhutan",
  "Bolivia", "Bosnia", "Brazil", "Bulgaria", "Cambodia", "Canada", "Chile", "China", "Colombia",
  "Costa Rica", "Croatia", "Cyprus", "Czech Republic", "Denmark", "Ecuador", "Egypt", "Estonia",
  "Finland", "France", "Georgia", "Germany", "Ghana", "Greece", "Hong Kong", "Hungary", "Iceland",
  "India", "Indonesia", "Iran", "Iraq", "Ireland", "Israel", "Italy", "Jamaica", "Japan", "Jordan",
  "Kazakhstan", "Kenya", "Kuwait", "Kyrgyzstan", "Latvia", "Lebanon", "Liechtenstein", "Lithuania",
  "Luxembourg", "Malaysia", "Maldives", "Malta", "Mexico", "Moldova", "Monaco", "Montenegro",
  "Morocco", "Nepal", "Netherlands", "New Zealand", "Nigeria", "North Macedonia", "Norway", "Oman",
  "Pakistan", "Panama", "Paraguay", "Peru", "Philippines", "Poland", "Portugal", "Qatar", "Romania",
  "Russia", "Saudi Arabia", "Serbia", "Singapore", "Slovakia", "Slovenia", "South Africa",
  "South Korea", "Spain", "Sri Lanka", "Sweden", "Switzerland", "Syria", "Taiwan", "Thailand",
  "Trinidad", "Turkey", "UAE", "Uganda", "UK", "Ukraine", "Uruguay", "USA", "Uzbekistan",
  "Vatican City", "Venezuela", "Vietnam", "Yemen", "Zimbabwe", "Other"
];

/* Validation rules. Keys match the FastAPI Pydantic model field names. */
const RULES = {
  age:                     { label: "Age", type: "number", integer: true, min: 10, max: 100 },
  gender:                  { label: "Gender", type: "choice" },
  country:                 { label: "Country", type: "choice" },
  academic_level:          { label: "Academic level", type: "choice" },
  most_used_platform:      { label: "Most used platform", type: "choice" },
  purpose_of_use:          { label: "Purpose of use", type: "choice" },
  avg_daily_usage_hours:   { label: "Average daily usage", type: "number", min: 0, max: 24 },
  daily_unlocks:           { label: "Daily unlocks", type: "number", integer: true, min: 0 },
  study_hours:             { label: "Study hours", type: "number", min: 0, max: 24 },
  physical_activity_hours: { label: "Physical activity hours", type: "number", min: 0, max: 24 },
  sleep_hours_per_night:   { label: "Sleep hours", type: "number", min: 0, max: 24 },
  stress_level:            { label: "Stress level", type: "choice" }
};

/* ---------- DOM references ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const form = $("#predictForm");
const submitBtn = $("#submitBtn");
const resetBtn = $("#resetBtn");
const againBtn = $("#againBtn");
const resultBox = $("#result");
const scoreValue = $("#scoreValue");
const gaugeBar = $("#gaugeBar");
const gauge = $("#gauge");

const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let isSubmitting = false; // blocks duplicate submissions

/* ==========================================================
   Toast notifications
   ========================================================== */
function showToast(message, type = "info", duration = 5000) {
  const icons = { success: "fa-circle-check", error: "fa-circle-exclamation", info: "fa-circle-info" };
  const toast = document.createElement("div");
  toast.className = `toast toast--${type}`;
  toast.setAttribute("role", type === "error" ? "alert" : "status");

  const icon = document.createElement("i");
  icon.className = `fa-solid ${icons[type] || icons.info}`;
  const text = document.createElement("span");
  text.textContent = message;               // textContent: never inject server text as HTML
  const close = document.createElement("button");
  close.className = "toast__close";
  close.setAttribute("aria-label", "Dismiss notification");
  close.innerHTML = "&times;";

  toast.append(icon, text, close);
  $("#toasts").appendChild(toast);

  const remove = () => {
    toast.classList.add("leaving");
    toast.addEventListener("animationend", () => toast.remove(), { once: true });
  };
  close.addEventListener("click", remove);
  setTimeout(remove, duration);
}

/* ==========================================================
   Validation helpers
   ========================================================== */
function getFieldWrapper(name) {
  const el = form.elements[name];
  const node = el instanceof RadioNodeList ? el[0] : el;
  return node ? node.closest(".field") : null;
}

function setError(name, message, root = document) {
  const msg = $(`[data-error-for="${name}"]`, root);
  if (msg) msg.textContent = message || "";
  const wrapper = name === "lifestyle_total" ? null : (root === document ? getFieldWrapper(name) : $(`#${name}`, root)?.closest(".field"));
  if (wrapper) wrapper.classList.toggle("invalid", Boolean(message));
}

/** Validates one field. Returns an error string or "" when valid. */
function validateField(name) {
  const rule = RULES[name];
  const raw = (form.elements[name].value ?? "").toString().trim();

  if (raw === "") {
    return rule.type === "choice" ? `Please select ${rule.label.toLowerCase()}.` : `${rule.label} is required.`;
  }
  if (rule.type === "number") {
    const n = Number(raw);
    if (!Number.isFinite(n)) return `${rule.label} must be a valid number.`;
    if (rule.integer && !Number.isInteger(n)) return `${rule.label} must be a whole number.`;
    if (rule.min !== undefined && n < rule.min) return `${rule.label} must be at least ${rule.min}.`;
    if (rule.max !== undefined && n > rule.max) return `${rule.label} must be ${rule.max} or less.`;
  }
  return "";
}

/** Study + exercise + sleep cannot exceed the 24 hours in a day. */
function validateLifestyleTotal() {
  const names = ["study_hours", "physical_activity_hours", "sleep_hours_per_night"];
  if (names.some((n) => validateField(n) !== "")) return ""; // wait until each field is valid
  const total = names.reduce((sum, n) => sum + Number(form.elements[n].value), 0);
  return total > 24
    ? `Study, physical activity and sleep add up to ${+total.toFixed(1)} hours, which is more than a day has (24). Please adjust them.`
    : "";
}

/** Validates the whole form, shows messages, focuses the first problem. */
function validateForm() {
  let firstInvalid = null;
  for (const name of Object.keys(RULES)) {
    const message = validateField(name);
    setError(name, message);
    if (message && !firstInvalid) firstInvalid = name;
  }
  const totalMessage = validateLifestyleTotal();
  setError("lifestyle_total", totalMessage);
  if (totalMessage && !firstInvalid) firstInvalid = "study_hours";

  if (firstInvalid) {
    const el = form.elements[firstInvalid];
    (el instanceof RadioNodeList ? el[0] : el).focus({ preventScroll: false });
    return false;
  }
  return true;
}

/* ==========================================================
   Build the request payload (field names = Pydantic model)
   ========================================================== */
function buildPayload() {
  const f = form.elements;
  return {
    age: Number(f.age.value),
    gender: f.gender.value,
    country: f.country.value,
    academic_level: f.academic_level.value,
    most_used_platform: f.most_used_platform.value,
    purpose_of_use: f.purpose_of_use.value,
    avg_daily_usage_hours: Number(f.avg_daily_usage_hours.value),
    daily_unlocks: Number(f.daily_unlocks.value),
    study_hours: Number(f.study_hours.value),
    physical_activity_hours: Number(f.physical_activity_hours.value),
    sleep_hours_per_night: Number(f.sleep_hours_per_night.value),
    stress_level: f.stress_level.value
  };
}

/* ==========================================================
   API call
   ========================================================== */
/** Turns a FastAPI/Pydantic 422 body into a readable sentence. */
function describeApiError(status, body) {
  if (body && Array.isArray(body.detail)) {
    return body.detail
      .map((d) => `${(d.loc || []).filter((p) => p !== "body").join(".") || "input"}: ${d.msg}`)
      .join("; ");
  }
  if (body && typeof body.detail === "string") return body.detail;
  if (status >= 500) return "The prediction server hit an internal error. Please try again.";
  return `The server rejected the request (HTTP ${status}).`;
}

async function requestPrediction(payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    let body = null;
    try { body = await response.json(); } catch { /* non-JSON body */ }

    if (!response.ok) throw new Error(describeApiError(response.status, body));

    const score = Number(body?.predicted_mental_health_score);
    if (!body || !Number.isFinite(score)) {
      throw new Error("The server replied, but the response did not contain a valid prediction.");
    }
    return score;
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error("The request timed out. Please check that the backend is running and try again.");
    }
    if (err instanceof TypeError) { // fetch() network failure
      throw new Error(`Could not reach the prediction server at ${API_URL}. Make sure the FastAPI backend is running.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/* ==========================================================
   Submit handling
   ========================================================== */
function setLoading(loading) {
  isSubmitting = loading;
  submitBtn.disabled = loading;
  resetBtn.disabled = loading;
  submitBtn.classList.toggle("loading", loading);
  submitBtn.setAttribute("aria-busy", String(loading));
  $(".btn__label", submitBtn).lastChild.textContent = loading ? " Predicting…" : " Submit Prediction";
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (isSubmitting) return;                 // prevent multiple submissions

  if (!validateForm()) {
    showToast("Please fix the highlighted fields and try again.", "error");
    return;
  }

  setLoading(true);
  try {
    const score = await requestPrediction(buildPayload());
    showResult(score);
    showToast("Prediction complete.", "success", 3500);
  } catch (err) {
    showToast(err.message, "error", 8000);
  } finally {
    setLoading(false);
  }
});

/* Live validation: clear errors as the user corrects a field */
form.addEventListener("input", (e) => liveValidate(e.target));
form.addEventListener("change", (e) => liveValidate(e.target));
form.addEventListener("focusout", (e) => {
  if (e.target.name in RULES && e.target.type !== "radio") liveValidate(e.target, true);
});

function liveValidate(target, showEmpty = false) {
  const name = target.name;
  if (!(name in RULES)) return;
  const message = validateField(name);
  const isEmpty = (target.value ?? "") === "";
  if (!message || !isEmpty || showEmpty) setError(name, message);
  if (["study_hours", "physical_activity_hours", "sleep_hours_per_night"].includes(name)) {
    setError("lifestyle_total", validateLifestyleTotal());
  }
}

/* ==========================================================
   Result display & animation
   ========================================================== */
const CIRCUMFERENCE = 2 * Math.PI * 86; // matches r="86" in the SVG

function showResult(score) {
  resultBox.hidden = false;
  resultBox.classList.remove("show");
  void resultBox.offsetWidth;               // restart CSS animation
  resultBox.classList.add("show");
  gauge.setAttribute("aria-label", `Predicted mental health score: ${score.toFixed(2)}`);
  resultBox.scrollIntoView({ behavior: prefersReducedMotion ? "auto" : "smooth", block: "center" });
  animateScore(score);
}

function animateScore(score) {
  const target = Math.min(Math.max(score / GAUGE_MAX, 0), 1) * CIRCUMFERENCE;
  const duration = prefersReducedMotion ? 0 : 1600;
  const start = performance.now();
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);

  gaugeBar.style.strokeDashoffset = CIRCUMFERENCE;
  const tick = (now) => {
    const t = duration === 0 ? 1 : Math.min((now - start) / duration, 1);
    const e = easeOut(t);
    scoreValue.textContent = (score * e).toFixed(2);
    gaugeBar.style.strokeDashoffset = CIRCUMFERENCE - target * e;
    if (t < 1) requestAnimationFrame(tick);
    else scoreValue.textContent = score.toFixed(2);
  };
  requestAnimationFrame(tick);
}

/* ==========================================================
   Reset / predict again
   ========================================================== */
function resetForm() {
  form.reset();
  $$(".field.invalid").forEach((f) => f.classList.remove("invalid"));
  $$("#predictForm .error").forEach((e) => (e.textContent = ""));
  resultBox.hidden = true;
  resultBox.classList.remove("show");
}

resetBtn.addEventListener("click", () => {
  resetForm();
  showToast("Form has been reset.", "info", 2500);
});

againBtn.addEventListener("click", () => {
  resetForm();
  $("#prediction").scrollIntoView({ behavior: prefersReducedMotion ? "auto" : "smooth" });
  setTimeout(() => form.elements.age.focus({ preventScroll: true }), 500);
});

/* ==========================================================
   Country dropdown
   ========================================================== */
function populateCountries() {
  const select = $("#country");
  const frag = document.createDocumentFragment();
  COUNTRIES.forEach((c) => {
    const opt = document.createElement("option");
    opt.value = opt.textContent = c;
    frag.appendChild(opt);
  });
  select.appendChild(frag);
}

/* ==========================================================
   Navigation: sticky style, mobile menu, scroll spy
   ========================================================== */
const navbar = $("#navbar");
const navToggle = $("#navToggle");
const navMenu = $("#navMenu");
const navLinks = $$(".nav-link");

function setMenu(open) {
  navMenu.classList.toggle("open", open);
  navbar.classList.toggle("menu-open", open);
  navToggle.setAttribute("aria-expanded", String(open));
}
navToggle.addEventListener("click", () => setMenu(navToggle.getAttribute("aria-expanded") !== "true"));
navLinks.forEach((l) => l.addEventListener("click", () => setMenu(false)));
document.addEventListener("keydown", (e) => { if (e.key === "Escape") setMenu(false); });

window.addEventListener("scroll", () => navbar.classList.toggle("scrolled", window.scrollY > 20), { passive: true });
navbar.classList.toggle("scrolled", window.scrollY > 20);

const spy = new IntersectionObserver((entries) => {
  entries.forEach((entry) => {
    if (!entry.isIntersecting) return;
    navLinks.forEach((l) => l.classList.toggle("active", l.getAttribute("href") === `#${entry.target.id}`));
  });
}, { rootMargin: "-45% 0px -50% 0px" });
["home", "prediction", "about", "contact"].forEach((id) => spy.observe(document.getElementById(id)));

/* Fade-in on scroll */
function initReveal() {
  const targets = $$(".section__head, .feature, .disclaimer, .contact__form, .form-section");
  targets.forEach((el) => el.classList.add("reveal"));
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } });
  }, { threshold: 0.12 });
  targets.forEach((el) => io.observe(el));
}

/* ==========================================================
   Contact form (opens the visitor's email app via mailto:)
   ========================================================== */
const contactForm = $("#contactForm");
contactForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("#cName").value.trim();
  const email = $("#cEmail").value.trim();
  const message = $("#cMessage").value.trim();
  let ok = true;

  const check = (id, bad, text) => {
    const msg = $(`[data-error-for="${id}"]`, contactForm);
    msg.textContent = bad ? text : "";
    $(`#${id}`).closest(".field").classList.toggle("invalid", bad);
    if (bad) ok = false;
  };
  check("cName", !name, "Please enter your name.");
  check("cEmail", !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), "Please enter a valid email address.");
  check("cMessage", message.length < 5, "Please write a short message.");
  if (!ok) return;

  const subject = encodeURIComponent(`MindTrack AI enquiry from ${name}`);
  const body = encodeURIComponent(`${message}\n\n— ${name} (${email})`);
  window.location.href = `mailto:${CONTACT_EMAIL}?subject=${subject}&body=${body}`;
  showToast("Opening your email app…", "success", 3000);
  contactForm.reset();
});

/* ---------- Init ---------- */
populateCountries();
initReveal();
$("#year").textContent = new Date().getFullYear();

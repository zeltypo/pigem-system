var ROOT = window.ROOT || "";

function screeningTimeLabel(screening) {
  var stamp = screening.background_state === "running" ? screening.started_at : screening.queued_at;
  if (!stamp || !Number.isFinite(Date.parse(stamp))) return "Waiting for update";
  var seconds = Math.max(0, Math.floor((Date.now() - Date.parse(stamp)) / 1000));
  var label = Math.floor(seconds / 60) + "m " + (seconds % 60) + "s";
  if (screening.background_state !== "running") return "Waiting " + label;
  return "Elapsed " + label;
}

function canChangeApplicationStatus(current, next) {
  if (current === next) return true;
  var steps = {
    "Pending Review": ["Under Agent Review"],
    "Under Agent Review": ["Encoding", "Rejected"],
    "Encoding": ["Approved", "Rejected"],
    "Approved": [],
    "Rejected": []
  };
  return (steps[current] || []).includes(next);
}

// Common rejection reasons. minor = the customer can correct and resubmit; major = cannot be corrected.
// Fixed reasons for each rejection level. "Other" needs a typed reason.
// Minor = the customer can correct it and resubmit the same application.
// Major = it cannot be corrected; the application is closed.
var REJECTION_REASONS = {
  minor: [
    "Unclear or unreadable ID photo",
    "Wrong side, or the same photo for front and back",
    "Photo is not an accepted ID",
    "ID type does not match the selected ID type",
    "Expired ID (upload another valid ID)",
    "Name, birth date or ID number does not match the ID",
    "Incomplete address or wrong map pin",
    "Wrong or unreachable mobile number",
    "Email or mobile number already used with the provider (give another)",
    "Other"
  ],
  major: [
    "Applicant is under 18 years old",
    "Outstanding balance with the provider",
    "Unfinished lock-in contract with the provider",
    "Applicant already has an active account with the provider",
    "No provider facilities in the installation area",
    "Suspected fake or altered ID",
    "Duplicate application",
    "Customer cancelled the application",
    "Other"
  ]
};
var REJECTION_LEVEL_HELP = {
  minor: "Minor: the customer can fix this. They correct the same application and resubmit it, and it is screened again.",
  major: "Major: this cannot be fixed. The application is closed; the customer may send a new application or contact PIGEM."
};

// Who rejected: before encoding it is the Agent, during encoding it is the provider's validator.
function rejectionSourceFor(app) {
  return app.status === "Encoding" ? "provider" : "agent";
}

// Reject dialog for Agents and Managers. Calls onSave({level, reason}) when confirmed.
function openRejectDialog(app, onSave) {
  var source = rejectionSourceFor(app);
  openPopup(
    '<h2>' + (source === "provider" ? "Record Provider Rejection" : "Reject Application") + '</h2>' +
    '<p class="small muted">' + escapeHtml(app.ref_no || "") + ' &middot; ' + escapeHtml(app.full_name || "") + '</p>' +
    '<fieldset class="mt"><legend>Can the customer fix it?</legend>' +
      '<label><input type="radio" name="reject-level" value="minor" checked> Minor &mdash; customer can correct and resubmit</label><br>' +
      '<label><input type="radio" name="reject-level" value="major"> Major &mdash; cannot be corrected</label></fieldset>' +
    '<p id="reject-level-help" class="small muted"></p>' +
    '<label class="mt" for="reject-reason">Reason</label><select id="reject-reason"></select>' +
    '<label class="mt" for="reject-remark" id="reject-remark-label">Remark (optional)</label>' +
    '<textarea id="reject-remark" rows="3" maxlength="900" placeholder="Extra details for the customer"></textarea>' +
    '<p id="reject-status" class="small mt" role="status"></p>' +
    '<div class="row between mt"><button type="button" class="btn btn-outline" onclick="closePopup()">Cancel</button>' +
    '<button type="button" class="btn btn-red" id="reject-save">Reject</button></div>',
    { showCloseX: true, closeOnBackdrop: false, closeOnEscape: true }
  );
  var select = document.getElementById("reject-reason");
  function fillReasons() {
    var level = document.querySelector('input[name="reject-level"]:checked').value;
    select.innerHTML = REJECTION_REASONS[level].map(function (text) {
      return '<option>' + escapeHtml(text) + '</option>';
    }).join("");
    document.getElementById("reject-level-help").textContent = REJECTION_LEVEL_HELP[level];
    showRemarkRule();
  }
  function showRemarkRule() {
    document.getElementById("reject-remark-label").textContent =
      select.value === "Other" ? "Reason (required for Other)" : "Remark (optional)";
  }
  document.querySelectorAll('input[name="reject-level"]').forEach(function (input) { input.onchange = fillReasons; });
  select.onchange = showRemarkRule;
  fillReasons();
  document.getElementById("reject-save").onclick = async function () {
    var button = this;
    var remark = document.getElementById("reject-remark").value.trim();
    var level = document.querySelector('input[name="reject-level"]:checked').value;
    if (select.value === "Other" && !remark) {
      document.getElementById("reject-status").textContent = "Type the reason when you choose Other.";
      return;
    }
    button.disabled = true;
    try {
      var reason = select.value === "Other" ? remark : select.value + (remark ? ". " + remark : "");
      await onSave({ level: level, reason: reason });
      // Close the dialog unless onSave already replaced it with a result message.
      if (document.getElementById("reject-save")) closePopup();
    } catch (error) {
      document.getElementById("reject-status").textContent = error.message || "Could not reject this application.";
      button.disabled = false;
    }
  };
}

var CONFIG = {

  SUPABASE_URL: (window.PIGEM_CONFIG || {}).SUPABASE_URL || "",
  SUPABASE_ANON_KEY: (window.PIGEM_CONFIG || {}).SUPABASE_ANON_KEY || "",

  PUBLIC_URL: window.location.origin,
  API_URL: "/api",

  ASSET_SOURCE: "supabase",

  LOCATIONIQ_API_KEY: (window.PIGEM_CONFIG || {}).LOCATIONIQ_API_KEY || "",

  RECAPTCHA_SITE_KEY: (window.PIGEM_CONFIG || {}).RECAPTCHA_SITE_KEY || "6LeOtSQuAAAAAKT1qnD6vPQkTvXC22Zg4XgUumnq",

  // Public support email shown in the "Help from PIGEM" pop-up. Empty = the email line is hidden.
  SUPPORT_EMAIL: (window.PIGEM_CONFIG || {}).SUPPORT_EMAIL || "pigem.support.info@gmail.com",

  PLANS: [
    { id: "1000", name: "Plan 1000", speed: 100, price: 1000, tag: "Fiber for your home", featured: false },
    { id: "1400", name: "Plan 1400", speed: 300, price: 1400, tag: "Most chosen", featured: true },
    { id: "1900", name: "Plan 1900", speed: 500, price: 1900, tag: "Fiber for your home", featured: false }
  ],

  PLAN_INCLUSIONS: [
    "Unlimited pure fiber internet",
    "No lock-in",
    "Zero modem fee",
    "50% discount on the ₱2,000 one-time installation fee"
  ],

  STATUSES: ["Pending Review", "Under Agent Review", "Encoding", "Approved", "Rejected"],

  MAP_CENTER: [14.3294, 120.9367],

  SERVICE_AREAS: [
    "metro manila", "ncr", "national capital region", "manila", "quezon city", "makati", "pasig", "taguig",
    "caloocan", "pasay", "paranaque", "las pinas", "muntinlupa", "marikina",
    "mandaluyong", "san juan", "valenzuela", "malabon", "navotas", "pateros",
    "bulacan", "malolos", "meycauayan", "san jose del monte", "marilao", "santa maria", "bocaue", "baliuag", "plaridel", "pulilan", "guiguinto", "balagtas", "obando", "hagonoy", "calumpit",
    "cavite", "dasmarinas", "bacoor", "imus", "general trias", "trece martires", "tagaytay", "tanza", "silang", "carmona", "kawit", "noveleta", "rosario", "naic", "anza", "alfonso", "indang", "amadeo", "mendez", "gen. mariano alvarez", "gma",
    "laguna", "binan", "santa rosa", "cabuyao", "calamba", "san pedro", "los banos", "san pablo", "sta. rosa", "bay", "calauan", "pila", "santa cruz", "pagsanjan",
    "rizal", "antipolo", "cainta", "taytay", "binangonan", "angono", "san mateo", "rodriguez", "montalban", "teresa", "morong", "baras", "tanay", "cardona", "pililla",
    "cebu", "cebu city", "mandaue", "lapu-lapu", "lapu lapu", "talisay", "consolacion", "minglanilla", "liloan", "compostela", "toledo", "carcar", "danao", "naga"
  ],

  UNIT_TYPES: ["House", "Townhouse", "Apartment", "Condominium", "Dormitory", "Commercial"],

  ID_TYPES: [
    { name: "Philippine Passport", hint: "Passport: 1-2 letters + 7 digits + optional letter (e.g. P1234567A).", pattern: /^[A-Z]{1,2}\d{7}[A-Z]?$/ },
    { name: "SSS/GSIS with photo", hint: "SSS: 10 digits (34-1234567-8) or GSIS: 11 digits.", pattern: /^\d{10,12}$/ },
    { name: "Philippine Driver's License", hint: "LTO: 1 letter + 10 digits (e.g. N01-23-456789).", pattern: /^[A-Z]\d{10}$/ },
    { name: "Unified Multi-Purpose ID", hint: "UMID CRN: 12 digits (e.g. 0111-2345678-9).", pattern: /^\d{12}$/ },
    { name: "PRC/IBP/OFW/Diplomat ID", hint: "Registration / ID number exactly as printed (e.g. 7-digit PRC number).", pattern: /^[A-Z0-9]{4,20}$/ },
    { name: "AFP ID", hint: "Serial / AFP ID number as printed on the card.", pattern: /^[A-Z0-9]{4,20}$/ },
    { name: "PNP ID", hint: "PNP Badge / Account / ID number as printed.", pattern: /^[A-Z0-9]{4,20}$/ },
    { name: "Philippine Air Force ID", hint: "PAF ID / Serial number as printed on the card.", pattern: /^[A-Z0-9]{4,20}$/ },
    { name: "Digitized Postal ID", hint: "PRN: 12 to 13 alphanumeric characters as printed.", pattern: /^[A-Z0-9]{6,16}$/ },
    { name: "Digitized PhilHealth ID", hint: "PhilHealth PIN: 12 digits (e.g. 12-345678901-2).", pattern: /^\d{12}$/ },
    { name: "Digitized Voter's/Comelec ID", hint: "VIN: letters and digits as printed on the COMELEC ID.", pattern: /^[A-Z0-9]{6,28}$/ },
    { name: "Company ID (Top 1000 Corporations)", hint: "Company / Employee ID number printed on the card.", pattern: /^[A-Z0-9]{3,20}$/ },
    { name: "Firearms License ID (Digitized/Card Type only)", hint: "LTOPF / Firearms License number as printed.", pattern: /^[A-Z0-9]{4,22}$/ },
    { name: "Alien Certificate of Registration (Permanent Status)", hint: "ACR I-Card number (e.g. F0000123456).", pattern: /^[A-Z0-9]{6,20}$/ },
    { name: "Student ID (Top 228 Universities and Colleges)", hint: "Student number as printed on your active school ID. (Student IDs without a printed Birth Date are accepted and marked 'Not Printed on ID' for manual verification.)", pattern: /^[A-Z0-9]{4,20}$/ },
    { name: "Police Clearance (Verifiable Online)", hint: "National Police Clearance reference number as printed.", pattern: /^[A-Z0-9]{6,24}$/ },
    { name: "National ID", hint: "PhilSys PCN: 16 digits (1234-5678-9012-3456) or 12-digit PSN.", pattern: /^(\d{12}|\d{16})$/ },
    { name: "Voter's ID", hint: "VIN: letters and digits as printed on your Voter's ID.", pattern: /^[A-Z0-9]{6,28}$/ },
    { name: "Senior Citizen's ID", hint: "OSCA / Senior Citizen ID number as printed.", pattern: /^[A-Z0-9]{3,20}$/ },
    { name: "Laminated Postal ID", hint: "Postal ID / PRN number as printed on the laminated card.", pattern: /^[A-Z0-9]{6,16}$/ },
    { name: "Laminated PhilHealth ID", hint: "PhilHealth PIN: 12 digits (e.g. 12-345678901-2).", pattern: /^\d{12}$/ },
    { name: "Barangay ID", hint: "Barangay ID / Control number as printed.", pattern: /^[A-Z0-9]{3,20}$/ },
    { name: "TIN with photo", hint: "TIN: 9 to 12 digits (e.g. 123-456-789-000).", pattern: /^\d{9,12}$/ },
    { name: "My.SSS ID", hint: "SSS CRN / SS Number: 10 to 12 digits as displayed.", pattern: /^\d{10,12}$/ },
    { name: "Philippine National ID (PhilSys)", hint: "PhilSys PCN: 16 digits (1234-5678-9012-3456) or 12-digit PSN.", pattern: /^(\d{12}|\d{16})$/ },
    { name: "Driver's License", hint: "1 letter + 10 digits (N01-23-456789).", pattern: /^[A-Z]\d{10}$/ },
    { name: "Passport", hint: "1-2 letters, 7 digits, optional letter at the end (P1234567A).", pattern: /^[A-Z]{1,2}\d{7}[A-Z]?$/ },
    { name: "UMID", hint: "CRN: 12 digits (0111-2345678-9).", pattern: /^\d{12}$/ },
    { name: "SSS ID", hint: "SSS: 10 digits (34-1234567-8).", pattern: /^\d{10,11}$/ },
    { name: "PRC ID", hint: "PRC: 7 digits.", pattern: /^[A-Z0-9]{5,15}$/ },
    { name: "Postal ID", hint: "PRN: 12 to 13 characters as printed.", pattern: /^[A-Z0-9]{6,15}$/ }
  ]
};

var DEFAULT_CONTENT = {
  logo_image: "black-logo-white-mode.png",
  dark_logo_image: "white-logo-dark-mode.png",
  hero_slide_count: 3,
  hero_slides: [],
  area_text: "Available in select Metro Manila, Bulacan, Cavite, Laguna, Rizal, and Cebu areas.",
  announcement: {
    active: false,
    headline: "",
    body: ""
  },
  about_slides: [],
  client_images: ["Clients/client-infus8.png", "Clients/client-radius.png", "Clients/client-maxcyc.png"],
  vehicle_images: [
    "Vehicles/vehicle-1.png", "Vehicles/vehicle-2.png", "Vehicles/vehicle-3.png",
    "Vehicles/vehicle-4.png", "Vehicles/vehicle-5.png", "Vehicles/vehicle-6.png"
  ],
  permit_images: [
    "Permits/permit-1.png", "Permits/permit-2.png", "Permits/permit-3.png",
    "Permits/permit-4.png", "Permits/permit-5.png", "Permits/permit-6.png",
    "Permits/permit-7.png", "Permits/permit-8.png", "Permits/permit-9.png"
  ],
  asset_library: {
    Banners: [],
    Logos: ["black-logo-white-mode.png", "white-logo-dark-mode.png"],
    Clients: ["Clients/client-infus8.png", "Clients/client-radius.png", "Clients/client-maxcyc.png"],
    Vehicles: [
      "Vehicles/vehicle-1.png", "Vehicles/vehicle-2.png", "Vehicles/vehicle-3.png",
      "Vehicles/vehicle-4.png", "Vehicles/vehicle-5.png", "Vehicles/vehicle-6.png"
    ],
    Permits: [
      "Permits/permit-1.png", "Permits/permit-2.png", "Permits/permit-3.png",
      "Permits/permit-4.png", "Permits/permit-5.png", "Permits/permit-6.png",
      "Permits/permit-7.png", "Permits/permit-8.png", "Permits/permit-9.png"
    ]
  },
  about: {
    story: "PIGEM Combined Facilities Support Services is an electrical and telecommunications services company based in Dasmariñas City, Cavite. It was established on December 28, 2021 by Mr. Mario Eusebio I. Pangilinan.",
    story2: "PIGEM started by providing temporary support for an existing telecommunications project. Since then, the team has grown from three employees to around 40 trained installers and technicians who handle internet service applications, field coordination, and installation support.",
    mission: "To help customers move through the application process with clear guidance and dependable support.",
    vision: "To become a trusted local partner for customers who need help with internet service applications.",
    values: "Responsibility, Efficiency, Commitment, Integrity, and Teamwork."
  },
  faqs: [
    { q: "Where is Red Fiber available?", a: "Red Fiber is available in select areas of Metro Manila, Bulacan, Cavite, Laguna, Rizal, and Cebu. Pin your exact location on the application form and our team will confirm if your area can be served." },
    { q: "What do I need to apply?", a: "Have your Gmail address, mobile number, and complete installation address ready. You need one valid government ID, its number, and a clear photo of the front. Add a photo of the back if it has printed details." },
    { q: "Is there a lock-in period?", a: "No. All plans have no lock-in period and zero modem fee." },
    { q: "How will I know the status of my application?", a: "Save the reference number shown after you submit. Your application goes to review. Sign in to your customer account and open My Applications to see its status and any next steps." },
    { q: "What if there is a problem with my application?", a: "If the status is Rejected, open the application in My Applications to see the reason. If it can be fixed, select Correct and resubmit, update the requested information or photos, then submit. If it cannot be fixed, contact PIGEM or submit a new application." },
    { q: "How long is installation after approval?", a: "Please allow 3 to 5 business days after approval for installation scheduling." }
  ]
};

function getImageUrl(filePath) {
  if (!filePath) return "";
  if (filePath.indexOf("/api/assets/") === 0) return filePath;
  if (filePath.indexOf("data:") === 0 || filePath.indexOf("http://") === 0 || filePath.indexOf("https://") === 0) return filePath;
  var clean = String(filePath).replace(/^\/+/, "").replace(/^assets\/images\//, "");
  var base = CONFIG.SUPABASE_URL;
  return base + "/storage/v1/object/public/website-assets/" + clean;
}

function imageFallback(img, filePath) {
  if (!img) return;
  img.onerror = null;
  // A missing picture leaves no empty or red box behind.
  img.style.display = "none";
  var slide = img.closest && img.closest(".slide");
  if (slide) slide.hidden = true;
}

function openSupportPopup() {
  var email = String(CONFIG.SUPPORT_EMAIL || "").trim();
  openPopup(
    '<h2>Help from PIGEM</h2><p class="muted mt">Choose how you want to reach us.</p>' +
    '<ul class="support-contact-list mt">' +
      '<li><b>Hotline</b><a href="tel:101733">101-733 (RED)</a><small>Toll-free on PLDT, SMART and TNT</small></li>' +
      '<li><b>Other networks</b><a href="tel:+63288999733">(02) 8899-9733</a></li>' +
      '<li><b>Office</b><a href="tel:+63464580908">(046) 458-0908</a></li>' +
      '<li><b>Facebook</b><a href="https://www.facebook.com/profile.php?id=100094348787015" target="_blank" rel="noopener">Message us on Facebook</a></li>' +
      (email ? '<li><b>Email</b><a href="mailto:' + escapeHtml(email) + '">' + escapeHtml(email) + '</a></li>' : '') +
      (document.getElementById("faq") ? '' : '<li><b>Common questions</b><a href="index.html#faq" target="_blank" rel="noopener">Read the FAQ</a></li>') +
    '</ul>' +
    '<div class="row mt" style="justify-content:flex-end"><button type="button" class="btn btn-red" onclick="closePopup()">Close</button></div>',
    { closeOnBackdrop: true, closeOnEscape: true, showCloseX: false }
  );
}

function showSystemMaintenanceNotice(customMsg) {
  var existing = document.getElementById("sys-maintenance-banner");
  if (existing) return;
  var banner = document.createElement("div");
  banner.id = "sys-maintenance-banner";
  banner.style.cssText = "background:#dc2626; color:#ffffff; padding:12px 18px; font-size:13.5px; text-align:center; position:sticky; top:0; z-index:99999; font-weight:700; box-shadow:0 3px 10px rgba(0,0,0,0.25);";
  banner.innerHTML = "<b>System Notice:</b> " + (customMsg || "Cloud Asset Storage and Database is temporarily degraded or undergoing maintenance. Hotline: 101-733 (RED) | (046) 458-0908.");
  if (document.body) {
    document.body.insertBefore(banner, document.body.firstChild);
  }
}

function getActiveThemeLogoFilename() {
  var wc = getWebsiteContent();
  var isDark = document.documentElement.getAttribute("data-theme") === "dark";
  var lightLogo = (wc.logo_image && wc.logo_image !== "logo.png") ? wc.logo_image : "black-logo-white-mode.png";
  var darkLogo = wc.dark_logo_image || "white-logo-dark-mode.png";
  return isDark ? darkLogo : lightLogo;
}

var deviceColorScheme = window.matchMedia("(prefers-color-scheme: dark)");

function applyTheme(mode) {
  var dark = mode === "dark" || (mode === "device" && deviceColorScheme.matches);
  if (dark) document.documentElement.setAttribute("data-theme", "dark");
  else document.documentElement.removeAttribute("data-theme");
}

function loadPageImages() {
  var activeLogo = getActiveThemeLogoFilename();

  var images = document.querySelectorAll("img[data-img]");
  for (var i = 0; i < images.length; i++) {
    var filePath = images[i].getAttribute("data-img");
    if (filePath === "logo.png" || filePath === "black-logo-white-mode.png" || filePath === "white-logo-dark-mode.png") {
      filePath = activeLogo;
    }
    images[i].setAttribute("onerror", "imageFallback(this, '" + filePath + "')");
    images[i].src = getImageUrl(filePath);
  }

  var brandImgs = document.querySelectorAll(".brand img, .logo img, .simple-bar img, .sidebar-logo");
  for (var b = 0; b < brandImgs.length; b++) {
    if (brandImgs[b].classList && (brandImgs[b].classList.contains("icon-img") || brandImgs[b].classList.contains("icon-placeholder"))) continue;
    brandImgs[b].setAttribute("onerror", "imageFallback(this, '" + activeLogo + "')");
    brandImgs[b].src = getImageUrl(activeLogo);
  }
}

function readSaved(key, defaultValue) {
  var raw = localStorage.getItem(key);
  if (!raw) return defaultValue;
  try { return JSON.parse(raw); } catch (e) { return defaultValue; }
}

function writeSaved(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function getActivePlans() { return readSaved("pigem_plans", CONFIG.PLANS); }
function saveActivePlans(plans) {
  writeSaved("pigem_plans", plans);
  if (typeof dbSaveLivePlans === "function") return dbSaveLivePlans(plans);
}

function getWebsiteContent() {
  var saved = readSaved("pigem_website_content", {});
  // Manager preview (index.html?preview_cms=1): show the saved draft copied by the Preview website tab.
  if (/[?&]preview_cms=1\b/.test(window.location.search || "")) {
    var draft = readSaved("pigem_website_content_preview", null);
    if (draft && Object.keys(draft).length) saved = draft;
  }
  var merged = Object.assign({}, DEFAULT_CONTENT, saved);
  merged.asset_library = Object.assign({}, DEFAULT_CONTENT.asset_library, saved.asset_library || {});
  return merged;
}
function saveWebsiteContent(content) {
  writeSaved("pigem_website_content", content);
  if (typeof dbSaveLiveWebsiteContent === "function") return dbSaveLiveWebsiteContent(content);
}

function getSystemSettings() {
  return Object.assign({
    ai_enabled: true,
    maintenance_mode: false,
    maintenance_message: "The website, application form, and account activation are currently under scheduled maintenance while we update our content. Please come back shortly."
  }, readSaved("pigem_system_settings", {}));
}
function saveSystemSettings(settings) {
  writeSaved("pigem_system_settings", settings);
  if (typeof dbSaveLiveSystemSettings === "function") return dbSaveLiveSystemSettings(settings);
}

function formatPeso(amount) {
  return "₱" + Number(amount).toLocaleString("en-US");
}

function formatDate(dateString) {
  if (!dateString) return "-";
  return new Date(dateString).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

function formatDay(dateString) {
  if (!dateString) return "-";
  return new Date(dateString).toLocaleDateString("en-US", { dateStyle: "medium" });
}

function getPlanById(planId) {
  var plans = getActivePlans();
  for (var i = 0; i < plans.length; i++) {
    if (String(plans[i].id) === String(planId)) return plans[i];
  }
  return { id: planId, name: "Plan " + planId, speed: "-", price: planId };
}

function getApplicationIdNumberError(value) {
  var number = String(value || "").trim();
  var significantLength = number.replace(/[^a-z0-9]/gi, "").length;
  if (number.length > 36 || significantLength > 28) return "Use at most 28 letters and digits, plus any printed separators.";
  if (significantLength < 3) return "Enter the number printed on your ID.";
  return "";
}

function getIdType(name) {
  for (var i = 0; i < CONFIG.ID_TYPES.length; i++) {
    if (CONFIG.ID_TYPES[i].name === name) return CONFIG.ID_TYPES[i];
  }
  return { name: name, hint: "Type the number exactly as printed.", pattern: /^[A-Z0-9]{4,25}$/ };
}

function formatAddress(app) {
  var parts = [
    app.house_no ? app.house_no + (app.house_suffix ? " " + app.house_suffix : "") : "",
    app.unit_no,
    app.floor_no ? "Floor " + app.floor_no : "",
    app.building_name && app.building_name !== "N/A" ? app.building_name : "",
    app.street,
    app.subdivision,
    app.barangay ? "Brgy. " + app.barangay : "",
    app.city,
    app.province
  ];
  var clean = [];
  for (var i = 0; i < parts.length; i++) {
    if (parts[i]) clean.push(parts[i]);
  }
  return clean.join(", ");
}

function normalizeGeoText(text) {
  var raw = String(text || "");
  if (typeof raw.normalize === "function") {
    raw = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }
  return raw
    .toLowerCase()
    .replace(/\b(city of|municipality of|province of|district of|brgy\.?|barangay)\b/g, " ")
    .replace(/\bcity\b/g, " ")
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isWithinPhilippinesBounds(lat, lng) {
  var la = Number(lat);
  var lo = Number(lng);
  if (!isFinite(la) || !isFinite(lo)) return false;
  return la >= 4.2 && la <= 21.6 && lo >= 116.0 && lo <= 127.2;
}

function isServiceArea(addressText) {
  var text = normalizeGeoText(addressText);
  if (!text) return false;
  for (var i = 0; i < CONFIG.SERVICE_AREAS.length; i++) {
    var area = normalizeGeoText(CONFIG.SERVICE_AREAS[i]);
    if (area && text.indexOf(area) !== -1) return true;
  }
  return false;
}

function evaluateMapLocation(lat, lng, reverseData) {
  var boundsOk = isWithinPhilippinesBounds(lat, lng);
  var addr = (reverseData && reverseData.address) ? reverseData.address : {};
  var countryCode = String(addr.country_code || "").toLowerCase().trim();
  var countryName = String(addr.country || "").trim();
  var displayName = String((reverseData && reverseData.display_name) || "").trim();
  var hasCountryInfo = Boolean(countryCode || countryName);
  var countryIsPh = countryCode === "ph" ||
    normalizeGeoText(countryName).indexOf("philippines") !== -1 ||
    normalizeGeoText(countryName).indexOf("pilipinas") !== -1;
  var inPhilippines = boundsOk && (!hasCountryInfo || countryIsPh);
  var brgy = String(addr.suburb || addr.village || addr.quarter || addr.neighbourhood || addr.city_district || "").trim();
  var city = String(addr.city || addr.town || addr.municipality || "").trim();
  var prov = String(addr.province || addr.state_district || addr.county || addr.state || addr.region || "").trim();
  if (!prov && normalizeGeoText(displayName).indexOf("metro manila") !== -1) prov = "Metro Manila";
  var combined = [brgy, city, prov, addr.state, addr.region, displayName].filter(Boolean).join(", ");
  var serviceable = inPhilippines && isServiceArea(combined);
  return {
    inPhilippines: inPhilippines,
    boundsOk: boundsOk,
    country: countryName || (boundsOk ? "Philippines" : "Outside Philippines"),
    countryCode: countryCode || (boundsOk ? "ph" : ""),
    barangay: brgy,
    city: city,
    province: prov,
    displayName: displayName,
    isServiceableArea: serviceable
  };
}

function doesPinMatchAddressFields(pinState, typedCity, typedProv) {
  if (!pinState || !pinState.resolved) return { matches: true, reason: "" };
  var hayParts = [
    pinState.city,
    pinState.province,
    pinState.displayName,
    pinState.barangay
  ].filter(Boolean).join(" ");
  var hayNorm = normalizeGeoText(hayParts);
  if (!hayNorm) return { matches: true, reason: "" };

  var cNorm = normalizeGeoText(typedCity);
  var pNorm = normalizeGeoText(typedProv);
  var isNcrField = function (v) {
    return v === "ncr" || v === "metro manila" || v === "national capital region";
  };
  var isNcrHay = hayNorm.indexOf("metro manila") !== -1 || hayNorm.indexOf("national capital region") !== -1 || hayNorm.indexOf("ncr") !== -1 || hayNorm.indexOf("manila") !== -1;

  var cityOk = !cNorm || hayNorm.indexOf(cNorm) !== -1 || (isNcrField(cNorm) && isNcrHay);
  var provOk = !pNorm || hayNorm.indexOf(pNorm) !== -1 || (isNcrField(pNorm) && isNcrHay) ||
    (pNorm === "calabarzon" && /(cavite|laguna|batangas|rizal|quezon)/.test(hayNorm));

  if (!cityOk && !provOk) {
    var pinPlace = [pinState.city, pinState.province].filter(Boolean).join(", ") || pinState.displayName || "pinned area";
    return {
      matches: false,
      reason: "Your typed City/Province (" + [typedCity, typedProv].filter(Boolean).join(", ") + ") does not match your map pin (" + pinPlace + "). Click 'Search Map' or drag the pin to match your typed address."
    };
  }
  if (pinState.city && cNorm && !cityOk) {
    var pinCityLabel = [pinState.city, pinState.province].filter(Boolean).join(", ");
    return {
      matches: false,
      reason: "Typed City/Municipality (" + typedCity + ") differs from map pin (" + pinCityLabel + "). Click 'Search Map' or move the pin to your exact address."
    };
  }
  return { matches: true, reason: "" };
}

function getApplicationCoverageInfo(app) {
  if (!app) return { inPhilippines: true, serviceable: true, label: "Serviceable Area" };
  var scr = app.screening || {};
  var loc = scr.location_screening || null;
  if (loc && typeof loc.is_serviceable_area === "boolean") {
    return {
      inPhilippines: loc.in_philippines !== false,
      serviceable: loc.is_serviceable_area,
      label: loc.is_serviceable_area ? "Serviceable Area" : "Outside Serviceable Area",
      advisory: loc.advisory || ""
    };
  }
  var lat = app.latitude != null ? app.latitude : app.lat;
  var lng = app.longitude != null ? app.longitude : app.lng;
  var boundsOk = (lat == null || lng == null || lat === "" || lng === "") ? true : isWithinPhilippinesBounds(lat, lng);
  var combined = [app.barangay, app.city, app.province, app.address_line].filter(Boolean).join(", ");
  var svc = boundsOk && isServiceArea(combined);
  return {
    inPhilippines: boundsOk,
    serviceable: svc,
    label: svc ? "Serviceable Area" : "Outside Serviceable Area",
    advisory: svc
      ? "Within PIGEM serviceable areas (Metro Manila, Bulacan, Cavite, Laguna, Rizal, Cebu)."
      : "Outside standard coverage areas (Metro Manila, Bulacan, Cavite, Laguna, Rizal, Cebu) - verify facility coverage."
  };
}

function getCoverageBadgeHtml(app, alwaysShow) {
  var cov = getApplicationCoverageInfo(app);
  if (!cov.inPhilippines) {
    return '<span class="badge badge-red">Outside Philippines</span>';
  }
  if (!cov.serviceable) {
    return '<span class="badge badge-yellow">Outside Coverage Area</span>';
  }
  return alwaysShow ? '<span class="badge badge-green">Serviceable Area</span>' : "";
}

function getDefaultStatusInstruction(status, note) {
  if (status === "Approved") return note || "The provider approved your application. Check your email and keep your phone available for updates.";
  if (status === "Rejected") return note || "Your application was rejected. See the reason below.";
  return "We are reviewing your application. Please check your email for updates.";
}

function makeBadge(status) {
  var cssName = String(status || "Processing").toLowerCase().replace(/ /g, "-");
  return '<span class="badge status-' + cssName + '">' + status + "</span>";
}

function openPopup(htmlContent, isWideOrOpts) {
  closePopup();
  var opts = (isWideOrOpts && typeof isWideOrOpts === "object")
    ? isWideOrOpts
    : { wide: Boolean(isWideOrOpts), closeOnBackdrop: true, showCloseX: false };
  var back = document.createElement("div");
  back.id = "popup-modal";
  back.className = "popup-back";
  var closeBtnHtml = '<button type="button" class="popup-close-x" id="popup-close-x-btn" aria-label="Close">&times;</button>';
  back.innerHTML = '<div class="popup' + (opts.wide ? " wide" : "") + '"><div class="popup-toolbar">' +
    (opts.showCloseX === false ? "" : closeBtnHtml) + '</div><div class="popup-content">' + htmlContent + '</div></div>';
  var previousFocus = document.activeElement;
  document.body.appendChild(back);
  {
    var dialog = back.querySelector(".popup");
    var title = dialog.querySelector("h2, h3");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.tabIndex = -1;
    if (title) {
      title.id = title.id || "popup-title";
      dialog.setAttribute("aria-labelledby", title.id);
    }
    dialog.focus({ preventScroll: true });
    back.restoreFocus = previousFocus;
    back.addEventListener("keydown", function (event) {
      keepFocusInDialog(event, dialog);
    });
  }
  var handleClose = function () {
    closePopup();
    if (typeof opts.onClose === "function") opts.onClose();
  };
  var xBtn = document.getElementById("popup-close-x-btn");
  if (xBtn) xBtn.addEventListener("click", handleClose);
  if (opts.closeOnEscape) back.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      handleClose();
    }
  });
  if (typeof initPasswordEyeToggles === "function") initPasswordEyeToggles(back);
  if (typeof attachEnterKeyNavigation === "function") attachEnterKeyNavigation(back);
}

function keepFocusInDialog(event, dialog) {
  if (event.key !== "Tab") return;
  var controls = Array.from(dialog.querySelectorAll("button, a[href], input, select, textarea, [tabindex='0']")).filter(function (el) {
    return !el.disabled && el.tabIndex >= 0 && el.getClientRects().length;
  });
  if (!controls.length) {
    event.preventDefault();
    return;
  }
  var first = controls[0];
  var last = controls[controls.length - 1];
  if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function closePopup() {
  var existing = document.getElementById("popup-modal");
  if (existing) {
    existing.remove();
    if (existing.restoreFocus?.isConnected) existing.restoreFocus.focus({ preventScroll: true });
  }
}

function showAlert(title, message, type) {
  openPopup(
    "<h3>" + title + "</h3>" +
    '<div class="notice ' + (type || "") + ' mt">' + message + "</div>" +
    '<div class="row mt" style="justify-content:flex-end"><button class="btn btn-red" onclick="closePopup()">OK</button></div>'
  );
}

function previewImage(filePath, titleText) {
  var headerHtml = titleText
    ? '<div class="row between"><h3>' + escapeHtml(titleText) + '</h3><button class="btn btn-small" onclick="closePopup()">Close</button></div>'
    : '<div class="row" style="justify-content:flex-end"><button class="btn btn-small" onclick="closePopup()">Close</button></div>';
  openPopup(
    headerHtml +
    '<img class="mt" src="' + getImageUrl(filePath) + '" onerror="imageFallback(this, \'' + filePath + '\')" style="margin:12px auto 0; max-height:74vh; border-radius:10px;">',
    true
  );
}

function toggleMenu() {
  setPublicMenuOpen(!document.body.classList.contains("menu-open"));
}

function setPublicMenuOpen(open) {
  var button = document.querySelector(".site-header .menu-toggle");
  var menu = document.getElementById("public-mobile-menu");
  if (!button || !menu) return;
  document.body.classList.toggle("menu-open", open);
  button.setAttribute("aria-expanded", String(open));
  menu.inert = !open;
  if (open) menu.querySelector("button")?.focus();
  else if (button.getClientRects().length) button.focus();
}

var sliderTimers = {};
var sliderFallbacks = {};
function startSlider(sliderId, slides) {
  var box = document.getElementById(sliderId);
  if (!box) return;

  if (!Object.prototype.hasOwnProperty.call(sliderFallbacks, sliderId)) {
    sliderFallbacks[sliderId] = box.querySelector(".banner-fallback");
  }
  var validSlides = (slides || []).filter(function (s) {
    return s && String(s.image || "").trim() !== "";
  });

  // No banner chosen: the slot shows nothing at all.
  if (validSlides.length === 0) {
    box.replaceChildren();
    box.style.display = "none";
    clearInterval(sliderTimers[sliderId]);
    return;
  }
  box.style.display = "";

  var html = "";
  var dots = "";
  for (var i = 0; i < validSlides.length; i++) {
    html +=
      '<div class="slide' + (i === 0 ? " active" : "") + '">' +
        '<img src="' + getImageUrl(validSlides[i].image) + '" onerror="imageFallback(this, \'' + validSlides[i].image + '\')" alt="Banner Slide ' + (i + 1) + '">' +
      "</div>";
    dots += '<button class="' + (i === 0 ? "active" : "") + '" onclick="goToSlide(\'' + sliderId + "', " + i + ')" aria-label="Slide ' + (i + 1) + '"></button>';
  }
  if (validSlides.length > 1) {
    html +=
      '<button class="slider-arrow prev" onclick="moveSlide(\'' + sliderId + '\', -1)" aria-label="Previous">&#8249;</button>' +
      '<button class="slider-arrow next" onclick="moveSlide(\'' + sliderId + '\', 1)" aria-label="Next">&#8250;</button>' +
      '<div class="slider-dots">' + dots + "</div>";
  }
  box.innerHTML = html;
  box.setAttribute("data-index", "0");

  clearInterval(sliderTimers[sliderId]);
  if (validSlides.length > 1) {
    sliderTimers[sliderId] = setInterval(function () { moveSlide(sliderId, 1); }, 5000);
  }
}

function goToSlide(sliderId, index) {
  var box = document.getElementById(sliderId);
  var slides = box.querySelectorAll(".slide");
  var dots = box.querySelectorAll(".slider-dots button");
  if (slides.length === 0) return;
  if (index < 0) index = slides.length - 1;
  if (index >= slides.length) index = 0;
  for (var i = 0; i < slides.length; i++) {
    slides[i].classList.toggle("active", i === index);
    if (dots[i]) dots[i].classList.toggle("active", i === index);
  }
  box.setAttribute("data-index", String(index));
}

function moveSlide(sliderId, step) {
  var box = document.getElementById(sliderId);
  var current = Number(box.getAttribute("data-index") || 0);
  goToSlide(sliderId, current + step);
}

var stripTimers = {};

// Auto-scrolling picture strip. The track holds the pictures twice; the
// position wraps by exactly one copy's width, so the loop is seamless and
// the scroll position never grows.
function buildStrip(stripId, files, titlePrefix) {
  var box = document.getElementById(stripId);
  if (!box) return;
  if (stripTimers[stripId]) cancelAnimationFrame(stripTimers[stripId]);
  stripTimers[stripId] = 0;
  files = (files || []).filter(Boolean);
  box.hidden = !files.length;
  if (!files.length) {
    box.replaceChildren();
    return;
  }
  var altLabel = titlePrefix ? String(titlePrefix) : "Gallery Image";
  var popupTitle = titlePrefix ? String(titlePrefix) : "";
  function images(copy) {
    return files.map(function (file) {
      return '<img draggable="false"' + (copy ? ' data-strip-copy aria-hidden="true"' : '') + ' src="' + getImageUrl(file) +
        '" onerror="imageFallback(this, \'' + file + '\')" alt="' + (copy ? '' : altLabel) +
        '" onclick="if(!window._stripDragged) previewImage(\'' + file + "', '" + popupTitle + '\')">';
    }).join("");
  }
  box.innerHTML = '<div class="strip-track">' + images(false) + images(true) + "</div>";
  var track = box.firstElementChild;

  var paused = false;
  var isDown = false;
  var startX = 0;
  var scrollStart = 0;
  var position = 0;
  var lastTime = 0;
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Width of one copy of the pictures, including the gap before the copy.
  // Measured from the originals so it also works while the copies are hidden.
  function loopWidth() {
    var originals = track.querySelectorAll("img:not([data-strip-copy])");
    var first = originals[0];
    var last = originals[originals.length - 1];
    if (!first) return 0;
    var gap = parseFloat(getComputedStyle(track).columnGap) || 0;
    return last.offsetLeft + last.offsetWidth - first.offsetLeft + gap;
  }
  function needsLoop() {
    var width = loopWidth();
    return width > 0 && width > box.clientWidth;
  }
  function wrap() {
    var width = loopWidth();
    if (width > 0) {
      while (position >= width) position -= width;
      while (position < 0) position += width;
    }
    box.scrollLeft = position;
  }

  box.onmouseenter = function () { paused = true; };
  box.onmouseleave = function () { paused = false; isDown = false; };
  box.ontouchstart = function () { paused = true; };
  box.ontouchend = function () {
    setTimeout(function () { paused = false; position = box.scrollLeft; }, 1800);
  };
  box.onmousedown = function (e) {
    isDown = true;
    paused = true;
    window._stripDragged = false;
    startX = e.pageX - box.offsetLeft;
    scrollStart = box.scrollLeft;
  };
  box.onmousemove = function (e) {
    if (!isDown) return;
    e.preventDefault();
    var walk = e.pageX - box.offsetLeft - startX;
    if (Math.abs(walk) > 6) window._stripDragged = true;
    position = scrollStart - walk;
    wrap();
  };
  box.onmouseup = function () {
    isDown = false;
    setTimeout(function () { window._stripDragged = false; }, 80);
  };

  function step(time) {
    if (!box.isConnected || box.firstElementChild !== track) {
      stripTimers[stripId] = 0;
      return;
    }
    var elapsed = lastTime ? Math.min(100, time - lastTime) : 0;
    lastTime = time;
    // Copies only show while the strip is wider than its box.
    var loop = needsLoop();
    track.querySelectorAll("[data-strip-copy]").forEach(function (img) { img.hidden = !loop; });
    if (loop && !paused && !reduceMotion && !document.hidden) {
      position += elapsed * 0.04;
      wrap();
    }
    stripTimers[stripId] = requestAnimationFrame(step);
  }
  stripTimers[stripId] = requestAnimationFrame(step);
}

function getHomeForRole(role) {
  var r = String(role || "").toLowerCase();
  if (r === "admin") return ROOT + "admin.html";
  if (r === "manager") return ROOT + "manager.html";
  if (r === "agent") return ROOT + "agent.html";
  return ROOT + "customer.html";
}

function evaluatePasswordRules(pw) {
  var val = String(pw || "");
  return {
    length: val.length >= 8,
    upper: /[A-Z]/.test(val),
    lower: /[a-z]/.test(val),
    digit: /[0-9]/.test(val),
    special: /[^A-Za-z0-9\s]/.test(val)
  };
}

function isStrongPassword(pw) {
  var r = evaluatePasswordRules(pw);
  return Boolean(r.length && r.upper && r.lower && r.digit && r.special);
}

var PASSWORD_REQUIREMENT_TEXT = "Password must be at least 8 characters and include 1 uppercase letter, 1 lowercase letter, 1 number, and 1 special symbol.";

function getSiteBaseUrl() {
  var path = window.location.pathname || "/";
  var folder = path.substring(0, path.lastIndexOf("/"));
  return window.location.origin + folder;
}

function attachPasswordRegexChecklist(inputEl) {
  if (!inputEl || inputEl.getAttribute("data-regex-attached") === "1") return;
  var id = inputEl.id || "";
  var needsChecklist =
    inputEl.getAttribute("data-pw-check") === "1" ||
    id === "adm-pw" ||
    id === "act-pass" ||
    id === "ag-reg-pw" ||
    id === "m-ag-pw" ||
    id === "adm-new-pw" ||
    id === "adm-reset-pw" ||
    id === "mgr-ag-pass" ||
    id === "prof-new-pw" ||
    id === "prof-pw-new" ||
    id === "rec-new-pw";

  if (!needsChecklist) return;
  inputEl.setAttribute("data-regex-attached", "1");

  var box = document.createElement("div");
  box.className = "pw-regex-box";
  box.style.display = "none";
  box.innerHTML =
    '<div class="pw-regex-title">Remaining Password Requirements:</div>' +
    '<div class="pw-regex-grid">' +
      '<span data-rule="length"><span class="icon icon-circle" aria-hidden="true"></span> At least 8 characters</span>' +
      '<span data-rule="upper"><span class="icon icon-circle" aria-hidden="true"></span> 1 uppercase letter (A-Z)</span>' +
      '<span data-rule="lower"><span class="icon icon-circle" aria-hidden="true"></span> 1 lowercase letter (a-z)</span>' +
      '<span data-rule="digit"><span class="icon icon-circle" aria-hidden="true"></span> 1 number (0-9)</span>' +
      '<span data-rule="special"><span class="icon icon-circle" aria-hidden="true"></span> 1 special symbol (!@#$...)</span>' +
    '</div>';

  var targetParent = inputEl.closest(".pw-wrap") || inputEl;
  if (targetParent.parentNode) {
    targetParent.parentNode.insertBefore(box, targetParent.nextSibling);
  }

  function refreshRules(forceCheck) {
    var val = String(inputEl.value || "");
    if (!val && !forceCheck) {
      box.style.display = "none";
      return;
    }
    var rules = evaluatePasswordRules(val);
    var items = box.querySelectorAll("[data-rule]");
    var pendingCount = 0;
    for (var i = 0; i < items.length; i++) {
      var key = items[i].getAttribute("data-rule");
      var passed = Boolean(rules[key]);
      items[i].style.display = passed ? "none" : "block";
      items[i].classList.toggle("passed", passed);
      if (!passed) pendingCount++;
    }
    box.style.display = (val.length > 0 && pendingCount > 0) || (forceCheck && pendingCount > 0) ? "block" : "none";
  }

  inputEl.addEventListener("input", function () { refreshRules(false); });
  inputEl.addEventListener("blur", function () {
    if (!inputEl.value) box.style.display = "none";
  });
}

function validatePasswordConfirmation(newPassword, confirmation) {
  const mismatch = confirmation.value !== "" && confirmation.value !== newPassword.value;
  if (mismatch) setFieldError(confirmation, "Passwords do not match.");
  else clearFieldError(confirmation);
  return !mismatch;
}

function setFieldError(inputOrId, message) {
  var el = typeof inputOrId === "string" ? document.getElementById(inputOrId) : inputOrId;
  if (!el) return;
  el.classList.add("input-invalid");
  var anchor = el.closest(".email-otp-inline") || el.closest(".pw-wrap") || el;
  var parent = anchor.parentNode;
  if (!parent) return;
  var errId = "ferr-" + (el.id || ("f" + Math.random().toString(36).slice(2, 7)));
  var errEl = parent.querySelector('.field-error[data-for="' + (el.id || "") + '"]') || document.getElementById(errId);
  if (!errEl) {
    errEl = document.createElement("div");
    errEl.id = errId;
    errEl.className = "field-error";
    if (el.id) errEl.setAttribute("data-for", el.id);
    if (anchor.nextSibling) parent.insertBefore(errEl, anchor.nextSibling);
    else parent.appendChild(errEl);
  }
  el.setAttribute("aria-invalid", "true");
  var describedBy = (el.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
  if (!describedBy.includes(errEl.id)) el.setAttribute("aria-describedby", describedBy.concat(errEl.id).join(" "));
  errEl.textContent = String(message || "Invalid value.");
  errEl.style.display = "block";
}

function clearFieldError(inputOrId) {
  var el = typeof inputOrId === "string" ? document.getElementById(inputOrId) : inputOrId;
  if (!el) return;
  el.classList.remove("input-invalid");
  el.removeAttribute("aria-invalid");
  var anchor = el.closest(".email-otp-inline") || el.closest(".pw-wrap") || el;
  var parent = anchor.parentNode;
  if (!parent) return;
  var errEl = el.id
    ? parent.querySelector('.field-error[data-for="' + el.id + '"]')
    : (anchor.nextSibling && anchor.nextSibling.classList && anchor.nextSibling.classList.contains("field-error") ? anchor.nextSibling : null);
  if (errEl) {
    errEl.textContent = "";
    errEl.style.display = "none";
  }
}

function clearAllFieldErrors(rootEl) {
  var scope = rootEl || document;
  var errs = scope.querySelectorAll(".field-error");
  for (var i = 0; i < errs.length; i++) {
    errs[i].textContent = "";
    errs[i].style.display = "none";
  }
  var invs = scope.querySelectorAll(".input-invalid");
  for (var j = 0; j < invs.length; j++) {
    invs[j].classList.remove("input-invalid");
    invs[j].removeAttribute("aria-invalid");
  }
}

function formatElapsedTimeAgo(isoDate) {
  if (!isoDate) return "recently";
  var t = new Date(isoDate).getTime();
  if (isNaN(t)) return "recently";
  var diffMs = Math.max(0, Date.now() - t);
  var hours = Math.floor(diffMs / 3600000);
  var days = Math.floor(hours / 24);
  var months = Math.floor(days / 30);
  if (months >= 1) {
    var remDays = days % 30;
    return months + " month" + (months > 1 ? "s" : "") + (remDays > 0 ? " and " + remDays + " day" + (remDays > 1 ? "s" : "") : "") + " ago";
  }
  if (days >= 1) {
    return days + " day" + (days > 1 ? "s" : "") + " ago";
  }
  if (hours >= 1) {
    return hours + " hour" + (hours > 1 ? "s" : "") + " ago";
  }
  var mins = Math.max(1, Math.floor(diffMs / 60000));
  return mins + " minute" + (mins > 1 ? "s" : "") + " ago";
}

function initPasswordEyeToggles(rootEl) {
  var container = rootEl || document;
  var pwInputs = container.querySelectorAll('input[type="password"], input[data-pw-field="1"]');
  for (var i = 0; i < pwInputs.length; i++) {
    var inp = pwInputs[i];
    inp.setAttribute("data-pw-field", "1");
    if (inp.getAttribute("data-eye-ready") === "1") {
      attachPasswordRegexChecklist(inp);
      continue;
    }
    inp.setAttribute("data-eye-ready", "1");

    var wrap = document.createElement("div");
    wrap.className = "pw-wrap";
    inp.parentNode.insertBefore(wrap, inp);
    wrap.appendChild(inp);

    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pw-eye";
    btn.setAttribute("aria-label", "Toggle password visibility");
    btn.setAttribute("aria-pressed", "false");
    btn.title = "Show or Hide Field";
    btn.innerHTML =
      '<svg class="eye-open" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>' +
      '<svg class="eye-closed" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" style="display:none"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';

    (function (inputEl, buttonEl) {
      buttonEl.addEventListener("click", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var currentType = (inputEl.getAttribute("type") || inputEl.type || "password").toLowerCase();
        var nextType = currentType === "password" ? "text" : "password";
        try {
          inputEl.type = nextType;
        } catch (err) {}
        inputEl.setAttribute("type", nextType);
        var isRevealed = nextType === "text";
        buttonEl.setAttribute("aria-pressed", isRevealed ? "true" : "false");
        buttonEl.classList.toggle("is-revealed", isRevealed);
        inputEl.classList.toggle("pw-field-revealed", isRevealed);
        var openIcon = buttonEl.querySelector(".eye-open");
        var closedIcon = buttonEl.querySelector(".eye-closed");
        if (openIcon && closedIcon) {
          openIcon.style.display = isRevealed ? "none" : "block";
          closedIcon.style.display = isRevealed ? "block" : "none";
        }
      });
    })(inp, btn);

    wrap.appendChild(btn);
    attachPasswordRegexChecklist(inp);
  }
}

var publicHeaderCheck = 0;

async function setupPublicHeader() {
  var accountButtons = document.querySelectorAll(".account-btn");
  if (!accountButtons.length) return;
  var check = ++publicHeaderCheck;
  var signedIn = false;
  try {
    signedIn = typeof dbHasPublicCustomerSession === "function" && await dbHasPublicCustomerSession();
  } catch (error) {}
  if (check !== publicHeaderCheck) return;
  accountButtons.forEach(function (button) {
    button.hidden = signedIn;
    button.href = ROOT + "login.html";
  });
  document.querySelectorAll(".customer-only").forEach(function (link) {
    link.hidden = !signedIn;
  });
}

window.addEventListener("DOMContentLoaded", async function () {
  if (typeof initPasswordEyeToggles === "function") {
    initPasswordEyeToggles();
  }
  if (typeof attachEnterKeyNavigation === "function") {
    attachEnterKeyNavigation(document);
  }
  applyTheme(readSaved("pigem_theme", "light"));
  deviceColorScheme.addEventListener("change", function () {
    if (readSaved("pigem_theme", "light") !== "device") return;
    applyTheme("device");
    loadPageImages();
  });
  var mobileMenu = document.getElementById("public-mobile-menu");
  if (mobileMenu) {
    mobileMenu.addEventListener("keydown", function (event) {
      keepFocusInDialog(event, mobileMenu);
    });
    window.matchMedia("(max-width: 640px)").addEventListener("change", function (event) {
      if (!event.matches && document.body.classList.contains("menu-open")) setPublicMenuOpen(false);
    });
  }
  loadPageImages();
  setupPublicHeader();
  if (document.querySelector(".account-btn")) {
    window.addEventListener("pageshow", setupPublicHeader);
    window.addEventListener("focus", setupPublicHeader);
    window.addEventListener("storage", function (event) {
      if (!event.key || event.key === "pigem_session_role_customer" || event.key === "pigem_session_role_customer_tok") {
        setupPublicHeader();
      }
    });
  }
  if (typeof dbSyncLiveSettingsAndContent === "function") {
    dbSyncLiveSettingsAndContent().then(function () {
      loadPageImages();
      setupPublicHeader();
    }).catch(function () {});
  }


});

window.addEventListener("keydown", function (e) {
  var popup = document.getElementById("popup-modal");
  if (e.key === "Escape" && !popup && document.body.classList.contains("menu-open")) toggleMenu();
  if (e.key === "Escape" && popup) {
    e.preventDefault();
  }
});

class BaseFieldValidator {
  constructor() {
    this._emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    this._gmailRegex = /^[a-zA-Z0-9._%+-]+@gmail\.com$/i;
    this._usernameRegex = /^[a-zA-Z0-9._]{3,30}$/;
    this._mobileRegex = /^09\d{9}$/;
    this._stripSeparatorsRegex = /[\s\-]+/g;
  }

  validate(value) {
    throw new Error("Subclasses must implement validate().");
  }

  cleanIdValue(rawValue) {
    return String(rawValue || "").toUpperCase().replace(this._stripSeparatorsRegex, "");
  }
}

class ApplicantFormValidator extends BaseFieldValidator {
  isValidUsername(username) {
    var clean = String(username || "").trim();
    if (!clean) return false;
    return this._usernameRegex.test(clean);
  }

  isValidEmail(email) {
    var clean = String(email || "").trim();
    if (!clean) return false;
    return this._emailRegex.test(clean);
  }

  isCustomerGmail(email) {
    var clean = String(email || "").trim();
    if (!clean) return false;
    return this._gmailRegex.test(clean);
  }

  isStaffBusinessEmail(email) {
    var clean = String(email || "").trim().toLowerCase();
    if (!clean || !this._emailRegex.test(clean)) return false;
    if (this._gmailRegex.test(clean) || /@(googlemail|yahoo|outlook|hotmail)\.com$/i.test(clean)) {
      return false;
    }
    return true;
  }

  isValidMobile(phone) {
    var digits = String(phone || "").replace(/\D/g, "");
    if (digits.length === 11) {
      if (this._mobileRegex.test(digits)) {
        return true;
      }
    }
    return false;
  }

  validateIdByType(idTypeName, rawNumber) {
    var cleaned = this.cleanIdValue(rawNumber);
    if (!cleaned) {
      return { valid: false, message: "Please enter your Valid ID number." };
    }
    var spec = getIdType(idTypeName);
    if (spec && spec.pattern) {
      if (!spec.pattern.test(cleaned)) {
        return { valid: false, message: spec.hint || "Invalid ID format." };
      }
    }
    return { valid: true, message: "Valid format." };
  }

  validate(formFields) {
    if (!formFields) return { valid: false, field: "form" };
    if (!this.isCustomerGmail(formFields.email)) {
      return { valid: false, field: "email" };
    }
    if (!this.isValidMobile(formFields.phone)) {
      return { valid: false, field: "phone" };
    }
    var idCheck = this.validateIdByType(formFields.id_type, formFields.id_number);
    if (!idCheck.valid) {
      return { valid: false, field: "id_number", message: idCheck.message };
    }
    return { valid: true, field: "" };
  }
}

var FORM_VALIDATOR = new ApplicantFormValidator();

function isCustomerGmail(email) {
  return FORM_VALIDATOR.isCustomerGmail(email);
}

function isStaffBusinessEmail(email) {
  return FORM_VALIDATOR.isStaffBusinessEmail(email);
}

function isValidUsername(username) {
  return FORM_VALIDATOR.isValidUsername(username);
}

function sanitizeUsernameSeed(fullName, email) {
  var emailPart = String(email || "").split("@")[0].toLowerCase().replace(/[^a-z0-9._]/g, "");
  var namePart = String(fullName || "").toLowerCase().replace(/\s+/g, ".").replace(/[^a-z0-9._]/g, "");
  var base = (emailPart.length >= 3 ? emailPart : namePart).replace(/^[._]+|[._]+$/g, "").replace(/[._]{2,}/g, "_");
  if (base.length < 3) {
    base = "user_" + String(Date.now()).slice(-4);
  }
  return base.slice(0, 24);
}

var DASHBOARD_TUTORIAL_STEPS = {
  customer: [
    {
      selector: "#st-total",
      title: "Step 1: Application Summary Cards",
      text: "See your total submitted applications and whether each is Processing, Approved, or Rejected."
    },
    {
      selector: "#cust-app-list",
      title: "Step 2: My Submitted Applications",
      text: "Click any application card on the left to open its live timeline and status instructions."
    },
    {
      selector: "#cust-detail-box",
      title: "Step 3: Status Details and Requested Updates",
      text: "If your application is rejected with a minor issue, a Correct and resubmit button appears here so you can fix the field or upload a clearer ID photo."
    },
    {
      selector: "#avatar-btn",
      title: "Step 4: Account Profile and Theme",
      text: "Click your profile circle to switch between Light Mode and Dark Mode or update your username and password."
    }
  ],
  agent: [
    {
      selector: "#nav-overview",
      title: "Step 1: Workspace Overview",
      text: "See your assigned applications, incoming queue count, and status breakdown at a glance."
    },
    {
      selector: "#nav-queue",
      title: "Step 2: Application Queue (Unclaimed)",
      text: "Claim newly submitted customer applications so you can inspect their requirements and Valid ID."
    },
    {
      selector: "#nav-claimed",
      title: "Step 3: My Claimed Applications",
      text: "Open any claimed application to run or refresh automated document screening and compare OCR fields."
    },
    {
      selector: "#nav-encoding",
      title: "Step 4: Encoding Queue",
      text: "One-click access to verified applications that are currently being encoded into the provider portal."
    },
    {
      selector: "#nav-approved",
      title: "Step 5: Approved Applications",
      text: "View all applications that passed provider validation and are scheduled for installation."
    },
    {
      selector: "#nav-rejected",
      title: "Step 6: Rejected Applications",
      text: "View rejected applications. Filter by who rejected them (screening, agent or provider) and by minor or major."
    }
  ],
  manager: [
    {
      selector: "#nav-overview",
      title: "Step 1: Executive Overview",
      text: "Monitor total applications, approval rates, barangay distribution, and daily trends."
    },
    {
      selector: "#nav-app-all",
      title: "Step 2: All Applications and Status Shortcuts",
      text: "Inspect any application or use the sidebar shortcuts for Encoding, Approved, and Rejected."
    },
    {
      selector: "#nav-agent-links",
      title: "Step 3: Agent Accounts and Private Invite Links",
      text: "Create a new Agent account directly or generate a private one-time registration link for a new Agent."
    },
    {
      selector: "#nav-cms-banners",
      title: "Step 4: Website Content (CMS)",
      text: "Update homepage banners, fiber plans, logos, and customer announcements."
    }
  ],
  admin: [
    {
      selector: "#nav-overview",
      title: "Step 1: System Overview",
      text: "Monitor active user accounts, total applications, and system status."
    },
    {
      selector: "#nav-maintenance",
      title: "Step 2: Maintenance Control",
      text: "Toggle public website Maintenance Mode with instant in-app status notices to staff."
    },
    {
      selector: "#nav-ai",
      title: "Step 3: Automated Screening Control",
      text: "Enable or pause the cloud document screening pipeline and review screening logs."
    },
    {
      selector: "#nav-accounts",
      title: "Step 4: Accounts and Private Agent Links",
      text: "Create Manager or Agent accounts using usernames or generate private one-time Agent registration links."
    },
    {
      selector: "#nav-logs",
      title: "Step 5: Audit and Login Logs",
      text: "Inspect chronological system events and login history across all portals."
    }
  ]
};

var _tourState = {
  portal: "",
  steps: [],
  index: 0,
  userKey: ""
};

function startDashboardTour(portalName, forceManual) {
  var p = String(portalName || window.DASH_PORTAL || "").toLowerCase();
  if (!DASHBOARD_TUTORIAL_STEPS[p]) return;

  var userEmail = "";
  try {
    var rawUser = sessionStorage.getItem("pigem_user_cache");
    if (rawUser) userEmail = (JSON.parse(rawUser).email || "").toLowerCase();
  } catch (e) {}
  var storageKey = "pigem_tour_done_" + p + "_" + (userEmail || "default");

  if (!forceManual && localStorage.getItem(storageKey) === "1") {
    return;
  }

  _tourState.portal = p;
  _tourState.steps = DASHBOARD_TUTORIAL_STEPS[p];
  _tourState.index = 0;
  _tourState.userKey = storageKey;
  renderDashboardTourStep();
}

function renderDashboardTourStep() {
  removeDashboardTourElements();
  var steps = _tourState.steps || [];
  if (_tourState.index < 0 || _tourState.index >= steps.length) {
    finishDashboardTour();
    return;
  }

  var step = steps[_tourState.index];
  var target = document.querySelector(step.selector);

  var prevHighlight = document.querySelectorAll(".tour-target-highlight");
  for (var i = 0; i < prevHighlight.length; i++) {
    prevHighlight[i].classList.remove("tour-target-highlight");
  }

  var bubble = document.createElement("div");
  bubble.id = "dashboard-tour-bubble";
  bubble.className = "tour-bubble";

  var total = steps.length;
  var currentNum = _tourState.index + 1;

  bubble.innerHTML =
    '<div class="tour-bubble-arrow"></div>' +
    '<div class="row between" style="margin-bottom:6px;">' +
      '<span class="badge" style="background:var(--red);color:#fff;font-size:11px;">Step ' + currentNum + ' of ' + total + '</span>' +
      '<button type="button" class="btn btn-small btn-outline" style="padding:2px 8px;font-size:11px;" onclick="finishDashboardTour()">Skip</button>' +
    '</div>' +
    '<div style="font-weight:700;font-size:14.5px;margin-bottom:4px;color:var(--text);">' + step.title + '</div>' +
    '<div style="font-size:13px;color:var(--muted);line-height:1.5;margin-bottom:12px;">' + step.text + '</div>' +
    '<div class="row between">' +
      (_tourState.index > 0
        ? '<button type="button" class="btn btn-small btn-outline" onclick="stepDashboardTour(-1)">&larr; Previous</button>'
        : '<span></span>') +
      (_tourState.index < total - 1
        ? '<button type="button" class="btn btn-small btn-red" onclick="stepDashboardTour(1)">Next &rarr;</button>'
        : '<button type="button" class="btn btn-small btn-red" onclick="finishDashboardTour()">Finish Tutorial</button>') +
    '</div>';

  document.body.appendChild(bubble);

  if (target) {
    if (typeof portalShell !== "undefined") portalShell?.revealTourTarget(target);
    target.classList.add("tour-target-highlight");
    try {
      target.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } catch (e) {}
    var rect = target.getBoundingClientRect();
    var topPos = Math.max(16, Math.min(window.innerHeight - 210, rect.top - 6));
    var leftPos = rect.right + 16;
    if (leftPos + 320 > window.innerWidth) {
      leftPos = Math.max(16, rect.left);
      topPos = Math.min(window.innerHeight - 210, rect.bottom + 12);
      bubble.classList.add("tour-bubble-top");
    }
    bubble.style.top = topPos + "px";
    bubble.style.left = leftPos + "px";
  } else {
    bubble.style.top = "84px";
    bubble.style.right = "24px";
  }
}

function stepDashboardTour(delta) {
  _tourState.index += delta;
  renderDashboardTourStep();
}

function removeDashboardTourElements() {
  var old = document.getElementById("dashboard-tour-bubble");
  if (old) old.remove();
  var highlighted = document.querySelectorAll(".tour-target-highlight");
  for (var i = 0; i < highlighted.length; i++) {
    highlighted[i].classList.remove("tour-target-highlight");
  }
}

function finishDashboardTour() {
  if (_tourState.userKey) {
    localStorage.setItem(_tourState.userKey, "1");
  }
  removeDashboardTourElements();
}

function showPortalGuide(guideId, onDone) {
  var map = {
    customer_portal_guide: "customer",
    agent_workspace_guide: "agent",
    manager_dashboard_guide: "manager",
    admin_technical_guide: "admin"
  };
  var portal = map[guideId] || window.DASH_PORTAL || "";
  if (portal && DASHBOARD_TUTORIAL_STEPS[portal]) {
    startDashboardTour(portal, true);
    return;
  }
  if (typeof onDone === "function") onDone();
}

function finishPortalGuide() {
  finishDashboardTour();
  closePopup();
}

function openConfirmPopup(title, messageHtml, confirmLabel, onConfirm, isDanger) {
  window._pendingConfirmAction = typeof onConfirm === "function" ? onConfirm : null;
  var btnClass = isDanger ? "btn btn-red" : "btn btn-green";
  openPopup(
    '<div class="row between" style="margin-bottom:8px;">' +
      '<h3>' + title + '</h3>' +
    '</div>' +
    '<div class="notice ' + (isDanger ? "warn" : "") + ' mt" style="font-size:13.5px;line-height:1.55;">' + messageHtml + '</div>' +
    '<div class="row mt" style="justify-content:flex-end;gap:8px;">' +
      '<button type="button" class="btn btn-outline" onclick="closePopup()">Cancel</button>' +
      '<button type="button" class="' + btnClass + '" onclick="runPendingConfirmAction()">' + (confirmLabel || "Confirm") + '</button>' +
    '</div>',
    { closeOnBackdrop: true, closeOnEscape: true, showCloseX: false }
  );
}

function runPendingConfirmAction() {
  var fn = window._pendingConfirmAction;
  window._pendingConfirmAction = null;
  closePopup();
  if (typeof fn === "function") fn();
}

function validatePersonName(name, fieldLabel, allowNA, allowEmpty) {
  var label = fieldLabel || "Name";
  var clean = String(name || "").trim();
  if (!clean) {
    if (allowEmpty) return { valid: true, message: "" };
    return { valid: false, message: label + " is required." };
  }
  if (allowNA && /^(n\/a|na|none)$/i.test(clean)) {
    return { valid: true, message: "" };
  }
  if (/\d/.test(clean)) {
    return { valid: false, message: label + " must contain letters only and cannot include numbers." };
  }
  if (!/^[A-Za-z\u00C0-\u024F][A-Za-z\u00C0-\u024F\s.'-]*$/.test(clean) || !/[A-Za-z\u00C0-\u024F]/.test(clean)) {
    return { valid: false, message: label + " must contain valid letters only without invalid symbols." };
  }
  return { valid: true, message: "" };
}

function isValidPersonName(name, allowNA, allowEmpty) {
  return validatePersonName(name, "Name", allowNA, allowEmpty).valid;
}

function getMaxAdultBirthDate(minAge) {
  var years = typeof minAge === "number" ? minAge : 18;
  var now = new Date();
  var y = now.getFullYear() - years;
  var m = String(now.getMonth() + 1).padStart(2, "0");
  var d = String(now.getDate()).padStart(2, "0");
  return y + "-" + m + "-" + d;
}

function validateAdultBirthDate(dateStr, minAge) {
  var years = typeof minAge === "number" ? minAge : 18;
  var clean = String(dateStr || "").trim();
  if (!clean) {
    return { valid: false, message: "Please select your Date of Birth." };
  }
  var match = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return { valid: false, message: "Please enter a valid Date of Birth." };
  }
  var y = parseInt(match[1], 10);
  var m = parseInt(match[2], 10);
  var day = parseInt(match[3], 10);
  var dob = new Date(y, m - 1, day);
  if (dob.getFullYear() !== y || dob.getMonth() !== m - 1 || dob.getDate() !== day || y < 1900) {
    return { valid: false, message: "The Date of Birth entered is not a valid calendar date." };
  }
  var today = new Date();
  today.setHours(0, 0, 0, 0);
  dob.setHours(0, 0, 0, 0);
  if (dob > today) {
    return { valid: false, message: "Date of Birth cannot be today or a future date." };
  }
  var age = today.getFullYear() - y;
  var monthDiff = (today.getMonth() + 1) - m;
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < day)) {
    age -= 1;
  }
  if (age < years) {
    return {
      valid: false,
      age: age,
      message: "Applicant must be at least " + years + " years old to apply (calculated age: " + Math.max(0, age) + ")."
    };
  }
  return { valid: true, age: age, message: "" };
}

function getStaffIdentifier(user) {
  if (!user) return "";
  if (user.username) {
    return "@" + String(user.username).replace(/^@/, "").trim();
  }
  return String(user.email || user.full_name || "").trim();
}

function isAssignedToStaff(assignedVal, staffUser) {
  var val = String(assignedVal || "").trim().toLowerCase();
  if (!val || !staffUser) return false;
  var uname = String(staffUser.username || "").replace(/^@/, "").trim().toLowerCase();
  var email = String(staffUser.email || "").trim().toLowerCase();
  if (uname && (val === uname || val === "@" + uname)) return true;
  if (email && val === email) return true;
  return false;
}

function attachEnterKeyNavigation(rootEl) {
  if (window.__pigemEnterNavBound) return;
  window.__pigemEnterNavBound = true;
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" || e.shiftKey || e.ctrlKey || e.altKey) return;
    var el = e.target;
    if (!el || !el.tagName) return;
    var tag = el.tagName.toUpperCase();
    if (tag !== "INPUT" && tag !== "SELECT") return;
    var inputType = String(el.type || "text").toLowerCase();
    if (inputType === "submit" || inputType === "button" || inputType === "reset" || inputType === "file" || inputType === "checkbox" || inputType === "radio") {
      return;
    }
    if (el.classList && el.classList.contains("no-enter-jump")) return;
    var scope = el.closest(".popup, form, .panel, .auth-card, main, body") || document.body;
    var rawFields = scope.querySelectorAll('input:not([type="hidden"]):not([type="file"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]):not([disabled]):not([readonly]), select:not([disabled])');
    var visibleFields = [];
    for (var i = 0; i < rawFields.length; i++) {
      var f = rawFields[i];
      if (f.offsetParent !== null && !f.closest("[hidden]")) {
        visibleFields.push(f);
      }
    }
    var idx = visibleFields.indexOf(el);
    if (idx === -1) return;
    if (idx < visibleFields.length - 1) {
      e.preventDefault();
      var nextEl = visibleFields[idx + 1];
      nextEl.focus();
      if (typeof nextEl.select === "function" && nextEl.tagName.toUpperCase() === "INPUT" && nextEl.type !== "date") {
        try { nextEl.select(); } catch (err) {}
      }
      return;
    }
    var panel = el.closest(".panel");
    if (panel) {
      var nextBtn = panel.querySelector("[data-next]");
      if (nextBtn && nextBtn.offsetParent !== null) {
        e.preventDefault();
        nextBtn.focus();
      }
    }
  });
}

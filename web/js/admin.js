var currentAdmin = null;
var adminApps = [];
var adminUsers = [];
var adminNotifs = [];
var activeAdminTab = "overview";
var activeAccountSubTab = "all";
var activeLogSubTab = "activity";
var activeReportSubTab = "api";
var lastApiReportRows = [];
var deletedStaffAccounts = new Map();

window.openDashTabById = function (tabId, targetId) {
  var clean = String(tabId || "").replace(/^tab-/, "");
  if (clean === "ai") clean = "screening";
  if (clean) showTab(clean);
  if (clean === "accounts") {
    if (String(targetId || "").indexOf("reset") !== -1 || getPasswordResetRequests().length) setAccountSubTab("requests");
  }
};

window.PORTAL_ALLOWED_ROLES = ["admin"];

window.addEventListener("DOMContentLoaded", async function () {
  currentAdmin = await requireLogin(["admin"]);
  if (!currentAdmin) return;

  var topNameEl = document.getElementById("top-user-name");
  if (topNameEl) topNameEl.textContent = currentAdmin.full_name;
  var dEl = document.getElementById("rep-date");
  var mEl = document.getElementById("rep-month");
  var today = getLocalTodayIso();
  if (dEl) { dEl.max = today; if (!dEl.value) dEl.value = today; }
  if (mEl) { mEl.max = today.slice(0, 7); if (!mEl.value) mEl.value = today.slice(0, 7); }
  document.getElementById("rep-year").max = today.slice(0, 4);

  bindOverviewSections();
  populateReportStatusFilter("api");
  await refreshAdminData().catch(showOverviewLoadError);
  initDashUI(currentAdmin, adminApps, openAdminApplicationReport);
  setInterval(async function () {
    if (document.hidden || !["overview", "screening", "calendar", "applications"].includes(activeAdminTab)) return;
    var tag = document.activeElement && document.activeElement.tagName;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
    try { await refreshAdminData(); } catch (error) { showOverviewLoadError(error); }
  }, 20000);
  setInterval(function () {
    if (document.hidden || activeAdminTab !== "apis") return;
    loadServiceStatus({}).catch(function () {});
    if (apiState.panel === "notifications" && apiState.tech.notifications === "sms") window.refreshSmsMonitor?.(false);
  }, 30000);
});

async function refreshAdminData() {
  overviewCalendar.identify(currentAdmin);
  adminApps = await dbListAllApplications();
  adminUsers = await dbListUsers();
  adminNotifs = await dbListMyNotifications(currentAdmin);
  updateDashSearchApps(adminApps);
  renderAdminApplicationWorkspace();

  var aiOn = isAiEnabled();
  const maintenance = await pigemRequest("content/public").then(data => data.maintenance).catch(() => null);

  document.getElementById("st-users").textContent = adminUsers.length;
  document.getElementById("st-apps").textContent = adminApps.length;
  renderScreeningSwitch(aiOn);
  document.getElementById("st-maint").innerHTML = maintenance === null ? '<span class="state-pill is-unknown">Unavailable</span>' :
    maintenance ? '<span class="state-pill is-off">ON</span>' : '<span class="state-pill is-on">OFF</span>';

  var rCounts = { customer: 0, agent: 0, manager: 0, admin: 0 };
  for (var i = 0; i < adminUsers.length; i++) {
    var r = adminUsers[i].role || "customer";
    rCounts[r] = (rCounts[r] || 0) + 1;
  }

  overviewChart("chart-admin-bars", [
    { label: "Customers", value: rCounts.customer, color: "#64748b" },
    { label: "Agents", value: rCounts.agent, color: "#2563eb" },
    { label: "Managers", value: rCounts.manager, color: "#7c3aed" },
    { label: "Admin", value: rCounts.admin, color: "#087da5" }
  ], "No accounts to summarize.");

  var screeningCounts = { queued: 0, running: 0, completed: 0, failed: 0, other: 0 };
  adminApps.forEach(function (app) {
    var state = app.screening?.background_state;
    if (["queued", "running", "completed", "failed"].includes(state)) screeningCounts[state]++;
    else screeningCounts.other++;
  });
  overviewChart("chart-admin-screening", [
    { label: "Waiting", value: screeningCounts.queued, color: "var(--status-gray)" },
    { label: "Checking", value: screeningCounts.running, color: "var(--status-amber)" },
    { label: "Completed", value: screeningCounts.completed, color: "var(--status-green)" },
    { label: "Manual review", value: screeningCounts.failed, color: "var(--status-red)" },
    { label: "Not screened", value: screeningCounts.other, color: "#6b7280" }
  ], "No application screening records are available.");
  renderDatedApplicationReport("admin-full-calendar", adminApps);

  checkApiHealth().catch(function () {});
  renderAdminUsers();
  await renderAdminLogs();
  renderAdminReport();
  renderScreeningLists();
  await renderScreeningActivity();
  overviewStatus();
  showApplicationListError(false);
}

function bindOverviewSections() {
  document.querySelectorAll("[data-open-section]").forEach(function (panel) {
    var open = function () {
      if (panel.dataset.openSection === "accounts") openAdminOverviewAccounts();
      else showTab(panel.dataset.openSection);
    };
    panel.addEventListener("click", function (event) {
      if (event.target.closest("button, a, input, select") && event.target.closest("button, a, input, select") !== panel) return;
      open();
    });
    panel.addEventListener("keydown", function (event) {
      if (event.target !== panel || (event.key !== "Enter" && event.key !== " ")) return;
      event.preventDefault();
      open();
    });
  });
}

function openAdminOverviewAccounts() {
  document.getElementById("acc-search-input").value = "";
  showTab("accounts");
  setAccountSubTab("all");
  document.getElementById("main-content").focus();
}

function showTab(tab) {
  if (tab === "ai") tab = "screening";
  activeAdminTab = tab;
  if (tab === "maintenance") loadContentEditor();
  var tabs = ["overview", "calendar", "applications", "maintenance", "screening", "apis", "accounts", "logs", "reports"];
  for (var i = 0; i < tabs.length; i++) {
    var btn = document.getElementById("nav-" + tabs[i]);
    if (btn) btn.classList.toggle("active", tabs[i] === tab);
    var sec = document.getElementById("tab-" + tabs[i]);
    if (sec) sec.classList.toggle("hidden", tabs[i] !== tab);
  }
  if (tab === "screening") renderScreeningLists();
  if (tab === "apis") {
    renderApiPanel();
    loadServiceStatus({}).catch(function () {});
  }
  if (typeof updateOverviewOnlyVisibility === "function") {
    updateOverviewOnlyVisibility(tab === "overview");
  }
}

// Pop-up with one Close button at the bottom right (no X).
function openAdminHelp(title, bodyHtml) {
  openPopup('<section class="admin-help"><h2>' + escapeHtml(title) + '</h2>' + bodyHtml +
    '<div class="row admin-dialog-actions"><button type="button" class="btn btn-primary" onclick="closePopup()">Close</button></div></section>',
    {wide: true, closeOnEscape: true, closeOnBackdrop: true, showCloseX: false});
}

function paginateAdminRecords(id, state, records, loaded, size, render) {
  const pager = document.getElementById(id);
  const pages = Math.max(1, Math.ceil(records.length / size));
  state.page = Math.max(0, Math.min(pages - 1, state.page));
  if (!pager) return records.slice(state.page * size, (state.page + 1) * size);
  const summary = records.length + (loaded === records.length ? " records" : " matching of " + loaded) + " · Page " + (state.page + 1) + " of " + pages;
  const label = pager.querySelector("p");
  if (label && label.textContent !== summary) label.textContent = summary;
  pager.querySelectorAll("[data-page-step]").forEach(button => {
    const step = Number(button.dataset.pageStep);
    button.disabled = step < 0 ? state.page === 0 : state.page === pages - 1;
    button.onclick = () => { state.page += step; render(); };
  });
  return records.slice(state.page * size, (state.page + 1) * size);
}

/* ---------------- Screening ---------------- */

let activeScreeningTab = "queue";
const screeningStates = {
  queued: ["Waiting", "gray"], running: ["Checking", "amber"], completed: ["Check completed", "green"],
  failed: ["Manual review needed", "red"], unknown: ["Not screened", "gray"]
};
const screeningPaging = {submitted: {page: 0, key: ""}, resubmitted: {page: 0, key: ""}, list: {page: 0, key: ""}, activity: {page: 0}};

function renderScreeningSwitch(on) {
  const btn = document.getElementById("btn-screening-toggle");
  const label = document.getElementById("screening-toggle-label");
  const metric = document.getElementById("st-ai");
  if (metric) metric.innerHTML = '<span class="state-pill ' + (on ? "is-on" : "is-off") + '">' + (on ? "ON" : "OFF") + '</span>';
  if (!btn || !label) return;
  label.className = "state-pill " + (on ? "is-on" : "is-off");
  label.textContent = on ? "Screening is on" : "Screening is off";
  btn.setAttribute("aria-checked", String(on));
  btn.disabled = false;
}

function adminToggleScreening() {
  const on = isAiEnabled();
  openConfirmPopup(on ? "Turn off screening?" : "Turn on screening?",
    on ? "New applications will not be checked automatically. Agents review the documents by hand."
       : "New and resubmitted applications will be checked automatically again.",
    on ? "Turn off" : "Turn on",
    async function () {
      const btn = document.getElementById("btn-screening-toggle");
      btn.disabled = true;
      try {
        await setAiEnabled(!on);
        await dbAddLog(getStaffIdentifier(currentAdmin), "Turned " + (on ? "off" : "on") + " automatic screening");
        renderScreeningSwitch(isAiEnabled());
      } catch (err) {
        renderScreeningSwitch(on);
        showAlert("Could not change screening", escapeHtml(err.message || "Try again."), "bad");
      }
    }, on);
}

function setScreeningTab(tab) {
  activeScreeningTab = tab;
  document.querySelectorAll("[data-screening-tab]").forEach(btn => {
    const selected = btn.dataset.screeningTab === tab;
    if (btn.getAttribute("role") === "tab") btn.setAttribute("aria-selected", String(selected));
    else btn.setAttribute("aria-pressed", String(selected));
  });
  renderScreeningLists();
}

function screeningRow(app) {
  const bg = app.screening?.background_state || "unknown";
  const [label, tone] = screeningStates[bg] || screeningStates.unknown;
  return '<article class="screening-item">' +
    '<div class="screening-item-top"><strong>' + escapeHtml(app.reference_no || app.ref_no || "—") + '</strong>' + workflowBadge(label, tone) + '</div>' +
    '<p class="muted small">' + escapeHtml(app.full_name || "—") + ' · ' + escapeHtml(app.plan_name || "—") + ' · ' + formatDate(app.created_at) + '</p>' +
    '<button type="button" class="btn btn-outline btn-sm" onclick="openScreeningDetail(\'' + escapeHtml(app.id) + '\')">View details</button>' +
  '</article>';
}

function renderScreeningBox(listId, pagerId, state, records, size, empty) {
  const box = document.getElementById(listId);
  if (!box) return;
  const page = paginateAdminRecords(pagerId, state, records, records.length, size, renderScreeningLists);
  box.innerHTML = page.length ? page.map(screeningRow).join("") : '<p class="muted small">' + escapeHtml(empty) + '</p>';
}

function renderScreeningLists() {
  const query = (document.getElementById("screening-search")?.value || "").trim().toLowerCase();
  const size = Number(document.getElementById("screening-size")?.value) || 8;
  const matches = app => !query || [app.reference_no, app.ref_no, app.full_name, app.plan_name].join(" ").toLowerCase().includes(query);
  const bg = app => app.screening?.background_state || "unknown";
  const auto = adminApps.filter(app => app.rejection_source === "screening");
  const autoCount = document.getElementById("screening-auto-count");
  if (autoCount) autoCount.textContent = auto.length;
  const queueView = document.getElementById("screening-queue-view");
  const listView = document.getElementById("screening-list-view");
  if (!queueView || !listView) return;
  const key = JSON.stringify([activeScreeningTab, query, size]);
  Object.values(screeningPaging).forEach(state => {
    if (state.key !== undefined && state.key !== key) { state.key = key; state.page = 0; }
  });
  queueView.classList.toggle("hidden", activeScreeningTab !== "queue");
  listView.classList.toggle("hidden", activeScreeningTab === "queue");
  if (activeScreeningTab === "queue") {
    const queued = adminApps.filter(app => ["queued", "running"].includes(bg(app)) && matches(app));
    renderScreeningBox("screening-list-submitted", "screening-pager-submitted", screeningPaging.submitted,
      queued.filter(app => !app.has_correction), size, "No new applications are waiting.");
    renderScreeningBox("screening-list-resubmitted", "screening-pager-resubmitted", screeningPaging.resubmitted,
      queued.filter(app => app.has_correction), size, "No resubmitted applications are waiting.");
    return;
  }
  const views = {
    completed: ["Completed", "Applications whose automatic check finished.", adminApps.filter(app => bg(app) === "completed")],
    incomplete: ["Incomplete", "The automatic check could not finish. An agent reviews these by hand.", adminApps.filter(app => bg(app) === "failed")],
    auto: ["Automatic corrections", "Screening found a fixable problem and asked the customer to correct it (minor rejection).", auto]
  };
  const [title, note, records] = views[activeScreeningTab] || views.completed;
  document.getElementById("screening-list-title").textContent = title;
  document.getElementById("screening-list-note").textContent = note;
  renderScreeningBox("screening-list", "screening-pager", screeningPaging.list, records.filter(matches), size, "No applications in this list.");
}

["screening-search", "screening-size"].forEach(id => document.getElementById(id)?.addEventListener("input", renderScreeningLists));

function refreshScreeningQueue() {
  refreshAdminData().catch(showOverviewLoadError);
}

function openScreeningDetail(appId) {
  const app = adminApps.find(a => a.id === appId);
  if (!app) return;
  const bg = app.screening?.background_state || "unknown";
  openAdminHelp(app.reference_no || app.ref_no || "Application",
    '<dl class="directory-details"><dt>Applicant</dt><dd>' + escapeHtml(app.full_name || "—") + '</dd>' +
    '<dt>Plan</dt><dd>' + escapeHtml(app.plan_name || "—") + '</dd>' +
    '<dt>Status</dt><dd>' + statusBadge(app.status, rejectionLabel(app)) + '</dd>' +
    '<dt>Screening</dt><dd>' + workflowBadge(...(screeningStates[bg] || screeningStates.unknown)) + '</dd>' +
    (app.screening?.phase ? '<dt>Result</dt><dd>' + escapeHtml(app.screening.phase) + '</dd>' : '') +
    (app.rejection_reason ? '<dt>Reason</dt><dd>' + escapeHtml(app.rejection_reason) + '</dd>' : '') +
    '</dl>' +
    // The same colored result card the Agent sees.
    (app.screening?.background_findings ? '<div class="mt">' + renderScreeningCard(app.screening.background_findings) + '</div>' : ''));
}

async function renderScreeningActivity() {
  const box = document.getElementById("admin-screening-activity");
  if (!box) return;
  try {
    const aiList = await dbListAiLogs();
    const page = paginateAdminRecords("screening-activity-pager", screeningPaging.activity, aiList, aiList.length, 10, renderScreeningActivity);
    box.innerHTML = page.map(item =>
      '<div class="chat-item ai">' +
        '<div class="who">' + escapeHtml(item.reference_no || "") + ' - ' + escapeHtml(item.actor) + ' <span class="muted" style="font-weight:400">(' + formatDate(item.created_at) + ')</span></div>' +
        '<div>' + escapeHtml(item.message) + '</div>' +
      '</div>'
    ).join("") || '<div class="muted small">No screening activity recorded yet.</div>';
  } catch (err) {
    box.innerHTML = '<div class="muted small">Could not load screening activity: ' + escapeHtml(err.message) + '</div>';
  }
}

function openScreeningGuide() {
  const steps = [
    ["Image quality check", "gpt-6.2-sol", "Looks at each ID photo for blur, glare, and cut-off edges before anything else runs."],
    ["Enhancement", "Dynamsoft", "Straightens and cleans the ID photo so the text is easier to read."],
    ["Reading the ID", "Azure Document Intelligence", "Reads the name, birth date, and ID number printed on the ID."],
    ["Comparison", "PIGEM rules", "Compares what was read from the ID with what the customer typed in the form."],
    ["Remarks and recommendation", "GPT-5.4", "Writes polite remarks and recommends: continue, ask for a correction, or send to an agent."]
  ];
  openAdminHelp("How screening works",
    '<p class="muted small">Every new or resubmitted application goes through these steps in order. Agents always make the final decision.</p>' +
    '<ol class="admin-steps">' + steps.map(([name, tech, text]) =>
      '<li><strong>' + escapeHtml(name) + '</strong> <span class="badge badge-gray">' + escapeHtml(tech) + '</span><p>' + escapeHtml(text) + '</p></li>').join("") + '</ol>' +
    '<h3>Lists on this page</h3><ul class="small admin-help-list">' +
    '<li><b>Queue</b> — waiting or being checked now. Submitted = first time, Resubmitted = after a correction.</li>' +
    '<li><b>Completed</b> — the check finished.</li><li><b>Incomplete</b> — the check could not finish; an agent reviews by hand.</li>' +
    '<li><b>Automatic corrections</b> — screening asked the customer to fix something (minor rejection).</li></ul>' +
    '<p class="muted small">Screening checks how readable and consistent the ID is. It does not prove that an ID is genuine.</p>');
}

function openMaintenanceGuide() {
  const key = [["Draft", "amber", "Saved privately. Customers do not see it."], ["Scheduled", "gray", "Will appear at its start time."],
    ["Published", "green", "Live on the public website now."], ["Ended / Archived", "red", "No longer shown to customers."]];
  openAdminHelp("Maintenance help",
    '<h3>Colour key</h3><ul class="admin-color-key">' + key.map(([label, tone, text]) =>
      '<li>' + workflowBadge(label, tone) + '<span>' + escapeHtml(text) + '</span></li>').join("") +
    '<li><span class="state-pill is-on">Open</span><span>New applications are accepted.</span></li>' +
    '<li><span class="state-pill is-off">Paused</span><span>New applications are paused for maintenance.</span></li></ul>' +
    '<h3>How to publish</h3><ol class="small admin-help-list"><li>Choose a section with the buttons at the top.</li>' +
    '<li>Fill in the fields and check the Preview at the bottom.</li><li>Press <b>Save draft</b>.</li>' +
    '<li>Press <b>Publish</b> (or <b>Schedule</b> for announcements).</li></ol>' +
    '<h3>Pausing new applications</h3><p class="small">Publish a maintenance announcement, then press <b>Pause new applications</b>. ' +
    'Press <b>Reopen new applications</b> when you are done. Customers can still sign in during a pause.</p>' +
    '<p class="muted small">All times are Philippine time (Asia/Manila).</p>');
}

/* ---------------- APIs ---------------- */

const SERVICE_DEFS = [
  {key: "fastapi", panel: "screening", name: "FastAPI", what: "The PIGEM server that runs every check.", fix: "Open the Vercel deployment logs for api/index.py and redeploy."},
  {key: "openai_quality", panel: "screening", name: "OpenAI photo check", selftest: "OpenAI photo check model", model: "openai_quality_model", configured: h => h.openai,
    what: "Checks ID photo quality (blur, glare, cut-off edges).", fix: "Check OPENAI_API_KEY, OPENAI_QUALITY_MODEL, and the OpenAI account credit."},
  {key: "openai_main", panel: "screening", name: "OpenAI recommendation", selftest: "OpenAI recommendation model", model: "openai_model", configured: h => h.openai,
    what: "Writes the screening remarks and recommendation.", fix: "Check OPENAI_API_KEY, OPENAI_MODEL, and the OpenAI account credit."},
  {key: "azure", panel: "screening", name: "Azure Document Intelligence", selftest: "Azure Document Intelligence (reads ID)", configured: h => h.idp,
    what: "Reads the text printed on the ID.", fix: "Check AZURE_DI_ENDPOINT and AZURE_DI_KEY in Vercel."},
  {key: "dynamsoft", panel: "screening", name: "Dynamsoft", selftest: "Dynamsoft (cleans ID photo)", configured: h => h.dynamsoft_configured,
    what: "Straightens and cleans ID photos.", fix: "Check DYNAMSOFT_SERVER_LICENSE in Vercel and the license expiry date."},
  {key: "recaptcha", panel: "form", name: "reCAPTCHA", selftest: "Google reCAPTCHA", configured: h => h.recaptcha,
    what: "Stops robots from sending applications.", fix: "Check RECAPTCHA_SITE_KEY and RECAPTCHA_SECRET_KEY in Vercel."},
  {key: "locationiq", panel: "form", name: "LocationIQ map", selftest: "LocationIQ map", configured: h => h.locationiq_configured,
    what: "Finds the installation address on the map.", fix: "Check LOCATIONIQ_API_KEY in Vercel and the daily request limit."},
  {key: "supabase", panel: "form", name: "Supabase", selftest: "Supabase (database, login, storage)", configured: h => h.supabase_check,
    what: "Stores accounts, applications, and photos.", fix: "Check SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY, and that schema.sql was run."},
  {key: "gmail", panel: "notifications", name: "Gmail", selftest: "Gmail SMTP (sends email)", configured: h => h.smtp,
    what: "Sends codes and application emails.", fix: "Check SMTP_USER and SMTP_PASSWORD (a 16-letter Google app password)."},
  {key: "sms", panel: "notifications", name: "SMS (Textbee)", selftest: "Textbee SMS phone gateway", configured: () => true,
    what: "Sends final-result text messages and phone codes.", fix: "Make sure the gateway phone is on, charged, online, and the Textbee app is running."},
  {key: "worker_screening", panel: "workers", name: "Screening worker", worker: "screening",
    what: "Runs the automatic ID check in the background.", fix: "Check the scheduled job that calls /api/screen/worker and SCREENING_WORKER_SECRET."},
  {key: "worker_notifications", panel: "workers", name: "Notification worker", worker: "notifications",
    what: "Sends queued emails and text messages.", fix: "Check the scheduled job that calls /api/notifications/worker and SCREENING_WORKER_SECRET."}
];
const apiState = {panel: "screening", tech: {screening: "fastapi", form: "recaptcha", notifications: "gmail", workers: "worker_screening"},
  services: [], health: null, selftest: null, selftestAt: 0, selftestError: "", checkedAt: 0, pending: null, gmailReady: false};

function workerStatus(name, data) {
  if (!data) return {status: "unknown", reason: "Worker records are unavailable."};
  const queue = data[name] || {};
  const run = data.runs?.[name];
  const time = value => value ? contentTime(value) : "never";
  const info = (queue.pending || 0) + " waiting, " + (queue.active || 0) + " running. Last run: " + (run ? time(run.last_run) : "never") + ".";
  if (!run) return {status: "offline", reason: "No worker run has been recorded yet.", detail: info};
  if (run.outcome === "failed") return {status: "offline", reason: "The last run failed (" + time(run.last_error) + ").", detail: info};
  if (queue.stale > 0) return {status: "offline", reason: queue.stale + " item(s) are stuck and not moving.", detail: info};
  return {status: "online", detail: info};
}

function buildServices(health, selftest, workers) {
  const results = new Map((selftest?.results || []).map(row => [row.service, row]));
  return SERVICE_DEFS.map(def => {
    let status = "unknown", reason = "", detail = "";
    if (def.key === "fastapi") {
      status = health?.api ? "online" : "offline";
      reason = health?.api ? "" : "The PIGEM server did not answer.";
      detail = health?.api ? "Server answered the health check." : "";
    } else if (def.worker) {
      ({status, reason = "", detail = ""} = workerStatus(def.worker, workers));
    } else if (!health) {
      status = "offline"; reason = "The PIGEM server did not answer, so this could not be checked.";
    } else if (!def.configured(health)) {
      status = "offline"; reason = "Not set up yet (missing setting).";
    } else if (results.has(def.selftest)) {
      const row = results.get(def.selftest);
      status = row.ok ? "online" : "offline";
      reason = row.ok ? "" : row.detail;
      detail = row.ok ? row.detail : "";
    } else {
      reason = apiState.selftestError ? "Live check unavailable: " + apiState.selftestError : "Waiting for the live check.";
    }
    if (def.model && health?.[def.model]) detail = (detail ? detail + " · " : "") + "Model: " + health[def.model];
    return {...def, status, reason, detail};
  });
}

async function loadServiceStatus({live = false} = {}) {
  if (apiState.pending && !live) return apiState.pending;
  apiState.pending = (async () => {
    const health = await apiCheckHealth();
    let workers = null;
    const jobs = [securedContent("admin/workers").then(data => { workers = data; }).catch(() => {})];
    if (health && (live || !apiState.selftest || Date.now() - apiState.selftestAt > 300000)) {
      jobs.push(securedContent("selftest").then(data => {
        apiState.selftest = data; apiState.selftestAt = Date.now(); apiState.selftestError = "";
      }).catch(error => { apiState.selftestError = error.message || "check failed"; }));
    }
    await Promise.all(jobs);
    apiState.health = health;
    apiState.checkedAt = Date.now();
    apiState.services = buildServices(health, apiState.selftest, workers);
    renderServiceOverview();
    renderApiPanel();
    return apiState.services;
  })().finally(() => { apiState.pending = null; });
  return apiState.pending;
}

// Used by the overview, the API report, and dash-ui offline notifications.
async function checkApiHealth() {
  const services = await loadServiceStatus({});
  return {services: services.map(svc => ({name: svc.name, online: svc.status !== "offline", detail: svc.reason}))};
}

function renderServiceOverview() {
  const services = apiState.services;
  const online = services.filter(svc => svc.status === "online").length;
  const offline = services.filter(svc => svc.status === "offline").length;
  const unknown = services.length - online - offline;
  renderPieChart("admin-services-overview", [
    {label: "Online", value: online, color: "#15803d"},
    {label: "Offline", value: offline, color: "#dc2626"}
  ].concat(unknown ? [{label: "Not checked yet", value: unknown, color: "#94a3b8"}] : []), "Services");
  const nowIso = new Date(apiState.checkedAt || Date.now()).toISOString();
  lastApiReportRows = services.map(svc => ({
    name: svc.name,
    status: svc.status === "online" ? "Online" : svc.status === "offline" ? "Offline" : "Not checked",
    badge: svc.status === "online" ? "badge-green" : svc.status === "offline" ? "badge-red" : "badge-gray",
    healthy: svc.status === "online",
    checked_at: nowIso,
    detail: svc.status === "offline" ? svc.reason : (svc.detail || svc.what)
  }));
  if (activeReportSubTab === "api" && activeAdminTab === "reports") renderAdminReport();
}

function servicePill(status) {
  return '<span class="state-pill ' + ({online: "is-online", offline: "is-offline"}[status] || "is-unknown") + '">' +
    ({online: "Online", offline: "Offline"}[status] || "Not checked") + '</span>';
}

function setApiPanel(panel) {
  apiState.panel = panel;
  renderApiPanel();
}

function setApiTech(key) {
  apiState.tech[apiState.panel] = key;
  renderApiPanel();
  document.querySelector('[data-api-tech="' + key + '"]')?.focus();
}

function renderApiPanel() {
  document.querySelectorAll("[data-api-panel]").forEach(btn => btn.setAttribute("aria-selected", String(btn.dataset.apiPanel === apiState.panel)));
  const tabs = document.getElementById("api-tech-tabs");
  const detail = document.getElementById("api-tech-detail");
  if (!tabs || !detail) return;
  const defs = SERVICE_DEFS.filter(def => def.panel === apiState.panel);
  const selected = apiState.tech[apiState.panel];
  const byKey = new Map(apiState.services.map(svc => [svc.key, svc]));
  const tabHtml = defs.map(def => {
    const status = byKey.get(def.key)?.status || "unknown";
    return '<button type="button" class="btn btn-outline btn-sm" data-api-tech="' + def.key + '" aria-pressed="' + (def.key === selected) +
      '" onclick="setApiTech(\'' + def.key + '\')"><span class="status-dot is-' + status + '" aria-hidden="true"></span>' + escapeHtml(def.name) + '</button>';
  }).join("");
  if (tabs.innerHTML !== tabHtml) tabs.innerHTML = tabHtml;
  const svc = byKey.get(selected) || {...SERVICE_DEFS.find(def => def.key === selected), status: "unknown", reason: "Checking…"};
  const checked = apiState.checkedAt ? "Last checked " + contentTime(apiState.checkedAt) : "Checking…";
  const html = '<article class="api-tech-card"><div class="api-tech-head"><h3>' + escapeHtml(svc.name) + '</h3>' + servicePill(svc.status) + '</div>' +
    '<p>' + escapeHtml(svc.what) + '</p>' +
    (svc.status === "offline" ? '<p class="notice warn">' + escapeHtml(svc.reason) + '</p>' :
      svc.status === "unknown" ? '<p class="muted small">' + escapeHtml(svc.reason || "Not checked yet.") + '</p>' : '') +
    (svc.detail ? '<p class="muted small">' + escapeHtml(svc.detail) + '</p>' : '') +
    '<div class="row api-tech-actions"><span class="muted small">' + escapeHtml(checked) + '</span>' +
    '<button type="button" class="btn btn-primary btn-sm" onclick="testApiTechnology(this, \'' + svc.key + '\')">Test</button></div></article>';
  if (detail.dataset.markup !== html) {
    const hadFocus = detail.contains(document.activeElement);
    detail.innerHTML = html;
    detail.dataset.markup = html;
    if (hadFocus) detail.querySelector(".api-tech-actions button")?.focus({preventScroll: true});
  }
  const checkedAt = document.getElementById("api-checked-at");
  if (checkedAt) checkedAt.textContent = apiState.checkedAt ? checked + "." : "";
  const gmail = document.getElementById("api-gmail-tools");
  const sms = document.getElementById("api-sms-tools");
  const showGmail = apiState.panel === "notifications" && selected === "gmail";
  const showSms = apiState.panel === "notifications" && selected === "sms";
  if (gmail) gmail.classList.toggle("hidden", !showGmail);
  if (sms && sms.classList.contains("hidden") && showSms) window.refreshSmsMonitor?.(false);
  if (sms) sms.classList.toggle("hidden", !showSms);
  if (showGmail && !apiState.gmailReady) {
    apiState.gmailReady = true;
    updateEmailPreview();
    renderTestEmailCounts();
  }
}

async function refreshApisNow(button) {
  button.disabled = true;
  try {
    await loadServiceStatus({live: true});
    if (apiState.panel === "notifications" && apiState.tech.notifications === "sms") await window.refreshSmsMonitor?.(true);
  } finally {
    button.disabled = false;
  }
}

async function testApiTechnology(button, key) {
  button.disabled = true;
  button.textContent = "Testing…";
  try {
    const services = await loadServiceStatus({live: true});
    const svc = services.find(item => item.key === key);
    if (svc?.status === "online") {
      openAdminHelp(svc.name, '<p class="notice ok">This technology is working.</p>' + (svc.detail ? '<p class="muted small">' + escapeHtml(svc.detail) + '</p>' : ''));
    } else {
      openAdminHelp(svc?.name || "Test result", '<p class="notice warn">This is not working: ' + escapeHtml(svc?.reason || "no answer") + '</p>' +
        '<p><b>Please fix:</b> ' + escapeHtml(svc?.fix || "Check the service settings.") + '</p>');
    }
  } catch (err) {
    openAdminHelp("Test result", '<p class="notice warn">This is not working: ' + escapeHtml(err.message || "the test could not run") + '</p>');
  } finally {
    if (button.isConnected) { button.disabled = false; button.textContent = "Test"; }
  }
}

/* Gmail tester: the server builds and sends the exact email. */

function testEmailCountKey() {
  return "pigem_test_email_counts:" + (currentAdmin?.id || "admin");
}

function renderTestEmailCounts() {
  const body = document.getElementById("test-email-counts");
  if (!body) return;
  const counts = readSaved(testEmailCountKey(), {}) || {};
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  body.innerHTML = rows.length ? rows.map(([address, count]) => '<tr><td>' + escapeHtml(address) + '</td><td>' + count + '</td></tr>').join("") :
    '<tr><td colspan="2" class="muted">No test emails sent yet.</td></tr>';
}

let emailPreviewRequest = 0;
async function updateEmailPreview() {
  const template = document.getElementById("test-email-type")?.value || "code";
  const subject = document.getElementById("email-preview-subject");
  const frame = document.getElementById("email-preview-frame");
  if (!subject || !frame) return;
  const request = ++emailPreviewRequest;
  subject.textContent = "Loading preview…";
  try {
    const email = await securedContent("admin/test-email", {to: "", template, preview_only: true});
    if (request !== emailPreviewRequest) return;
    subject.innerHTML = "<b>Subject:</b> " + escapeHtml(email.subject);
    frame.srcdoc = email.html;
  } catch (err) {
    if (request !== emailPreviewRequest) return;
    subject.textContent = "Preview unavailable: " + (err.message || "try again");
    frame.srcdoc = "";
  }
}
document.getElementById("test-email-type")?.addEventListener("change", updateEmailPreview);

function adminSendTestEmail() {
  const to = document.getElementById("test-email-to").value.trim().toLowerCase();
  const select = document.getElementById("test-email-type");
  if (!/^[a-z0-9.]+@gmail\.com$/.test(to)) {
    showMsg("test-email-msg", "error", "Enter a valid @gmail.com address.");
    return;
  }
  const label = select.options[select.selectedIndex].text;
  openConfirmPopup("Send this test email?", "Send the <b>" + escapeHtml(label) + "</b> email to <b>" + escapeHtml(to) + "</b>?", "Send", async function () {
    const btn = document.getElementById("btn-test-email");
    btn.disabled = true;
    btn.textContent = "Sending…";
    try {
      const res = await securedContent("admin/test-email", {to, template: select.value});
      if (res.sent) {
        const counts = readSaved(testEmailCountKey(), {}) || {};
        counts[to] = (counts[to] || 0) + 1;
        writeSaved(testEmailCountKey(), counts);
        renderTestEmailCounts();
        showMsg("test-email-msg", "ok", "Gmail accepted the email for " + to + ". Check the inbox and the Spam folder.");
      } else {
        showMsg("test-email-msg", "error", "Not sent: " + (res.reason || "unknown reason"));
      }
    } catch (err) {
      showMsg("test-email-msg", "error", "Not sent: " + (err.message || "try again"));
    } finally {
      btn.disabled = false;
      btn.textContent = "Send test email";
    }
  });
}

/* ---------------- Accounts ---------------- */

function getPasswordResetRequests() {
  return (adminNotifs || []).filter(function (n) {
    return !n.is_read && String(n.title || "").indexOf("Password Reset Request:") === 0;
  });
}

function isDeletedAccount(user) {
  return !user.active && deletedStaffAccounts.has(String(user.id));
}

function setAccountSubTab(sub) {
  activeAccountSubTab = sub;
  document.querySelectorAll("[data-acc-tab]").forEach(btn => {
    const selected = btn.dataset.accTab === sub;
    if (btn.getAttribute("role") === "tab") btn.setAttribute("aria-selected", String(selected));
    else btn.setAttribute("aria-pressed", String(selected));
  });
  var isReq = sub === "requests";
  var isArchived = sub === "archived";
  document.getElementById("acc-toolbar").classList.toggle("hidden", isReq || isArchived);
  document.getElementById("acc-table-panel").classList.toggle("hidden", isReq || isArchived);
  document.getElementById("acc-requests-panel").classList.toggle("hidden", !isReq);
  document.getElementById("acc-archived-panel").classList.toggle("hidden", !isArchived);
  renderAdminUsers();
}

function setAccountTab(tab) {
  setAccountSubTab(tab);
}

function getAdminHeaderAccounts(matches) {
  return adminUsers.filter(user => matches(user.full_name, user.username, user.role)).slice(0, 6).map(user => ({
    title: user.full_name || user.username || "Account",
    detail: [user.username && "@" + user.username, user.role].filter(Boolean).join(" · "),
    select: () => {
      showTab("accounts");
      const input = document.getElementById("acc-search-input");
      input.value = user.username || user.full_name || "";
      setAccountSubTab("all");
      input.focus();
    }
  }));
}

const accountRequestState = {page: 0};
const accountArchivedState = {page: 0};

function renderAdminUsers() {
  var live = adminUsers.filter(user => !isDeletedAccount(user));
  var reqs = getPasswordResetRequests();
  var deleted = adminUsers.filter(isDeletedAccount);
  var counts = {
    all: live.length, agent: live.filter(u => u.role === "agent").length, manager: live.filter(u => u.role === "manager").length,
    customer: live.filter(u => u.role === "customer").length, requests: reqs.length, archived: deleted.length
  };
  Object.keys(counts).forEach(function (k) {
    var el = document.getElementById("acc-cnt-" + k);
    if (el) el.textContent = counts[k];
  });

  if (activeAccountSubTab === "requests") {
    var reqBody = document.getElementById("admin-reset-req-body");
    var page = paginateAdminRecords("acc-requests-pager", accountRequestState, reqs, reqs.length, 10, renderAdminUsers);
    reqBody.innerHTML = page.map(function (rq) {
      var uMatch = String(rq.title || "").match(/@([a-zA-Z0-9._-]+)/);
      var reqUname = uMatch ? uMatch[1].toLowerCase() : "";
      var staff = adminUsers.find(u => String(u.username || "").toLowerCase() === reqUname);
      return '<tr><td>' + formatDate(rq.created_at) + '</td><td><b>' + escapeHtml(rq.title) + '</b></td><td>' + escapeHtml(rq.message) + '</td><td>' +
        (staff ? '<button type="button" class="btn btn-red btn-sm" onclick="adminOpenResetPasswordModal(\'' + escapeHtml(staff.id) + '\', \'@' +
          escapeHtml(staff.username || staff.full_name) + '\')">Reset password</button>' : '<span class="muted small">Account not found</span>') + '</td></tr>';
    }).join("") || '<tr><td colspan="4" class="muted">No password reset requests right now.</td></tr>';
    return;
  }

  if (activeAccountSubTab === "archived") {
    var body = document.getElementById("admin-archived-body");
    deleted.sort((a, b) => String(deletedStaffAccounts.get(String(b.id))).localeCompare(String(deletedStaffAccounts.get(String(a.id)))));
    var rows = paginateAdminRecords("acc-archived-pager", accountArchivedState, deleted, deleted.length, 10, renderAdminUsers);
    body.innerHTML = rows.map(u => '<tr><td><b>' + escapeHtml(u.full_name || "—") + '</b><br><span class="muted small">@' + escapeHtml(u.username || "—") +
      '</span></td><td>' + escapeHtml(roleLabel(u.role)) + '</td><td>' + formatDate(deletedStaffAccounts.get(String(u.id))) + '</td></tr>').join("") ||
      '<tr><td colspan="3" class="muted">No deleted accounts.</td></tr>';
    return;
  }

  renderAccountDirectory();
}

function roleLabel(role) {
  return {agent: "Agent", manager: "Manager", customer: "Customer", admin: "Admin"}[role] || "—";
}

function accountPhoto(user, name) {
  const photo = String(user.avatar_url || "");
  const isImageUpload = /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(photo);
  return '<span class="account-photo" aria-hidden="true"><span>' + escapeHtml(getInitials(name)) + '</span>' +
    (isImageUpload ? '<img src="' + photo + '" alt="" loading="lazy" onerror="this.remove()">' : '') + '</span>';
}

function statusDot(user) {
  return '<span class="status-dot ' + (user.active ? "is-online" : "is-offline") + '" role="img" aria-label="' + (user.active ? "Active" : "Disabled") + '"></span>';
}

const accountDirectoryState = {page: 0, key: "", preference: ""};

function renderAccountDirectory() {
  const state = accountDirectoryState;
  const directory = document.getElementById("admin-users-body");
  const query = document.getElementById("acc-search-input").value.trim().toLowerCase();
  const status = document.getElementById("acc-status").value;
  const sort = document.getElementById("acc-sort").value;
  const size = Number(document.getElementById("acc-size").value);
  const preference = "pigem_directory_view:" + (currentAdmin?.id || "admin");
  if (state.preference !== preference) {
    state.preference = preference;
    state.mode = readSaved(preference, "grid") === "list" ? "list" : "grid";
  }
  const scoped = adminUsers.filter(user => !isDeletedAccount(user) && (activeAccountSubTab === "all" || user.role === activeAccountSubTab));
  const name = user => user.full_name || user.username || "Account";
  const matching = scoped.filter(user => (status === "all" || Boolean(user.active) === (status === "active")) &&
    [user.full_name, user.username && "@" + user.username, user.username, user.email, user.role].join(" ").toLowerCase().includes(query));
  matching.sort((a,b) => sort === "newest" ? (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0) :
    name(a).localeCompare(name(b)) * (sort === "reverse" ? -1 : 1));
  const key = JSON.stringify([activeAccountSubTab, query, status, sort, size]);
  if (state.key !== key) { state.key = key; state.page = 0; }
  const page = paginateAdminRecords("acc-directory-pager", state, matching, scoped.length, size, renderAccountDirectory);
  document.querySelectorAll("[data-account-view]").forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.accountView === state.mode));
    button.onclick = () => {
      state.mode = button.dataset.accountView;
      writeSaved(preference, state.mode);
      renderAccountDirectory();
    };
  });
  directory.dataset.view = state.mode;
  if (!page.length) {
    directory.innerHTML = '<p class="muted">No accounts match these filters.</p>';
    return;
  }
  const sub = user => user.username ? "@" + user.username : user.role === "customer" ? user.email || "" : "";
  const label = user => user.role === "admin" ? "" : '<span class="account-role">' + roleLabel(user.role) + '</span>';
  const aria = user => escapeHtml("Open account " + name(user) + (user.role === "admin" ? "" : ", " + roleLabel(user.role)) + ", " + (user.active ? "active" : "disabled"));
  if (state.mode === "list") {
    directory.innerHTML = '<div class="table-wrap"><table class="directory-table"><thead><tr><th scope="col">Account</th><th scope="col">Role</th>' +
      '<th scope="col">Status</th><th scope="col"><span class="portal-sr-only">Open</span></th></tr></thead><tbody>' +
      page.map((user, i) => '<tr><td><span class="directory-identity">' + directoryAvatar(user, name(user)) + '<span><strong>' + escapeHtml(name(user)) +
        '</strong><small>' + escapeHtml(sub(user)) + '</small></span></span></td><td>' + (user.role === "admin" ? "" : roleLabel(user.role)) + '</td><td>' +
        statusDot(user) + ' ' + (user.active ? "Active" : "Disabled") + '</td><td><button type="button" class="btn btn-outline btn-sm" data-directory-account="' + i +
        '" aria-label="' + aria(user) + '">Open</button></td></tr>').join("") + '</tbody></table></div>';
  } else {
    directory.innerHTML = page.map((user, i) => '<button type="button" class="directory-card account-card" data-directory-account="' + i + '" aria-label="' + aria(user) + '">' +
      accountPhoto(user, name(user)) + '<span class="account-card-body"><strong>' + statusDot(user) + '<span>' + escapeHtml(name(user)) + '</span></strong>' +
      '<small>' + escapeHtml(sub(user)) + '</small>' + label(user) + '</span></button>').join("");
  }
  directory.querySelectorAll("[data-directory-account]").forEach(button => {
    button.onclick = () => openDirectoryProfile(page[Number(button.dataset.directoryAccount)]);
  });
}

document.getElementById("acc-toolbar").addEventListener("input", event => {
  if (event.target.matches("input,select")) renderAccountDirectory();
});

function openDirectoryProfile(user) {
  const name = user.full_name || user.username || "Account";
  const role = user.role || "";
  const displayRef = "@" + (user.username || user.full_name || user.id);
  const isSelf = currentAdmin && user.id === currentAdmin.id;
  openPopup('<section class="account-popup"><div class="account-popup-head">' + accountPhoto(user, name) +
    '<div><h2>' + escapeHtml(name) + '</h2><p class="muted small">' + escapeHtml(user.username ? "@" + user.username : user.email || "") + '</p>' +
    '<p>' + (role === "admin" ? "" : '<span class="account-role">' + roleLabel(role) + '</span> ') + statusDot(user) + ' ' + (user.active ? "Active" : "Disabled") + '</p></div></div>' +
    (role === "customer" && user.email ? '<dl class="directory-details"><dt>Gmail</dt><dd>' + escapeHtml(user.email) + '</dd></dl>' : '') +
    '<div class="account-popup-actions" data-directory-actions></div>' +
    '<div class="row admin-dialog-actions"><button type="button" class="btn btn-outline" onclick="closePopup()">Close</button></div></section>',
    {closeOnEscape: true, closeOnBackdrop: true, showCloseX: false});
  const actions = document.querySelector("#popup-modal [data-directory-actions]");
  function add(label, action, danger = false) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-sm " + (danger ? "btn-red" : "btn-outline");
    button.textContent = label;
    button.onclick = () => { closePopup(); action(); };
    actions.append(button);
  }
  if (role !== "customer") add("Edit account", () => openEditStaffModal(user.id));
  if (["agent", "manager"].includes(role)) add("Reset password", () => adminOpenResetPasswordModal(user.id, displayRef));
  if (role !== "admin" && !isSelf) {
    add(user.active ? "Disable" : "Enable", () => adminToggleActive(user, !user.active), user.active);
    if (["agent", "manager"].includes(role)) add("Delete", () => adminDeleteUser(user.id, user.full_name || displayRef), true);
  }
}

function formActions(submitId, label, danger) {
  return '<div class="row admin-dialog-actions"><button type="button" class="btn btn-outline" onclick="closePopup()">Cancel</button>' +
    '<button type="submit" id="' + submitId + '" class="btn ' + (danger ? "btn-red" : "btn-primary") + '">' + label + '</button></div>';
}

function openAddStaffModal(defaultRole) {
  var roleVal = defaultRole === "manager" ? "manager" : "agent";
  openPopup(
    '<h3>Add ' + roleLabel(roleVal) + '</h3>' +
    '<p class="small muted">Staff sign in with a username and password (no email needed).</p>' +
    '<form class="mt" novalidate onsubmit="submitAddStaffModal(event)">' +
      '<input id="modal-acc-role" type="hidden" value="' + roleVal + '">' +
      '<div class="grid-3">' +
        '<div class="field"><label for="modal-acc-fname">First name</label><input id="modal-acc-fname" type="text" placeholder="Maria" oninput="clearFieldError(this)" /></div>' +
        '<div class="field"><label for="modal-acc-mname">Middle name <span class="muted">(optional)</span></label><input id="modal-acc-mname" type="text" oninput="clearFieldError(this)" /></div>' +
        '<div class="field"><label for="modal-acc-lname">Last name</label><input id="modal-acc-lname" type="text" placeholder="Santos" oninput="clearFieldError(this)" /></div>' +
      '</div>' +
      '<div class="field"><label for="modal-acc-username">Username</label><input id="modal-acc-username" type="text" minlength="3" maxlength="30" placeholder="maria_santos" oninput="clearFieldError(this)" /></div>' +
      '<div class="field"><label for="modal-acc-pw">Password</label><input id="modal-acc-pw" type="password" data-pw-check="1" placeholder="Strong password (min 8 chars)" oninput="clearFieldError(this)" /></div>' +
      formActions("btn-modal-add-staff", "Create account") +
    '</form>',
    { wide: true, showCloseX: false, closeOnBackdrop: true, closeOnEscape: true }
  );
}

async function submitAddStaffModal(event) {
  event.preventDefault();
  if (typeof clearAllFieldErrors === "function") clearAllFieldErrors();

  var fname = (document.getElementById("modal-acc-fname").value || "").trim();
  var mname = (document.getElementById("modal-acc-mname").value || "").trim();
  var lname = (document.getElementById("modal-acc-lname").value || "").trim();
  var username = (document.getElementById("modal-acc-username").value || "").trim().replace(/^@/, "");
  var role = document.getElementById("modal-acc-role").value;
  var pw = (document.getElementById("modal-acc-pw").value || "").trim();

  var cleanMid = (mname && mname.toUpperCase() !== "N/A") ? mname : "";
  var fChk = validatePersonName(fname, "First Name", false, false);
  var mChk = validatePersonName(cleanMid, "Middle Name", false, true);
  var lChk = validatePersonName(lname, "Last Name", false, false);
  var hasErr = false;
  if (!fChk.valid) { setFieldError("modal-acc-fname", fChk.message); hasErr = true; }
  if (!mChk.valid) { setFieldError("modal-acc-mname", mChk.message); hasErr = true; }
  if (!lChk.valid) { setFieldError("modal-acc-lname", lChk.message); hasErr = true; }
  if (!isValidUsername(username)) {
    setFieldError("modal-acc-username", "Username must be 3 to 30 characters using letters, numbers, dots (.), or underscores (_).");
    hasErr = true;
  }
  if (!isStrongPassword(pw)) {
    setFieldError("modal-acc-pw", PASSWORD_REQUIREMENT_TEXT);
    hasErr = true;
  }
  if (hasErr) return;

  var fullName = [fname, cleanMid, lname].filter(Boolean).join(" ");
  var btn = document.getElementById("btn-modal-add-staff");
  btn.disabled = true;
  btn.textContent = "Creating...";
  try {
    var created = await dbCreateUserAccount(fullName, null, pw, role, username);
    await dbAddLog(getStaffIdentifier(currentAdmin), "Created " + role + " account @" + created.username);
    closePopup();
    await refreshAdminData();
    showAlert("Account created", "<b>" + escapeHtml(fullName) + "</b> (@" + escapeHtml(created.username) + ", " + roleLabel(role) + ") can now sign in.", "good");
  } catch (err) {
    var msg = err.message || "Could not create account.";
    if (msg.toLowerCase().indexOf("username") !== -1) setFieldError("modal-acc-username", msg);
    else setFieldError("modal-acc-pw", msg);
    btn.disabled = false;
    btn.textContent = "Create account";
  }
}

function openEditStaffModal(userId) {
  var user = adminUsers.find(function (u) { return u.id === userId; });
  if (!user) return;
  openPopup(
    '<h3>Edit account</h3>' +
    '<form class="mt" novalidate onsubmit="submitEditStaffModal(event, \'' + escapeHtml(user.id) + '\')">' +
      '<div class="field"><label for="edit-acc-fullname">Full name</label><input id="edit-acc-fullname" type="text" value="' + escapeHtml(user.full_name || "") + '" oninput="clearFieldError(this)" /></div>' +
      '<div class="grid-2">' +
        '<div class="field"><label for="edit-acc-username">Username</label><input id="edit-acc-username" type="text" minlength="3" maxlength="30" value="' + escapeHtml(user.username || "") + '" oninput="clearFieldError(this)" /></div>' +
        '<div class="field"><label for="edit-acc-role">Role</label><input id="edit-acc-role" type="text" value="' + escapeHtml(roleLabel(user.role)) + '" readonly />' +
          '<small class="muted">Roles cannot be changed, so no queue is left without an owner.</small></div>' +
      '</div>' +
      '<p class="small muted">To change a password, use <b>Reset password</b>.</p>' +
      formActions("btn-modal-edit-staff", "Save changes") +
    '</form>',
    { wide: true, showCloseX: false, closeOnBackdrop: true, closeOnEscape: true }
  );
}

async function submitEditStaffModal(event, userId) {
  event.preventDefault();
  if (typeof clearAllFieldErrors === "function") clearAllFieldErrors();
  var fullName = (document.getElementById("edit-acc-fullname").value || "").trim();
  var username = (document.getElementById("edit-acc-username").value || "").trim().replace(/^@/, "");

  var nameChk = validatePersonName(fullName, "Full Name", false, false);
  var hasErr = false;
  if (!nameChk.valid) { setFieldError("edit-acc-fullname", nameChk.message); hasErr = true; }
  if (!isValidUsername(username)) {
    setFieldError("edit-acc-username", "Username must be 3 to 30 characters using letters, numbers, dots (.), or underscores (_).");
    hasErr = true;
  }
  if (hasErr) return;

  var changes = { full_name: fullName, username: username };
  var btn = document.getElementById("btn-modal-edit-staff");
  btn.disabled = true;
  btn.textContent = "Saving...";
  try {
    var updated = await dbAdminUpdateStaffAccount(userId, changes);
    if (currentAdmin && currentAdmin.id === userId) {
      currentAdmin = Object.assign({}, currentAdmin, updated || changes);
      var topEl = document.getElementById("top-user-name");
      if (topEl) topEl.textContent = currentAdmin.full_name;
    }
    closePopup();
    await refreshAdminData();
    showAlert("Account updated", "Saved changes for @" + escapeHtml(username) + ".", "good");
  } catch (err) {
    setFieldError("edit-acc-username", err.message || "Could not update account.");
    btn.disabled = false;
    btn.textContent = "Save changes";
  }
}

function adminDeleteUser(userId, label) {
  openConfirmPopup(
    "Delete this account?",
    "Remove sign-in access for <b>" + escapeHtml(label) + "</b>? Application records and history are kept.",
    "Delete",
    async function () {
      try {
        await dbDeleteUserAccount(userId);
        deletedStaffAccounts.set(String(userId), new Date().toISOString());
        await refreshAdminData();
        showAlert("Account deleted", escapeHtml(label) + " can no longer sign in.", "good");
      } catch (err) {
        showAlert("Could not delete", escapeHtml(err.message || "Could not delete account."), "bad");
      }
    },
    true
  );
}

function openAdminInviteModal() {
  openPopup(
    '<h3>Invite an agent by Gmail</h3>' +
    '<p class="small muted">We email a one-time registration link. It works once and expires in 7 days.</p>' +
    '<form class="mt" novalidate onsubmit="adminSendAgentInvite(event)">' +
      '<div class="field"><label for="adm-invite-email">Gmail address</label><input id="adm-invite-email" type="email" placeholder="name@gmail.com" oninput="clearFieldError(this)" /></div>' +
      '<div class="field"><label for="adm-invite-name">Name</label><input id="adm-invite-name" type="text" placeholder="Juan Dela Cruz" oninput="clearFieldError(this)" /></div>' +
      '<div id="adm-invite-msg" class="msg" role="status"></div>' +
      formActions("btn-adm-invite", "Send invite") +
    '</form>',
    { showCloseX: false, closeOnBackdrop: true, closeOnEscape: true }
  );
}

async function adminSendAgentInvite(event) {
  event.preventDefault();
  var email = document.getElementById("adm-invite-email").value.trim().toLowerCase();
  var name = document.getElementById("adm-invite-name").value.trim();
  if (!/^[a-z0-9.]+@gmail\.com$/.test(email)) { setFieldError("adm-invite-email", "Enter a valid @gmail.com address."); return; }
  if (!name) { setFieldError("adm-invite-name", "Enter the agent's name."); return; }
  var btn = document.getElementById("btn-adm-invite");
  btn.disabled = true;
  btn.textContent = "Sending…";
  try {
    var res = await securedContent("agent/registration-link", {email: email, name: name});
    await dbAddLog(getStaffIdentifier(currentAdmin), "Invited an agent by Gmail");
    if (res && res.emailed) {
      closePopup();
      showAlert("Invite sent", "The registration link was sent to " + escapeHtml(email) + ".", "good");
    } else {
      showMsg("adm-invite-msg", "warn", "The link was created, but the email could not be sent. A Manager can resend it from Registration links.");
    }
  } catch (err) {
    showMsg("adm-invite-msg", "error", err.message || "Could not create the invite.");
  } finally {
    if (btn.isConnected) { btn.disabled = false; btn.textContent = "Send invite"; }
  }
}

function adminOpenResetPasswordModal(userId, displayLabel) {
  window._adminResetTargetId = userId;
  window._adminResetTargetLabel = displayLabel;
  openPopup(
    '<h3>Reset password</h3>' +
    '<p class="small muted mt">Set a new sign-in password for <b>' + escapeHtml(displayLabel) + '</b>.</p>' +
    '<form novalidate onsubmit="event.preventDefault(); adminConfirmResetPassword()">' +
      '<div class="field mt"><label for="adm-reset-pw">New password</label>' +
        '<input id="adm-reset-pw" type="password" data-pw-check="1" placeholder="Enter strong password" oninput="clearFieldError(this)" /></div>' +
      formActions("btn-adm-reset", "Update password", true) +
    '</form>',
    { showCloseX: false, closeOnBackdrop: true, closeOnEscape: true }
  );
}

async function adminConfirmResetPassword() {
  clearFieldError("adm-reset-pw");
  var pwEl = document.getElementById("adm-reset-pw");
  var newPw = pwEl ? pwEl.value.trim() : "";
  if (!isStrongPassword(newPw)) {
    setFieldError("adm-reset-pw", PASSWORD_REQUIREMENT_TEXT);
    return;
  }
  try {
    await dbAdminResetUserPassword(window._adminResetTargetId, newPw);
    var targetLabelLow = String(window._adminResetTargetLabel || "").toLowerCase();
    for (var nIdx = 0; nIdx < (adminNotifs || []).length; nIdx++) {
      var n = adminNotifs[nIdx];
      if (String(n.title || "").indexOf("Password Reset Request:") === 0) {
        if (
          (n.target_id && String(n.target_id) === String(window._adminResetTargetId)) ||
          (targetLabelLow && String(n.title || "").toLowerCase().indexOf(targetLabelLow) !== -1)
        ) {
          n.is_read = true;
          if (typeof dbMarkNotificationRead === "function") {
            await dbMarkNotificationRead(n.id, currentAdmin);
          }
        }
      }
    }
    var targetUserObj = adminUsers.find(function (u) { return u.id === window._adminResetTargetId; });
    await dbAddNotification({
      user_id: window._adminResetTargetId,
      role: targetUserObj ? targetUserObj.role : null,
      title: "Password Reset Completed",
      message: "Your password was changed by the System Administrator.",
      target_tab: "tab-overview"
    });
    await dbAddLog(getStaffIdentifier(currentAdmin), "Reset password for " + window._adminResetTargetLabel);
    closePopup();
    await refreshAdminData();
    if (typeof refreshNotifBell === "function") await refreshNotifBell(currentAdmin);
    showAlert("Password updated", "Updated the sign-in password for " + escapeHtml(window._adminResetTargetLabel) + ".", "good");
  } catch (err) {
    setFieldError("adm-reset-pw", err.message || "Could not update password.");
  }
}

function adminToggleActive(user, activeState) {
  if (!activeState && currentAdmin && user.id === currentAdmin.id) {
    showAlert("Not allowed", "You cannot disable your own Admin account.", "warn");
    return;
  }
  var label = user.full_name || user.username || "this account";
  openConfirmPopup(activeState ? "Enable this account?" : "Disable this account?",
    activeState ? escapeHtml(label) + " will be able to sign in again." : escapeHtml(label) + " will not be able to sign in until enabled again.",
    activeState ? "Enable" : "Disable",
    async function () {
      try {
        await dbUpdateUser(user.id, { active: activeState });
        await dbAddLog(getStaffIdentifier(currentAdmin), (activeState ? "Enabled" : "Disabled") + " user " + user.id);
        if (activeState) deletedStaffAccounts.delete(String(user.id));
        await refreshAdminData();
      } catch (err) {
        showAlert("Could not update", escapeHtml(err.message || "Could not update account status."), "bad");
      }
    }, !activeState);
}

/* ---------------- Logs ---------------- */

function setLogSubTab(sub) {
  activeLogSubTab = sub;
  var subs = ["activity", "login", "ai"];
  for (var i = 0; i < subs.length; i++) {
    var b = document.getElementById("log-sub-" + subs[i]);
    if (b) b.classList.toggle("active", subs[i] === sub);
    var p = document.getElementById("log-panel-" + subs[i]);
    if (p) p.classList.toggle("hidden", subs[i] !== sub);
  }
  renderAdminLogPage();
}

function classifyLogCategory(text) {
  var s = String(text || "").toLowerCase();
  if (s.indexOf("login") !== -1 || s.indexOf("logout") !== -1 || s.indexOf("password") !== -1 || s.indexOf("activat") !== -1) return "auth";
  if (s.indexOf("user") !== -1 || s.indexOf("role") !== -1 || s.indexOf("account") !== -1 || s.indexOf("invite") !== -1) return "accounts";
  return "system";
}

const adminLogState = {page: 0, key: "", datasets: {}, errors: {}, loading: false};
let adminLogRequest;

async function renderAdminLogs() {
  if (adminLogRequest) return adminLogRequest;
  const state = adminLogState;
  state.loading = true;
  renderAdminLogPage();
  adminLogRequest = Promise.allSettled([dbListLogs(), dbListLoginHistory(), dbListAiLogs()]).then(results => {
    ["activity", "login", "ai"].forEach((section, i) => {
      const result = results[i];
      state.errors[section] = result.status !== "fulfilled" || !Array.isArray(result.value);
      if (!state.errors[section]) {
        state.datasets[section] = result.value;
        document.getElementById("log-cnt-" + section).textContent = result.value.length;
      }
    });
    if (!state.errors.activity) {
      const logs = state.datasets.activity;
      logs.forEach(log => {
        const match = /^staff_access_removed \((.+)\)$/.exec(log.action || "");
        if (match && !deletedStaffAccounts.has(match[1])) deletedStaffAccounts.set(match[1], log.created_at);
      });
      renderAdminUsers();
      overviewTrend("admin-activity-trend", logs, "No recorded activity in the past 7 days.");
      overviewCalendar.update(adminApps, openAdminApplicationReport, logs.map(log => ({
        timestamp: log.created_at, title: overviewActivityTitle(log.action), detail: "Activity log"
      })));
    }
  }).finally(() => {
    state.loading = false;
    adminLogRequest = null;
    renderAdminLogPage();
  });
  return adminLogRequest;
}

function renderAdminLogPage() {
  const state = adminLogState;
  const section = activeLogSubTab;
  const activity = section === "activity";
  const roleFilter = document.getElementById("logs-role-filter");
  roleFilter.hidden = !activity;
  const query = document.getElementById("logs-search-input").value.trim().toLowerCase();
  const category = activity ? roleFilter.value : "all";
  const sort = document.getElementById("logs-sort").value;
  const size = Number(document.getElementById("logs-size").value);
  const day = document.getElementById("logs-date").value;
  const key = JSON.stringify([section, query, category, sort, size, day]);
  if (state.key !== key) { state.key = key; state.page = 0; }
  const records = state.datasets[section] || [];
  const values = {
    activity: row => [row.actor_username ? "@" + row.actor_username : row.actor_email || "system", row.action],
    login: row => [row.username ? "@" + row.username : row.email || "user", row.role, row.action],
    ai: row => [row.reference_no, row.actor || "Screening", row.message]
  }[section];
  const matching = records.filter(row => (!day || overviewDateKey(row.created_at) === day) &&
    (category === "all" || category === classifyLogCategory(row.action)) &&
    values(row).join(" ").toLowerCase().includes(query));
  const date = row => Date.parse(row.created_at) || 0;
  matching.sort((a,b) => (date(b) - date(a)) * (sort === "oldest" ? -1 : 1));
  const page = paginateAdminRecords("logs-pager", state, matching, records.length, size, renderAdminLogPage);
  const status = document.getElementById("logs-load-status");
  const message = state.loading ? "Loading logs…" : state.errors[section] ?
    (state.datasets[section] ? "Could not refresh. Showing previously loaded records." : "Could not load these logs. Use Refresh logs to retry.") :
    !state.datasets[section] ? "Logs have not loaded yet." : "";
  if (status.textContent !== message) status.textContent = message;
  const ids = {activity: "admin-logs-body", login: "admin-login-history-body", ai: "admin-ai-logs-table-body"};
  const body = document.getElementById(ids[section]);
  const html = page.map(row => '<tr>' + [formatDate(row.created_at), ...values(row)].map(value =>
    '<td>' + escapeHtml(value || "—") + '</td>').join("") + '</tr>').join("") ||
    '<tr><td colspan="' + (activity ? 3 : 4) + '">' + (message ? "No records available." : "No logs match these filters.") + '</td></tr>';
  if (body.logMarkup !== html) { body.logMarkup = html; body.innerHTML = html; }
}

["logs-search-input","logs-role-filter","logs-sort","logs-size"].forEach(id => {
  document.getElementById(id).addEventListener("input", renderAdminLogPage);
});
document.getElementById("logs-refresh").onclick = renderAdminLogs;

/* ---------------- Applications ---------------- */

const adminStatusOptions = ["Pending Review", "Under Agent Review", "Encoding", "Approved", "Rejected (any level)", "Rejected · Minor", "Rejected · Major"];

function adminStatusOf(app) {
  const status = app.status || "Pending Review";
  if (status !== "Rejected") return status;
  return "Rejected · " + (app.rejection_level === "major" ? "Major" : "Minor");
}

function renderAdminApplicationWorkspace() {
  const box = document.getElementById("admin-applications-list");
  const screeningLabels = { queued: "Waiting", running: "Checking", completed: "Check completed", failed: "Manual review needed" };
  const items = applicationListPage(box, adminApps, renderAdminApplicationWorkspace, {
    fields: app => [app.reference_no || app.ref_no, app.plan_name, app.full_name],
    pageSizes: true,
    statusSort: true,
    status: adminStatusOf,
    statusOptions: adminStatusOptions,
    statusMatch: (app, value) => value === "Rejected (any level)" ? app.status === "Rejected" : adminStatusOf(app) === value
  });
  const rows = items.map((app, index) => {
    const columns = [app.reference_no || app.ref_no || "—", app.plan_name || "—", "",
      screeningLabels[app.screening?.background_state] || "Not screened", formatDate(app.created_at)];
    return '<tr>' + columns.map((value, i) => '<td' + (i === 0 ? ' class="admin-app-reference"' : '') + '>' +
      (i === 2 ? statusBadge(app.status, rejectionLabel(app)) : escapeHtml(value)) + '</td>').join("") + '<td><button type="button" class="btn btn-outline btn-sm" data-open-admin-application="' +
      index + '" aria-label="' + escapeHtml("View details for " + columns[0]) + '">View details</button></td></tr>';
  }).join("");
  const html = '<table><thead><tr><th scope="col">Reference</th><th scope="col">Plan</th><th scope="col">Status</th>' +
    '<th scope="col">Screening</th><th scope="col">Submitted</th><th scope="col">Action</th></tr></thead><tbody>' +
    (rows || '<tr><td colspan="6">No applications match these filters.</td></tr>') + '</tbody></table>';
  if (box.applicationTableMarkup !== html) {
    const previous = box.contains(document.activeElement) ? document.activeElement.dataset.openAdminApplication : null;
    box.innerHTML = html;
    box.applicationTableMarkup = html;
    if (previous != null) box.querySelector('[data-open-admin-application="' + previous + '"]')?.focus({preventScroll: true});
  }
  box.querySelectorAll("[data-open-admin-application]").forEach(button => {
    button.onclick = () => showAdminApplicationDetail(items[Number(button.dataset.openAdminApplication)], screeningLabels);
  });
}

function showAdminApplicationDetail(app, screeningLabels) {
  const dialog = document.getElementById("admin-application-detail");
  dialog.querySelector("h2").textContent = app.reference_no || app.ref_no || "Application";
  const summary = dialog.querySelector("dl");
  summary.replaceChildren();
  Object.entries({
    Plan: app.plan_name || "—", Status: "", Screening: screeningLabels[app.screening?.background_state] || "Not screened",
    Submitted: formatDate(app.created_at)
  }).forEach(([label, value]) => {
    const term = document.createElement("dt");
    const detail = document.createElement("dd");
    term.textContent = label;
    if (label === "Status") detail.innerHTML = statusBadge(app.status, rejectionLabel(app));
    else detail.textContent = value;
    summary.append(term, detail);
  });
  const extra = dialog.querySelector("[data-form-detail]");
  if (extra) extra.innerHTML = applicationFormSummary(app);
  dialog.querySelector("[data-open-application-report]").onclick = () => {
    dialog.close();
    openAdminApplicationReport(app.id);
  };
  dialog.showModal();
}

function openAdminApplicationReport(id) {
  const app = adminApps.find(item => item.id === id);
  if (!app) return;
  showTab("reports");
  setReportSubTab("applications");
  resetAdminReportFilters();
  const wrap = document.getElementById("report-table-wrap");
  const index = adminApps.indexOf(app);
  renderReportTable(wrap, getActiveReportData(), -1, index);
  const row = wrap.querySelector("[data-report-row=\"" + index + "\"]");
  if (row) row.setAttribute("data-selected-application", "");
  const target = row || document.getElementById("main-content");
  target.tabIndex = -1;
  target.focus();
}

/* ---------------- Reports ---------------- */

function populateReportStatusFilter(subTab) {
  var sel = document.getElementById("rep-filter-status");
  if (!sel) return;
  if (subTab === "api") {
    sel.innerHTML =
      '<option value="all">All Services</option>' +
      '<option value="healthy">Online Only</option>' +
      '<option value="attention">Offline / Not Checked Only</option>';
  } else if (subTab === "accounts") {
    sel.innerHTML =
      '<option value="all">All Account Roles</option>' +
      '<option value="agent">Agents Only</option>' +
      '<option value="manager">Managers Only</option>' +
      '<option value="customer">Customers Only</option>' +
      '<option value="disabled">Disabled Accounts Only</option>';
  } else {
    sel.innerHTML = '<option value="all">All Application Statuses</option>' +
      adminStatusOptions.map(status => '<option>' + escapeHtml(status) + '</option>').join("");
  }
}

function setReportSubTab(sub) {
  activeReportSubTab = sub;
  var subs = ["api", "accounts", "applications"];
  for (var i = 0; i < subs.length; i++) {
    var b = document.getElementById("rep-sub-" + subs[i]);
    if (b) b.classList.toggle("active", subs[i] === sub);
  }
  populateReportStatusFilter(sub);
  renderAdminReport();
}

function onReportTimeframeChange() {
  var tf = document.getElementById("rep-timeframe").value;
  document.getElementById("rep-date-wrap").classList.toggle("hidden", tf !== "daily");
  document.getElementById("rep-week-wrap").classList.toggle("hidden", tf !== "weekly");
  document.getElementById("rep-month-wrap").classList.toggle("hidden", tf !== "monthly");
  document.getElementById("rep-year-wrap").classList.toggle("hidden", tf !== "yearly");
  document.getElementById("rep-range-wrap").classList.toggle("hidden", tf !== "custom");
  document.getElementById("rep-range-end-wrap").classList.toggle("hidden", tf !== "custom");
  var today = getLocalTodayIso();
  document.getElementById("rep-week").max = getLocalWeekIso();
  if (tf === "yearly" && !document.getElementById("rep-year").value) {
    document.getElementById("rep-year").value = today.slice(0, 4);
  }
  if (tf === "custom") {
    var to = document.getElementById("rep-to");
    var from = document.getElementById("rep-from");
    if (!to.value) to.value = today;
    if (!from.value) from.value = shiftOverviewDate(to.value, -29);
    onReportRangeChange();
    return;
  }
  renderAdminReport();
}

// Custom range: the end date can never be later than today, and From is never after To.
function onReportRangeChange() {
  var today = getLocalTodayIso();
  var from = document.getElementById("rep-from");
  var to = document.getElementById("rep-to");
  var error = document.getElementById("rep-range-error");
  var message = "";
  if (to.value && to.value > today) { to.value = today; message = "The end date cannot be later than today. It was set to today."; }
  if (!to.value) to.value = today;
  if (from.value && from.value > to.value) { from.value = to.value; message = "The start date cannot be after the end date."; }
  to.max = today;
  to.min = from.value || "";
  from.max = to.value;
  error.textContent = message;
  error.classList.toggle("hidden", !message);
  renderAdminReport();
}

function onWeekInputChange(inputId, errorId, renderCallback) {
  var inputEl = document.getElementById(inputId);
  var errorEl = document.getElementById(errorId);
  if (!inputEl || !errorEl) return;
  var value = inputEl.value;
  if (!value) {
    errorEl.classList.add("hidden");
    errorEl.textContent = "";
    if (renderCallback) renderCallback();
    return;
  }
  var validation = validateIsoWeek(value);
  if (!validation.valid) {
    errorEl.textContent = validation.message;
    errorEl.classList.remove("hidden");
    inputEl.setCustomValidity("Invalid week");
  } else {
    errorEl.classList.add("hidden");
    errorEl.textContent = "";
    inputEl.setCustomValidity("");
  }
  if (renderCallback) renderCallback();
}

function matchesReportTimeframe(isoDateStr) {
  var tf = document.getElementById("rep-timeframe").value;
  if (tf === "custom") {
    var key = overviewDateKey(isoDateStr);
    var from = document.getElementById("rep-from").value;
    var to = document.getElementById("rep-to").value || getLocalTodayIso();
    return Boolean(key) && (!from || key >= from) && key <= to;
  }
  return matchesReportTimeframeValue(isoDateStr, tf, document.getElementById("rep-date").value,
    document.getElementById("rep-month").value, document.getElementById("rep-week").value);
}

function reportTimeframeLabel() {
  var tf = document.getElementById("rep-timeframe").value;
  if (tf === "custom") {
    return "From " + (document.getElementById("rep-from").value || "the start") + " to " + (document.getElementById("rep-to").value || getLocalTodayIso()) + " · Asia/Manila";
  }
  return getReportTimeframeLabel(tf, document.getElementById("rep-date").value, document.getElementById("rep-month").value, document.getElementById("rep-week").value);
}

function getActiveReportData() {
  var filterVal = document.getElementById("rep-filter-status").value;
  var tfLabel = reportTimeframeLabel();

  if (activeReportSubTab === "api") {
    var apiRows = lastApiReportRows.filter(function (item) {
      if (!matchesReportTimeframe(item.checked_at)) return false;
      if (filterVal === "healthy") return item.healthy;
      if (filterVal === "attention") return !item.healthy;
      return true;
    });
    var healthyCnt = apiRows.filter(function (x) { return x.healthy; }).length;
    var issueCnt = apiRows.length - healthyCnt;
    return {
      title: "API Health Report",
      timeframeLabel: tfLabel,
      pieTitle: "Online vs Offline",
      barTitle: "Service Summary",
      pieCenter: "Services",
      pieSlices: [
        { label: "Online", value: healthyCnt, color: "#15803d" },
        { label: "Offline / Not checked", value: issueCnt, color: "#dc2626" }
      ],
      barRows: [
        { label: "Online", value: healthyCnt, color: "#15803d" },
        { label: "Offline / Not checked", value: issueCnt, color: "#dc2626" },
        { label: "Screening on", value: isAiEnabled() ? 1 : 0, color: "#2563eb" }
      ],
      columns: ["Service", "Status", "Checked", "Detail"],
      rows: apiRows.map(function (it) {
        return [it.name, it.status, formatReportDate(it.checked_at), it.detail];
      }),
      badges: apiRows.map(function (it) { return it.badge; })
    };
  }

  if (activeReportSubTab === "accounts") {
    var accRows = adminUsers.filter(function (u) {
      if (u.created_at && !matchesReportTimeframe(u.created_at)) return false;
      if (filterVal === "disabled") return !u.active;
      if (filterVal !== "all") return u.role === filterVal;
      return true;
    });
    var cAg = accRows.filter(function (u) { return u.role === "agent"; }).length;
    var cMgr = accRows.filter(function (u) { return u.role === "manager"; }).length;
    var cCust = accRows.filter(function (u) { return u.role === "customer"; }).length;
    var cAdm = accRows.filter(function (u) { return u.role === "admin"; }).length;
    var cAct = accRows.filter(function (u) { return u.active; }).length;
    return {
      title: "Accounts Report",
      timeframeLabel: tfLabel,
      pieTitle: "Accounts by Role",
      barTitle: "Account Status & Role Totals",
      pieCenter: "Accounts",
      pieSlices: [
        { label: "Customers", value: cCust, color: "#64748b" },
        { label: "Agents", value: cAg, color: "#2563eb" },
        { label: "Managers", value: cMgr, color: "#7c3aed" },
        { label: "Admin", value: cAdm, color: "#087da5" }
      ],
      barRows: [
        { label: "Active Accounts", value: cAct, color: "#15803d" },
        { label: "Disabled Accounts", value: accRows.length - cAct, color: "#dc2626" },
        { label: "Internal Staff", value: cAg + cMgr + cAdm, color: "#2563eb" },
        { label: "Customers", value: cCust, color: "#64748b" }
      ],
      columns: ["Full Name", "Username", "Account Type / Email", "Role", "Status", "Created At"],
      rows: accRows.map(function (u) {
        return [
          u.full_name || "-",
          "@" + (u.username || "-"),
          u.role === "customer" ? (u.email || "-") : "Internal (Username Only)",
          roleLabel(u.role),
          isDeletedAccount(u) ? "Deleted" : u.active ? "Active" : "Disabled",
          u.created_at ? formatReportDate(u.created_at) : "-"
        ];
      }),
      badges: []
    };
  }

  var appRows = adminApps.filter(function (a) {
    if (!matchesReportTimeframe(a.created_at)) return false;
    if (filterVal === "all") return true;
    if (filterVal === "Rejected (any level)") return a.status === "Rejected";
    if (filterVal === "Approved") return a.status === "Approved" || a.status === "Submitted to Provider";
    return adminStatusOf(a) === filterVal;
  });
  var statuses = reportApplicationStatuses(appRows);

  return {
    title: "Applications Report",
    timeframeLabel: tfLabel,
    pieTitle: "Applications by Status",
    barTitle: "Application Volume Summary",
    pieCenter: "Apps",
    pieSlices: statuses,
    barRows: statuses,
    columns: ["Reference No.", "Applicant Name", "Plan", "City", "Assigned Agent", "Status", "Submitted At"],
    rows: appRows.map(function (a) {
      return [
        a.reference_no || a.ref_no || "-",
        a.full_name || "-",
        a.plan_name || "-",
        a.city || "-",
        a.assigned_agent || "Unassigned",
        a.status || "-",
        formatReportDate(a.created_at)
      ];
    }),
    badges: []
  };
}

function renderAdminReport() {
  renderDashReportView({
    data: getActiveReportData(),
    summaryId: "rep-summary-header",
    pieTitleId: "rep-pie-title",
    barTitleId: "rep-bar-title",
    pieBoxId: "chart-report-pie",
    barBoxId: "chart-report-bars",
    tableWrapId: "report-table-wrap",
    actorLabel: getStaffIdentifier(currentAdmin),
    badgeColIdx: activeReportSubTab === "api" ? 1 : -1
  });
}

function resetAdminReportFilters() {
  document.getElementById("rep-year").value = getLocalTodayIso().slice(0, 4);
  document.getElementById("rep-timeframe").value = "all";
  document.getElementById("rep-date").value = getLocalTodayIso();
  document.getElementById("rep-month").value = getLocalMonthIso();
  document.getElementById("rep-from").value = "";
  document.getElementById("rep-to").value = "";
  document.getElementById("rep-filter-status").value = "all";
  onReportTimeframeChange();
}

function exportActiveReportCsv() {
  var data = getActiveReportData();
  exportReportToCsv(data.columns, data.rows, "PIGEM-" + activeReportSubTab + "-report.csv");
}

function downloadFormattedAdminReport() {
  var data = getActiveReportData();
  exportDashboardReport(data.title, data.timeframeLabel, data.pieSlices, data.columns, data.rows, "PIGEM-" + activeReportSubTab + "-summary-report.pdf");
}

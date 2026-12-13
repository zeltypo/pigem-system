var currentAdmin = null;
var adminApps = [];
var adminUsers = [];
var adminNotifs = [];
var activeAdminTab = "overview";
var activeAccountSubTab = "all";
var activeLogSubTab = "activity";
var activeReportSubTab = "api";
var lastApiReportRows = [];

window.openDashTabById = function (tabId, targetId) {
  var clean = String(tabId || "").replace(/^tab-/, "");
  if (clean) showTab(clean);
  if (clean === "accounts" && typeof setAccountSubTab === "function") {
    if (String(targetId || "").indexOf("reset") !== -1 || adminNotifs.some(function (n) { return String(n.title || "").toLowerCase().indexOf("password reset") !== -1; })) {
      setAccountSubTab("requests");
    }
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
  var currentMonth = today.slice(0, 7);
  if (dEl) { dEl.max = today; if (!dEl.value) dEl.value = today; }
  if (mEl) { mEl.max = currentMonth; if (!mEl.value) mEl.value = currentMonth; }

  populateReportStatusFilter("api");
  await refreshAdminData().catch(showOverviewLoadError);
  initDashUI(currentAdmin, adminApps, openAdminApplicationReport);
  setInterval(async function () {
    if (document.hidden || !["overview", "ai", "calendar", "applications"].includes(activeAdminTab)) return;
    var tag = document.activeElement && document.activeElement.tagName;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
    try { await refreshAdminData(); } catch (error) { showOverviewLoadError(); }
  }, 10000);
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
  document.getElementById("st-ai").textContent = aiOn ? "ON" : "OFF";
  document.getElementById("st-maint").textContent = maintenance === null ? "Unavailable" : maintenance ? "ON" : "OFF";

  // Initialize screening toggle button (Batch 1: frontend state only)
  const screeningBtn = document.getElementById("btn-screening-toggle");
  const screeningLabel = document.getElementById("screening-toggle-label");
  if (screeningBtn && screeningLabel) {
    screeningToggleState = aiOn ? "on" : "off";
    screeningLabel.className = "state-pill is-" + screeningToggleState;
    screeningLabel.textContent = "Screening: " + (screeningToggleState === "on" ? "Enabled" : "Disabled");
    screeningBtn.textContent = screeningToggleState === "on" ? "Disable Screening" : "Enable Screening";
    screeningBtn.className = screeningToggleState === "on" ? "btn btn-sm btn-red" : "btn btn-sm btn-primary";
    screeningBtn.disabled = false;
  }

  var rCounts = { customer: 0, agent: 0, manager: 0, admin: 0 };
  for (var i = 0; i < adminUsers.length; i++) {
    var r = adminUsers[i].role || "customer";
    rCounts[r] = (rCounts[r] || 0) + 1;
  }

  overviewChart("chart-admin-bars", [
    { label: "Customers", value: rCounts.customer, color: "#64748b" },
    { label: "Agents", value: rCounts.agent, color: "#2563eb" },
    { label: "Managers", value: rCounts.manager, color: "#7c3aed" },
    { label: "Admins", value: rCounts.admin, color: "#087da5" }
  ], "No accounts to summarize.");

  var screeningCounts = { queued: 0, running: 0, completed: 0, failed: 0, other: 0 };
  adminApps.forEach(function (app) {
    var state = app.screening?.background_state;
    if (["queued", "running", "completed", "failed"].includes(state)) screeningCounts[state]++;
    else screeningCounts.other++;
  });
  overviewChart("chart-admin-screening", [
    { label: "Waiting", value: screeningCounts.queued, color: "#64748b" },
    { label: "Checking", value: screeningCounts.running, color: "var(--status-gray)" },
    { label: "Completed", value: screeningCounts.completed, color: "var(--status-gray)" },
    { label: "Manual review", value: screeningCounts.failed, color: "var(--status-amber)" },
    { label: "No background status", value: screeningCounts.other, color: "#6b7280" }
  ], "No application screening records are available.");
  renderDatedApplicationReport("admin-full-calendar", adminApps);

  await renderAiState();
  await checkApiHealth();
  renderAdminUsers();
  await renderAdminLogs();
  renderAdminReport();
  await renderScreeningActivity();
  overviewStatus();
  showApplicationListError(false);
}

function openAdminOverviewAccounts() {
  document.getElementById("acc-search-input").value = "";
  showTab("accounts");
  setAccountSubTab("all");
  document.getElementById("main-content").focus();
}

function showTab(tab) {
  activeAdminTab = tab;
  if (tab === "maintenance") loadContentEditor();
  var tabs = ["overview", "calendar", "applications", "maintenance", "ai", "apis", "accounts", "logs", "reports"];
  for (var i = 0; i < tabs.length; i++) {
    var btn = document.getElementById("nav-" + tabs[i]);
    if (btn) btn.classList.toggle("active", tabs[i] === tab);
    var sec = document.getElementById("tab-" + tabs[i]);
    if (sec) sec.classList.toggle("hidden", tabs[i] !== tab);
  }
  if (typeof updateOverviewOnlyVisibility === "function") {
    updateOverviewOnlyVisibility(tab === "overview");
  }
}



async function renderAiState() {
  var stAiEl = document.getElementById("st-ai");
  if (stAiEl) stAiEl.textContent = "gpt-6.2-sol + IDP + GPT-5.4";
  var lbl = document.getElementById("ai-status-label");
  if (lbl) lbl.textContent = "Stage 1 Image Quality Gate (gpt-6.2-sol) → Dynamsoft Document Normalizer → Stage 2 Azure Document Intelligence IDP → Stage 3 NLP Rules → Stage 4 GPT-5.4 Remarks & Recommendation.";

  var queue = document.getElementById("admin-screening-queue");
  if (queue) {
    var queueApps = adminApps.filter(function (app) { return app.screening?.background_state; });
    queue.innerHTML = queueApps.length ? queueApps.map(function (app) {
      return '<p><b>' + escapeHtml(app.reference_no || app.ref_no) + '</b> · ' +
        escapeHtml({queued:"Queued", running:"Checking", completed:"Completed", failed:"Failed"}[app.screening.background_state] || "Unknown") +
        (["queued", "running"].includes(app.screening.background_state) ? " · " + escapeHtml(screeningTimeLabel(app.screening)) : "") + '</p>';
    }).join("") : '<p class="muted">No background checks yet.</p>';
  }

  var aiList = await dbListAiLogs();
  var box = document.getElementById("admin-ai-log-list");
  if (!box) return;
  if (aiList.length === 0) {
    box.innerHTML = '<div class="muted" style="font-size:13px">No AI screening logs recorded yet.</div>';
    return;
  }
  var html = "";
  for (var i = 0; i < Math.min(aiList.length, 20); i++) {
    var item = aiList[i];
    html +=
      '<div class="chat-item ai">' +
        '<div class="who">' + escapeHtml(item.reference_no || "") + ' - ' + escapeHtml(item.actor) + ' <span class="muted" style="font-weight:400">(' + formatDate(item.created_at) + ')</span></div>' +
        '<div>' + escapeHtml(item.message) + '</div>' +
      '</div>';
  }
  box.innerHTML = html;
}

async function renderScreeningActivity() {
  const box = document.getElementById("admin-screening-activity");
  const pager = document.getElementById("screening-activity-pager");
  if (!box) return;

  try {
    const aiList = await dbListAiLogs();
    if (aiList.length === 0) {
      box.innerHTML = '<div class="muted" style="font-size:13px">No screening activity recorded yet.</div>';
      if (pager) pager.querySelector('p').textContent = "0 records";
      return;
    }

    if (!window.screeningActivityState) window.screeningActivityState = { page: 0, key: "" };
    const state = window.screeningActivityState;
    const size = 10;
    const key = JSON.stringify([size]);
    if (state.key !== key) { state.key = key; state.page = 0; }

    const page = paginateAdminRecords("screening-activity-pager", state, aiList, aiList.length, size, renderScreeningActivity);

    const html = page.map(item =>
      '<div class="chat-item ai">' +
        '<div class="who">' + escapeHtml(item.reference_no || "") + ' - ' + escapeHtml(item.actor) + ' <span class="muted" style="font-weight:400">(' + formatDate(item.created_at) + ')</span></div>' +
        '<div>' + escapeHtml(item.message) + '</div>' +
      '</div>'
    ).join("");

    box.innerHTML = html || '<div class="muted" style="font-size:13px">No screening activity matches these filters.</div>';
    if (pager) pager.querySelector('p').textContent = aiList.length + " records · Page " + (state.page + 1) + " of " + Math.max(1, Math.ceil(aiList.length / size));
  } catch (err) {
    box.innerHTML = '<div class="muted" style="font-size:13px">Could not load screening activity: ' + escapeHtml(err.message) + '</div>';
  }
}

async function checkApiHealth() {
  var box = document.getElementById("api-health-list");
  var data = await apiCheckHealth();
  var pyOk = Boolean(data && data.api);
  var openaiConfigured = Boolean(pyOk && data && data.openai);
  var openaiOperational = Boolean(pyOk && data && data.openai_operational);
  var idpConfigured = Boolean(pyOk && data && data.idp);
  var idpOperational = Boolean(pyOk && data && data.idp_operational);
  var recaptchaConfigured = Boolean(pyOk && data && data.recaptcha);
  var recaptchaOperational = Boolean(pyOk && data && data.recaptcha_operational);
  var smtpConfigured = Boolean(pyOk && data && data.smtp);
  var smtpOperational = Boolean(pyOk && data && data.smtp_operational);
  var dynamsoftConfigured = Boolean(data && data.dynamsoft_configured);
  var dynamsoftOperational = Boolean(data && data.dynamsoft_operational);
  var locationIqConfigured = Boolean(CONFIG.LOCATIONIQ_API_KEY);
  var supaOk = !IS_DEMO_MODE;

  var smtpBadgeEl = document.getElementById("smtp-status-badge");
  if (smtpBadgeEl) {
    smtpBadgeEl.className = "badge " + (smtpOperational ? "badge-green" : smtpConfigured ? "badge-yellow" : "badge-red");
    smtpBadgeEl.textContent = smtpOperational ? "Gmail SMTP Operational" : smtpConfigured ? "SMTP Configured (Unverified)" : (pyOk ? "SMTP Env Missing" : "Endpoint Unreachable");
  }

  var nowIso = new Date().toISOString();
  var items = [
    {
      name: "Vercel Python FastAPI Serverless (/api)",
      status: pyOk ? "Operational" : "Unreachable",
      badge: pyOk ? "badge-green" : "badge-red",
      healthy: pyOk,
      checked_at: nowIso,
      detail: pyOk
        ? "Serving /api/health, /api/screen, /api/verify-captcha, /api/notify, and /api/polite-remark"
        : "Check Vercel deployment logs for api/index.py"
    },
    {
      name: "Step 2 IDP Extraction (Azure AI Document Intelligence)",
      status: idpOperational ? "Operational" : idpConfigured ? "Configured (Unverified)" : "Key Missing",
      badge: idpOperational ? "badge-green" : idpConfigured ? "badge-yellow" : "badge-red",
      healthy: idpOperational,
      checked_at: nowIso,
      detail: idpOperational
        ? "Backend confirms Azure DI endpoint responding"
        : idpConfigured
          ? "AZURE_DI_ENDPOINT and AZURE_DI_KEY present; operational status not verified"
          : "Add AZURE_DI_ENDPOINT and AZURE_DI_KEY in Vercel Environment Variables"
    },
    {
      name: "Step 4 LLM Reasoning & Polite Remarks (OpenAI)",
      status: openaiOperational ? "Operational" : openaiConfigured ? "Configured (Unverified)" : "Key Missing",
      badge: openaiOperational ? "badge-green" : openaiConfigured ? "badge-yellow" : "badge-red",
      healthy: openaiOperational,
      checked_at: nowIso,
      detail: openaiOperational
        ? "Backend confirms OpenAI API responding"
        : openaiConfigured
          ? "OPENAI_API_KEY present; operational status not verified"
          : "Add OPENAI_API_KEY in Vercel Environment Variables"
    },
    {
      name: "Dynamsoft Document Normalizer",
      status: dynamsoftOperational ? "Operational" : dynamsoftConfigured ? "License Configured (Unverified)" : "Server License Missing",
      badge: dynamsoftOperational ? "badge-green" : dynamsoftConfigured ? "badge-yellow" : "badge-red",
      healthy: dynamsoftOperational,
      checked_at: dynamsoftOperational ? nowIso : "",
      detail: dynamsoftOperational
        ? "Backend confirms Dynamsoft license active"
        : dynamsoftConfigured
          ? "DYNAMSOFT_SERVER_LICENSE present; operational status not verified"
          : "Add DYNAMSOFT_SERVER_LICENSE for Python. The original photo goes to extraction while the normalizer is unavailable."
    },
    {
      name: "Google reCAPTCHA v2 Security (SiteVerify)",
      status: recaptchaOperational ? "Operational" : recaptchaConfigured ? "Configured (Unverified)" : "Client Key Only",
      badge: recaptchaOperational ? "badge-green" : recaptchaConfigured ? "badge-yellow" : "badge-yellow",
      healthy: recaptchaOperational,
      checked_at: nowIso,
      detail: recaptchaOperational
        ? "Backend confirms SiteVerify secret working"
        : recaptchaConfigured
          ? "RECAPTCHA_SECRET_KEY present; operational status not verified"
          : "Add RECAPTCHA_SECRET_KEY in Vercel Environment Variables for server-side validation"
    },
    {
      name: "LocationIQ + OpenStreetMap Geocoding",
      status: locationIqConfigured ? "Configured (Primary)" : "Nominatim Fallback",
      badge: locationIqConfigured ? "badge-yellow" : "badge-blue",
      healthy: locationIqConfigured,
      checked_at: nowIso,
      detail: locationIqConfigured
        ? "LOCATIONIQ_API_KEY present; using LocationIQ as primary with Nominatim fallback"
        : "Using OpenStreetMap Nominatim reverse geocoding (no LocationIQ key)"
    },
    {
      name: "PIGEM Support Services Email Engine",
      status: smtpOperational ? "Operational" : smtpConfigured ? "Configured (Unverified)" : (pyOk ? "Env Missing" : "Endpoint Unreachable"),
      badge: smtpOperational ? "badge-green" : smtpConfigured ? "badge-yellow" : "badge-red",
      healthy: smtpOperational,
      checked_at: nowIso,
      detail: smtpOperational
        ? "Backend confirms Gmail SMTP delivering"
        : smtpConfigured
          ? "SMTP_USER and SMTP_PASSWORD present; operational status not verified"
          : "Configure SMTP_USER and SMTP_PASSWORD in Vercel Environment Variables"
    },
    {
      name: "Supabase Cloud (PostgreSQL + Storage)",
      status: supaOk ? "Live Cloud" : "Demo Storage",
      badge: supaOk ? "badge-green" : "badge-blue",
      healthy: supaOk,
      checked_at: nowIso,
      detail: supaOk ? (CONFIG.SUPABASE_URL + " (documents + website-assets buckets)") : "Running in browser storage"
    }
  ];

  lastApiReportRows = items;
  overviewList("admin-services-overview", items.map(item => ({title: item.name, detail: item.status})),
    "No service check results are available.");
  if (!box) return;

  var html = "";
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    html +=
      '<div class="card" style="background:var(--soft)">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px">' +
          '<b>' + escapeHtml(it.name) + '</b>' +
          '<span class="badge ' + it.badge + '">' + escapeHtml(it.status) + '</span>' +
        '</div>' +
        '<div class="muted" style="font-size:12px">' + escapeHtml(it.detail) + '</div>' +
      '</div>';
  }
  box.innerHTML = html;
}

function getPasswordResetRequests() {
  return (adminNotifs || []).filter(function (n) {
    return !n.is_read && String(n.title || "").indexOf("Password Reset Request:") === 0;
  });
}

function setAccountSubTab(sub) {
  activeAccountSubTab = sub;
  var subs = ["all", "agent", "manager", "customer", "requests", "archived"];
  for (var i = 0; i < subs.length; i++) {
    var b = document.getElementById("acc-sub-" + subs[i]);
    if (b) b.classList.toggle("active", subs[i] === sub);
  }
  var isReq = sub === "requests";
  var isArchived = sub === "archived";
  var tb = document.getElementById("acc-toolbar");
  var tp = document.getElementById("acc-table-panel");
  var rp = document.getElementById("acc-requests-panel");
  var ap = document.getElementById("acc-archived-panel");
  if (tb) tb.classList.toggle("hidden", isReq || isArchived);
  if (tp) tp.classList.toggle("hidden", isReq || isArchived);
  if (rp) rp.classList.toggle("hidden", !isReq);
  if (ap) ap.classList.toggle("hidden", !isArchived);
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

function renderAdminUsers() {
  var cntAll = adminUsers.length;
  var cntAg = adminUsers.filter(function (u) { return u.role === "agent"; }).length;
  var cntMgr = adminUsers.filter(function (u) { return u.role === "manager"; }).length;
  var cntCust = adminUsers.filter(function (u) { return u.role === "customer"; }).length;
  var reqs = getPasswordResetRequests();

  var cMap = { all: cntAll, agent: cntAg, manager: cntMgr, customer: cntCust, requests: reqs.length, archived: "N/A" };
  Object.keys(cMap).forEach(function (k) {
    var el = document.getElementById("acc-cnt-" + k);
    if (el) el.textContent = cMap[k];
  });

  if (activeAccountSubTab === "requests") {
    var reqBody = document.getElementById("admin-reset-req-body");
    if (!reqBody) return;
    if (reqs.length === 0) {
      reqBody.innerHTML = '<tr><td colspan="4" class="muted">No staff password reset requests at this time.</td></tr>';
      return;
    }
    var rh = "";
    for (var rIdx = 0; rIdx < reqs.length; rIdx++) {
      var rq = reqs[rIdx];
      var uMatch = String(rq.title || "").match(/@([a-zA-Z0-9._-]+)/);
      var reqUname = uMatch ? uMatch[1].toLowerCase() : "";
      var matchedStaff = adminUsers.find(function (u) { return String(u.username || "").toLowerCase() === reqUname; });
      rh +=
        '<tr>' +
          '<td>' + formatDate(rq.created_at) + '</td>' +
          '<td><b>' + escapeHtml(rq.title) + '</b></td>' +
          '<td>' + escapeHtml(rq.message) + '</td>' +
          '<td>' +
            (matchedStaff
              ? '<button type="button" class="btn btn-red btn-sm" onclick="adminOpenResetPasswordModal(\'' + escapeHtml(matchedStaff.id) + '\', \'@' + escapeHtml(matchedStaff.username || matchedStaff.full_name) + '\')">Reset Password</button>'
              : '<span class="muted small">Account not found</span>') +
          '</td>' +
        '</tr>';
    }
    reqBody.innerHTML = rh;
    return;
  }

  if (activeAccountSubTab === "archived") {
    renderArchivedAccounts();
    return;
  }

  renderAccountDirectory();
}

function renderArchivedAccounts() {
  const body = document.getElementById("admin-archived-body");
  const pager = document.getElementById("acc-archived-pager");
  if (!body) return;

  // Archive data requires Batch 2 soft-delete implementation
  body.innerHTML = '<tr><td colspan="5" class="muted">Archived accounts data unavailable. Requires Batch 2 soft-delete implementation with deleted_at tracking.</td></tr>';
  if (pager) pager.querySelector('p').textContent = "Data unavailable — Batch 2 dependency";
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
  const scoped = adminUsers.filter(user => activeAccountSubTab === "all" || user.role === activeAccountSubTab);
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
    directory.innerHTML = '<p class="muted">No loaded accounts match these filters.</p>';
    return;
  }
  const account = (user, index) => {
    const identity = '<span class="directory-identity">' + directoryAvatar(user, name(user)) +
      '<span><strong>' + escapeHtml(name(user)) +
      '</strong><small>' + escapeHtml(user.username ? "@" + user.username : user.role === "customer" ? user.email || "" : "") + '</small></span></span>';
    const role = '<span class="directory-role">' + escapeHtml(user.role || "—") + '</span>';
    const badge = accountDirectoryStatus(user);
    const action = '<button type="button" class="btn btn-outline btn-sm" data-directory-account="' + index +
      '" aria-label="' + escapeHtml("View profile for " + name(user)) + '">View profile</button>';
    if (state.mode === "list") return "<tr><td>" + identity + "</td><td>" + role + "</td><td>" + badge + "</td><td>" + action + "</td></tr>";
    return '<article class="directory-card">' + identity + '<div class="directory-meta">' + role + badge + "</div>" + action + "</article>";
  };
  const cards = page.map(account).join("");
  directory.innerHTML = state.mode === "list" ? '<div class="table-wrap"><table class="directory-table"><thead><tr>' +
    '<th scope="col">Account</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead><tbody>' +
    cards + '</tbody></table></div>' : cards;
  directory.querySelectorAll("[data-directory-account]").forEach(button => {
    button.onclick = () => openDirectoryProfile(page[Number(button.dataset.directoryAccount)]);
  });
}

function accountDirectoryStatus(user) {
  return user.active ? '<span class="badge badge-green">Active</span>' : '<span class="badge badge-red">Disabled</span>';
}

function openDirectoryProfile(user) {
  const name = user.full_name || user.username || "Account";
  const role = user.role || "—";
  const displayRef = "@" + (user.username || user.full_name || user.id);
  openPopup('<section class="account-panel"><h2>' + escapeHtml(name) + '</h2><div class="directory-meta">' +
    directoryAvatar(user, name) +
    '<span class="directory-role">' + escapeHtml(role) + '</span>' + accountDirectoryStatus(user) + '</div>' +
    '<dl class="directory-details"><dt>Username</dt><dd>' + escapeHtml(user.username ? "@" + user.username : "—") + '</dd>' +
    (role === "customer" ? '<dt>Email</dt><dd>' + escapeHtml(user.email || "—") + '</dd>' : '') +
    '</dl><section class="directory-manage"><h3>Account management</h3><div class="row" data-directory-actions></div></section></section>',
    {closeOnEscape: true});
  const dialog = document.querySelector("#popup-modal");
  dialog.onkeydown = event => {
    if (event.key === "Escape") { event.stopPropagation(); closePopup(); }
  };
  const actions = dialog.querySelector("[data-directory-actions]");
  function add(label, action, danger = false, closeFirst = true) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-outline btn-sm" + (danger ? " directory-danger" : "");
    button.textContent = label;
    button.onclick = () => { if (closeFirst) closePopup(); action(button); };
    actions.append(button);
  }
  if (["agent","manager"].includes(role)) {
    const label = document.createElement("label");
    label.textContent = "Staff role";
    const select = document.createElement("select");
    select.innerHTML = '<option value="agent">Agent</option><option value="manager">Manager</option>';
    select.value = role;
    select.onchange = () => { closePopup(); adminChangeRole(user.id, select.value); };
    label.append(select);
    actions.append(label);
  }
  if (role !== "customer") {
    add("Edit account", () => openEditStaffModal(user.id));
    add("Reset password", () => adminOpenResetPasswordModal(user.id, displayRef));
  }
  if (role === "customer" && user.active && !user.activated && user.email) {
    add("Send activation link", button => adminSendActivation(button, user.id), false, false);
  }
  if (role !== "admin") {
    add(user.active ? "Disable" : "Enable", () => adminToggleActive(user.id, !user.active));
    add("Delete account", () => adminDeleteUser(user.id, user.full_name || displayRef), true);
  }
}

function paginateAdminRecords(id, state, records, loaded, size, render) {
  const pager = document.getElementById(id);
  const pages = Math.max(1, Math.ceil(records.length / size));
  state.page = Math.max(0, Math.min(pages - 1, state.page));
  const summary = records.length + " matching of " + loaded + " loaded · Page " + (state.page + 1) + " of " + pages;
  if (pager.firstElementChild.textContent !== summary) pager.firstElementChild.textContent = summary;
  pager.querySelectorAll("[data-page-step]").forEach(button => {
    const step = Number(button.dataset.pageStep);
    button.disabled = step < 0 ? state.page === 0 : state.page === pages - 1;
    button.onclick = () => { state.page += step; render(); };
  });
  return records.slice(state.page * size, (state.page + 1) * size);
}

document.getElementById("acc-search-toolbar").addEventListener("input", event => {
  if (event.target.matches("input,select")) renderAccountDirectory();
});

function openAddStaffModal(defaultRole) {
  var roleVal = defaultRole === "manager" ? "manager" : "agent";
  var title = roleVal === "manager" ? "Add Internal Manager Account" : "Add Internal Agent Account";
  openPopup(
    '<h3 style="margin-bottom:4px;">' + title + '</h3>' +
    '<p class="small muted">Internal staff accounts sign in using Username and Password only (no email required).</p>' +
    '<form class="mt" novalidate onsubmit="submitAddStaffModal(event)">' +
      '<div class="grid-3">' +
        '<div class="field"><label for="modal-acc-fname">First Name</label><input id="modal-acc-fname" type="text" placeholder="Maria" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" /></div>' +
        '<div class="field"><label for="modal-acc-mname">Middle Name <span class="muted">(Optional)</span></label><input id="modal-acc-mname" type="text" placeholder="Optional" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" /></div>' +
        '<div class="field"><label for="modal-acc-lname">Last Name</label><input id="modal-acc-lname" type="text" placeholder="Santos" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" /></div>' +
      '</div>' +
      '<div class="grid-2">' +
        '<div class="field"><label for="modal-acc-username">Username</label><input id="modal-acc-username" type="text" minlength="3" maxlength="30" placeholder="maria_santos" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" /></div>' +
        '<div class="field"><label for="modal-acc-role">Internal Role</label>' +
          '<select id="modal-acc-role">' +
            '<option value="agent" ' + (roleVal === "agent" ? "selected" : "") + '>Agent (Application Handling)</option>' +
            '<option value="manager" ' + (roleVal === "manager" ? "selected" : "") + '>Manager (Monitoring &amp; CMS)</option>' +
          '</select>' +
        '</div>' +
      '</div>' +
      '<div class="field"><label for="modal-acc-pw">Password</label><input id="modal-acc-pw" type="password" data-pw-check="1" placeholder="Strong password (min 8 chars)" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" /></div>' +
      '<div class="row mt-big" style="justify-content:flex-end; gap:8px;">' +
        '<button type="submit" id="btn-modal-add-staff" class="btn btn-red">+ Create Account</button>' +
      '</div>' +
    '</form>',
    { wide: true, showCloseX: true, closeOnBackdrop: true }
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
    showAlert("Staff Account Created", "Account for <b>" + escapeHtml(fullName) + "</b> (@" + escapeHtml(created.username) + " - " + role.toUpperCase() + ") is active.", "good");
  } catch (err) {
    var msg = err.message || "Could not create account.";
    if (msg.toLowerCase().indexOf("username") !== -1) setFieldError("modal-acc-username", msg);
    else setFieldError("modal-acc-pw", msg);
    btn.disabled = false;
    btn.textContent = "+ Create Account";
  }
}

function openEditStaffModal(userId) {
  var user = adminUsers.find(function (u) { return u.id === userId; });
  if (!user) return;
  var isAdminRow = user.role === "admin";
  openPopup(
    '<h3 style="margin-bottom:6px;">Edit Account (@' + escapeHtml(user.username || user.full_name) + ')</h3>' +
    '<form class="mt" novalidate onsubmit="submitEditStaffModal(event, \'' + escapeHtml(user.id) + '\')">' +
      '<div class="field"><label for="edit-acc-fullname">Full Name</label><input id="edit-acc-fullname" type="text" value="' + escapeHtml(user.full_name || "") + '" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" /></div>' +
      '<div class="grid-2">' +
        '<div class="field"><label for="edit-acc-username">Username</label><input id="edit-acc-username" type="text" minlength="3" maxlength="30" value="' + escapeHtml(user.username || "") + '" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" /></div>' +
        '<div class="field"><label for="edit-acc-role">Role</label>' +
          (isAdminRow
            ? '<input type="text" value="Admin (Provisioned)" readonly />'
            : '<select id="edit-acc-role">' +
                '<option value="agent" ' + (user.role === "agent" ? "selected" : "") + '>Agent</option>' +
                '<option value="manager" ' + (user.role === "manager" ? "selected" : "") + '>Manager</option>' +
              '</select>') +
        '</div>' +
      '</div>' +
      '<div class="field"><label for="edit-acc-pw">New Password (Optional - leave blank to keep current)</label><input id="edit-acc-pw" type="password" data-pw-check="1" placeholder="Leave blank if unchanged" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" /></div>' +
      '<div class="row mt-big" style="justify-content:flex-end; gap:8px;">' +
        '<button type="submit" id="btn-modal-edit-staff" class="btn btn-red">Save Changes</button>' +
      '</div>' +
    '</form>',
    { wide: true, showCloseX: true, closeOnBackdrop: true }
  );
}

async function submitEditStaffModal(event, userId) {
  event.preventDefault();
  if (typeof clearAllFieldErrors === "function") clearAllFieldErrors();
  var fullName = (document.getElementById("edit-acc-fullname").value || "").trim();
  var username = (document.getElementById("edit-acc-username").value || "").trim().replace(/^@/, "");
  var roleEl = document.getElementById("edit-acc-role");
  var newPw = (document.getElementById("edit-acc-pw").value || "").trim();

  var nameChk = validatePersonName(fullName, "Full Name", false, false);
  var hasErr = false;
  if (!nameChk.valid) { setFieldError("edit-acc-fullname", nameChk.message); hasErr = true; }
  if (!isValidUsername(username)) {
    setFieldError("edit-acc-username", "Username must be 3 to 30 characters using letters, numbers, dots (.), or underscores (_).");
    hasErr = true;
  }
  if (newPw && !isStrongPassword(newPw)) { setFieldError("edit-acc-pw", PASSWORD_REQUIREMENT_TEXT); hasErr = true; }
  if (hasErr) return;

  var changes = { full_name: fullName, username: username };
  if (roleEl) changes.role = roleEl.value;
  if (newPw) changes.new_password = newPw;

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
    showAlert("Account Updated", "Saved changes for @" + escapeHtml(username) + ".", "good");
  } catch (err) {
    var msg = err.message || "Could not update account.";
    if (msg.toLowerCase().indexOf("reuse") !== -1 || msg.toLowerCase().indexOf("password") !== -1) setFieldError("edit-acc-pw", msg);
    else setFieldError("edit-acc-username", msg);
    btn.disabled = false;
    btn.textContent = "Save Changes";
  }
}

async function adminSendActivation(button, userId) {
  var user = adminUsers.find(function (account) { return account.id === userId; });
  if (!currentAdmin || !user || user.role !== "customer" || user.activated || !user.active || button.disabled) return;
  button.disabled = true;
  try {
    var info = await dbResendCustomerActivationCode(user.email);
    var result = await apiSendApplicationConfirmationEmail(info.email, info.full_name, info.ref_no,
      { name: info.plan_name }, "", { status: "pending", code: info.code, user: { username: info.username } });
    if (!result?.sent) throw new Error("Could not send the email. Try sending another link.");
    showAlert("Activation link sent", "The new link was sent to the customer’s Gmail.", "good");
  } catch (error) {
    showAlert("Could not send activation link", escapeHtml(error.message), "warn");
  } finally {
    button.disabled = false;
  }
}

function adminDeleteUser(userId, label) {
  openConfirmPopup(
    "Remove Staff Access?",
    "Remove sign-in access for <b>" + escapeHtml(label) + "</b>? Application records and history will be kept.",
    "Remove Access",
    async function () {
      try {
        await dbDeleteUserAccount(userId);
        await refreshAdminData();
        showAlert("Staff Access Removed", escapeHtml(label) + " can no longer use the staff portals.", "good");
      } catch (err) {
        showAlert("Delete Failed", err.message || "Could not delete account.", "bad");
      }
    },
    true
  );
}

function openAdminInviteModal() {
  openPopup(
    '<h3>Generate Private Agent Invite</h3>' +
    '<p class="small muted">Generate a one-time registration link (<code>agent-register.html?invite=INV-...</code>). Only Agents using an active invite token can register their username-only account.</p>' +
    '<div class="field mt"><label>Invite Label / Note</label><input id="adm-invite-note" type="text" placeholder="e.g. Field Agent - Cavite Desk" /></div>' +
    '<button type="button" class="btn btn-red btn-sm" style="width:100%" onclick="adminGenerateAgentInvite()">Generate One-Time Registration Link</button>' +
    '<div id="adm-invite-msg" class="msg mt"></div>' +
    '<div id="adm-invite-output-wrap" class="hidden" style="margin-top:12px; padding:12px; border:1px solid var(--line); border-radius:10px; background:var(--soft)">' +
      '<div class="tiny muted" style="font-weight:700; margin-bottom:4px">Private One-Time Registration URL:</div>' +
      '<input id="adm-invite-url" type="text" readonly style="margin-bottom:8px; font-size:12px" />' +
      '<button type="button" class="btn btn-outline btn-sm" onclick="adminCopyInviteUrl()">Copy Registration Link</button>' +
    '</div>'
  );
}

async function adminGenerateAgentInvite() {
  var noteEl = document.getElementById("adm-invite-note");
  var note = noteEl ? noteEl.value.trim() : "";
  try {
    var res = await dbCreateAgentInviteLink(getStaffIdentifier(currentAdmin), note || "Admin Private Agent Registration Invite");
    var url = getSiteBaseUrl() + "/agent-register.html?invite=" + encodeURIComponent(res.code);
    var wrap = document.getElementById("adm-invite-output-wrap");
    var inp = document.getElementById("adm-invite-url");
    if (inp) inp.value = url;
    if (wrap) wrap.classList.remove("hidden");
    if (noteEl) noteEl.value = "";
    showMsg("adm-invite-msg", "ok", "Invite " + res.code + " ready! Share the link below.");
  } catch (err) {
    showMsg("adm-invite-msg", "error", err.message || "Could not generate private registration link.");
  }
}

function adminCopyInviteUrl() {
  var inp = document.getElementById("adm-invite-url");
  if (!inp || !inp.value) return;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(inp.value);
  } else {
    inp.select();
    document.execCommand("copy");
  }
  showAlert("Copied", "Private Agent Registration Link copied to clipboard.");
}

function adminOpenResetPasswordModal(userId, displayLabel) {
  window._adminResetTargetId = userId;
  window._adminResetTargetLabel = displayLabel;
  openPopup(
    '<h3>Reset Account Password</h3>' +
    '<p class="small muted mt">Set a new sign-in password for <b>' + escapeHtml(displayLabel) + '</b>.</p>' +
    '<div class="field mt">' +
      '<label for="adm-reset-pw">New Password</label>' +
      '<input id="adm-reset-pw" type="password" data-pw-check="1" placeholder="Enter strong password" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" />' +
    '</div>' +
    '<div class="row mt-big" style="justify-content:flex-end; gap:8px;">' +
      '<button type="button" class="btn btn-red" onclick="adminConfirmResetPassword()">Update Password</button>' +
    '</div>',
    { showCloseX: true, closeOnBackdrop: true }
  );
}

async function adminConfirmResetPassword() {
  if (typeof clearFieldError === "function") clearFieldError("adm-reset-pw");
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
      message: "Your internal account password has been updated by the System Administrator.",
      target_tab: "tab-overview"
    });
    await dbAddLog(getStaffIdentifier(currentAdmin), "Reset password for " + window._adminResetTargetLabel);
    closePopup();
    await refreshAdminData();
    if (typeof refreshNotifBell === "function") await refreshNotifBell(currentAdmin);
    showAlert("Password Updated", "Updated sign-in password for " + escapeHtml(window._adminResetTargetLabel) + ".", "good");
  } catch (err) {
    setFieldError("adm-reset-pw", err.message || "Could not update password.");
  }
}

async function adminChangeRole(userId, newRole) {
  if (newRole === "admin") {
    showAlert("Single Admin Rule", "Only one System Administrator account is permitted in the system.", "warn");
    await refreshAdminData();
    return;
  }
  await dbUpdateUser(userId, { role: newRole });
  await dbAddLog(getStaffIdentifier(currentAdmin), "Changed role of user " + userId + " to " + newRole);
  await refreshAdminData();
}

async function adminToggleActive(userId, activeState) {
  if (!activeState && currentAdmin && userId === currentAdmin.id) {
    showAlert("Action Blocked", "You cannot disable your own active System Administrator account.", "warn");
    return;
  }
  try {
    await dbUpdateUser(userId, { active: activeState });
    await dbAddLog(getStaffIdentifier(currentAdmin), (activeState ? "Enabled" : "Disabled") + " user " + userId);
    await refreshAdminData();
  } catch (err) {
    showAlert("Update Failed", err.message || "Could not update account status.", "bad");
  }
}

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
      overviewTrend("admin-activity-trend", logs, "No recorded activity in the past 7 days.");
      overviewCalendar.update(adminApps, openAdminApplicationReport, logs.map(log => ({
        timestamp: log.created_at, title: overviewActivityTitle(log.action), detail: "Audit log"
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
    '<tr><td colspan="' + (activity ? 3 : 4) + '">' + (message ? "No records available." : "No loaded logs match these filters.") + '</td></tr>';
  if (body.logMarkup !== html) { body.logMarkup = html; body.innerHTML = html; }
}

["logs-search-input","logs-role-filter","logs-sort","logs-size"].forEach(id => {
  document.getElementById(id).addEventListener("input", renderAdminLogPage);
});
document.getElementById("logs-refresh").onclick = renderAdminLogs;

function populateReportStatusFilter(subTab) {
  var sel = document.getElementById("rep-filter-status");
  if (!sel) return;
  if (subTab === "api") {
    sel.innerHTML =
      '<option value="all">All Services</option>' +
      '<option value="healthy">Online / Protected Only</option>' +
      '<option value="attention">Needs Attention Only</option>';
  } else if (subTab === "accounts") {
    sel.innerHTML =
      '<option value="all">All Account Roles</option>' +
      '<option value="agent">Agents Only</option>' +
      '<option value="manager">Managers Only</option>' +
      '<option value="customer">Customers Only</option>' +
      '<option value="disabled">Disabled Accounts Only</option>';
  } else {
    sel.innerHTML =
      '<option value="all">All Application Statuses</option>' +
      '<option value="Pending Review">Pending Review</option>' +
      '<option value="Under Agent Review">Under Agent Review</option>' +
      '<option value="Encoding">Encoding</option>' +
      '<option value="Needs Correction">Needs Correction</option>' +
      '<option value="Approved">Approved / Submitted</option>' +
      '<option value="Rejected">Rejected</option>';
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

function openAdminOverviewApplications() {
  resetApplicationList("admin-applications-list");
  renderAdminApplicationWorkspace();
  showTab("applications");
  document.getElementById("main-content").focus();
}

function renderAdminApplicationWorkspace() {
  const box = document.getElementById("admin-applications-list");
  const screeningLabels = { queued: "Waiting", running: "In progress", completed: "Check completed", failed: "Manual review needed" };
  const items = applicationListPage(box, adminApps, renderAdminApplicationWorkspace, {
    fields: app => [app.reference_no || app.ref_no, app.plan_name],
    pageSizes: true
  });
  const rows = items.map((app, index) => {
    const columns = [app.reference_no || app.ref_no || "—", app.plan_name || "—", app.status || "—",
      screeningLabels[app.screening?.background_state] || "No background status", formatDate(app.created_at)];
    return '<tr>' + columns.map((value, i) => '<td' + (i === 0 ? ' class="admin-app-reference"' : '') + '>' +
      (i === 2 ? statusBadge(app.status) : escapeHtml(value)) + '</td>').join("") + '<td><button type="button" class="btn btn-outline btn-sm" data-open-admin-application="' +
      index + '" aria-label="' + escapeHtml("View details for " + columns[0]) + '">View details</button></td></tr>';
  }).join("");
  const html = '<table><thead><tr><th scope="col">Reference</th><th scope="col">Plan</th><th scope="col">Status</th>' +
    '<th scope="col">Screening</th><th scope="col">Submitted</th><th scope="col">Action</th></tr></thead><tbody>' +
    (rows || '<tr><td colspan="6">No loaded applications match these filters.</td></tr>') + '</tbody></table>';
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
    Plan: app.plan_name || "—", Status: app.status || "—", Screening: screeningLabels[app.screening?.background_state] || "No background status",
    Submitted: formatDate(app.created_at)
  }).forEach(([label, value]) => {
    const term = document.createElement("dt");
    const detail = document.createElement("dd");
    term.textContent = label;
    if (label === "Status") detail.innerHTML = statusBadge(app.status);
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

function onReportTimeframeChange() {
  var tf = document.getElementById("rep-timeframe").value;
  var dWrap = document.getElementById("rep-date-wrap");
  var wWrap = document.getElementById("rep-week-wrap");
  var mWrap = document.getElementById("rep-month-wrap");
  if (dWrap) dWrap.classList.toggle("hidden", tf !== "daily");
  if (wWrap) wWrap.classList.toggle("hidden", tf !== "weekly");
  if (mWrap) mWrap.classList.toggle("hidden", tf !== "monthly");
  document.getElementById("rep-year-wrap").classList.toggle("hidden", tf !== "yearly");
  var today = getLocalTodayIso();
  var currentWeek = getLocalWeekIso();
  var weekEl = document.getElementById("rep-week");
  if (weekEl) weekEl.max = currentWeek;
  if (tf === "yearly" && !document.getElementById("rep-year").value) {
    document.getElementById("rep-year").value = today.slice(0, 4);
  }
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
  var tf = document.getElementById("rep-timeframe") ? document.getElementById("rep-timeframe").value : "all";
  var pickedDate = document.getElementById("rep-date") ? document.getElementById("rep-date").value : "";
  var pickedMonth = document.getElementById("rep-month") ? document.getElementById("rep-month").value : "";
  var pickedWeek = document.getElementById("rep-week") ? document.getElementById("rep-week").value : "";
  return matchesReportTimeframeValue(isoDateStr, tf, pickedDate, pickedMonth, pickedWeek);
}

function getActiveReportData() {
  var filterVal = document.getElementById("rep-filter-status") ? document.getElementById("rep-filter-status").value : "all";
  var tf = document.getElementById("rep-timeframe") ? document.getElementById("rep-timeframe").value : "all";
  var tfLabel = getReportTimeframeLabel(tf, document.getElementById("rep-date").value, document.getElementById("rep-month").value, document.getElementById("rep-week").value);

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
      pieTitle: "Service Health Ratio",
      barTitle: "API Readiness Breakdown",
      pieCenter: "Services",
      pieSlices: [
        { label: "Online / Protected", value: healthyCnt, color: "#15803d" },
        { label: "Needs Attention", value: issueCnt, color: "#d97706" }
      ],
      barRows: [
        { label: "Healthy Services", value: healthyCnt, color: "#15803d" },
        { label: "Warnings / Offline", value: issueCnt, color: "#dc2626" },
        { label: "AI Mode Active", value: isAiEnabled() ? 1 : 0, color: "#2563eb" }
      ],
      columns: ["Service / Endpoint", "Health Status", "Checked Date", "Technical Detail"],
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
      pieTitle: "Filtered Accounts by Role",
      barTitle: "Account Status & Role Totals",
      pieCenter: "Accounts",
      pieSlices: [
        { label: "Customers", value: cCust, color: "#64748b" },
        { label: "Agents", value: cAg, color: "#2563eb" },
        { label: "Managers", value: cMgr, color: "#d97706" },
        { label: "Admin", value: cAdm, color: "#c8102e" }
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
          String(u.role || "").toUpperCase(),
          u.active ? "Active" : "Disabled",
          u.created_at ? formatReportDate(u.created_at) : "-"
        ];
      }),
      badges: []
    };
  }

  var appRows = adminApps.filter(function (a) {
    if (!matchesReportTimeframe(a.created_at)) return false;
    if (filterVal === "all") return true;
    if (filterVal === "Approved") return a.status === "Approved" || a.status === "Submitted to Provider";
    return a.status === filterVal;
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
  var tfEl = document.getElementById("rep-timeframe");
  var dEl = document.getElementById("rep-date");
  var mEl = document.getElementById("rep-month");
  var fEl = document.getElementById("rep-filter-status");
  document.getElementById("rep-year").value = getLocalTodayIso().slice(0, 4);
  if (tfEl) tfEl.value = "all";
  if (dEl) dEl.value = getLocalTodayIso();
  if (mEl) mEl.value = getLocalMonthIso();
  if (fEl) fEl.value = "all";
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

function resetDemoDatabase() {
  localStorage.removeItem("pigem_apps");
  localStorage.removeItem("pigem_users");
  localStorage.removeItem("pigem_content");
  localStorage.removeItem("pigem_logs");
  localStorage.removeItem("pigem_ai_logs");
  showAlert("Demo Data Reset", "All demo records have been reset to factory defaults.", function () {
    window.location.reload();
  });
}

async function adminSendTestEmail() {
  var btn = document.getElementById("btn-test-email");
  var to = document.getElementById("test-email-to").value.trim();
  var type = document.getElementById("test-email-type").value;

  if (!to || !isCustomerGmail(to)) {
    showMsg("test-email-msg", "error", "Please enter a valid @gmail.com Customer email address.");
    return;
  }

  btn.disabled = true;
  btn.textContent = "Sending...";
  showMsg("test-email-msg", "info", "Dispatching via PIGEM Support Services...");

  try {
    var res;
    var sampleOtp = "123456"; // Fixed fictional OTP for preview consistency
    var sampleApp = { name: "Plan 1400", speed: "300 Mbps", price: 1400 };
    var sampleAddress = "Blk 42 Lot 19 Tokya St., Summerwind Village M., Brgy. Burol Main, Dasmariñas City, Cavite";
    var sampleStatus = { status: "pending", code: "849201" };
    var samplePlans = [
      { name: "Red Fiber 100", speed: "100 Mbps", price: "₱1,699" },
      { name: "Red Fiber 200", speed: "200 Mbps", price: "₱2,199" }
    ];

    if (type === "otp") {
      // Use random OTP for actual sending, fixed for preview
      var liveOtp = String(Math.floor(100000 + Math.random() * 900000));
      res = await apiSendOtpEmail(to, liveOtp, "Admin Security Test", "Admin", "VSCF");
    } else if (type === "application_confirmation") {
      res = await apiSendApplicationConfirmationEmail(to, "Juan Dela Cruz", "PF-20261021-0001", sampleApp, sampleAddress, sampleStatus);
    } else if (type === "correction_notice") {
      res = await apiSendCorrectionEmail(to, "Juan Dela Cruz", "PF-20261021-0001", "The name entered on your application form does not match the name printed on your Valid ID.");
    } else if (type === "status_update") {
      res = await apiSendStatusEmail(to, "Juan Dela Cruz", "PF-20261021-0001", "Approved", "Your application has been approved by the provider.");
    } else if (type === "promotional") {
      res = await apiSendPromotionalEmail(to, "Juan Dela Cruz", "Exclusive Fiber Speed Boost for Cavite Residents", "Upgrade your plan today and experience seamless fiber internet with zero lock-in period fees.", samplePlans);
    }

    if (res && res.sent) {
      showMsg("test-email-msg", "ok", "Email accepted by provider for delivery to " + to + ". Check inbox (and Spam folder). Provider acceptance ≠ confirmed inbox delivery.");
    } else if (res && res.offline) {
      showMsg("test-email-msg", "error", "Cloud FastAPI email endpoint (/api/notify) is currently unreachable. Please check Vercel deployment status.");
    } else {
      showMsg("test-email-msg", "error", "Delivery failed: " + ((res && res.reason) || "Unknown error"));
    }
  } catch (err) {
    showMsg("test-email-msg", "error", "Error: " + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "Send Live Email";
  }
}

function updateEmailPreview() {
  const type = document.getElementById("test-email-type")?.value || "otp";
  const preview = document.getElementById("email-preview");
  const subjectEl = document.getElementById("email-preview-subject");
  const bodyEl = document.getElementById("email-preview-body");
  if (!preview || !subjectEl || !bodyEl) return;

  // Fictional sample data for preview
  const sampleOtp = "123456";
  const sampleApp = { name: "Plan 1400", speed: "300 Mbps", price: 1400 };
  const sampleAddress = "Blk 42 Lot 19 Tokya St., Summerwind Village M., Brgy. Burol Main, Dasmariñas City, Cavite";
  const sampleStatus = { status: "pending", code: "849201" };
  const samplePlans = [
    { name: "Red Fiber 100", speed: "100 Mbps", price: "₱1,699" },
    { name: "Red Fiber 200", speed: "200 Mbps", price: "₱2,199" }
  ];

  let subject = "";
  let body = "";

  switch (type) {
    case "otp":
      subject = "Your 6-Digit Security Code (Valid for 5 Minutes)";
      body = "[PREVIEW — Fictional Data]\nHi Customer Name,\n\nYour verification code is: " + sampleOtp + "\n\nThis code expires in 5 minutes. Do not share it with anyone.\n\n— PIGEM Support Services";
      break;
    case "application_confirmation":
      subject = "Application Confirmation — PF-20261021-0001";
      body = "[PREVIEW — Fictional Data]\nHi Juan Dela Cruz,\n\nThank you for your application (Ref: PF-20261021-0001).\n\nPlan: " + sampleApp.name + " (" + sampleApp.speed + " — ₱" + sampleApp.price + "/mo)\nAddress: " + sampleAddress + "\n\nYour activation code: " + sampleStatus.code + "\nStatus: " + sampleStatus.status + "\n\nWe'll notify you once your application is processed.\n\n— PIGEM Support Services";
      break;
    case "correction_notice":
      subject = "Correction Required — PF-20261021-0001";
      body = "[PREVIEW — Fictional Data]\nHi Juan Dela Cruz,\n\nWe need to correct information on your application (Ref: PF-20261021-0001).\n\nIssue: The name entered on your application form does not match the name printed on your Valid ID.\n\nPlease log in to your account and update the information.\n\n— PIGEM Support Services";
      break;
    case "status_update":
      subject = "Application Status Update — PF-20261021-0001";
      body = "[PREVIEW — Fictional Data]\nHi Juan Dela Cruz,\n\nYour application (Ref: PF-20261021-0001) has been Approved.\n\nDetails: Your application has been approved by the provider.\n\n— PIGEM Support Services";
      break;
    case "promotional":
      subject = "Exclusive Fiber Speed Boost for Cavite Residents";
      body = "[PREVIEW — Fictional Data]\nHi Juan Dela Cruz,\n\nUpgrade your plan today and experience seamless fiber internet with zero lock-in period fees.\n\nAvailable plans:\n" + samplePlans.map(p => "• " + p.name + " — " + p.speed + " — " + p.price).join("\n") + "\n\n— PIGEM Support Services";
      break;
  }

  subjectEl.textContent = "Subject: " + subject;
  bodyEl.textContent = body;
  preview.style.display = "block";
}

// Initialize preview on template change
document.addEventListener("DOMContentLoaded", () => {
  const typeSelect = document.getElementById("test-email-type");
  if (typeSelect) {
    typeSelect.addEventListener("change", updateEmailPreview);
    updateEmailPreview(); // Initial preview
  }
});
document.addEventListener("DOMContentLoaded", () => {
  const button = document.getElementById("worker-refresh");
  if (!button) return;
  const list = document.getElementById("worker-status");
  const formatTime = value => value ? contentTime(value) : "No event recorded";
  button.onclick = async () => {
    button.disabled = true;
    list.textContent = "Loading worker records.";
    try {
      const {screening, notifications, delivery, runs} = await securedContent("admin/workers");
      const lastRun = worker => worker
        ? `Last run: ${formatTime(worker.last_run)} (${worker.outcome}). Last error: ${formatTime(worker.last_error)}.`
        : "No worker run recorded.";
      list.replaceChildren(...[
        `Screening — ${screening.pending} queued, ${screening.active} active, ${screening.stale} stale, ${screening.failed} failed. Last completed: ${formatTime(screening.last_success)}. ${lastRun(runs.screening)}`,
        `Notifications — ${notifications.pending} waiting, ${notifications.active} active, ${notifications.stale} stale, ${notifications.unknown} unknown outcomes. Last finished: ${formatTime(notifications.last_finished)}. ${lastRun(runs.notifications)}`,
        `External delivery — ${delivery.failed} failed. Last accepted by a provider: ${formatTime(delivery.last_accepted)}.`
      ].map(message => {
        const item = document.createElement("li");
        item.textContent = message;
        return item;
      }));
    } catch {
      list.textContent = "Worker records are unavailable.";
    } finally {
      button.disabled = false;
    }
  };
});

// F-04 Screening — UI handlers
let activeScreeningTab = "queue";

async function adminToggleScreening() {
  const btn = document.getElementById("btn-screening-toggle");
  const label = document.getElementById("screening-toggle-label");
  if (!btn || !label) return;

  const currentState = isAiEnabled();
  const newState = !currentState;
  const action = newState ? "enable" : "disable";

  if (!confirm("Are you sure you want to " + action + " AI-assisted screening? This affects all new application intake.")) {
    return;
  }

  btn.disabled = true;
  btn.textContent = "Saving...";

  try {
    // Use existing backend contract: setAiEnabled() persists to system settings
    await setAiEnabled(newState);

    // Update UI to reflect actual state
    const actualState = isAiEnabled();
    label.className = "state-pill is-" + (actualState ? "on" : "off");
    label.textContent = "Screening: " + (actualState ? "Enabled" : "Disabled");
    btn.textContent = actualState ? "Disable Screening" : "Enable Screening";
    btn.className = actualState ? "btn btn-sm btn-red" : "btn btn-sm btn-primary";

    // Also update overview metric
    const stAiEl = document.getElementById("st-ai");
    if (stAiEl) stAiEl.textContent = actualState ? "ON" : "OFF";

    showAlert("Screening Toggled", "AI-assisted screening is now " + (actualState ? "enabled" : "disabled") + ".", "good");
  } catch (err) {
    showAlert("Toggle Failed", err.message || "Could not change screening state.", "bad");
    btn.disabled = false;
    btn.textContent = currentState ? "Disable Screening" : "Enable Screening";
  }
}

function setScreeningTab(tab) {
  const tabs = ["queue", "complete", "incomplete", "auto"];
  for (let i = 0; i < tabs.length; i++) {
    const btn = document.querySelector("[data-screening-tab='" + tabs[i] + "']");
    if (btn) btn.classList.toggle("active", tabs[i] === tab);
  }
  activeScreeningTab = tab;
  // Single panel in HTML - filter data based on active tab
  renderScreeningQueue();
}

function renderScreeningQueue() {
  const panel = document.getElementById("screening-queue-panel");
  if (!panel) return;

  const query = (document.getElementById("screening-search") || {}).value || "";
  const subpanel = (document.getElementById("screening-subpanel") || {}).value || "submitted";
  const status = (document.getElementById("screening-status") || {}).value || "all";
  const size = parseInt((document.getElementById("screening-size") || {}).value) || 12;

  if (!window.screeningQueueState) window.screeningQueueState = { page: 0, key: "" };
  const state = window.screeningQueueState;
  const key = JSON.stringify([activeScreeningTab, query, subpanel, status, size]);
  if (state.key !== key) { state.key = key; state.page = 0; }

  const labels = { queued: "Waiting", running: "In progress", completed: "Check completed", failed: "Manual review needed", unknown: "No background status" };
  const filtered = adminApps.filter(app => {
    const bg = app.screening?.background_state || "unknown";
    const hasCorrection = Boolean(app.has_correction);

    // Filter by active tab
    if (activeScreeningTab === "queue" && !["queued", "running"].includes(bg)) return false;
    if (activeScreeningTab === "complete" && bg !== "completed") return false;
    if (activeScreeningTab === "incomplete" && bg !== "failed") return false;
    if (activeScreeningTab === "auto" && !app.screening?.auto_correction) return false;

    if (status !== "all" && bg !== status) return false;
    // Submitted = original submissions (not yet resubmitted after correction)
    // Resubmitted = customer has resubmitted after correction (has_correction === true)
    if (subpanel === "submitted" && hasCorrection) return false;
    if (subpanel === "resubmitted" && !hasCorrection) return false;
    const searchText = [app.reference_no, app.ref_no, app.full_name, app.plan_name, app.status, bg].join(" ").toLowerCase();
    return searchText.includes(query.toLowerCase());
  });

  const page = paginateAdminRecords("screening-pager", state, filtered, adminApps.length, size, renderScreeningQueue);

  if (!page.length) {
    panel.innerHTML = '<p class="muted small">No applications match these filters.</p>';
    return;
  }

  const rows = page.map(app => {
    const bg = app.screening?.background_state || "unknown";
    const badge = labels[bg] ? '<span class="badge badge-' + (bg === "failed" ? "amber" : bg === "completed" ? "green" : bg === "running" ? "blue" : "gray") + '">' + labels[bg] + '</span>' : '<span class="badge badge-gray">No background status</span>';
    const hasCorrection = Boolean(app.has_correction);
    const correctionBadge = hasCorrection ? ' <span class="badge badge-blue">Resubmitted</span>' : '';
    return '<div class="card" style="padding:10px; margin-bottom:8px">' +
      '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px">' +
        '<div><strong>' + escapeHtml(app.reference_no || app.ref_no || "—") + '</strong> · ' + escapeHtml(app.full_name || "—") + correctionBadge + '</div>' +
        '<div>' + badge + '</div>' +
      '</div>' +
      '<div class="muted small" style="margin-top:4px">' +
        escapeHtml(app.plan_name || "—") + ' · ' + formatDate(app.created_at) +
        (app.screening?.background_state ? ' · <button type="button" class="btn btn-outline btn-xs" onclick="openScreeningDetail(\'' + escapeHtml(app.id) + '\')">View details</button>' : '') +
      '</div>' +
    '</div>';
  }).join("");

  panel.innerHTML = rows;
}

function refreshScreeningQueue() {
  if (typeof refreshAdminData === "function") refreshAdminData();
  else renderScreeningQueue();
}

function openScreeningDetail(appId) {
  const app = adminApps.find(a => a.id === appId);
  if (!app) return;
  const bg = app.screening?.background_state || "unknown";
  const labels = { queued: "Waiting", running: "In progress", completed: "Check completed", failed: "Manual review needed" };
  openPopup('<section class="account-panel"><h2>' + escapeHtml(app.reference_no || app.ref_no) + '</h2>' +
    '<dl class="directory-details"><dt>Applicant</dt><dd>' + escapeHtml(app.full_name) + '</dd>' +
    '<dt>Plan</dt><dd>' + escapeHtml(app.plan_name) + '</dd>' +
    '<dt>Status</dt><dd>' + escapeHtml(app.status) + '</dd>' +
    '<dt>Screening State</dt><dd>' + escapeHtml(labels[bg] || bg) + '</dd>' +
    (app.screening?.notes ? '<dt>Notes</dt><dd>' + escapeHtml(app.screening.notes) + '</dd>' : '') +
    '</dl></section>', {closeOnEscape: true});
}

function openMaintenanceGuide() {
  openPopup('<section class="account-panel"><h2>Maintenance Guide</h2>' +
    '<p class="muted small" style="margin-bottom:12px">Content management and intake control for the PIGEM public website.</p>' +
    '<h3>Draft → Publish → Pause/Resume</h3>' +
    '<ul class="small" style="line-height:1.8; margin-left:16px">' +
    '<li><b>Draft</b> — Edit content privately. Only admins see drafts.</li>' +
    '<li><b>Publish</b> — Content goes live on the public site immediately.</li>' +
    '<li><b>Pause/Resume</b> — Stop or restart new application intake without affecting content.</li>' +
    '</ul>' +
    '<h3>Section Types</h3>' +
    '<ul class="small" style="line-height:1.8; margin-left:16px">' +
    '<li><b>Hero</b> — Main banner with headline and call-to-action.</li>' +
    '<li><b>Plans</b> — Fiber internet plan cards (speed, price, features).</li>' +
    '<li><b>FAQ</b> — Expandable questions and answers.</li>' +
    '<li><b>Contact</b> — Office locations, hours, and contact form.</li>' +
    '</ul>' +
    '<p class="muted small" style="margin-top:12px">All timestamps use Philippine time (Asia/Manila).</p></section>',
    {closeOnEscape: true, wide: true});
}

function openScreeningGuide() {
  openPopup('<section class="account-panel"><h2>Screening Architecture</h2>' +
    '<p class="muted small" style="margin-bottom:12px">Current implementation (Batch 1) — frontend presentation only. Batch 2 will wire backend pipeline.</p>' +
    '<h3>Current Pipeline (Implemented)</h3>' +
    '<ul class="small" style="line-height:1.8; margin-left:16px">' +
    '<li><b>Quality Assessment</b> — Image quality gate (blur, glare, crop) using configured vision model.</li>' +
    '<li><b>Enhancement</b> — Dynamsoft Document Normalizer prepares a reading copy with perspective correction and lighting adjustment (when license available).</li>' +
    '<li><b>OCR / IDP</b> — Azure AI Document Intelligence (prebuilt-idDocument) extracts structured ID fields and confidence scores.</li>' +
    '<li><b>NLP Validation</b> — Rule-based checks on extracted fields (format, consistency, cross-field).</li>' +
    '<li><b>LLM Summary</b> — GPT-5.4 evaluates masked JSON for findings, recommendations, and polite customer remarks.</li>' +
    '</ul>' +
    '<h3>Planned Batch 2 Enhancements</h3>' +
    '<ul class="small" style="line-height:1.8; margin-left:16px">' +
    '<li>Auto-correction triggers for specific field mismatches (name, address, birth date).</li>' +
    '<li>Agent review queue with side-by-side original/enhanced document view.</li>' +
    '<li>Screening toggle persisted to database with audit trail.</li>' +
    '<li>Detailed stage timing and failure diagnostics per application.</li>' +
    '</ul>' +
    '<p class="muted small" style="margin-top:12px">No document authenticity verification is performed. Confidence scores reflect extraction quality, not document validity.</p></section>',
    {closeOnEscape: true, wide: true});
}

// F-05 APIs — Panel switching and health checks
function setApiPanel(panel) {
  const panels = ["screening", "form", "notifications", "workers"];
  for (let i = 0; i < panels.length; i++) {
    const btn = document.querySelector("[data-api-panel='" + panels[i] + "']");
    if (btn) btn.classList.toggle("active", panels[i] === panel);
    const el = document.getElementById("api-panel-" + panels[i]);
    if (el) el.classList.toggle("hidden", panels[i] !== panel);
  }
}

function setNotifPanel(panel) {
  const panels = ["gmail", "sms"];
  for (let i = 0; i < panels.length; i++) {
    const btn = document.querySelector("[data-notif-panel='" + panels[i] + "']");
    if (btn) btn.classList.toggle("active", panels[i] === panel);
    const el = document.getElementById("notif-panel-" + panels[i]);
    if (el) el.classList.toggle("hidden", panels[i] !== panel);
  }
}

async function runScreeningHealthCheck(component) {
  const box = document.getElementById("screening-api-health");
  if (!box) return;

  const button = event?.target;
  if (button) button.disabled = true;

  try {
    const data = await apiCheckHealth();
    let configured = false;
    let operational = false;
    let detail = "";

    switch (component) {
      case "fastapi":
        configured = Boolean(data?.api);
        operational = configured;
        detail = configured ? "FastAPI server responding" : "FastAPI unreachable";
        break;
      case "openai":
        configured = Boolean(data?.openai);
        operational = Boolean(data?.openai_operational);
        detail = operational
          ? "Backend confirms OpenAI API responding"
          : configured
            ? "OPENAI_API_KEY present; operational status not verified"
            : "OpenAI key missing";
        break;
      case "azure-ocr":
        configured = Boolean(data?.idp);
        operational = Boolean(data?.idp_operational);
        detail = operational
          ? "Backend confirms Azure DI endpoint responding"
          : configured
            ? "AZURE_DI_ENDPOINT and AZURE_DI_KEY present; operational status not verified"
            : "Azure DI key missing";
        break;
      case "dynamsoft":
        configured = Boolean(data?.dynamsoft_configured);
        operational = Boolean(data?.dynamsoft_operational);
        detail = operational
          ? "Backend confirms Dynamsoft license active"
          : configured
            ? "DYNAMSOFT_SERVER_LICENSE present; operational status not verified"
            : "Dynamsoft server license missing";
        break;
      case "image-processing":
        configured = Boolean(data?.image_processing);
        operational = configured;
        detail = configured ? "Image processing pipeline active" : "Image processing not configured";
        break;
    }

    const badge = operational ? "badge-green" : configured ? "badge-yellow" : "badge-red";
    const statusText = operational ? "Operational" : configured ? "Configured (Unverified)" : "Needs Attention";
    box.innerHTML = '<div class="card" style="background:var(--soft)">' +
      '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px">' +
        '<b>' + escapeHtml(component.replace(/-/g, " ").toUpperCase()) + '</b>' +
        '<span class="badge ' + badge + '">' + escapeHtml(statusText) + '</span>' +
      '</div>' +
      '<div class="muted" style="font-size:12px">' + escapeHtml(detail) + '</div>' +
      '</div>' + box.innerHTML;

    while (box.children.length > 5) box.removeChild(box.lastChild);
  } catch (err) {
    box.innerHTML = '<div class="card" style="background:var(--soft)"><div class="muted small">Error: ' + escapeHtml(err.message) + '</div></div>' + box.innerHTML;
  } finally {
    if (button) button.disabled = false;
  }
}

async function runFormHealthCheck(component) {
  const box = document.getElementById("form-api-health");
  if (!box) return;

  const button = event?.target;
  if (button) button.disabled = true;

  try {
    const data = await apiCheckHealth();
    let configured = false;
    let operational = false;
    let detail = "";

    switch (component) {
      case "location":
        configured = Boolean(CONFIG.LOCATIONIQ_API_KEY);
        operational = false; // No backend health check for LocationIQ
        detail = configured
          ? "LOCATIONIQ_API_KEY present; using LocationIQ as primary with Nominatim fallback (operational status not verified)"
          : "LocationIQ key missing; using OpenStreetMap Nominatim fallback";
        break;
      case "recaptcha":
        configured = Boolean(data?.recaptcha);
        operational = Boolean(data?.recaptcha_operational);
        detail = operational
          ? "Backend confirms SiteVerify secret working"
          : configured
            ? "RECAPTCHA_SECRET_KEY present; operational status not verified"
            : "reCAPTCHA secret key missing";
        break;
    }

    const badge = operational ? "badge-green" : configured ? "badge-yellow" : "badge-red";
    const statusText = operational ? "Operational" : configured ? "Configured (Unverified)" : "Missing";
    box.innerHTML = '<div class="card" style="background:var(--soft)">' +
      '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px">' +
        '<b>' + escapeHtml(component.replace(/-/g, " ").toUpperCase()) + '</b>' +
        '<span class="badge ' + badge + '">' + escapeHtml(statusText) + '</span>' +
      '</div>' +
      '<div class="muted" style="font-size:12px">' + escapeHtml(detail) + '</div>' +
      '</div>' + box.innerHTML;

    while (box.children.length > 5) box.removeChild(box.lastChild);
  } catch (err) {
    box.innerHTML = '<div class="card" style="background:var(--soft)"><div class="muted small">Error: ' + escapeHtml(err.message) + '</div></div>' + box.innerHTML;
  } finally {
    if (button) button.disabled = false;
  }
}

async function refreshSmsMonitor() {
  const summary = document.getElementById("sms-summary");
  const history = document.getElementById("sms-history-body");
  const result = document.getElementById("sms-result");
  const button = event?.target;

  if (button) button.disabled = true;
  if (summary) summary.textContent = "Loading SMS monitor...";
  if (history) history.innerHTML = '<tr><td colspan="6" class="muted">Loading...</td></tr>';
  if (result) result.textContent = "";

  try {
    const data = await securedContent("admin/sms-monitor");
    // data: { summary: {sent, failed, pending}, history: [{notification, recipient, time, status, warning, tracking}] }

    if (summary && data?.summary) {
      summary.innerHTML = '<div class="card" style="background:var(--soft)"><b>Sent:</b> ' + (data.summary.sent || 0) + '</div>' +
        '<div class="card" style="background:var(--soft)"><b>Failed:</b> ' + (data.summary.failed || 0) + '</div>' +
        '<div class="card" style="background:var(--soft)"><b>Pending:</b> ' + (data.summary.pending || 0) + '</div>';
    }

    if (history && data?.history) {
      if (data.history.length === 0) {
        history.innerHTML = '<tr><td colspan="6" class="muted">No SMS history available.</td></tr>';
      } else {
        history.innerHTML = data.history.map(h =>
          '<tr><td>' + escapeHtml(h.notification || "—") + '</td>' +
          '<td>' + escapeHtml(h.recipient || "—") + '</td>' +
          '<td>' + formatDate(h.time) + '</td>' +
          '<td><span class="badge badge-' + (h.status === "sent" ? "green" : h.status === "failed" ? "red" : "amber") + '">' + escapeHtml(h.status || "—") + '</span></td>' +
          '<td>' + escapeHtml(h.warning || "—") + '</td>' +
          '<td>' + escapeHtml(h.tracking || "—") + '</td></tr>'
        ).join("");
      }
    }

    if (result) result.textContent = "SMS monitor refreshed at " + new Date().toLocaleTimeString();
  } catch (err) {
    if (summary) summary.textContent = "SMS monitor unavailable";
    if (history) history.innerHTML = '<tr><td colspan="6" class="muted">Could not load SMS data: ' + escapeHtml(err.message) + '</td></tr>';
    if (result) result.textContent = "Error: " + err.message;
  } finally {
    if (button) button.disabled = false;
  }
}

async function refreshWorkerDiagnostics() {
  const box = document.getElementById("worker-diagnostics");
  const button = event?.target;

  if (button) button.disabled = true;
  if (box) box.textContent = "Loading worker diagnostics...";

  try {
    const {screening, notifications, delivery, runs} = await securedContent("admin/workers");
    const formatTime = value => value ? contentTime(value) : "No event recorded";

    const lastRun = worker => worker
      ? `Last run: ${formatTime(worker.last_run)} (${worker.outcome}). Last error: ${formatTime(worker.last_error)}.`
      : "No worker run recorded.";

    if (box) {
      box.innerHTML = [
        '<div class="card" style="background:var(--soft)"><b>Screening Worker</b><br>' +
        screening.pending + " queued, " + screening.active + " active, " + screening.stale + " stale, " + screening.failed + " failed.<br>" +
        "Last completed: " + formatTime(screening.last_success) + ". " + lastRun(runs.screening) + '</div>',
        '<div class="card" style="background:var(--soft)"><b>Notifications Worker</b><br>' +
        notifications.pending + " waiting, " + notifications.active + " active, " + notifications.stale + " stale, " + notifications.unknown + " unknown.<br>" +
        "Last finished: " + formatTime(notifications.last_finished) + ". " + lastRun(runs.notifications) + '</div>',
        '<div class="card" style="background:var(--soft)"><b>External Delivery</b><br>' +
        delivery.failed + " failed. Last accepted: " + formatTime(delivery.last_accepted) + ". " + lastRun(runs.delivery) + '</div>'
      ].join("");
    }
  } catch (err) {
    if (box) box.textContent = "Worker diagnostics unavailable: " + err.message;
  } finally {
    if (button) button.disabled = false;
  }
}

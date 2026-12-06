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
  if (dEl && !dEl.value) dEl.value = getLocalTodayIso();
  if (mEl && !mEl.value) mEl.value = getLocalMonthIso();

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
  var maintOn = isMaintenanceOn();

  document.getElementById("st-users").textContent = adminUsers.length;
  document.getElementById("st-apps").textContent = adminApps.length;
  document.getElementById("st-ai").textContent = aiOn ? "ON" : "OFF";
  document.getElementById("st-maint").textContent = maintOn ? "ON" : "OFF";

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
    { label: "Checking", value: screeningCounts.running, color: "#2563eb" },
    { label: "Completed", value: screeningCounts.completed, color: "#15803d" },
    { label: "Manual review", value: screeningCounts.failed, color: "#b45309" },
    { label: "No background status", value: screeningCounts.other, color: "#6b7280" }
  ], "No application screening records are available.");
  renderCalendar("admin-full-calendar", adminApps);

  renderMaintState();
  await renderAiState();
  await checkApiHealth();
  renderAdminUsers();
  await renderAdminLogs();
  renderAdminReport();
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

function renderMaintState() {
  var on = isMaintenanceOn();
  var lbl = document.getElementById("maint-status-label");
  var btn = document.getElementById("btn-toggle-maint");
  if (lbl) lbl.textContent = on ? "Currently ON (Public application submissions are paused)" : "Currently OFF (Public website is accepting applications)";
  if (btn) {
    btn.textContent = on ? "Disable Maintenance Mode" : "Enable Maintenance Mode";
    btn.className = "btn " + (on ? "btn-green" : "btn-red");
  }
}

function toggleMaintMode() {
  var next = !isMaintenanceOn();
  openConfirmPopup(
    next ? "Confirm Enabling Public Maintenance Mode" : "Confirm Returning Public Website to Live",
    next
      ? "Mutating <code>public.system_settings.maintenance_mode = true</code> will temporarily block external customer access to <code>index.html</code>, <code>apply.html</code>, and <code>activate.html</code> while keeping staff/admin portals operational."
      : "Mutating <code>public.system_settings.maintenance_mode = false</code> will immediately restore public visitor access to the live website and application form.",
    next ? "Enable Maintenance Mode" : "Disable Maintenance Mode",
    async function () {
      await setMaintenanceOn(next);
      await dbAddLog(getStaffIdentifier(currentAdmin), "Set Maintenance Mode to " + (next ? "ON" : "OFF"));
      var maintTitle = next ? "Website Maintenance Mode Enabled" : "Website Restored to Live";
      var maintBody = next
        ? "System Administrator enabled public Maintenance Mode. Public application submissions are temporarily paused while internal dashboards remain operational."
        : "System Administrator disabled public Maintenance Mode. Public website and Customer application form are now live.";
      await dbAddNotification(null, "agent", maintTitle, maintBody);
      await dbAddNotification(null, "manager", maintTitle, maintBody);
      await refreshAdminData();
    },
    next
  );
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

async function checkApiHealth() {
  var box = document.getElementById("api-health-list");
  var data = await apiCheckHealth();
  var pyOk = Boolean(data && data.api);
  var openaiConfigured = Boolean(pyOk && data && data.openai);
  var idpOk = Boolean(pyOk && data && data.idp);
  var recaptchaOk = Boolean(pyOk && data && data.recaptcha);
  var smtpOk = Boolean(pyOk && data && data.smtp);
  var locationIqOk = Boolean(CONFIG.LOCATIONIQ_API_KEY);
  var supaOk = !IS_DEMO_MODE;

  var smtpBadgeEl = document.getElementById("smtp-status-badge");
  if (smtpBadgeEl) {
    smtpBadgeEl.className = "badge " + (smtpOk ? "badge-green" : "badge-red");
    smtpBadgeEl.textContent = smtpOk ? "Gmail SMTP Connected" : (pyOk ? "SMTP Env Missing" : "Endpoint Unreachable");
  }

  var nowIso = new Date().toISOString();
  var items = [
    {
      name: "Vercel Python FastAPI Serverless (/api)",
      status: pyOk ? "Online (Cloud)" : "Unreachable",
      badge: pyOk ? "badge-green" : "badge-red",
      healthy: pyOk,
      checked_at: nowIso,
      detail: pyOk
        ? "Serving /api/health, /api/screen, /api/verify-captcha, /api/notify, and /api/polite-remark"
        : "Check Vercel deployment logs for api/index.py"
    },
    {
      name: "Step 2 IDP Extraction (Azure AI Document Intelligence)",
      status: idpOk ? "Configured (" + (data.idp_provider || "Azure DI") + ")" : "Key Missing",
      badge: idpOk ? "badge-green" : "badge-yellow",
      healthy: idpOk,
      checked_at: nowIso,
      detail: idpOk
        ? "Extracts structured ID fields and authenticity confidence via prebuilt-idDocument"
        : "Add AZURE_DI_ENDPOINT and AZURE_DI_KEY in Vercel Environment Variables"
    },
    {
      name: "Step 4 LLM Reasoning & Polite Remarks (OpenAI GPT-5.4)",
      status: openaiConfigured ? "Configured (" + (data.openai_model || "gpt-5.4") + ")" : "Key Missing",
      badge: openaiConfigured ? "badge-green" : "badge-yellow",
      healthy: openaiConfigured,
      checked_at: nowIso,
      detail: openaiConfigured
        ? "Evaluates masked NLP-validated JSON for findings, recommendations, and polite customer remarks"
        : "Add OPENAI_API_KEY and OPENAI_MODEL=gpt-5.4 in Vercel Environment Variables"
    },
    {
      name: "Dynamsoft Document Normalizer",
      status: data.dynamsoft_configured ? "License configured" : "Server license missing",
      badge: data.dynamsoft_configured ? "badge-green" : "badge-yellow",
      healthy: Boolean(data.dynamsoft_configured),
      checked_at: data.dynamsoft_configured ? nowIso : "",
      detail: data.dynamsoft_configured
        ? "Prepares a separate reading copy with crop, perspective correction, and lighting adjustments. License activation is confirmed during screening."
        : "Add DYNAMSOFT_SERVER_LICENSE for Python. The original photo goes to extraction while the normalizer is unavailable."
    },
    {
      name: "Google reCAPTCHA v2 Security (SiteVerify)",
      status: recaptchaOk ? "Protected" : "Client Key Only",
      badge: recaptchaOk ? "badge-green" : "badge-yellow",
      healthy: recaptchaOk,
      checked_at: nowIso,
      detail: recaptchaOk
        ? "Checkbox Site Key active with server-side SiteVerify secret validation"
        : "Add RECAPTCHA_SECRET_KEY in Vercel Environment Variables for server-side validation"
    },
    {
      name: "LocationIQ + OpenStreetMap Geocoding",
      status: locationIqOk ? "Configured" : "Location service key missing",
      badge: locationIqOk ? "badge-green" : "badge-yellow",
      healthy: locationIqOk,
      checked_at: nowIso,
      detail: locationIqOk
        ? "Primary LocationIQ geocoding with automatic Nominatim fallback on Leaflet.js map"
        : "Using OpenStreetMap Nominatim reverse geocoding"
    },
    {
      name: "PIGEM Support Services Email Engine",
      status: smtpOk ? "Online" : (pyOk ? "Env Missing" : "Unreachable"),
      badge: smtpOk ? "badge-green" : "badge-red",
      healthy: smtpOk,
      checked_at: nowIso,
      detail: smtpOk
        ? "Connected via /api/notify (Gmail SMTP Notification Engine)"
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
  var subs = ["all", "agent", "manager", "customer", "requests"];
  for (var i = 0; i < subs.length; i++) {
    var b = document.getElementById("acc-sub-" + subs[i]);
    if (b) b.classList.toggle("active", subs[i] === sub);
  }
  var isReq = sub === "requests";
  var tb = document.getElementById("acc-search-toolbar");
  var tp = document.getElementById("acc-table-panel");
  var rp = document.getElementById("acc-requests-panel");
  if (tb) tb.classList.toggle("hidden", isReq);
  if (tp) tp.classList.toggle("hidden", isReq);
  if (rp) rp.classList.toggle("hidden", !isReq);
  renderAdminUsers();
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

  var cMap = { all: cntAll, agent: cntAg, manager: cntMgr, customer: cntCust, requests: reqs.length };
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

  renderAccountDirectory();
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
    "Delete Account?",
    "Are you sure you want to permanently remove <b>" + escapeHtml(label) + "</b> from registered accounts? This cannot be undone.",
    "Delete Account",
    async function () {
      try {
        await dbDeleteUserAccount(userId);
        await refreshAdminData();
        showAlert("Account Deleted", escapeHtml(label) + " has been removed.", "good");
      } catch (err) {
        showAlert("Delete Failed", err.message || "Could not delete account.", "bad");
      }
    },
    true
  );
}

function openAdminInviteModal() {
  openPopup(
    '<div class="row between" style="margin-bottom:8px;">' +
      '<h3>Generate Private Agent Invite</h3>' +
      '<button type="button" class="btn btn-outline btn-sm" onclick="closePopup()">Close</button>' +
    '</div>' +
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
  const key = JSON.stringify([section, query, category, sort, size]);
  if (state.key !== key) { state.key = key; state.page = 0; }
  const records = state.datasets[section] || [];
  const values = {
    activity: row => [row.actor_username ? "@" + row.actor_username : row.actor_email || "system", row.action],
    login: row => [row.username ? "@" + row.username : row.email || "user", row.role, row.action],
    ai: row => [row.reference_no, row.actor || "Screening", row.message]
  }[section];
  const matching = records.filter(row => (category === "all" || category === classifyLogCategory(row.action)) &&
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
      escapeHtml(value) + '</td>').join("") + '<td><button type="button" class="btn btn-outline btn-sm" data-open-admin-application="' +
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
    detail.textContent = value;
    summary.append(term, detail);
  });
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
  const reference = String(app.reference_no || app.ref_no || "-").trim();
  const rows = document.querySelectorAll("#report-table-wrap tbody tr");
  const candidate = rows[adminApps.indexOf(app)];
  const row = candidate?.cells[0]?.textContent.trim() === reference ? candidate : null;
  if (row) row.setAttribute("data-selected-application", "");
  const target = row || document.getElementById("main-content");
  target.tabIndex = -1;
  target.focus();
}

function onReportTimeframeChange() {
  var tf = document.getElementById("rep-timeframe").value;
  var dWrap = document.getElementById("rep-date-wrap");
  var mWrap = document.getElementById("rep-month-wrap");
  if (dWrap) dWrap.classList.toggle("hidden", tf !== "daily");
  if (mWrap) mWrap.classList.toggle("hidden", tf !== "monthly");
  renderAdminReport();
}

function matchesReportTimeframe(isoDateStr) {
  var tf = document.getElementById("rep-timeframe") ? document.getElementById("rep-timeframe").value : "all";
  var pickedDate = document.getElementById("rep-date") ? document.getElementById("rep-date").value : "";
  var pickedMonth = document.getElementById("rep-month") ? document.getElementById("rep-month").value : "";
  return matchesReportTimeframeValue(isoDateStr, tf, pickedDate, pickedMonth);
}

function getActiveReportData() {
  var filterVal = document.getElementById("rep-filter-status") ? document.getElementById("rep-filter-status").value : "all";
  var tf = document.getElementById("rep-timeframe") ? document.getElementById("rep-timeframe").value : "all";
  var tfLabel = tf === "daily"
    ? ("Daily (" + (document.getElementById("rep-date").value || getLocalTodayIso()) + ")")
    : (tf === "monthly" ? ("Monthly (" + (document.getElementById("rep-month").value || getLocalMonthIso()) + ")") : "All Time");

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
        return [it.name, it.status, formatDate(it.checked_at), it.detail];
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
          u.created_at ? formatDate(u.created_at) : "-"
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
  var aPend = appRows.filter(function (a) { return a.status === "Pending Review" || a.status === "Under Agent Review" || a.status === "Encoding"; }).length;
  var aFix = appRows.filter(function (a) { return a.status === "Needs Correction"; }).length;
  var aApp = appRows.filter(function (a) { return a.status === "Approved" || a.status === "Submitted to Provider"; }).length;
  var aRej = appRows.filter(function (a) { return a.status === "Rejected"; }).length;

  return {
    title: "Applications Report",
    timeframeLabel: tfLabel,
    pieTitle: "Applications by Status",
    barTitle: "Application Volume Summary",
    pieCenter: "Apps",
    pieSlices: [
      { label: "Pending / Encoding", value: aPend, color: "#2563eb" },
      { label: "Needs Correction", value: aFix, color: "#d97706" },
      { label: "Approved", value: aApp, color: "#15803d" },
      { label: "Rejected", value: aRej, color: "#dc2626" }
    ],
    barRows: [
      { label: "Pending / Encoding", value: aPend, color: "#2563eb" },
      { label: "Needs Correction", value: aFix, color: "#d97706" },
      { label: "Approved", value: aApp, color: "#15803d" },
      { label: "Rejected", value: aRej, color: "#dc2626" }
    ],
    columns: ["Reference No.", "Applicant Name", "Plan", "City", "Assigned Agent", "Status", "Submitted At"],
    rows: appRows.map(function (a) {
      return [
        a.reference_no || a.ref_no || "-",
        a.full_name || "-",
        a.plan_name || "-",
        a.city || "-",
        a.assigned_agent || "Unassigned",
        a.status || "-",
        formatDate(a.created_at)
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
    if (type === "otp") {
      var sampleOtp = String(Math.floor(100000 + Math.random() * 900000));
      res = await apiSendOtpEmail(to, sampleOtp, "Admin Security Test", "Admin", "VSCF");
    } else if (type === "application_confirmation") {
      res = await apiSendApplicationConfirmationEmail(
        to,
        "Juan Dela Cruz",
        "PF-20261021-0001",
        { name: "Plan 1400", speed: "300", price: 1400 },
        "Blk 42 Lot 19 Tokya St., Summerwind Village M., Brgy. Burol Main, Dasmariñas City, Cavite",
        { status: "pending", code: "849201" }
      );
    } else if (type === "correction_notice") {
      res = await apiSendCorrectionEmail(to, "Juan Dela Cruz", "PF-20261021-0001", "The name entered on your application form does not match the name printed on your Valid ID.");
    } else if (type === "status_update") {
      res = await apiSendStatusEmail(to, "Juan Dela Cruz", "PF-20261021-0001", "Approved", "Your application has been approved by the provider.");
    } else if (type === "promotional") {
      res = await apiSendPromotionalEmail(
        to,
        "Juan Dela Cruz",
        "Exclusive Fiber Speed Boost for Cavite Residents",
        "Upgrade your plan today and experience seamless fiber internet with zero lock-in period fees.",
        [
          { name: "Red Fiber 100", speed: "100 Mbps", price: "₱1,699" },
          { name: "Red Fiber 200", speed: "200 Mbps", price: "₱2,199" }
        ]
      );
    }

    if (res && res.sent) {
      showMsg("test-email-msg", "ok", "Email delivered via PIGEM Support Services to " + to + "! Check inbox (and Spam folder).");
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

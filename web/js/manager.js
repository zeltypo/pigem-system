var currentManager = null;
var mgrApps = [];
var mgrUsers = [];
var mgrLogs = [];
var activeMgrTab = "overview";
var activeMgrReportTab = "apps";
var activeMgrAppId = null;
var isMgrScreeningOnline = false;
var supportedFormTypes = ["text", "email", "tel", "date", "select", "radio", "checkbox", "textarea", "document"];

window.openDashTabById = function (tabId, targetId) {
  var tabMap = {
    "tab-overview": "overview",
    "tab-queue": "app-all",
    "tab-apps": "app-all",
    "tab-encoding": "app-encoding",
    "tab-correction": "app-rejected",
    "tab-override": "app-rejected",
    "tab-approved": "app-approved",
    "tab-rejected": "app-rejected",
    "tab-agent-perf": "agent-perf",
    "tab-agent-links": "agent-links",
    "tab-reports": "reports"
  };
  var resolved = tabMap[tabId] || String(tabId || "").replace(/^tab-/, "");
  if (resolved) showTab(resolved);
  if (targetId && mgrApps.some(function (a) { return a.id === targetId; })) {
    openMgrAppModal(targetId);
  }
};

async function checkMgrScreeningService() {
  var health = await apiCheckHealth();
  isMgrScreeningOnline = Boolean(health?.auto_screening_ready);
  var banner = document.getElementById("mgr-screening-banner");
  if (banner) banner.classList.remove("hidden");
  return isMgrScreeningOnline;
}

function isMgrScreeningActive(app) {
  var scr = (app && app.screening) || {};
  return scr.state === "queued" || scr.state === "layer1_running" || scr.state === "layer2_running";
}

function getMgrScreeningBadge(app) {
  var scr = app.screening || {};
  var state = scr.state || "";
  var savedFindings = scr.background_findings || scr.browser_check?.findings;
  if (savedFindings) {
    var fnd = savedFindings;
    if (scr.auto_correction_sent) return '<span class="badge badge-red">Update Requested</span>';
    if (fnd.manualFallback) return '<span class="badge badge-gray">Manual Review Needed</span>';
    if (fnd.aiRecommendation === "approve" && fnd.triage === "green") {
      return '<span class="badge badge-green">No detected issues</span>';
    }
    return '<span class="badge badge-yellow">Review Recommended</span>';
  }
  if (!isAiEnabled() || !isMgrScreeningOnline || documentCheckUnavailable(app.id) || state === "unavailable" || state === "paused" || scr.fallback_original_only) {
    return '<span class="badge badge-gray">Original ID Copy (Manual Review)</span>';
  }
  if (["pending_agent", "queued", "checking"].includes(state)) return '<span class="badge workflow-badge workflow-gray">Checking Documents</span>';
  var eta = screeningTimeLabel(scr);

  if (state === "queued" || state === "layer1_running") {
    return '<span class="badge workflow-badge workflow-gray">Screening in Progress' + (eta ? " (" + escapeHtml(eta) + ")" : "") + '</span>';
  }
  if (state === "layer2_running") {
    if (scr.severity === "warning") {
      return '<span class="badge badge-yellow">Enhancing Document' + (eta ? " (" + escapeHtml(eta) + ")" : "") + ' - Hold Recommended</span>';
    }
    return '<span class="badge workflow-badge workflow-gray">Cropping and Verifying' + (eta ? " (" + escapeHtml(eta) + ")" : "") + '</span>';
  }
  if (scr.review_recommended && app.status !== "Approved" && app.status !== "Rejected") {
    return '<span class="badge badge-yellow">Preliminary Finding - Review Needed</span>';
  }
  if (scr.auto_correction_sent) {
    return '<span class="badge workflow-badge workflow-red">Update Requested</span>';
  }

  var res = app.ai_result || {};
  var st = res.overall_status || "Checked";
  if (st === "Verified") {
    return '<span class="badge badge-green">No detected issues</span>';
  }
  if (st.indexOf("Needs") !== -1) {
    return '<span class="badge badge-yellow">Review Recommended</span>';
  }
  return '<span class="badge badge-gray">Screening Checked</span>';
}

window.PORTAL_ALLOWED_ROLES = ["manager"];

window.addEventListener("DOMContentLoaded", async function () {
  currentManager = await requireLogin(["manager"]);
  if (!currentManager) return;

  var topNameEl = document.getElementById("top-user-name");
  if (topNameEl) topNameEl.textContent = currentManager.full_name + " · Manager";
  var repDateEl = document.getElementById("rep-date");
  var repMonthEl = document.getElementById("rep-month");
  if (repDateEl && typeof getLocalTodayIso === "function") repDateEl.value = getLocalTodayIso();
  if (repMonthEl && typeof getLocalMonthIso === "function") repMonthEl.value = getLocalMonthIso();
  populateMgrReportFilters();
  await checkMgrScreeningService();
  await refreshManagerData().catch(showOverviewLoadError);
  loadAllCmsEditors();
  loadCmsState();
  initDashUI(currentManager, mgrApps, openMgrAppModal);

  setInterval(function () {
    checkMgrScreeningService();
  }, 20000);

  setInterval(async function () {
    var anyRunning = false;
    for (var i = 0; i < mgrApps.length; i++) {
      if (isMgrScreeningActive(mgrApps[i])) {
        anyRunning = true;
        break;
      }
    }
    var activeTag = document.activeElement ? document.activeElement.tagName : "";
    var isTyping = (activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT");
    if (!isTyping) {
      await refreshManagerData().catch(showOverviewLoadError);
      var modal = document.getElementById("mgr-modal");

    }
  }, 5000);
});

async function refreshManagerData() {
  overviewCalendar.identify(currentManager);
  mgrApps = await dbListAllApplications();
  var openApplication = findMgrApp(activeMgrAppId);
  var badge = document.getElementById("mgr-check-badge");
  var note = document.getElementById("mgr-check-note");
  if (openApplication && badge && note) {
    badge.innerHTML = getMgrScreeningBadge(openApplication);
    var check = openApplication.screening || {};
    note.textContent = String(check.summary || check.advisory || "Waiting for the document check.")
      .replace(/\b(OpenAI|Dynamsoft|OpenCV|Gemini|OCR|API|AI)\b/gi, "document check");
  }
  mgrUsers = await dbListUsers();
  mgrLogs = typeof dbListLogs === "function" ? await dbListLogs() : [];
  updateDashSearchApps(mgrApps);

  var encoding = mgrApps.filter(app => app.status === "Encoding").length;
  var approved = mgrApps.filter(app => ["Approved", "Submitted to Provider"].includes(app.status)).length;
  var rejected = mgrApps.filter(app => app.status === "Rejected").length;
  document.getElementById("st-total").textContent = mgrApps.length;
  document.getElementById("st-pending").textContent = encoding;
  document.getElementById("st-rejected").textContent = rejected;
  document.getElementById("st-approved").textContent = approved;
  overviewChart("chart-mgr-bars", [
    { label: "Other statuses", value: mgrApps.length - encoding - approved - rejected, color: "#64748b" },
    { label: "Encoding", value: encoding, color: "var(--status-blue)" },
    { label: "Approved", value: mgrApps.filter(app => app.status === "Approved").length, color: "var(--status-green)" },
    { label: "Submitted to provider", value: mgrApps.filter(app => app.status === "Submitted to Provider").length, color: "var(--status-blue)" },
    { label: "Rejected", value: rejected, color: "var(--status-red)" }
  ], "No applications to summarize.");
  overviewTrend("chart-mgr-intake", mgrApps, "No submissions in the past 7 days.");
  overviewCalendar.update(mgrApps, openMgrAppModal, mgrLogs.map(log => ({
    timestamp: log.created_at, title: overviewActivityTitle(log.action),
    detail: log.actor_username ? "@" + log.actor_username : "Activity log"
  })));
  renderMgrAssignedTrend();
  overviewStatus();
  showApplicationListError(false);
  renderDatedApplicationReport("mgr-report-calendar", mgrApps);
  renderMgrRecentActivities();

  renderManagerApps();
  renderAgentPerformance();
  await renderManagerLinks();
  if (activeMgrTab === "reports") renderMgrReport();
}

function openManagerOverviewQueue(tab) {
  document.getElementById("mgr-filter").value = "";
  resetApplicationList("mgr-apps-list");
  showTab(tab);
  document.getElementById("main-content").focus();
}

function showTab(tab) {
  if (tab === "app-encoded") tab = "app-approved";
  if (isCmsTabLocked(tab)) {
    tab = "cms-announcements";
    showMsg("cms-announcements-msg", "info", CMS_LOCK_TEXT);
  }
  activeMgrTab = tab;
  var allNavs = [
    "overview", "calendar",
    "app-all", "app-encoding", "app-approved", "app-rejected",
    "agent-manage", "agent-referral-links", "agent-registration-links", "agent-links",
    "cms-announcements", "cms-home", "cms-about", "cms-footer", "cms-forms", "cms-plans", "cms-preview",
    "offers-draft", "offers-published",
    "promo-broadcast", "reports"
  ];
  for (var i = 0; i < allNavs.length; i++) {
    var btn = document.getElementById("nav-" + allNavs[i]);
    if (btn) btn.classList.toggle("active", allNavs[i] === tab);
  }

  var isAppView = (
    tab === "app-all" ||
    tab === "app-encoding" ||
    tab === "app-approved" ||
    tab === "app-rejected"
  );
  var isCmsView = (tab.indexOf("cms-") === 0);

  document.getElementById("tab-overview").classList.toggle("hidden", tab !== "overview");
  document.getElementById("tab-calendar").classList.toggle("hidden", tab !== "calendar");
  document.getElementById("tab-apps").classList.toggle("hidden", !isAppView);
  document.getElementById("tab-agent-perf").classList.toggle("hidden", tab !== "agent-manage");
  document.getElementById("tab-agent-referral-links").classList.toggle("hidden", tab !== "agent-referral-links");
  document.getElementById("tab-agent-registration-links").classList.toggle("hidden", tab !== "agent-registration-links");
  document.getElementById("tab-agent-links").classList.toggle("hidden", tab !== "agent-links");
  document.getElementById("tab-cms-announcements").classList.toggle("hidden", tab !== "cms-announcements");
  document.getElementById("tab-cms-home").classList.toggle("hidden", tab !== "cms-home");
  document.getElementById("tab-cms-about").classList.toggle("hidden", tab !== "cms-about");
  document.getElementById("tab-cms-footer").classList.toggle("hidden", tab !== "cms-footer");
  document.getElementById("tab-cms-forms").classList.toggle("hidden", tab !== "cms-forms");
  document.getElementById("tab-cms-plans").classList.toggle("hidden", tab !== "cms-plans");
  document.getElementById("tab-cms-preview").classList.toggle("hidden", tab !== "cms-preview");
  var tabPromo = document.getElementById("tab-promo-broadcast");
  if (tabPromo) tabPromo.classList.toggle("hidden", tab !== "promo-broadcast");
  document.getElementById("tab-offers-draft").classList.toggle("hidden", tab !== "offers-draft");
  document.getElementById("tab-offers-published").classList.toggle("hidden", tab !== "offers-published");
  var tabReports = document.getElementById("tab-reports");
  if (tabReports) tabReports.classList.toggle("hidden", tab !== "reports");
  if (tab === "reports") renderMgrReport();

  // Render tab-specific content
  if (tab === "agent-manage") renderAgentPerformance();
  if (tab === "agent-referral-links") renderReferralLinksTab();
  if (tab === "agent-registration-links") renderRegistrationLinksTab();
  if (tab === "agent-links") renderManagerLinks();
  if (tab === "cms-announcements") renderCmsAnnouncementsTab();
  if (tab === "cms-home") renderCmsHomeTab();
  if (tab === "cms-about") renderCmsAboutTab();
  if (tab === "cms-footer") renderCmsFooterTab();
  if (tab === "cms-forms") renderCmsFormsTab();
  if (tab === "cms-plans") renderCmsPlansTab();
  if (tab === "cms-preview") renderCmsPreviewTab();
  if (tab === "offers-draft") renderOffersDraftTab();
  if (tab === "offers-published") renderOffersPublishedTab();

  var maintBar = document.getElementById("cms-maint-bar");
  if (maintBar) {
    maintBar.classList.toggle("hidden", !isCmsView);
    if (isCmsView) {
      refreshCmsWebsiteAssetsFromBucket();
    }
  }

  // CMS-specific: update lock indicators and publish controls
  if (isCmsView) {
    updateAllCmsLockIndicators();
    showCmsHelpOnce();
  }

  if (isAppView) {
    var headings = {
      "app-all": "All Customer Applications",
      "app-encoding": "Encoding Applications (With Provider Validator)",
      "app-approved": "Approved Applications",
      "app-rejected": "Rejected Applications"
    };
    document.getElementById("mgr-apps-title").textContent = headings[tab] || "All Customer Applications";
    var subTabs = ["app-all", "app-encoding", "app-approved", "app-rejected"];
    for (var s = 0; s < subTabs.length; s++) {
      var sb = document.getElementById("mgr-sub-" + subTabs[s]);
      if (sb) sb.classList.toggle("active", subTabs[s] === tab);
    }
    renderManagerApps();
  }
  if (typeof updateOverviewOnlyVisibility === "function") {
    updateOverviewOnlyVisibility(tab === "overview");
  }
}

function renderManagerApps() {
  var box = document.getElementById("mgr-apps-list");
  if (!box) return;
  var tab = activeMgrTab;
  var applications = mgrApps.filter(app => {
    if (tab === "app-encoding") return app.status === "Encoding";
    if (tab === "app-approved") return ["Approved", "Submitted to Provider"].includes(app.status);
    if (tab === "app-rejected") return app.status === "Rejected";
    return true;
  });
  var list = applicationListPage(box, applications, renderManagerApps, {
    search: document.getElementById("mgr-filter"), scope: tab,
    fields: app => [app.full_name, app.reference_no || app.ref_no, app.assigned_agent, app.city]
  });

  if (list.length === 0) {
    box.innerHTML = '<div class="card muted" style="text-align:center; padding:26px">No matching applications found in this view.</div>';
    return;
  }

  var html = "";
  for (var j = 0; j < list.length; j++) {
    var app = list[j];
    var scr = app.screening || {};
    var scrNote = "";
    if (isMgrScreeningActive(app) && scr.advisory) {
      scrNote = '<div class="muted" style="font-size:12px; margin-top:4px">' + escapeHtml(scr.advisory) + '</div>';
    } else if (scr.review_recommended && scr.suggested_summary) {
      scrNote = '<div class="muted" style="font-size:12px; margin-top:4px">Preliminary finding for Agent review: <b>' + escapeHtml(scr.suggested_summary) + '</b></div>';
    } else if (scr.auto_correction_sent && scr.auto_correction_reason) {
      scrNote = '<div class="muted" style="font-size:12px; margin-top:4px">Requested update from customer: <b>' + escapeHtml(scr.auto_correction_reason) + '</b></div>';
    }

    html +=
      '<div class="q-card">' +
        '<div class="q-head">' +
          '<div>' +
            '<div class="q-name">' + escapeHtml(app.full_name) + ' <span class="muted" style="font-weight:500; font-size:12px">(' + escapeHtml(app.reference_no) + ')</span></div>' +
            '<div class="q-sub" style="margin-top:6px; display:flex; gap:8px; align-items:center; flex-wrap:wrap">' +
              statusBadge(app.status) +
              (app.status === "Rejected" ? workflowBadge(rejectionLabel(app), "red") : "") +
              getMgrScreeningBadge(app) +
              (typeof getCoverageBadgeHtml === "function" ? getCoverageBadgeHtml(app, false) : "") +
              '<span class="badge badge-gray">Agent: ' + escapeHtml(app.assigned_agent || "Unassigned") + '</span>' +
              '<span class="muted">' + escapeHtml(app.plan_name) + ' - ' + escapeHtml(app.city || "") + '</span>' +
            '</div>' +
            scrNote +
          '</div>' +
          '<button type="button" class="btn btn-red btn-sm" onclick="openMgrAppModal(\'' + escapeHtml(app.id) + '\')">View details</button>' +
        '</div>' +
      '</div>';
  }
  box.innerHTML = html;
}

function findMgrApp(id) {
  for (var i = 0; i < mgrApps.length; i++) {
    if (mgrApps[i].id === id) return mgrApps[i];
  }
  return null;
}

function openMgrAppModal(appId) {
  activeMgrAppId = appId;
  var app = findMgrApp(appId);
  if (!app) return;

  var agents = [];
  for (var i = 0; i < mgrUsers.length; i++) {
    if (mgrUsers[i].role === "agent") agents.push(mgrUsers[i]);
  }
  var agentOpts = '<option value="">- Unassigned -</option>';
  for (var j = 0; j < agents.length; j++) {
    var ag = agents[j];
    var agId = getStaffIdentifier(ag);
    var sel = isAssignedToStaff(app.assigned_agent, ag) ? "selected" : "";
    agentOpts += '<option value="' + escapeHtml(agId) + '" ' + sel + '>' + escapeHtml(ag.full_name + " (" + agId + ")") + '</option>';
  }

  var scr = app.screening || {};
  var res = app.ai_result || {};
  var covInfo = typeof getApplicationCoverageInfo === "function" ? getApplicationCoverageInfo(app) : { inPhilippines: true, serviceable: true, advisory: "" };
  var scrDetail = scr.advisory || ((res.issues && res.issues.length > 0) ? res.issues.join("; ") : "Document checks are pending.");
  if ((!covInfo.inPhilippines || !covInfo.serviceable) && covInfo.advisory && scrDetail.indexOf(covInfo.advisory) === -1) {
    scrDetail = scrDetail + " | " + covInfo.advisory;
  }
  var docLinksHtml = "";
  if (app.cropped_id_url || app.id_front_url) {
    docLinksHtml = '<div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:8px">';
    if (app.cropped_id_url) {
      docLinksHtml += '<a href="' + escapeHtml(app.cropped_id_url) + '" target="_blank" class="btn btn-outline btn-sm"><img data-img="icons/preview.png" src="/api/assets/icons/preview.png" alt="Cropped ID" class="icon-img" />View Cropped and Enhanced ID</a>';
    }
    if (app.id_front_url) {
      docLinksHtml += '<a href="' + escapeHtml(app.id_front_url) + '" target="_blank" class="btn btn-outline btn-sm"><img data-img="icons/camera.png" src="/api/assets/icons/camera.png" alt="Original ID" class="icon-img" />View Original Uploaded ID</a>';
    }
    docLinksHtml += '</div>';
  }

  document.getElementById("mgr-modal-title").textContent = app.reference_no + " - " + app.full_name;
  document.getElementById("mgr-modal-body").innerHTML =
    '<div class="application-detail-grid">' +
      '<div><section class="application-detail-section"><h4>Application and contact</h4><div class="kv">'  +
        '<div><span>Internal Status</span><b>' + statusBadge(app.status) + '</b></div>' +
        '<div><span>Customer View</span><b>' + customerStatusBadge(app.status) + '</b></div>' +
        '<div><span>Document Check</span><b id="mgr-check-badge">' + getMgrScreeningBadge(app) + '</b></div>' +
        '<div><span>Service Coverage</span><b>' + (typeof getCoverageBadgeHtml === "function" ? getCoverageBadgeHtml(app, true) : "-") + '</b></div>' +
        '<div><span>Document Notes</span><b id="mgr-check-note" style="font-weight:500">' + escapeHtml(scrDetail.replace(/\b(OpenAI|Dynamsoft|OpenCV|Gemini|OCR|API|AI)\b/gi, "document check")) + '</b></div>' +
        '<div><span>Plan</span><b>' + escapeHtml(app.plan_name) + '</b></div>' +
        '<div><span>Email and Mobile</span><b>' + escapeHtml(app.email + " / " + app.phone) + '</b></div>' +
        '<div><span>Primary ID</span><b>' + escapeHtml(app.id_type + " - " + app.id_number) + '</b></div>' +
        '<div><span>Address</span><b>' + escapeHtml((app.street || "") + ", " + (app.barangay || "") + ", " + (app.city || "")) + '</b></div>' +
      '</div>' + applicationLocation(app) + applicationFormSummary(app) + '</section><section class="application-detail-section"><h4>Submitted documents</h4>' +
        (docLinksHtml || '<p class="muted small">No document preview is available.</p>') +
      '</section><section class="application-detail-section"><h4>Application history</h4>' + applicationRecordHistory(app) + '</section></div>' +
      '<section class="application-detail-section"><h4>Assignment and provider review</h4>' +
        '<div class="field"><label>Assign / Reassign Verification Agent</label><select id="mgr-assign-agent">' + agentOpts + '</select></div>' +
        '<div class="field">' +
          '<label>Application Status</label>' +
          '<select id="mgr-override-status">' +
            '<option value="Pending Review" ' + (app.status === "Pending Review" ? "selected" : "") + '>Pending Review (Customer sees Processing)</option>' +
            '<option value="Under Agent Review" ' + (app.status === "Under Agent Review" ? "selected" : "") + '>Under Agent Review (Customer sees Processing)</option>' +
            '<option value="Encoding" ' + (app.status === "Encoding" ? "selected" : "") + '>Encoding - Forwarded to Validator (Customer sees Processing)</option>' +
            '<option value="Approved" ' + (app.status === "Approved" ? "selected" : "") + '>Approved - Validator Approved</option>' +
            (app.status === "Rejected" ? '<option value="Rejected" selected>' + escapeHtml(rejectionLabel(app)) + '</option>' : '') +
          '</select>' +
        '</div>' +
        (app.status === "Rejected" ? '<p class="notice bad">' + escapeHtml(app.rejection_reason || "") + '</p>' : '') +
        '<div class="field"><label>Manager Remarks</label><textarea id="mgr-remarks" rows="2">' + escapeHtml(app.agent_remarks || "") + '</textarea></div>' +
        '<button type="button" class="btn btn-red" style="width:100%" onclick="saveMgrOverride()">Save Assignment and Status Override</button>' +
        (canChangeApplicationStatus(app.status, "Rejected") && app.status !== "Rejected"
          ? '<button type="button" class="btn btn-outline mt" style="width:100%" onclick="openMgrReject()">' + (app.status === "Encoding" ? "Record Provider Rejection..." : "Reject...") + '</button>' : '') +
      '</section>' +
    '</div>';

  openApplicationDialog("mgr-modal", closeMgrModal);
}

function closeMgrModal() {
  closeApplicationDialog("mgr-modal");
}

// Opens the shared Reject dialog (minor or major + reason) from the manager's application window.
function openMgrReject() {
  var app = findMgrApp(activeMgrAppId);
  if (!app) return;
  openRejectDialog(app, function (choice) {
    return saveMgrOverride(choice);
  });
}

// rejection is {level, reason} from the Reject dialog, or empty for a normal save.
async function saveMgrOverride(rejection) {
  var app = findMgrApp(activeMgrAppId);
  if (!app) return;
  var agentEmail = document.getElementById("mgr-assign-agent").value;
  var newStatus = rejection ? "Rejected" : document.getElementById("mgr-override-status").value;
  var remarks = rejection ? rejection.reason : document.getElementById("mgr-remarks").value.trim();
  if (!canChangeApplicationStatus(app.status, newStatus)) {
    showAlert("Check the current step", "A validator decision can only be recorded after encoding.");
    return;
  }
  var changed = newStatus !== app.status;
  var effectiveRemarks = changed && newStatus === "Approved"
    ? getApplicationStatusNotice(newStatus, remarks === (app.agent_remarks || "").trim() ? "" : remarks)
    : remarks || app.agent_remarks || "";

  var update = {
    assigned_agent: agentEmail,
    status: newStatus,
    agent_remarks: effectiveRemarks,
    customer_instruction: effectiveRemarks,
    encoded: (newStatus === "Encoding" || newStatus === "Approved") ? true : app.encoded
  };
  if (rejection) {
    update.rejection_source = rejectionSourceFor(app);
    update.rejection_level = rejection.level;
    update.rejection_reason = rejection.reason;
  }
  await dbUpdateApplication(app.id, update, app.updated_at);

  if (typeof dbRecordProviderUpdate === "function" && (newStatus === "Encoding" || newStatus === "Approved" || newStatus === "Rejected")) {
    await dbRecordProviderUpdate(app.id, app.provider_ref || "", newStatus, effectiveRemarks, effectiveRemarks);
  }

  await dbAddAiLog(app.id, app.reference_no, "Manager (" + currentManager.full_name + ")", "Manager set status to " + newStatus + " (Agent: " + (agentEmail || "Unassigned") + ")");
  await dbAddLog(getStaffIdentifier(currentManager), "Manager updated " + app.reference_no + " -> " + newStatus);

  if (agentEmail && agentEmail !== app.assigned_agent) {
    var targetAg = mgrUsers.find(function (u) { return isAssignedToStaff(agentEmail, u); });
    await dbAddNotification({
      user_id: targetAg ? targetAg.id : agentEmail,
      email: targetAg ? targetAg.email : null,
      role: "agent",
      title: "Application Assigned: " + app.reference_no,
      message: "Manager " + currentManager.full_name + " assigned application " + app.reference_no + " (" + agentEmail + ") to your workspace queue.",
      target_tab: "tab-claimed",
      target_id: app.id
    });
  }

  // The server sends the customer email (and SMS for Approved / Rejected) from the notification outbox.
  var mailNote = newStatus !== app.status && ["Approved", "Rejected"].includes(newStatus)
    ? " The customer will get an email and an in-app notice."
    : "";

  closeMgrModal();
  await refreshManagerData();
  showAlert("Saved", "Application " + app.reference_no + " has been updated." + mailNote);
}

function getManagerHeaderAgents(matches) {
  return mgrUsers.filter(user => user.role === "agent" && matches(user.full_name, user.username))
    .slice(0, 6).map(user => ({
      title: user.full_name || user.username || "Agent",
      detail: user.username ? "@" + user.username : "",
      select: () => openManagerAgentWorkload(user)
    }));
}

function openManagerAgentWorkload(user) {
  showTab("agent-perf");
  const input = document.getElementById("mgr-agent-search");
  input.value = user.username || user.full_name || "";
  renderAgentPerformance();
  input.focus();
}

let managerAgentPage = 0;
let managerAgentFilter = "";

function changeManagerAgentPage(step) {
  managerAgentPage += step;
  renderAgentPerformance();
}

function renderAgentPerformance() {
  var body = document.getElementById("mgr-agent-body");
  if (!body) return;
  var q = (document.getElementById("mgr-agent-search") ? document.getElementById("mgr-agent-search").value : "").trim().toLowerCase();
  const selected = document.getElementById("mgr-agent-state").value;
  const filter = JSON.stringify([q, selected]);
  if (filter !== managerAgentFilter) {
    managerAgentPage = 0;
    managerAgentFilter = filter;
  }
  const agents = mgrUsers.filter(user => user.role === "agent" &&
    (!selected || (user.active === false ? "disabled" : "active") === selected) &&
    [user.full_name, user.username, user.email].join(" ").toLowerCase().includes(q.replace(/^@/, "")));
  agents.sort((a, b) => String(a.full_name || a.username).localeCompare(String(b.full_name || b.username)));
  const size = 10;
  const pages = Math.max(1, Math.ceil(agents.length / size));
  managerAgentPage = Math.min(pages - 1, Math.max(0, managerAgentPage));
  document.getElementById("mgr-agent-page").textContent = agents.length + " matching Agents · Page " + (managerAgentPage + 1) + " of " + pages;
  document.getElementById("mgr-agent-prev").disabled = managerAgentPage === 0;
  document.getElementById("mgr-agent-next").disabled = managerAgentPage === pages - 1;
  var html = "";
  for (const u of agents.slice(managerAgentPage * size, (managerAgentPage + 1) * size)) {
    var active = 0, rejected = 0, done = 0, total = 0;
    for (var j = 0; j < mgrApps.length; j++) {
      var a = mgrApps[j];
      if (isAssignedToStaff(a.assigned_agent, u)) {
        total++;
        if (a.status === "Pending Review" || a.status === "Under Agent Review") active++;
        else if (a.status === "Rejected") rejected++;
        else if (a.status === "Encoding" || a.status === "Approved" || a.status === "Submitted to Provider") done++;
      }
    }
    var unameLabel = "@" + (u.username || u.full_name || "agent");
    var statusBadgeHtml = u.active !== false
      ? '<span class="badge badge-green" style="margin-left:6px">Active</span>'
      : '<span class="badge badge-red" style="margin-left:6px">Disabled</span>';
    html +=
      '<tr>' +
        '<td><span class="directory-identity">' +
          directoryAvatar(u, u.full_name || u.username) + '<span><strong>' +
          escapeHtml(u.full_name || u.username) + '</strong><small>' + statusBadgeHtml + '</small></span></span></td>' +
        '<td><code>' + escapeHtml(unameLabel) + '</code></td>' +
        '<td><span class="badge badge-blue">' + active + '</span></td>' +
        '<td><span class="badge workflow-badge workflow-red">' + rejected + '</span></td>' +
        '<td><span class="badge badge-green">' + done + '</span></td>' +
        '<td><b>' + total + '</b></td>' +
        '<td>' +
          '<div style="display:flex; gap:6px; flex-wrap:wrap">' +
            '<button type="button" class="btn btn-outline btn-sm" onclick="openManagerEditAgentModal(\'' + escapeHtml(u.id) + '\')">Edit</button>' +
            '<button type="button" class="btn btn-outline btn-sm" onclick="managerOpenResetAgentPwModal(\'' + escapeHtml(u.id) + '\', \'' + escapeHtml(unameLabel) + '\')">Reset PW</button>' +
            '<button type="button" class="btn btn-outline btn-sm" onclick="managerToggleAgentActive(\'' + escapeHtml(u.id) + '\', ' + (!u.active) + ')">' + (u.active !== false ? "Disable" : "Enable") + '</button>' +
            '<button type="button" class="btn btn-outline btn-sm" style="color:var(--bad);border-color:#fecdca;" onclick="managerDeleteAgent(\'' + escapeHtml(u.id) + '\', \'' + escapeHtml(u.full_name || unameLabel) + '\')">Delete</button>' +
          '</div>' +
        '</td>' +
      '</tr>';
  }
  body.innerHTML = html || '<tr><td colspan="7" class="muted">No agents found.</td></tr>';
}

function openManagerAddAgentModal() {
  openPopup(
    '<h3 style="margin-bottom:4px;">Add Verification Agent Account</h3>' +
    '<p class="small muted">Create a new Verification Agent account using Username &amp; Password only (no email needed).</p>' +
    '<form class="mt" novalidate onsubmit="submitManagerAddAgent(event)">' +
      '<div class="grid-3">' +
        '<div class="field"><label for="mgr-modal-ag-fname">First Name</label><input id="mgr-modal-ag-fname" type="text" placeholder="Juan" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" /></div>' +
        '<div class="field"><label for="mgr-modal-ag-mname">Middle Name <span class="muted">(Optional)</span></label><input id="mgr-modal-ag-mname" type="text" placeholder="Optional" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" /></div>' +
        '<div class="field"><label for="mgr-modal-ag-lname">Last Name</label><input id="mgr-modal-ag-lname" type="text" placeholder="Dela Cruz" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" /></div>' +
      '</div>' +
      '<div class="grid-2">' +
        '<div class="field"><label for="mgr-modal-ag-username">Agent Username</label><input id="mgr-modal-ag-username" type="text" minlength="3" maxlength="30" placeholder="agent_juan" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" /></div>' +
        '<div class="field"><label for="mgr-modal-ag-pass">Password</label><input id="mgr-modal-ag-pass" type="password" data-pw-check="1" placeholder="Strong password (min 8 chars)" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" /></div>' +
      '</div>' +
      '<div class="row mt-big" style="justify-content:flex-end; gap:8px;">' +
        '<button type="submit" id="btn-mgr-add-agent" class="btn btn-red">+ Create Agent Account</button>' +
      '</div>' +
    '</form>',
    { wide: true, showCloseX: true, closeOnBackdrop: true }
  );
}

async function submitManagerAddAgent(event) {
  event.preventDefault();
  if (typeof clearAllFieldErrors === "function") clearAllFieldErrors();
  var fname = (document.getElementById("mgr-modal-ag-fname").value || "").trim();
  var mname = (document.getElementById("mgr-modal-ag-mname").value || "").trim();
  var lname = (document.getElementById("mgr-modal-ag-lname").value || "").trim();
  var username = (document.getElementById("mgr-modal-ag-username").value || "").trim().replace(/^@/, "");
  var pass = (document.getElementById("mgr-modal-ag-pass").value || "").trim();

  var cleanMid = (mname && mname.toUpperCase() !== "N/A") ? mname : "";
  var fChk = validatePersonName(fname, "First Name", false, false);
  var mChk = validatePersonName(cleanMid, "Middle Name", false, true);
  var lChk = validatePersonName(lname, "Last Name", false, false);
  var hasErr = false;
  if (!fChk.valid) { setFieldError("mgr-modal-ag-fname", fChk.message); hasErr = true; }
  if (!mChk.valid) { setFieldError("mgr-modal-ag-mname", mChk.message); hasErr = true; }
  if (!lChk.valid) { setFieldError("mgr-modal-ag-lname", lChk.message); hasErr = true; }
  if (!isValidUsername(username)) {
    setFieldError("mgr-modal-ag-username", "Username must be 3-30 characters using letters, numbers, dots (.), or underscores (_).");
    hasErr = true;
  }
  if (!isStrongPassword(pass)) {
    setFieldError("mgr-modal-ag-pass", PASSWORD_REQUIREMENT_TEXT);
    hasErr = true;
  }
  if (hasErr) return;

  var fullName = [fname, cleanMid, lname].filter(Boolean).join(" ");
  var btn = document.getElementById("btn-mgr-add-agent");
  btn.disabled = true;
  btn.textContent = "Creating...";
  try {
    await dbCreateUserAccount(fullName, null, pass, "agent", username);
    if (currentManager) {
      await dbAddLog(getStaffIdentifier(currentManager), "Manager created Agent account: @" + username);
    }
    closePopup();
    await refreshManagerData();
    showAlert("Agent Created", "Agent account for <b>" + escapeHtml(fullName) + "</b> (@" + escapeHtml(username) + ") is ready.", "good");
  } catch (err) {
    var msg = err.message || "Could not create Agent account.";
    if (msg.toLowerCase().indexOf("username") !== -1) setFieldError("mgr-modal-ag-username", msg);
    else setFieldError("mgr-modal-ag-pass", msg);
    btn.disabled = false;
    btn.textContent = "+ Create Agent Account";
  }
}

function openManagerEditAgentModal(userId) {
  var u = mgrUsers.find(function (x) { return x.id === userId; });
  if (!u) return;
  openPopup(
    '<h3 style="margin-bottom:6px;">Edit Agent (@' + escapeHtml(u.username || u.full_name) + ')</h3>' +
    '<form class="mt" novalidate onsubmit="submitManagerEditAgent(event, \'' + escapeHtml(u.id) + '\')">' +
      '<div class="field"><label for="mgr-edit-ag-name">Full Name</label><input id="mgr-edit-ag-name" type="text" value="' + escapeHtml(u.full_name || "") + '" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" /></div>' +
      '<div class="field"><label for="mgr-edit-ag-user">Username</label><input id="mgr-edit-ag-user" type="text" minlength="3" maxlength="30" value="' + escapeHtml(u.username || "") + '" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" /></div>' +
      '<div class="field"><label for="mgr-edit-ag-pw">New Password (Optional - leave blank to keep current)</label><input id="mgr-edit-ag-pw" type="password" data-pw-check="1" placeholder="Leave blank if unchanged" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" /></div>' +
      '<div class="row mt-big" style="justify-content:flex-end; gap:8px;">' +
        '<button type="submit" id="btn-mgr-edit-agent" class="btn btn-red">Save Changes</button>' +
      '</div>' +
    '</form>',
    { showCloseX: true, closeOnBackdrop: true }
  );
}

async function submitManagerEditAgent(event, userId) {
  event.preventDefault();
  if (typeof clearAllFieldErrors === "function") clearAllFieldErrors();
  var fullName = (document.getElementById("mgr-edit-ag-name").value || "").trim();
  var username = (document.getElementById("mgr-edit-ag-user").value || "").trim().replace(/^@/, "");
  var pw = (document.getElementById("mgr-edit-ag-pw").value || "").trim();
  var nChk = validatePersonName(fullName, "Full Name", false, false);
  var hasErr = false;
  if (!nChk.valid) { setFieldError("mgr-edit-ag-name", nChk.message); hasErr = true; }
  if (!isValidUsername(username)) {
    setFieldError("mgr-edit-ag-user", "Username must be 3-30 characters using letters, numbers, dots (.), or underscores (_).");
    hasErr = true;
  }
  if (pw && !isStrongPassword(pw)) { setFieldError("mgr-edit-ag-pw", PASSWORD_REQUIREMENT_TEXT); hasErr = true; }
  if (hasErr) return;

  var changes = { full_name: fullName, username: username };
  if (pw) changes.new_password = pw;
  var btn = document.getElementById("btn-mgr-edit-agent");
  btn.disabled = true;
  btn.textContent = "Saving...";
  try {
    await dbAdminUpdateStaffAccount(userId, changes);
    if (currentManager) await dbAddLog(getStaffIdentifier(currentManager), "Manager updated Agent @" + username);
    closePopup();
    await refreshManagerData();
    showAlert("Agent Updated", "Updated Agent @" + escapeHtml(username) + ".", "good");
  } catch (err) {
    var msg = err.message || "Could not update Agent.";
    if (msg.toLowerCase().indexOf("reuse") !== -1 || msg.toLowerCase().indexOf("password") !== -1) setFieldError("mgr-edit-ag-pw", msg);
    else setFieldError("mgr-edit-ag-user", msg);
    btn.disabled = false;
    btn.textContent = "Save Changes";
  }
}

function managerOpenResetAgentPwModal(userId, unameLabel) {
  window._mgrResetAgentId = userId;
  window._mgrResetAgentLabel = unameLabel;
  openPopup(
    '<h3>Reset Agent Password</h3>' +
    '<p class="small muted mt">Set a new sign-in password for <b>' + escapeHtml(unameLabel) + '</b>.</p>' +
    '<div class="field mt"><label for="mgr-reset-ag-pw">New Password</label><input id="mgr-reset-ag-pw" type="password" data-pw-check="1" placeholder="Enter strong password" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" /></div>' +
    '<div class="row mt-big" style="justify-content:flex-end; gap:8px;">' +
      '<button type="button" class="btn btn-red" onclick="managerConfirmResetAgentPw()">Update Password</button>' +
    '</div>',
    { showCloseX: true, closeOnBackdrop: true }
  );
}

async function managerConfirmResetAgentPw() {
  if (typeof clearFieldError === "function") clearFieldError("mgr-reset-ag-pw");
  var newPw = (document.getElementById("mgr-reset-ag-pw").value || "").trim();
  if (!isStrongPassword(newPw)) {
    setFieldError("mgr-reset-ag-pw", PASSWORD_REQUIREMENT_TEXT);
    return;
  }
  try {
    await dbAdminResetUserPassword(window._mgrResetAgentId, newPw);
    if (currentManager) await dbAddLog(getStaffIdentifier(currentManager), "Manager reset password for " + window._mgrResetAgentLabel);
    closePopup();
    await refreshManagerData();
    showAlert("Password Updated", "Updated password for " + escapeHtml(window._mgrResetAgentLabel) + ".", "good");
  } catch (err) {
    setFieldError("mgr-reset-ag-pw", err.message || "Could not reset password.");
  }
}

async function managerToggleAgentActive(userId, nextState) {
  if (!nextState && currentManager && userId === currentManager.id) {
    showAlert("Action Blocked", "You cannot disable your own active account.", "warn");
    return;
  }
  try {
    await dbUpdateUser(userId, { active: nextState });
    if (currentManager) await dbAddLog(getStaffIdentifier(currentManager), (nextState ? "Enabled" : "Disabled") + " Agent " + userId);
    await refreshManagerData();
  } catch (err) {
    showAlert("Update Failed", err.message || "Could not update agent status.", "bad");
  }
}

function managerDeleteAgent(userId, label) {
  openConfirmPopup(
    "Delete Agent Account?",
    "Permanently delete Agent <b>" + escapeHtml(label) + "</b>? This cannot be undone.",
    "Delete Agent",
    async function () {
      try {
        await dbDeleteUserAccount(userId);
        await refreshManagerData();
        showAlert("Agent Deleted", escapeHtml(label) + " has been removed.", "good");
      } catch (err) {
        showAlert("Delete Failed", err.message || "Could not delete agent.", "bad");
      }
    },
    true
  );
}

async function approveAgentApplicationLink(code, button) {
  if (button) button.disabled = true;
  try {
    await dbActivateAgentLink(code);
    await renderManagerLinks();
  } catch (e) {
    showAlert("Could not approve link", "Please try again.");
    if (button) button.disabled = false;
  }
}

async function renderManagerLinks() {
  var body = document.getElementById("mgr-links-body");
  if (!body) return;
  try {
    var links = await dbListAgentLinks();
    if (!links.length) {
      body.innerHTML = '<tr><td colspan="5" class="muted">No requests or registration links yet.</td></tr>';
      return;
    }
    body.innerHTML = links.map(function(l) {
      var invite = String(l.code || "").startsWith("INV-");
      var agent = mgrUsers.find(function(u) {return u.role === "agent" && agentOwnsLink(l,u);});
      var label = invite ? "Agent registration" : "Personal application link";
      var status = invite ? (l.active ? "Ready" : "Used") : (l.active ? "Active" : "Waiting for approval");
      var action = "";
      if (!invite && !l.active) {
        action = '<button type="button" class="btn btn-red btn-sm" data-code="' + escapeHtml(l.code) + '" onclick="approveAgentApplicationLink(this.dataset.code,this)">Approve Link</button>';
      } else if (l.active) {
        var url = getSiteBaseUrl() + (invite ? "/agent-register.html?invite=" : "/apply.html?agent=") + encodeURIComponent(l.code);
        action = '<button type="button" class="btn btn-outline btn-sm" data-url="' + escapeHtml(url) + '" onclick="navigator.clipboard.writeText(this.dataset.url).then(function(){showAlert(\'Copied\',\'Link copied.\')})">Copy Link</button>';
      }
      return '<tr><td>' + label + '</td><td><span class="badge ' + (l.active ? "badge-green" : "badge-yellow") + '">' + status + '</span></td><td>' + escapeHtml(agent ? agent.full_name : (l.agent_name || l.agent_email || "Manager")) + '</td><td>' + action + '</td><td>' + formatDate(l.created_at) + '</td></tr>';
    }).join("");
  } catch (e) { body.innerHTML = '<tr><td colspan="5">Unable to load links. Please refresh.</td></tr>'; }
}

// ===== Agents → Referral links =====
var referralLinksPage = 0;
var REFERRAL_PAGE_SIZE = 10;

function changeReferralLinksPage(step) {
  referralLinksPage += step;
  renderReferralLinksTab();
}

async function renderReferralLinksTab() {
  var body = document.getElementById("mgr-referral-links-body");
  if (!body) return;
  try {
    var res = await securedContent("agent/referral-links");
    var links = (res && res.data) || [];
    if (!links.length) {
      body.innerHTML = '<tr><td colspan="5" class="muted">No referral links yet. Agents can request a personal application link from their workspace.</td></tr>';
      setSimplePager("mgr-ref", 0, 0, REFERRAL_PAGE_SIZE);
      return;
    }
    referralLinksPage = setSimplePager("mgr-ref", referralLinksPage, links.length, REFERRAL_PAGE_SIZE);
    var start = referralLinksPage * REFERRAL_PAGE_SIZE;
    body.innerHTML = links.slice(start, start + REFERRAL_PAGE_SIZE).map(function(l) {
      var agent = mgrUsers.find(function(u) { return u.role === "agent" && agentOwnsLink(l, u); });
      var apps = mgrApps.filter(function(a) { return a.agent_link_code === l.code; });
      var customers = apps.slice(0, 5).map(function(a) {
        return '<div>' + escapeHtml(a.full_name || a.customer_name || "Customer") + ' ' + statusBadge(a.status) + '</div>';
      }).join("");
      if (apps.length > 5) customers += '<div class="muted small">and ' + (apps.length - 5) + ' more</div>';
      if (!apps.length) customers = '<span class="muted small">No applications yet</span>';
      var linkState = l.active ? "" : ' <span class="badge badge-yellow">Waiting for approval</span>';
      return '<tr><td>' + escapeHtml(agent ? agent.full_name : (l.agent_name || l.agent_email || "Agent")) + '</td>' +
        '<td><code>' + escapeHtml(l.code) + '</code>' + linkState + '</td>' +
        '<td>' + formatDate(l.created_at) + '</td>' +
        '<td><span class="badge badge-blue">' + apps.length + '</span></td>' +
        '<td>' + customers + '</td></tr>';
    }).join("");
  } catch (e) { body.innerHTML = '<tr><td colspan="5">Unable to load referral links. Please refresh.</td></tr>'; }
}

// Shared Previous/Next pager for simple tables. Returns the page number kept in range.
function setSimplePager(prefix, page, total, size) {
  var pages = Math.max(1, Math.ceil(total / size));
  page = Math.min(Math.max(0, page), pages - 1);
  var label = document.getElementById(prefix + "-page");
  var prev = document.getElementById(prefix + "-prev");
  var next = document.getElementById(prefix + "-next");
  if (label) label.textContent = total ? "Page " + (page + 1) + " of " + pages + " · " + total + " total" : "";
  if (prev) prev.disabled = page <= 0;
  if (next) next.disabled = page >= pages - 1;
  return page;
}

// ===== Agents → Registration links =====
var registrationLinksPage = 0;
var REGISTRATION_PAGE_SIZE = 10;
var REGISTRATION_STATES = {
  sent: ["Sent", "badge-yellow"],
  registered: ["Registered", "badge-green"],
  declined: ["Declined", "badge-red"],
  expired: ["Expired", "badge-gray"],
  revoked: ["Revoked", "badge-gray"]
};

function changeRegistrationLinksPage(step) {
  registrationLinksPage += step;
  renderRegistrationLinksTab();
}

async function submitRegistrationLink(event) {
  event.preventDefault();
  var input = document.getElementById("mgr-reg-email");
  var button = document.getElementById("mgr-reg-send");
  var email = input.value.trim().toLowerCase();
  if (!/^[a-z0-9.]+@gmail\.com$/.test(email)) {
    showMsg("mgr-reg-msg", "error", "Enter a valid Gmail address (name@gmail.com).");
    return;
  }
  button.disabled = true;
  showMsg("mgr-reg-msg", "info", "Sending the registration link...");
  try {
    var res = await securedContent("agent/registration-link", { email: email, name: email.split("@")[0] });
    input.value = "";
    if (res && res.emailed) showMsg("mgr-reg-msg", "ok", "Registration link sent to " + email + ".");
    else showMsg("mgr-reg-msg", "warn", "The link was created, but the email could not be sent. Use Resend to try again.");
    registrationLinksPage = 0;
    await renderRegistrationLinksTab();
  } catch (e) {
    showMsg("mgr-reg-msg", "error", e.message || "Could not send the registration link.");
  } finally {
    button.disabled = false;
  }
}

async function resendRegistrationLink(code, button) {
  if (button) button.disabled = true;
  try {
    var res = await securedContent("agent/registration-link/resend", { code: code });
    if (res && res.emailed) showMsg("mgr-reg-msg", "ok", "Registration link sent again.");
    else showMsg("mgr-reg-msg", "warn", "The link was renewed, but the email could not be sent. Try again later.");
    await renderRegistrationLinksTab();
  } catch (e) {
    showMsg("mgr-reg-msg", "error", e.message || "Could not resend the link.");
    if (button) button.disabled = false;
  }
}

function confirmRevokeRegistrationLink(code, email) {
  openConfirmPopup("Revoke this registration link?",
    "The link sent to <b>" + escapeHtml(email) + "</b> will stop working.",
    "Revoke", async function () {
      try {
        await securedContent("agent/registration-link/revoke", { code: code });
        showMsg("mgr-reg-msg", "ok", "Registration link revoked.");
        await renderRegistrationLinksTab();
      } catch (e) {
        showMsg("mgr-reg-msg", "error", e.message || "Could not revoke the link.");
      }
    }, true);
}

async function renderRegistrationLinksTab() {
  var body = document.getElementById("mgr-registration-links-body");
  if (!body) return;
  try {
    var res = await securedContent("agent/registration-links");
    var links = (res && res.data) || [];
    if (!links.length) {
      body.innerHTML = '<tr><td colspan="4" class="muted">No registration links yet. Enter a Gmail address above to invite a new agent.</td></tr>';
      setSimplePager("mgr-reg", 0, 0, REGISTRATION_PAGE_SIZE);
      return;
    }
    registrationLinksPage = setSimplePager("mgr-reg", registrationLinksPage, links.length, REGISTRATION_PAGE_SIZE);
    var start = registrationLinksPage * REGISTRATION_PAGE_SIZE;
    body.innerHTML = links.slice(start, start + REGISTRATION_PAGE_SIZE).map(function(l) {
      var state = REGISTRATION_STATES[l.state] || [l.state || "Unknown", "badge-gray"];
      var status = '<span class="badge ' + state[1] + '">' + state[0] + '</span>';
      if (l.state === "declined" && l.decline_reason) {
        status += '<div class="small muted" style="margin-top:4px">' + escapeHtml(l.decline_reason) + '</div>';
      }
      var actions = '<span class="muted small">-</span>';
      if (l.state === "sent") {
        actions = '<button type="button" class="btn btn-outline btn-sm" data-code="' + escapeHtml(l.code) + '" onclick="resendRegistrationLink(this.dataset.code, this)">Resend</button> ' +
          '<button type="button" class="btn btn-outline btn-sm" style="color:var(--bad);border-color:#fecdca;" data-code="' + escapeHtml(l.code) + '" data-email="' + escapeHtml(l.invited_email || "") + '" onclick="confirmRevokeRegistrationLink(this.dataset.code, this.dataset.email)">Revoke</button>';
      }
      return '<tr><td>' + escapeHtml(l.invited_email || "-") + '</td><td>' + formatDate(l.created_at) + '</td><td>' + status + '</td><td>' + actions + '</td></tr>';
    }).join("");
  } catch (e) { body.innerHTML = '<tr><td colspan="4">Unable to load registration links. Please refresh.</td></tr>'; }
}

function ensureFourSlides(slides, fallbackSlides) {
  var arr = (slides || []).slice();
  var fb = fallbackSlides || [];
  var out = [];
  for (var i = 0; i < 4; i++) {
    var cur = arr[i] || fb[i] || {};
    out.push({ image: String(cur.image || "").trim() });
  }
  return out;
}

var _cmsBucketRefreshPromise = null;
var _cmsInitialBucketSynced = false;

async function refreshCmsWebsiteAssetsFromBucket() {
  if (_cmsBucketRefreshPromise) return _cmsBucketRefreshPromise;
  if (typeof dbSyncLiveSettingsAndContent !== "function") return;
  _cmsBucketRefreshPromise = (async function () {
    try {
      await dbSyncLiveSettingsAndContent();
      _cmsInitialBucketSynced = true;
      loadAllCmsEditors(true);
    } catch (e) {
    } finally {
      _cmsBucketRefreshPromise = null;
    }
  })();
  return _cmsBucketRefreshPromise;
}

function loadAllCmsEditors(skipBucketRefresh) {
  if (!skipBucketRefresh && !_cmsInitialBucketSynced) {
    refreshCmsWebsiteAssetsFromBucket();
  }
  var c = getSiteContent();
  var lib = c.asset_library || DEFAULT_CONTENT.asset_library;
  var countEl = document.getElementById("cms-hero-slide-count");
  var activeCount = Math.min(4, Math.max(1, Number(c.hero_slide_count || 3)));
  if (countEl) {
    countEl.value = String(activeCount);
    countEl.onchange = refreshBannerPreviews;
  }

  c.home_slides = ensureFourSlides(c.home_slides, DEFAULT_CONTENT.hero_slides);
  c.about_slides = ensureFourSlides(c.about_slides, DEFAULT_CONTENT.about_slides);
  renderSlideEditorList("cms-home-slides", "home", c.home_slides, lib.Banners || [], activeCount);
  renderSlideEditorList("cms-about-slides", "about", c.about_slides, lib.Banners || [], activeCount);

  renderMediaAssetsEditor(c);

  document.getElementById("cms-about-lead").value = c.about_lead || "";
  document.getElementById("cms-about-s1").value = c.about_story_1 || "";
  document.getElementById("cms-about-s2").value = c.about_story_2 || "";
  document.getElementById("cms-contact-email").value = c.contact_email || "";
  document.getElementById("cms-contact-phone").value = c.contact_phone || "";
  document.getElementById("cms-contact-addr").value = c.contact_address || "";


  renderFaqEditorRows(c.faqs || []);
  refreshBannerPreviews();
  renderPromotionPreview();
}

function renderSlideEditorList(boxId, prefix, slides, savedBanners, activeCount) {
  var box = document.getElementById(boxId);
  if (!box) return;
  var html = "";
  for (var i = 0; i < slides.length; i++) {
    var s = slides[i];
    var currentImg = s.image || "";
    var allChoices = (savedBanners || []).slice();
    if (currentImg && allChoices.indexOf(currentImg) === -1) allChoices.unshift(currentImg);

    var optionsHtml = '<option value="">- No Banner Selected -</option>';
    for (var b = 0; b < allChoices.length; b++) {
      var path = allChoices[b];
      var label = path.indexOf("data:") === 0 ? ("Uploaded Image #" + (b + 1)) : path;
      var sel = (path === currentImg) ? "selected" : "";
      optionsHtml += '<option value="' + escapeHtml(path) + '" ' + sel + '>' + escapeHtml(label) + '</option>';
    }

    const fieldId = prefix + "-img-" + i;
    html += '<article class="card cms-slide-card" data-banner-slide="' + i + '">' +
      '<div class="row between"><h4>Slide ' + (i + 1) + '</h4><span class="badge" data-banner-status></span></div>' +
      '<label for="' + fieldId + '">Banner image</label>' +
      '<select id="' + fieldId + '" data-published-image="' + escapeHtml(currentImg) +
        '" data-published-count="' + activeCount + '">' + optionsHtml + '</select>' +
      '<p class="small muted" data-banner-empty>No image selected.</p>' +
      '<details class="cms-banner-preview"><summary>Preview banner</summary><div class="cms-banner-previews"><figure><figcaption>Desktop</figcaption><img alt="Desktop banner preview"></figure>' +
      '<figure><figcaption>Mobile</figcaption><img alt="Mobile banner preview"></figure></div></details></article>';
  }
  box.innerHTML = html;
  box.onchange = refreshBannerPreviews;
}


function refreshBannerPreviews() {
  const count = Number(document.getElementById("cms-hero-slide-count")?.value || 3);
  const homeEditor = document.getElementById("cms-home-slides");
  const aboutEditor = document.getElementById("cms-about-slides");
  [homeEditor, aboutEditor].forEach(editor => {
    if (!editor) return;
    editor.querySelectorAll("[data-banner-slide]").forEach(card => {
      const selection = card.querySelector("select");
      const path = selection.value;
      const changed = path !== selection.dataset.publishedImage;
      const enabled = Number(card.dataset.bannerSlide) < count;
      const status = card.querySelector("[data-banner-status]");
      status.textContent = (enabled ? "Included" : "Hidden") + (changed || count !== Number(selection.dataset.publishedCount) ? " · Unsaved" : " · Published settings");
      card.querySelectorAll("img").forEach(image => {
        const url = getImageUrl(path);
        image.hidden = !url;
        if (url) image.src = url;
        else image.removeAttribute("src");
      });
      const emptyEl = card.querySelector("[data-banner-empty]");
      if (emptyEl) emptyEl.hidden = Boolean(path);
      const previewEl = card.querySelector(".cms-banner-preview");
      if (previewEl) previewEl.hidden = !path;
    });
  });
}

function cancelBannerEdits() {
  const homeEditor = document.getElementById("cms-home-slides");
  const aboutEditor = document.getElementById("cms-about-slides");
  const editors = [homeEditor, aboutEditor].filter(Boolean);
  if (editors.length === 0) return;
  const selections = editors[0].querySelectorAll("[data-published-image]");
  if (!selections.length) return;
  document.getElementById("cms-hero-slide-count").value = selections[0].dataset.publishedCount;
  editors.forEach(editor => {
    editor.querySelectorAll("[data-published-image]").forEach(select => {
      select.value = select.dataset.publishedImage;
    });
  });
  const input = document.getElementById("cms-upload-banner-file");
  input.value = "";
  renderLocalBannerPreviews(input);
  refreshBannerPreviews();
  showMsg("cms-banners-msg", "info", "Unsaved banner edits cleared.");
}

function renderLocalBannerPreviews(input) {
  const list = document.getElementById("cms-local-banners");
  list.querySelectorAll("img").forEach(img => URL.revokeObjectURL(img.src));
  list.replaceChildren();
  Array.from(input.files).filter(file => file.type.startsWith("image/")).forEach(file => {
    const figure = document.createElement("figure");
    const image = document.createElement("img");
    const caption = document.createElement("figcaption");
    image.src = URL.createObjectURL(file);
    image.alt = "";
    caption.textContent = file.name;
    figure.append(image, caption);
    list.append(figure);
  });
}

function renderPromotionPreview() {
  const saved = getSiteContent().announcement;
  document.getElementById("promo-current").textContent = saved.active ? saved.headline + " — " + saved.body : "No announcement is published.";
  document.getElementById("promo-preview-title").textContent = document.getElementById("promo-headline").value.trim() || "No headline";
  document.getElementById("promo-preview-body").textContent = document.getElementById("promo-body").value.trim() || "No message";
}

// Smaller "Save" buttons inside a tab: they also save a draft, after asking first.
async function saveCmsEditor(section, messageId, success, save, onSaved) {
  if (!cmsUnlocked) { showMsg(messageId, "error", CMS_LOCK_TEXT); return; }
  openConfirmPopup("Save this draft?", "Customers will not see it until you click Publish changes.", "Save draft", async function () {
    showMsg(messageId, "info", "Saving draft...");
    try {
      await save();
      if (onSaved) onSaved();
      showMsg(messageId, "ok", success + " Click Publish changes when you are ready.");
    } catch (e) {
      showMsg(messageId, "error", (e && e.message) || "The draft could not be saved. Check your connection and try again.");
    }
  });
}



function renderMediaAssetsEditor(c) {
  var lib = c.asset_library || DEFAULT_CONTENT.asset_library;
  var logos = (lib.Logos || ["black-logo-white-mode.png", "white-logo-dark-mode.png"]).slice();

  var logoSelect = document.getElementById("cms-active-logo");
  var logoPrev = document.getElementById("cms-logo-preview");
  if (logoSelect && logoPrev) {
    var activeLogo = c.logo_image || "black-logo-white-mode.png";
    if (logos.indexOf(activeLogo) === -1) logos.unshift(activeLogo);
    logoSelect.innerHTML = logos.map(function (p, idx) {
      var lbl = p.indexOf("data:") === 0 ? ("Uploaded Logo #" + (idx + 1)) : p;
      return '<option value="' + escapeHtml(p) + '" ' + (p === activeLogo ? "selected" : "") + '>' + escapeHtml(lbl) + '</option>';
    }).join("");
    logoPrev.src = getImageUrl(activeLogo);
  }

  var darkLogoSelect = document.getElementById("cms-active-dark-logo");
  var darkLogoPrev = document.getElementById("cms-dark-logo-preview");
  if (darkLogoSelect && darkLogoPrev) {
    var activeDarkLogo = c.dark_logo_image || "white-logo-dark-mode.png";
    if (logos.indexOf(activeDarkLogo) === -1) logos.push(activeDarkLogo);
    darkLogoSelect.innerHTML = logos.map(function (p, idx) {
      var lbl = p.indexOf("data:") === 0 ? ("Uploaded Logo #" + (idx + 1)) : p;
      return '<option value="' + escapeHtml(p) + '" ' + (p === activeDarkLogo ? "selected" : "") + '>' + escapeHtml(lbl) + '</option>';
    }).join("");
    darkLogoPrev.src = getImageUrl(activeDarkLogo);
  }

  renderAssetCheckboxGallery("cms-clients-gallery", "client", lib.Clients || [], c.client_images || []);
  renderAssetCheckboxGallery("cms-vehicles-gallery", "vehicle", lib.Vehicles || [], c.vehicle_images || []);
  renderAssetCheckboxGallery("cms-permits-gallery", "permit", lib.Permits || [], c.permit_images || []);
}

function renderAssetCheckboxGallery(boxId, groupName, allSaved, activeList) {
  var box = document.getElementById(boxId);
  if (!box) return;
  var merged = (allSaved || []).slice();
  for (var i = 0; i < (activeList || []).length; i++) {
    if (merged.indexOf(activeList[i]) === -1) merged.push(activeList[i]);
  }
  var html = "";
  for (var j = 0; j < merged.length; j++) {
    var path = merged[j];
    var checked = (activeList || []).indexOf(path) !== -1 ? "checked" : "";
    html +=
      '<label class="card" style="display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; padding:10px; cursor:pointer; margin:0; text-align:center;">' +
        '<img src="' + escapeHtml(getImageUrl(path)) + '" onerror="imageFallback(this, \'' + escapeHtml(path) + '\')" alt="Picture ' + (j + 1) + '" style="width:100%; height:72px; object-fit:contain; border:1px solid var(--line); border-radius:6px; background:#fff; padding:4px" />' +
        '<input type="checkbox" name="cms-asset-' + groupName + '" value="' + escapeHtml(path) + '" ' + checked + ' style="width:18px; height:18px" />' +
      '</label>';
  }
  box.innerHTML = html;
}

function toggleAllCmsAssets(groupName) {
  var boxes = document.querySelectorAll('input[name="cms-asset-' + groupName + '"]');
  if (!boxes || boxes.length === 0) return;
  var allChecked = true;
  for (var i = 0; i < boxes.length; i++) {
    if (!boxes[i].checked) {
      allChecked = false;
      break;
    }
  }
  for (var j = 0; j < boxes.length; j++) {
    boxes[j].checked = !allChecked;
  }
}

async function uploadNewBucketAsset(category, fileInputId, msgId) {
  var inp = document.getElementById(fileInputId);
  var files = inp && inp.files ? Array.from(inp.files) : [];
  if (!files.length) {
    showMsg(msgId, "error", "Please choose an image file from your computer first.");
    return;
  }
  try {
    var c = getSiteContent();
    var uploaded = 0;
    for (var file of files) {
    showMsg(msgId, "info", "Uploading image " + (uploaded + 1) + " of " + files.length + "...");
    var savedPath = await dbUploadWebsiteAsset(file, category);
    uploaded++;
    if (category === "Banners") {
      var slots = ensureFourSlides(c.home_slides, DEFAULT_CONTENT.hero_slides);
      var assigned = false;
      for (var sIdx = 0; sIdx < Math.min(4, Number(c.hero_slide_count || 3)); sIdx++) {
        if (!slots[sIdx].image) {
          slots[sIdx].image = savedPath;
          assigned = true;
          break;
        }
      }
      if (assigned) c.home_slides = slots;
    } else if (category === "Logos") {
      c.logo_image = savedPath;
    } else if (category === "Clients") {
      c.client_images = c.client_images || [];
      if (c.client_images.indexOf(savedPath) === -1) c.client_images.push(savedPath);
    } else if (category === "Vehicles") {
      c.vehicle_images = c.vehicle_images || [];
      if (c.vehicle_images.indexOf(savedPath) === -1) c.vehicle_images.push(savedPath);
    } else if (category === "Permits") {
      c.permit_images = c.permit_images || [];
      if (c.permit_images.indexOf(savedPath) === -1) c.permit_images.push(savedPath);
    }
    saveSiteContent(c);
    if (typeof dbSaveLiveWebsiteContent === "function") {
      await dbSaveLiveWebsiteContent(getWebsiteContent());
    }
    }
    inp.value = "";
    if (category === "Banners") renderLocalBannerPreviews(inp);
    loadAllCmsEditors();
    showMsg(msgId, "ok", uploaded + " image(s) uploaded. Ready to select and preview.");
  } catch (e) {
    loadAllCmsEditors();
    showMsg(msgId, "error", "Upload stopped. Images already uploaded are saved. Please try again.");
  }
}

async function saveMediaAssetsCms() {
  var c = getSiteContent();
  var logoSel = document.getElementById("cms-active-logo");
  var darkLogoSel = document.getElementById("cms-active-dark-logo");
  if (logoSel && logoSel.value) c.logo_image = logoSel.value;
  if (darkLogoSel && darkLogoSel.value) c.dark_logo_image = darkLogoSel.value;

  c.client_images = getCheckedAssetValues("client");
  c.vehicle_images = getCheckedAssetValues("vehicle");
  c.permit_images = getCheckedAssetValues("permit");

  saveSiteContent(c);
  try {
    if (typeof dbSaveLiveWebsiteContent === "function") {
      await dbSaveLiveWebsiteContent(getWebsiteContent());
    }
    loadPageImages();
    dbAddLog(getStaffIdentifier(currentManager), "Updated active Logos, Clients, Vehicles and Permits in Website Content (CMS)");
    showMsg("cms-assets-msg", "ok", "Active Website Assets saved to Supabase! Click 'Preview Live Website' above to view.");
  } catch (e) {
    showMsg("cms-assets-msg", "error", "Could not save assets to Supabase: " + (e.message || e));
  }
}

function getCheckedAssetValues(groupName) {
  var boxes = document.querySelectorAll('input[name="cms-asset-' + groupName + '"]:checked');
  var out = [];
  for (var i = 0; i < boxes.length; i++) out.push(boxes[i].value);
  return out;
}

async function saveBannersCms() {
  const count = Number(document.getElementById("cms-hero-slide-count").value);
  const slides = prefix => Array.from({length: 4}, (_, index) => ({
    image: document.getElementById(prefix + "-img-" + index).value.trim()
  }));
  await saveCmsEditor("tab-cms-home", "cms-banners-msg", "Banner settings saved.", async () => {
    const content = getWebsiteContent();
    const heroSlides = slides("home");
    const aboutSlides = slides("about");
    const mergeSlides = (existing, selections) => selections.map((slide, i) => ({...existing?.[i], ...slide}));
    await saveWebsiteContent({...content, hero_slide_count: count,
      hero_slides: mergeSlides(content.hero_slides, heroSlides),
      about_slides: mergeSlides(content.about_slides, aboutSlides)});
    dbAddLog(getStaffIdentifier(currentManager), "Updated homepage and About banner settings");
  }, () => {
    document.querySelectorAll("#cms-home-slides [data-published-image], #cms-about-slides [data-published-image]").forEach(select => {
      select.dataset.publishedImage = select.value;
      select.dataset.publishedCount = String(count);
    });
    refreshBannerPreviews();
  });
}

async function saveAboutCms() {
  const value = id => document.getElementById("cms-" + id).value.trim();
  await saveCmsEditor("tab-cms-about", "cms-about-msg", "Company and contact information saved.", async () => {
    const content = getWebsiteContent();
    await saveWebsiteContent({...content,
      about: {...content.about, mission: value("about-lead"), story: value("about-s1"), story2: value("about-s2")},
      contact_email: value("contact-email"), contact_phone: value("contact-phone"), contact_address: value("contact-addr")});
    dbAddLog(getStaffIdentifier(currentManager), "Updated company and contact information");
  });
}

var currentEditingFaqs = [];

function renderFaqEditorRows(faqs) {
  currentEditingFaqs = faqs.slice();
  var box = document.getElementById("cms-faqs-list");
  var html = "";
  for (var i = 0; i < currentEditingFaqs.length; i++) {
    html +=
      '<div class="card" style="margin-bottom:10px; background:var(--soft)">' +
        '<div class="field"><label>Question #' + (i + 1) + '</label><input id="faq-q-' + i + '" type="text" value="' + escapeHtml(currentEditingFaqs[i].q) + '" /></div>' +
        '<div class="field"><label>Answer</label><textarea id="faq-a-' + i + '" rows="2">' + escapeHtml(currentEditingFaqs[i].a) + '</textarea></div>' +
      '</div>';
  }
  box.innerHTML = html;
}

function addFaqCmsRow() {
  syncFaqInputs();
  currentEditingFaqs.push({ q: "New Question?", a: "Write the answer here." });
  renderFaqEditorRows(currentEditingFaqs);
}

function syncFaqInputs() {
  for (var i = 0; i < currentEditingFaqs.length; i++) {
    var qEl = document.getElementById("faq-q-" + i);
    var aEl = document.getElementById("faq-a-" + i);
    if (qEl && aEl) {
      currentEditingFaqs[i].q = qEl.value.trim();
      currentEditingFaqs[i].a = aEl.value.trim();
    }
  }
}

async function saveFaqsCms() {
  syncFaqInputs();
  await saveCmsEditor("tab-cms-home", "cms-faqs-msg", "FAQs saved.", async () => {
    await saveWebsiteContent({...getWebsiteContent(),
      faqs: currentEditingFaqs.filter(item => item.q !== "")});
    dbAddLog(getStaffIdentifier(currentManager), "Updated website FAQs");
  });
}

function togglePromoTarget() {
  var t = document.getElementById("promo-target").value;
  var wrap = document.getElementById("promo-test-email-wrap");
  if (wrap) wrap.style.display = (t === "test") ? "block" : "none";
}

async function clearSiteAnnouncement() {
  var c = getSiteContent();
  c.announcement = { active: false, headline: "", body: "" };
  await saveSiteContent(c);
  if (typeof dbSaveLiveWebsiteContent === "function") {
    try { await dbSaveLiveWebsiteContent(getWebsiteContent()); } catch (e) {}
  }
  if (currentManager) dbAddLog(getStaffIdentifier(currentManager), "Cleared public website announcement banner");
  showMsg("promo-msg", "ok", "Public website announcement banner has been cleared.");
  renderPromotionPreview();
}

function renderMgrRecentActivities() {
  const agents = mgrUsers.filter(user => user.role === "agent").slice(0, 5).map(user => {
    const assigned = mgrApps.filter(app => isAssignedToStaff(app.assigned_agent, user));
    return {
      title: user.full_name || user.username || "Agent",
      detail: assigned.length + (assigned.length === 1 ? " assigned application" : " assigned applications"),
      action: () => openManagerAgentWorkload(user)
    };
  });
  const references = new Map();
  mgrApps.forEach(app => {
    const ref = app.reference_no || app.ref_no;
    if (ref) references.set(ref, references.has(ref) ? null : app);
  });
  const logs = mgrLogs.slice(0, 5).map(log => {
    const description = String(log.action || "Operational activity");
    const matches = [...new Set(description.match(/[\w-]+/g) || [])].filter(token => references.get(token));
    const ref = matches.length === 1 ? matches[0] : "";
    const app = references.get(ref);
    return {
      title: overviewActivityTitle(description.split(" (")[0]),
      detail: ref ? "Application " + ref : "",
      metadata: [log.actor_username && "@" + log.actor_username, log.created_at && formatDate(log.created_at)].filter(Boolean),
      action: app ? () => openMgrAppModal(app.id) : null
    };
  });
  overviewList("mgr-overview-workload", agents, "No agent accounts are available.");
  overviewList("mgr-overview-activity", logs, "No recent activity entries are available.");
}

function renderMgrAssignedTrend() {
  const box = document.getElementById("chart-mgr-assigned-trend");
  if (!box) return;
  const today = overviewDateKey(Date.now());
  const days = new Map(Array.from({length: 14}, (_, i) => [shiftOverviewDate(today, i - 13), 0]));
  mgrApps.forEach(app => {
    if (!app.assigned_at) return;
    const day = overviewDateKey(app.assigned_at);
    if (days.has(day)) days.set(day, days.get(day) + 1);
  });
  const rows = Array.from(days, ([date, value]) => ({
    label: date.slice(5).replace("-", "/"),
    value,
    color: "#087da5"
  }));
  overviewChart(box, rows, "No assignments in the past 14 days.", true);
}

function setMgrReportSubTab(subTab) {
  activeMgrReportTab = subTab || "apps";
  var tabs = ["apps", "agents"];
  for (var i = 0; i < tabs.length; i++) {
    var b = document.getElementById("rep-sub-" + tabs[i]);
    if (b) b.classList.toggle("active", tabs[i] === activeMgrReportTab);
  }
  populateMgrReportFilters();
  renderMgrReport();
}

function populateMgrReportFilters() {
  var sel = document.getElementById("rep-filter-status");
  if (!sel) return;
  if (activeMgrReportTab === "agents") {
    sel.innerHTML =
      '<option value="all">All Agents</option>' +
      '<option value="active">Active Only</option>' +
      '<option value="inactive">Disabled Only</option>';
    return;
  }
  sel.innerHTML =
    '<option value="all">All Statuses</option>' +
    '<option value="Pending Review">Pending Review</option>' +
    '<option value="Under Agent Review">Under Agent Review</option>' +
    '<option value="Encoding">Encoding</option>' +
    '<option value="Approved">Approved</option>' +
    '<option value="Rejected">Rejected</option>';
}

function onMgrReportTimeframeChange() {
  var tfEl = document.getElementById("rep-timeframe");
  var tf = tfEl ? tfEl.value : "all";
  var dw = document.getElementById("rep-date-wrap");
  var ww = document.getElementById("rep-week-wrap");
  var mw = document.getElementById("rep-month-wrap");
  if (dw) dw.classList.toggle("hidden", tf !== "daily");
  if (ww) ww.classList.toggle("hidden", tf !== "weekly");
  if (mw) mw.classList.toggle("hidden", tf !== "monthly");
  document.getElementById("rep-year-wrap").classList.toggle("hidden", tf !== "yearly");
  var today = getLocalTodayIso();
  var currentMonth = today.slice(0, 7);
  var currentWeek = getLocalWeekIso();
  var dateEl = document.getElementById("rep-date");
  var weekEl = document.getElementById("rep-week");
  var monthEl = document.getElementById("rep-month");
  if (dateEl) dateEl.max = today;
  if (weekEl) weekEl.max = currentWeek;
  if (monthEl) monthEl.max = currentMonth;
  if (tf === "yearly" && !document.getElementById("rep-year").value) {
    document.getElementById("rep-year").value = today.slice(0, 4);
  }
  renderMgrReport();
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

function getMgrReportData() {
  var tfEl = document.getElementById("rep-timeframe");
  var dEl = document.getElementById("rep-date");
  var mEl = document.getElementById("rep-month");
  var fEl = document.getElementById("rep-filter-status");
  var sEl = document.getElementById("rep-search");
  var tfMode = tfEl ? tfEl.value : "all";
  var exactDate = dEl ? dEl.value : "";
  var monthStr = mEl ? mEl.value : "";
  var weekStr = document.getElementById("rep-week") ? document.getElementById("rep-week").value : "";
  var filterVal = fEl ? fEl.value : "all";
  var searchQuery = sEl ? sEl.value.trim().toLowerCase() : "";
  var tfLabel = getReportTimeframeLabel(tfMode, exactDate, monthStr, weekStr);

  if (activeMgrReportTab === "agents") {
    var agents = (mgrUsers || []).filter(function (u) {
      if (u.role !== "agent") return false;
      if (filterVal === "active" && u.active === false) return false;
      if (filterVal === "inactive" && u.active !== false) return false;
      return true;
    });
    var scopedApps = mgrApps.filter(function (a) {
      return matchesReportTimeframeValue(a.created_at, tfMode, exactDate, monthStr, weekStr);
    });
    var agentSlices = agents.map(function (ag, idx) {
      var palette = ["#2563eb", "#15803d", "#d97706", "#c8102e", "#0284c7", "#7c3aed"];
      var count = scopedApps.filter(function (a) { return isAssignedToStaff(a.assigned_agent, ag); }).length;
      return {
        label: ag.full_name || ("@" + ag.username),
        value: count,
        color: palette[idx % palette.length]
      };
    });
    var agentRows = agents.map(function (ag) {
      var mine = scopedApps.filter(function (a) { return isAssignedToStaff(a.assigned_agent, ag); });
      return {
        agent: ag,
        mine: mine,
        row: [
          ag.full_name || "-",
          "@" + (ag.username || "-"),
          ag.active === false ? "Disabled" : "Active",
          String(mine.length),
          String(mine.filter(function (a) { return a.status === "Approved"; }).length),
          String(mine.filter(function (a) { return a.status === "Rejected" && a.rejection_level === "minor"; }).length),
          String(mine.filter(function (a) { return a.status === "Rejected" && a.rejection_level === "major"; }).length)
        ]
      };
    });
    if (searchQuery) {
      agentRows = agentRows.filter(function (item) {
        var haystack = [
          item.agent.full_name || "",
          item.agent.username || "",
          item.agent.email || "",
          item.agent.active === false ? "Disabled" : "Active"
        ].join(" ").toLowerCase();
        return haystack.includes(searchQuery);
      });
    }
    return {
      title: "Agent Workload Report",
      timeframeLabel: tfLabel,
      pieTitle: "Assigned Applications by Agent",
      barTitle: "Agent Workload Comparison",
      pieCenter: "Assigned",
      pieSlices: agentRows.map(function (item) { return { label: item.row[0], value: Number(item.row[3]), color: item.row[2] === "Disabled" ? "#64748b" : "#2563eb" }; }),
      barRows: agentRows.map(function (item) { return { label: item.row[0], value: Number(item.row[3]), color: item.row[2] === "Disabled" ? "#64748b" : "#2563eb" }; }),
      columns: ["Agent Name", "Username", "Status", "Assigned", "Approved", "Rejected (Minor)", "Rejected (Major)"],
      rows: agentRows.map(function (item) { return item.row; }),
      badges: []
    };
  }

  var appRows = mgrApps.filter(function (a) {
    if (!matchesReportTimeframeValue(a.created_at, tfMode, exactDate, monthStr)) return false;
    if (filterVal === "all") return true;
    return String(a.status || "") === filterVal;
  });
  if (searchQuery) {
    appRows = appRows.filter(function (a) {
      var haystack = [
        a.reference_no || a.ref_no || "",
        a.full_name || "",
        a.plan_name || "",
        a.city || "",
        a.assigned_agent || "",
        a.status || "",
        formatReportDate(a.created_at)
      ].join(" ").toLowerCase();
      return haystack.includes(searchQuery);
    });
  }
  var statuses = reportApplicationStatuses(appRows);

  return {
    title: "Applications Pipeline Report",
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

function renderMgrReport() {
  renderDashReportView({
    data: getMgrReportData(),
    summaryId: "rep-summary-header",
    pieTitleId: "rep-pie-title",
    barTitleId: "rep-bar-title",
    pieBoxId: "chart-report-pie",
    barBoxId: "chart-report-bars",
    tableWrapId: "report-table-wrap",
    actorLabel: getStaffIdentifier(currentManager)
  });
}

function resetMgrReportFilters() {
  var tfEl = document.getElementById("rep-timeframe");
  var dEl = document.getElementById("rep-date");
  var mEl = document.getElementById("rep-month");
  var fEl = document.getElementById("rep-filter-status");
  var sEl = document.getElementById("rep-search");
  document.getElementById("rep-year").value = getLocalTodayIso().slice(0, 4);
  if (tfEl) tfEl.value = "all";
  if (dEl) dEl.value = getLocalTodayIso();
  if (mEl) mEl.value = getLocalMonthIso();
  if (fEl) fEl.value = "all";
  if (sEl) sEl.value = "";
  onMgrReportTimeframeChange();
}

function exportMgrReportCsv() {
  var data = getMgrReportData();
  exportReportToCsv(data.columns, data.rows, "PIGEM-manager-" + activeMgrReportTab + "-report.csv");
}

function downloadFormattedMgrReport() {
  var data = getMgrReportData();
  exportDashboardReport(data.title, data.timeframeLabel, data.pieSlices, data.columns, data.rows, "PIGEM-manager-" + activeMgrReportTab + "-report.pdf");
}

// ===== Offers (saved and sent through /api/offers) =====
var offersByState = { draft: [], published: [] };
var offersDraftSelection = new Set();

async function loadOffers(state) {
  var res = await securedContent("offers?state=" + state);
  offersByState[state] = (res && res.offers) || [];
  return offersByState[state];
}

function findOffer(offerId) {
  var id = Number(offerId);
  return offersByState.draft.concat(offersByState.published).find(function (o) { return o.id === id; });
}

async function renderOffersDraftTab(skipLoad) {
  var box = document.getElementById("offers-draft-list");
  if (!box) return;
  var toolbar = document.getElementById("offers-draft-toolbar");
  if (toolbar && !toolbar.dataset.initialized) {
    toolbar.innerHTML = '<label>Search<input type="search" id="offers-draft-search" placeholder="Search draft offers..."></label>' +
      '<label>Rows<select id="offers-draft-size"><option value="8">8</option><option value="16">16</option><option value="32">32</option></select></label>' +
      '<div class="ui-toolbar-end" style="display:flex; align-items:center; gap:8px;">' +
        '<label style="display:flex; align-items:center; gap:6px; font-weight:600; cursor:pointer;">' +
          '<input type="checkbox" id="offers-draft-select-all" onchange="toggleOffersDraftSelectAll(this)"> Select all' +
        '</label>' +
        '<span id="offers-draft-selected-count" class="muted small">0 selected</span>' +
        '<button type="button" class="btn btn-outline btn-sm" id="offers-draft-bulk-delete" style="color:var(--bad);border-color:#fecdca;" onclick="confirmDeleteOffers()" disabled>Delete</button>' +
        '<button type="button" class="btn btn-primary btn-sm" id="offers-draft-bulk-publish" onclick="confirmPublishOffers()" disabled>Publish</button>' +
      '</div>';
    toolbar.dataset.initialized = "true";
  }
  if (skipLoad !== true) {
    try { await loadOffers("draft"); } catch (e) {
      box.innerHTML = '<div class="card muted" style="text-align:center; padding:26px">Unable to load offers. Please refresh.</div>';
      return;
    }
  }
  var ids = offersByState.draft.map(function (o) { return o.id; });
  offersDraftSelection.forEach(function (id) { if (ids.indexOf(id) === -1) offersDraftSelection.delete(id); });
  var list = applicationListPage(box, offersByState.draft, function () { renderOffersDraftTab(true); }, {
    toolbar: toolbar,
    search: document.getElementById("offers-draft-search"),
    pageSize: document.getElementById("offers-draft-size"),
    defaultPageSize: 8,
    scope: "draft",
    status: function () { return "draft"; },
    fields: function (o) { return [o.headline, o.body]; }
  });
  if (!list.length) {
    box.innerHTML = '<div class="card muted" style="text-align:center; padding:26px">No draft offers. Click "+ Create Offer" to start.</div>';
  } else {
    box.innerHTML = list.map(function (o) {
      var checked = offersDraftSelection.has(o.id);
      return '<div class="q-card' + (checked ? ' selected' : '') + '"><div class="q-head">' +
        '<label style="display:flex; align-items:flex-start; gap:8px; flex:1; cursor:pointer;">' +
          '<input type="checkbox" class="offer-row-checkbox" value="' + o.id + '"' + (checked ? ' checked' : '') + ' onchange="toggleOffersDraftRowSelection(this)">' +
          '<span><span class="q-name">' + escapeHtml(o.headline) + ' <span class="badge badge-gray">Draft</span></span>' +
          '<span class="q-sub muted small" style="display:block; margin-top:4px">Created ' + escapeHtml(formatDate(o.created_at)) + '</span></span>' +
        '</label>' +
        '<button type="button" class="btn btn-outline btn-sm" onclick="openOfferEditorModal(' + o.id + ')">See details</button>' +
      '</div></div>';
    }).join("");
  }
  updateOffersDraftSelectionUI();
}

function updateOffersDraftSelectionUI() {
  var count = offersDraftSelection.size;
  var countEl = document.getElementById("offers-draft-selected-count");
  if (countEl) countEl.textContent = count + " selected";
  var del = document.getElementById("offers-draft-bulk-delete");
  var pub = document.getElementById("offers-draft-bulk-publish");
  if (del) del.disabled = count === 0;
  if (pub) pub.disabled = count === 0;
  var rows = document.querySelectorAll("#offers-draft-list .offer-row-checkbox");
  var selectAll = document.getElementById("offers-draft-select-all");
  if (selectAll) selectAll.checked = rows.length > 0 && Array.prototype.every.call(rows, function (cb) { return cb.checked; });
}

function toggleOffersDraftSelectAll(checkbox) {
  document.querySelectorAll("#offers-draft-list .offer-row-checkbox").forEach(function (cb) {
    cb.checked = checkbox.checked;
    if (checkbox.checked) offersDraftSelection.add(Number(cb.value));
    else offersDraftSelection.delete(Number(cb.value));
    cb.closest(".q-card")?.classList.toggle("selected", checkbox.checked);
  });
  updateOffersDraftSelectionUI();
}

function toggleOffersDraftRowSelection(checkbox) {
  if (checkbox.checked) offersDraftSelection.add(Number(checkbox.value));
  else offersDraftSelection.delete(Number(checkbox.value));
  checkbox.closest(".q-card")?.classList.toggle("selected", checkbox.checked);
  updateOffersDraftSelectionUI();
}

async function renderOffersPublishedTab(skipLoad) {
  var box = document.getElementById("offers-published-list");
  if (!box) return;
  var toolbar = document.getElementById("offers-published-toolbar");
  if (toolbar && !toolbar.dataset.initialized) {
    toolbar.innerHTML = '<label>Search<input type="search" id="offers-pub-search" placeholder="Search published offers..."></label>' +
      '<label>Rows<select id="offers-pub-size"><option value="8">8</option><option value="16">16</option><option value="32">32</option></select></label>';
    toolbar.dataset.initialized = "true";
  }
  if (skipLoad !== true) {
    try { await loadOffers("published"); } catch (e) {
      box.innerHTML = '<div class="card muted" style="text-align:center; padding:26px">Unable to load offers. Please refresh.</div>';
      return;
    }
  }
  var list = applicationListPage(box, offersByState.published, function () { renderOffersPublishedTab(true); }, {
    toolbar: toolbar,
    search: document.getElementById("offers-pub-search"),
    pageSize: document.getElementById("offers-pub-size"),
    defaultPageSize: 8,
    scope: "published",
    status: function () { return "published"; },
    fields: function (o) { return [o.headline, o.body]; }
  });
  if (!list.length) {
    box.innerHTML = '<div class="card muted" style="text-align:center; padding:26px">No published offers yet.</div>';
    return;
  }
  box.innerHTML = list.map(function (o) {
    return '<div class="q-card"><div class="q-head"><div>' +
      '<div class="q-name">' + escapeHtml(o.headline) + ' <span class="badge badge-green">Published</span></div>' +
      '<div class="q-sub muted small" style="margin-top:4px">Sent ' + escapeHtml(formatDate(o.published_at)) + '</div>' +
      '</div><button type="button" class="btn btn-outline btn-sm" onclick="openOfferEditorModal(' + o.id + ')">See details</button></div></div>';
  }).join("");
}

// "See details": drafts are edited here; published offers are read-only.
function openOfferEditorModal(offerId) {
  var offer = offerId ? findOffer(offerId) : null;
  if (offerId && !offer) return;
  if (offer && offer.state === "published") {
    openPopup(
      '<h3>' + escapeHtml(offer.headline) + '</h3>' +
      '<p class="small muted">Sent ' + escapeHtml(formatDate(offer.published_at)) + '</p>' +
      '<div class="card mt" style="background:var(--soft); padding:16px; white-space:pre-line">' + escapeHtml(offer.body) + '</div>' +
      '<div class="row mt" style="justify-content:flex-end"><button type="button" class="btn btn-primary" onclick="closePopup()">Close</button></div>',
      { wide: true, showCloseX: false, closeOnEscape: true }
    );
    return;
  }
  openPopup(
    '<h3>' + (offer ? "Offer details" : "Create offer") + '</h3>' +
    '<p class="small muted">Published offers are sent to customers who agreed to receive offers, in their account and by Gmail.</p>' +
    '<div class="field mt"><label for="offer-headline">Headline</label><input id="offer-headline" type="text" maxlength="120" value="' + escapeHtml(offer ? offer.headline : "") + '" placeholder="e.g. Free speed upgrade this month" /></div>' +
    '<div class="field"><label for="offer-body">Message</label><textarea id="offer-body" rows="5" maxlength="1000" placeholder="Describe the offer...">' + escapeHtml(offer ? offer.body : "") + '</textarea></div>' +
    '<div id="offer-msg" class="msg"></div>' +
    '<div class="row mt" style="justify-content:flex-end; gap:8px;">' +
      '<button type="button" class="btn btn-outline" onclick="closePopup()">Cancel</button>' +
      '<button type="button" class="btn btn-primary" id="btn-save-offer" onclick="saveOfferFromModal(' + (offer ? offer.id : "null") + ')">Save draft</button>' +
    '</div>',
    { wide: true, showCloseX: false, closeOnEscape: true }
  );
}

async function saveOfferFromModal(offerId) {
  var headline = document.getElementById("offer-headline").value.trim();
  var body = document.getElementById("offer-body").value.trim();
  if (!headline || !body) { showMsg("offer-msg", "error", "Enter a headline and a message."); return; }
  if (/[<>]/.test(headline + body)) { showMsg("offer-msg", "error", "Please remove the < and > characters."); return; }
  var btn = document.getElementById("btn-save-offer");
  btn.disabled = true;
  try {
    var payload = { headline: headline, body: body };
    if (offerId) payload.id = offerId;
    await securedContent("offers", payload);
    closePopup();
    await renderOffersDraftTab();
    showAlert("Saved", "The offer was saved as a draft.", "good");
  } catch (e) {
    showMsg("offer-msg", "error", e.message || "Could not save the offer.");
    btn.disabled = false;
  }
}

async function confirmPublishOffers() {
  var ids = Array.from(offersDraftSelection);
  if (!ids.length) return;
  var customers = 0;
  try {
    var res = await securedContent("offers/count");
    customers = (res && res.customers) || 0;
  } catch (e) {
    showAlert("Could not count customers", escapeHtml(e.message || "Please try again."), "bad");
    return;
  }
  var what = ids.length === 1 ? "the offer" : "these " + ids.length + " offers";
  openConfirmPopup("Publish " + (ids.length === 1 ? "offer" : ids.length + " offers") + "?",
    "This will send " + what + " to all " + customers + " customer account" + (customers === 1 ? "" : "s") + " by Gmail. Continue?",
    "Publish", async function () {
      try {
        await securedContent("offers/publish", { ids: ids });
        offersDraftSelection.clear();
        dbAddLog(getStaffIdentifier(currentManager), "Published " + ids.length + " offer(s)");
        await renderOffersDraftTab();
        showAlert("Published", "The offer was sent to " + customers + " customer account" + (customers === 1 ? "" : "s") + ".", "good");
      } catch (e) {
        showAlert("Could not publish", escapeHtml(e.message || "Please try again."), "bad");
      }
    });
}

function confirmDeleteOffers() {
  var ids = Array.from(offersDraftSelection);
  if (!ids.length) return;
  openConfirmPopup("Delete " + (ids.length === 1 ? "this offer" : ids.length + " offers") + "?",
    "The selected draft offer" + (ids.length === 1 ? " is" : "s are") + " removed. This cannot be undone.",
    "Delete", async function () {
      try {
        await securedContent("offers/delete", { ids: ids });
        offersDraftSelection.clear();
        await renderOffersDraftTab();
      } catch (e) {
        showAlert("Could not delete", escapeHtml(e.message || "Please try again."), "bad");
      }
    }, true);
}

// ===== F-13 CMS Tab Handlers =====

function renderCmsHomeTab() {
  var c = getSiteContent();
  var lib = c.asset_library || DEFAULT_CONTENT.asset_library;

  document.getElementById("cms-home-msg").textContent = "";
  c.home_slides = ensureFourSlides(c.home_slides, DEFAULT_CONTENT.hero_slides);
  renderSlideEditorList("cms-home-slides", "home", c.home_slides, lib.Banners || [], Number(c.hero_slide_count || 3));
  renderContentEditorSection("cms-home-promotions-editor", "promotions", c.promotions || []);
  renderContentEditorSection("cms-home-featured-editor", "announcements", (c.announcements || []).filter(function(a) { return a.state === "published"; }));
}

function renderCmsAboutTab() {
  var c = getSiteContent();
  var lib = c.asset_library || DEFAULT_CONTENT.asset_library;

  document.getElementById("cms-about-msg").textContent = "";
  c.about_slides = ensureFourSlides(c.about_slides, DEFAULT_CONTENT.about_slides);
  renderSlideEditorList("cms-about-slides", "about", c.about_slides, lib.Banners || [], Number(c.hero_slide_count || 3));

  document.getElementById("cms-about-lead").value = (c.about && c.about.mission) || DEFAULT_CONTENT.about.mission;
  document.getElementById("cms-about-s1").value = (c.about && c.about.story) || DEFAULT_CONTENT.about.story;
  document.getElementById("cms-about-s2").value = (c.about && c.about.story2) || DEFAULT_CONTENT.about.story2;
  document.getElementById("cms-contact-email").value = c.contact_email || "";
  document.getElementById("cms-contact-phone").value = c.contact_phone || "";
  document.getElementById("cms-contact-addr").value = c.contact_address || "";

  renderMediaAssetsEditor(c);
}

function renderCmsFooterTab() {
  var c = getWebsiteContent();
  document.getElementById("cms-footer-msg").textContent = "";
  document.getElementById("cms-footer-copyright").value = c.footer_copyright || "© 2026 PIGEM. All rights reserved.";

  renderKeyValueEditor("cms-footer-nav-editor", "footer_nav");
  renderKeyValueEditor("cms-footer-social-editor", "footer_social");
  renderKeyValueEditor("cms-footer-legal-editor", "footer_legal");
}

function renderCmsFormsTab() {
  var c = getWebsiteContent();
  document.getElementById("cms-forms-msg").textContent = "";
  _formExtraFields = ((c.form && c.form.fields) || []).slice();
  document.getElementById("cms-forms-editor").innerHTML = renderFormsEditor(c.form || {});
}

// The preview frame shows the saved draft: the draft is copied to localStorage for index.html?preview_cms=1.
async function renderCmsPreviewTab() {
  var iframe = document.getElementById("cms-preview-iframe");
  var validation = document.getElementById("cms-preview-validation");
  var preview = getWebsiteContent();
  try {
    var state = await securedContent("content/website");
    var live = (state && state.data) || {};
    var draft = (state && state.draft_data) || {};
    preview = Object.assign({}, DEFAULT_CONTENT, live, Object.keys(draft).length ? draft : {});
    writeSaved("pigem_website_content_preview", preview);
    showMsg("cms-preview-msg", "info", Object.keys(draft).length ? "Showing your saved drafts." : "There are no saved drafts. This is the published website.");
  } catch (e) {
    showMsg("cms-preview-msg", "error", e.message || "Could not load the draft for preview.");
  }
  if (iframe) iframe.src = "index.html?preview_cms=1&t=" + Date.now();
  var errors = validateCmsContent(Object.assign({}, preview, { home_slides: preview.hero_slides }));
  if (validation && errors.length > 0) {
    validation.hidden = false;
    validation.innerHTML = '<h4 style="color:var(--bad); margin-top:0">Please check before publishing</h4><ul>' + errors.map(function(e) { return '<li>' + escapeHtml(e) + '</li>'; }).join("") + '</ul>';
  } else if (validation) {
    validation.hidden = true;
  }
}

function cancelCmsHomeEdits() {
  loadAllCmsEditors(true);
  renderCmsHomeTab();
  showMsg("cms-home-msg", "info", "Unsaved Home page edits cleared.");
}

function cancelCmsAboutEdits() {
  loadAllCmsEditors(true);
  renderCmsAboutTab();
  showMsg("cms-about-msg", "info", "Unsaved About Us edits cleared.");
}

function cancelCmsFooterEdits() {
  renderCmsFooterTab();
  showMsg("cms-footer-msg", "info", "Unsaved Footer edits cleared.");
}

function cancelCmsFormsEdits() {
  renderCmsFormsTab();
  showMsg("cms-forms-msg", "info", "Unsaved Application Forms edits cleared.");
}

function saveCmsHomeDraft() {
  confirmSaveDraft("cms-home-msg", function () {
    return {
      hero_slide_count: Number(document.getElementById("cms-hero-slide-count")?.value || 3),
      hero_slides: collectSlideSelections("home"),
      promotions: collectContentEditorSection("cms-home-promotions-editor", "promotions")
    };
  }, "Home page draft saved. Click Publish changes when you are ready.");
}

function saveCmsAboutDraft() {
  confirmSaveDraft("cms-about-msg", function () {
    var c = getWebsiteContent();
    var patch = {
      about: Object.assign({}, c.about || {}, {
        mission: document.getElementById("cms-about-lead").value.trim(),
        story: document.getElementById("cms-about-s1").value.trim(),
        story2: document.getElementById("cms-about-s2").value.trim()
      }),
      contact_email: document.getElementById("cms-contact-email").value.trim(),
      contact_phone: document.getElementById("cms-contact-phone").value.trim(),
      contact_address: document.getElementById("cms-contact-addr").value.trim(),
      about_slides: collectSlideSelections("about"),
      client_images: getCheckedAssetValues("client"),
      vehicle_images: getCheckedAssetValues("vehicle"),
      permit_images: getCheckedAssetValues("permit")
    };
    var logo = document.getElementById("cms-active-logo");
    var darkLogo = document.getElementById("cms-active-dark-logo");
    if (logo && logo.value) patch.logo_image = logo.value;
    if (darkLogo && darkLogo.value) patch.dark_logo_image = darkLogo.value;
    return patch;
  }, "About Us draft saved. Click Publish changes when you are ready.");
}

function saveCmsFooterDraft() {
  confirmSaveDraft("cms-footer-msg", function () {
    return {
      footer_copyright: document.getElementById("cms-footer-copyright").value.trim(),
      footer_nav: collectKeyValueEditor("cms-footer-nav-editor"),
      footer_social: collectKeyValueEditor("cms-footer-social-editor"),
      footer_legal: collectKeyValueEditor("cms-footer-legal-editor")
    };
  }, "Footer draft saved. Click Publish changes when you are ready.");
}

function saveCmsFormsDraft() {
  confirmSaveDraft("cms-forms-msg", function () {
    return { form: collectFormsEditor() };
  }, "Application form draft saved. Click Publish changes when you are ready.");
}

// ===== Helper Functions for CMS =====

function renderContentEditorSection(boxId, kind, records) {
  var box = document.getElementById(boxId);
  if (!box) return;
  var c = getSiteContent();
  var lib = c.asset_library || DEFAULT_CONTENT.asset_library;

  var html = '<button type="button" class="btn btn-outline btn-sm mb" onclick="addContentRecord(\'' + boxId + '\', \'' + kind + '\')">+ Add ' + (kind === "promotions" ? "Promotion" : "Announcement") + '</button>';
  html += '<div class="content-editor-list">';
  for (var i = 0; i < (records || []).length; i++) {
    var r = records[i];
    var content = r.content || r.definition || {};
    var state = r.state || "draft";
    var stateBadge = state === "published" ? '<span class="badge badge-green">Published</span>' :
      state === "scheduled" ? '<span class="badge badge-blue">Scheduled</span>' :
      state === "ended" ? '<span class="badge badge-yellow">Ended</span>' :
      '<span class="badge badge-gray">Draft</span>';
    html +=
      '<article class="card cms-content-record" data-id="' + (r.id || "new-" + i) + '">' +
        '<div class="row between"><h4>' + escapeHtml(content.title || "Untitled") + ' ' + stateBadge + '</h4></div>' +
        '<div class="field"><label>Title</label><input type="text" value="' + escapeHtml(content.title || "") + '" onchange="updateContentRecordField(this, \'title\')"></div>' +
        '<div class="field"><label>Description</label><textarea rows="2" onchange="updateContentRecordField(this, \'description\')">' + escapeHtml(content.description || "") + '</textarea></div>' +
        (kind === "promotions" ?
          '<div class="field"><label>Image Path</label><select onchange="updateContentRecordField(this, \'image\')"><option value="">None</option>' + (lib.Banners || []).map(function(b) { return '<option value="' + escapeHtml(b) + '"' + (b === content.image ? ' selected' : '') + '>' + escapeHtml(b) + '</option>'; }).join("") + '</select></div>' +
          '<div class="field"><label>Related Plan</label><select onchange="updateContentRecordField(this, \'plan_id\')"><option value="">None</option>' + (getActivePlans() || []).map(function(p) { return '<option value="' + escapeHtml(p.id) + '"' + (p.id === content.plan_id ? ' selected' : '') + '>' + escapeHtml(p.name) + '</option>'; }).join("") + '</select></div>' +
          '<div class="field"><label>Call to Action</label><input type="text" value="' + escapeHtml(content.cta || "") + '" onchange="updateContentRecordField(this, \'cta\')"></div>' +
          '<div class="field"><label>Display Order</label><input type="number" value="' + (content.display_order || 0) + '" onchange="updateContentRecordField(this, \'display_order\')"></div>'
        : '') +
        '<div class="row mt" style="justify-content:flex-end; gap:6px">' +
          '<button type="button" class="btn btn-outline btn-sm" onclick="removeContentRecord(\'' + boxId + '\', ' + i + ')">Remove</button>' +
        '</div>' +
        '<hr style="margin:8px 0">' +
      '</article>';
  }
  html += '</div>';
  box.innerHTML = html;
}

function addContentRecord(boxId, kind) {
  var box = document.getElementById(boxId);
  if (!box) return;
  var list = box.querySelector(".content-editor-list");
  if (!list) return;
  var count = list.children.length;
  var newItem = document.createElement("article");
  newItem.className = "card cms-content-record";
  newItem.dataset.id = "new-" + count;
  newItem.innerHTML =
    '<div class="row between"><h4>New ' + (kind === "promotions" ? "Promotion" : "Announcement") + ' <span class="badge badge-gray">Draft</span></h4></div>' +
    '<div class="field"><label>Title</label><input type="text" placeholder="Title" onchange="updateContentRecordField(this, \'title\')"></div>' +
    '<div class="field"><label>Description</label><textarea rows="2" placeholder="Description" onchange="updateContentRecordField(this, \'description\')"></textarea></div>' +
    (kind === "promotions" ? '' : '') +
    '<div class="row mt" style="justify-content:flex-end; gap:6px">' +
      '<button type="button" class="btn btn-outline btn-sm" onclick="removeContentRecord(\'' + boxId + '\', ' + count + ')">Remove</button>' +
    '</div>' +
    '<hr style="margin:8px 0">';
  list.appendChild(newItem);
}

function removeContentRecord(boxId, index) {
  var box = document.getElementById(boxId);
  if (!box) return;
  var list = box.querySelector(".content-editor-list");
  if (list && list.children[index]) {
    list.children[index].remove();
  }
}

function collectContentEditorSection(boxId, kind) {
  var box = document.getElementById(boxId);
  if (!box) return [];
  var list = box.querySelector(".content-editor-list");
  if (!list) return [];
  var out = [];
  for (var i = 0; i < list.children.length; i++) {
    var card = list.children[i];
    var record = { id: card.dataset.id, state: "draft", kind: kind };
    var title = card.querySelector('input[onchange*="title"]')?.value || "";
    var description = card.querySelector('textarea[onchange*="description"]')?.value || "";
    record.content = { title: title, description: description };
    if (kind === "promotions") {
      record.content.image = card.querySelector('select[onchange*="image"]')?.value || "";
      record.content.plan_id = card.querySelector('select[onchange*="plan_id"]')?.value || "";
      record.content.cta = card.querySelector('input[onchange*="cta"]')?.value || "";
      record.content.display_order = Number(card.querySelector('input[onchange*="display_order"]')?.value || 0);
    }
    out.push(record);
  }
  return out;
}

function updateContentRecordField(input, field) {
  // Field updates are collected on save; no immediate action needed
}

function renderFormsEditor(form) {
  var sections = form.sections || {};
  var labels = form.labels || {};
  var fields = form.fields || [];
  var docHelp = form.document_help || "";

  var html = '<h4 style="margin-top:0">Section Headings</h4>';
  var sectionNames = ["Plan", "Personal Information", "Contact Information", "Installation Location", "Documents", "Consent"];
  for (var i = 0; i < sectionNames.length; i++) {
    html += '<div class="field"><label>' + sectionNames[i] + ' Heading</label><input type="text" data-form-field="section-' + i + '" value="' + escapeHtml(sections[i] || "") + '" placeholder="Default heading"></div>';
  }

  html += '<h4 style="margin:18px 0 8px">Core Field Labels</h4>';
  var coreFields = [
    ["first_name", "First Name"], ["middle_name", "Middle Name"], ["last_name", "Last Name"],
    ["birth_date", "Birth Date"], ["email", "Email"], ["phone", "Telephone"],
    ["phone_alt", "Other Telephone"], ["street", "Street"], ["barangay", "Barangay"],
    ["city", "City"], ["province", "Province"], ["id_type", "ID Type"], ["id_number", "ID Number"]
  ];
  for (var j = 0; j < coreFields.length; j++) {
    html += '<div class="field"><label>' + coreFields[j][1] + ' Label</label><input type="text" data-form-field="label-' + coreFields[j][0] + '" value="' + escapeHtml(labels[coreFields[j][0]] || "") + '" placeholder="Default label"></div>';
  }

  html += '<h4 style="margin:18px 0 8px">Document Upload Instructions</h4>';
  html += '<div class="field"><label>Instructions</label><textarea id="cms-form-doc-help" rows="3">' + escapeHtml(docHelp) + '</textarea></div>';

  html += '<h4 style="margin:18px 0 8px">Additional Fields</h4>';
  html += '<button type="button" class="btn btn-outline btn-sm mb" onclick="addFormExtraField()">+ Add Field</button>';
  html += '<div id="cms-form-extra-fields">';
  for (var k = 0; k < fields.length; k++) {
    var f = fields[k];
    html += renderExtraFieldEditor(f, k);
  }
  html += '</div>';

  return html;
}

function renderExtraFieldEditor(field, index) {
  return '<fieldset class="card" style="margin-bottom:10px; background:var(--soft)">' +
    '<legend>Additional Field #' + (index + 1) + '</legend>' +
    '<div class="grid-2">' +
      '<div class="field"><label>Field Key (lowercase, numbers, underscores)</label><input type="text" value="' + escapeHtml(field.key || "") + '" onchange="updateFormExtraField(' + index + ', \'key\', this.value)"></div>' +
      '<div class="field"><label>Label</label><input type="text" value="' + escapeHtml(field.label || "") + '" onchange="updateFormExtraField(' + index + ', \'label\', this.value)"></div>' +
    '</div>' +
    '<div class="grid-3">' +
      '<div class="field"><label>Type</label><select onchange="updateFormExtraField(' + index + ', \'type\', this.value)">' +
        supportedFormTypes.map(function(t) { return '<option value="' + t + '"' + (t === field.type ? ' selected' : '') + '>' + t + '</option>'; }).join("") +
      '</select></div>' +
      '<div class="field"><label>Help Text</label><input type="text" value="' + escapeHtml(field.help || "") + '" onchange="updateFormExtraField(' + index + ', \'help\', this.value)"></div>' +
      '<div class="field"><label>Options (comma-separated for select/radio)</label><input type="text" value="' + escapeHtml((field.options || []).join(", ")) + '" onchange="updateFormExtraField(' + index + ', \'options\', this.value)"></div>' +
    '</div>' +
    '<label class="check"><input type="checkbox" ' + (field.required ? 'checked' : '') + ' onchange="updateFormExtraField(' + index + ', \'required\', this.checked)"> Required</label>' +
    '<div class="row" style="justify-content:flex-end; gap:6px; margin-top:8px">' +
      '<button type="button" class="btn btn-outline btn-sm" onclick="removeFormExtraField(' + index + ')">Remove</button>' +
    '</div>' +
  '</fieldset>';
}

var _formExtraFields = [];

function addFormExtraField() {
  var box = document.getElementById("cms-form-extra-fields");
  if (!box) return;
  var index = _formExtraFields.length;
  _formExtraFields.push({ key: "", label: "", type: "text", help: "", options: [], required: false });
  var div = document.createElement("div");
  div.innerHTML = renderExtraFieldEditor(_formExtraFields[index], index);
  box.appendChild(div.firstElementChild);
}

function removeFormExtraField(index) {
  _formExtraFields.splice(index, 1);
  var c = getSiteContent();
  c.form = collectFormsEditor();
  renderCmsFormsTab();
}

function updateFormExtraField(index, field, value) {
  if (!_formExtraFields[index]) return;
  _formExtraFields[index][field] = value;
}

function collectFormsEditor() {
  var sections = {};
  var labels = {};
  document.querySelectorAll('#cms-forms-editor input[data-form-field]').forEach(function(input) {
    var name = input.dataset.formField;
    if (name.startsWith("section-")) sections[name.replace("section-", "")] = input.value.trim();
    else if (name.startsWith("label-")) labels[name.replace("label-", "")] = input.value.trim();
  });
  var docHelp = document.getElementById("cms-form-doc-help")?.value || "";
  return { sections: sections, labels: labels, fields: _formExtraFields.filter(function(f) { return f.key && f.label; }), document_help: docHelp };
}

function renderKeyValueEditor(boxId, key) {
  var box = document.getElementById(boxId);
  if (!box) return;
  var c = getWebsiteContent();
  var list = c[key] || [];
  var html = '<button type="button" class="btn btn-outline btn-sm mb" onclick="addKeyValuePair(\'' + boxId + '\')">+ Add Link</button>';
  html += '<div class="key-value-list">';
  for (var i = 0; i < list.length; i++) {
    var item = list[i];
    html +=
      '<div class="card" style="margin-bottom:8px; display:flex; gap:8px; align-items:center; flex-wrap:wrap">' +
        '<input type="text" placeholder="Label" value="' + escapeHtml(item.label || "") + '" onchange="updateKeyValuePair(\'' + boxId + '\', ' + i + ', \'label\', this.value)" style="flex:1; min-width:120px">' +
        '<input type="text" placeholder="URL" value="' + escapeHtml(item.url || "") + '" onchange="updateKeyValuePair(\'' + boxId + '\', ' + i + ', \'url\', this.value)" style="flex:2; min-width:200px">' +
        '<button type="button" class="btn btn-outline btn-sm" onclick="removeKeyValuePair(\'' + boxId + '\', ' + i + ')">Remove</button>' +
      '</div>';
  }
  html += '</div>';
  box.innerHTML = html;
}

function addKeyValuePair(boxId) {
  var box = document.getElementById(boxId);
  if (!box) return;
  var list = box.querySelector(".key-value-list");
  var c = getSiteContent();
  var key = boxId.replace("cms-footer-", "").replace("-editor", "");
  var arr = c[key] || [];
  arr.push({ label: "", url: "" });
  c[key] = arr;
  saveSiteContent(c);
  renderKeyValueEditor(boxId, key);
}

function removeKeyValuePair(boxId, index) {
  var c = getSiteContent();
  var key = boxId.replace("cms-footer-", "").replace("-editor", "");
  var arr = c[key] || [];
  arr.splice(index, 1);
  c[key] = arr;
  saveSiteContent(c);
  renderKeyValueEditor(boxId, key);
}

function updateKeyValuePair(boxId, index, field, value) {
  var c = getSiteContent();
  var key = boxId.replace("cms-footer-", "").replace("-editor", "");
  var arr = c[key] || [];
  if (arr[index]) arr[index][field] = value.trim();
  c[key] = arr;
  saveSiteContent(c);
}

function collectKeyValueEditor(boxId) {
  var box = document.getElementById(boxId);
  if (!box) return [];
  var list = box.querySelector(".key-value-list");
  if (!list) return [];
  var out = [];
  var inputs = list.querySelectorAll("input");
  for (var i = 0; i < inputs.length; i += 2) {
    var label = inputs[i]?.value || "";
    var url = inputs[i + 1]?.value || "";
    if (label || url) out.push({ label: label.trim(), url: url.trim() });
  }
  return out;
}

function collectSlideSelections(prefix) {
  var slides = [];
  for (var i = 0; i < 4; i++) {
    var sel = document.getElementById(prefix + "-img-" + i);
    slides.push({ image: sel?.value || "" });
  }
  return slides;
}

function saveMediaAssetsFromEditor(c) {
  var logoSel = document.getElementById("cms-active-logo");
  var darkLogoSel = document.getElementById("cms-active-dark-logo");
  if (logoSel && logoSel.value) c.logo_image = logoSel.value;
  if (darkLogoSel && darkLogoSel.value) c.dark_logo_image = darkLogoSel.value;
  c.client_images = getCheckedAssetValues("client");
  c.vehicle_images = getCheckedAssetValues("vehicle");
  c.permit_images = getCheckedAssetValues("permit");
}

function validateCmsContent(c) {
  var errors = [];
  if (!c.logo_image) errors.push("Logo image is not set.");
  if (!c.dark_logo_image) errors.push("Dark mode logo image is not set.");
  if (!c.hero_slide_count || c.hero_slide_count < 1) errors.push("Hero slide count must be at least 1.");
  var homeSlides = c.home_slides || [];
  for (var i = 0; i < Math.min(4, Number(c.hero_slide_count || 3)); i++) {
    if (!homeSlides[i]?.image) errors.push("Home slide " + (i + 1) + " has no image selected.");
  }
  if (!c.about?.mission) errors.push("About Us mission/lead is empty.");
  if (!c.about?.story) errors.push("About Us story paragraph 1 is empty.");
  if (!c.footer_copyright) errors.push("Footer copyright text is empty.");
  if (!c.form || !c.form.fields || !c.form.fields.length) {
    // Additional fields are optional, so no error
  }
  return errors;
}

// ===== Website content: lock, help, publish =====
var cmsUnlocked = false;
var cmsStateLoaded = false;
var CMS_LOCKABLE_TABS = ["cms-home", "cms-about", "cms-footer", "cms-forms", "cms-plans"];
var CMS_LOCK_TEXT = "Publish an announcement first to unlock website editing.";

async function loadCmsState() {
  try {
    var state = await securedContent("content/website");
    cmsUnlocked = Boolean(state && state.unlocked);
  } catch (e) {
    cmsUnlocked = false;
  }
  cmsStateLoaded = true;
  updateAllCmsLockIndicators();
  if (!cmsUnlocked && CMS_LOCKABLE_TABS.indexOf(activeMgrTab) !== -1) showTab("cms-announcements");
}

function isCmsTabLocked(tab) {
  return CMS_LOCKABLE_TABS.indexOf(tab) !== -1 && !cmsUnlocked;
}

function updateAllCmsLockIndicators() {
  CMS_LOCKABLE_TABS.forEach(function (tabId) {
    var btn = document.getElementById("nav-" + tabId);
    if (!btn) return;
    var lock = btn.querySelector(".cms-lock-indicator");
    var locked = !cmsUnlocked;
    btn.disabled = locked;
    btn.setAttribute("aria-disabled", locked ? "true" : "false");
    btn.title = locked ? CMS_LOCK_TEXT : "";
    btn.style.opacity = locked ? "0.55" : "";
    btn.style.cursor = locked ? "not-allowed" : "";
    if (locked && !lock) {
      btn.insertAdjacentHTML("beforeend", '<span class="cms-lock-indicator" aria-hidden="true" style="margin-left:6px">&#128274;</span>');
    } else if (!locked && lock) {
      lock.remove();
    }
  });
  var note = document.getElementById("cms-lock-note");
  if (note) note.hidden = cmsUnlocked;
  var publishBtn = document.getElementById("cms-publish-btn");
  if (publishBtn) publishBtn.disabled = !cmsUnlocked;
}

function showCmsHelpOnce() {
  try {
    if (localStorage.getItem("pigem_cms_help_seen")) return;
    localStorage.setItem("pigem_cms_help_seen", "1");
  } catch (e) { return; }
  openPopup(
    '<h3>Why are some sections locked?</h3>' +
    '<p class="mt">Before you change the website, customers should be told about it. ' +
    'Publish or schedule an announcement first (for example "Website update in progress"). ' +
    'While it is active, Home Page, About Us, Footer, Application Forms and Plans open for editing.</p>' +
    '<p class="mt">Your edits are saved as drafts. Customers see them only after you click <b>Publish changes</b>.</p>' +
    '<div class="row mt" style="justify-content:flex-end"><button type="button" class="btn btn-primary" onclick="closePopup()">Got it</button></div>',
    { showCloseX: false, closeOnEscape: true }
  );
}

function confirmPublishCmsChanges() {
  if (!cmsUnlocked) { showMsg("cms-publish-msg", "error", CMS_LOCK_TEXT); return; }
  openConfirmPopup("Publish changes?", "All saved drafts will go live on the public website.", "Publish changes", async function () {
    showMsg("cms-publish-msg", "info", "Publishing...");
    try {
      await securedContent("content/website/publish", {});
      dbAddLog(getStaffIdentifier(currentManager), "Published website content changes");
      showMsg("cms-publish-msg", "ok", "Changes published. Customers now see the updated website.");
      if (typeof dbSyncLiveSettingsAndContent === "function") dbSyncLiveSettingsAndContent();
    } catch (e) {
      showMsg("cms-publish-msg", "error", e.message || "Could not publish changes.");
    }
  });
}

// Every draft save asks first, then sends the whole website content as the draft.
function confirmSaveDraft(messageId, buildPatch, successText) {
  if (!cmsUnlocked) { showMsg(messageId, "error", CMS_LOCK_TEXT); return; }
  openConfirmPopup("Save this draft?", "Customers will not see it until you click Publish changes.", "Save draft", async function () {
    showMsg(messageId, "info", "Saving draft...");
    try {
      var content = Object.assign(getWebsiteContent(), buildPatch());
      await saveWebsiteContent(content);
      showMsg(messageId, "ok", successText || "Draft saved. Click Publish changes when you are ready.");
    } catch (e) {
      showMsg(messageId, "error", e.message || "The draft could not be saved.");
    }
  });
}

// ===== Announcements (unlock website editing) =====
var cmsAnnouncements = [];
var ANNOUNCEMENT_PRESETS = [
  { label: "Website update in progress", type: "general", title: "Website update in progress",
    description: "We are updating our website. Some pages may change while we work. Thank you for your patience." },
  { label: "Scheduled maintenance", type: "scheduled_maintenance", title: "Scheduled maintenance",
    description: "Our online services will be under maintenance during the time below. You may not be able to submit applications during this time." },
  { label: "New internet plans coming soon", type: "general", title: "New internet plans coming soon",
    description: "New internet plans are on the way. Check this page again soon for the latest speeds and prices." },
  { label: "Service advisory", type: "service_advisory", title: "Service advisory",
    description: "Please read this notice about our service in your area." }
];
var ANNOUNCEMENT_STATE_BADGES = {
  draft: ["Draft", "badge-gray"], scheduled: ["Scheduled", "badge-yellow"], published: ["Published", "badge-green"],
  ended: ["Ended", "badge-gray"], archived: ["Archived", "badge-gray"]
};

async function renderCmsAnnouncementsTab() {
  var box = document.getElementById("cms-announcements-list");
  if (!box) return;
  var toolbar = document.getElementById("cms-announcements-toolbar");
  if (toolbar && !toolbar.dataset.initialized) {
    toolbar.innerHTML = '<label>Status<select id="cms-ann-filter"><option value="">All</option><option value="draft">Draft</option><option value="scheduled">Scheduled</option><option value="published">Published</option><option value="ended">Ended</option><option value="archived">Archived</option></select></label>' +
      '<label>Rows<select id="cms-ann-size"><option value="8">8</option><option value="16">16</option><option value="32">32</option></select></label>';
    toolbar.dataset.initialized = "true";
  }
  try {
    var records = await securedContent("content/manage");
    cmsAnnouncements = (records && records.announcements) || [];
  } catch (e) {
    box.innerHTML = '<div class="card muted" style="text-align:center; padding:26px">Unable to load announcements. Please refresh.</div>';
    return;
  }
  renderCmsAnnouncementsList();
}

function renderCmsAnnouncementsList() {
  var box = document.getElementById("cms-announcements-list");
  if (!box) return;
  var list = applicationListPage(box, cmsAnnouncements, renderCmsAnnouncementsList, {
    toolbar: document.getElementById("cms-announcements-toolbar"),
    statusFilter: document.getElementById("cms-ann-filter"),
    pageSize: document.getElementById("cms-ann-size"),
    defaultPageSize: 8,
    status: function (a) { return a.state; },
    fields: function (a) { return [(a.content || {}).title || "", (a.content || {}).description || ""]; }
  });
  if (!list.length) {
    box.innerHTML = '<div class="card muted" style="text-align:center; padding:26px">No announcements yet. Click "+ Create Announcement" to start.</div>';
    return;
  }
  box.innerHTML = list.map(function (a) {
    var content = a.content || {};
    var badge = ANNOUNCEMENT_STATE_BADGES[a.state] || [a.state, "badge-gray"];
    var actions = [];
    if (a.state === "draft") {
      actions.push('<button type="button" class="btn btn-outline btn-sm" onclick="openCmsAnnouncementEditor(' + a.id + ')">Edit</button>');
      actions.push('<button type="button" class="btn btn-primary btn-sm" onclick="cmsAnnouncementAction(\'publish\', ' + a.id + ')">Publish</button>');
      actions.push('<button type="button" class="btn btn-outline btn-sm" onclick="cmsAnnouncementAction(\'schedule\', ' + a.id + ')">Schedule</button>');
    }
    if (a.state === "published" || a.state === "scheduled") {
      actions.push('<button type="button" class="btn btn-outline btn-sm" onclick="cmsAnnouncementAction(\'end\', ' + a.id + ')">End</button>');
    }
    if (a.state === "draft" || a.state === "ended") {
      actions.push('<button type="button" class="btn btn-outline btn-sm" style="color:var(--bad);border-color:#fecdca;" onclick="cmsAnnouncementAction(\'archive\', ' + a.id + ')">Archive</button>');
    }
    return '<div class="q-card"><div class="q-head"><div>' +
      '<div class="q-name">' + escapeHtml(content.title || "Untitled") + ' <span class="badge ' + badge[1] + '">' + badge[0] + '</span></div>' +
      '<div class="q-sub" style="margin-top:6px"><span class="muted small">' +
        (a.starts_at ? formatDate(a.starts_at) + ' to ' + formatDate(a.ends_at) : '') + '</span></div>' +
      '</div><div style="display:flex; gap:6px; flex-wrap:wrap">' + actions.join("") + '</div></div></div>';
  }).join("");
}

function createNewAnnouncement() {
  openCmsAnnouncementEditor(null);
}

function toAnnouncementInput(iso) {
  return typeof contentDateInput === "function" ? contentDateInput(iso) : "";
}

function openCmsAnnouncementEditor(id) {
  var a = id ? cmsAnnouncements.find(function (item) { return item.id === id; }) : null;
  var content = (a && a.content) || {};
  var now = Date.now();
  var start = a ? toAnnouncementInput(a.starts_at) : toAnnouncementInput(new Date(now).toISOString());
  var end = a ? toAnnouncementInput(a.ends_at) : toAnnouncementInput(new Date(now + 7 * 86400000).toISOString());
  var presets = ANNOUNCEMENT_PRESETS.map(function (p, i) {
    return '<button type="button" class="btn btn-outline btn-sm" onclick="applyAnnouncementPreset(' + i + ')">' + escapeHtml(p.label) + '</button>';
  }).join("");
  openPopup(
    '<h3>' + (a ? "Edit announcement" : "New announcement") + '</h3>' +
    '<p class="small muted">Pick a ready-made message or write your own.</p>' +
    '<div class="row mt" style="gap:6px; flex-wrap:wrap">' + presets + '</div>' +
    '<input type="hidden" id="cms-ann-type" value="' + escapeHtml(content.type || "general") + '" />' +
    '<div class="field mt"><label for="cms-ann-title">Title</label><input id="cms-ann-title" type="text" maxlength="120" value="' + escapeHtml(content.title || "") + '" /></div>' +
    '<div class="field"><label for="cms-ann-desc">Message</label><textarea id="cms-ann-desc" rows="4" maxlength="1000">' + escapeHtml(content.description || "") + '</textarea></div>' +
    '<div class="grid-2"><div class="field"><label for="cms-ann-start">Start</label><input id="cms-ann-start" type="datetime-local" value="' + start + '" /></div>' +
    '<div class="field"><label for="cms-ann-end">End</label><input id="cms-ann-end" type="datetime-local" value="' + end + '" /></div></div>' +
    '<div id="cms-ann-editor-msg" class="msg"></div>' +
    '<div class="row mt" style="justify-content:flex-end; gap:8px;">' +
      '<button type="button" class="btn btn-outline" onclick="closePopup()">Cancel</button>' +
      '<button type="button" class="btn btn-primary" id="cms-ann-save" onclick="saveCmsAnnouncementDraft(' + (a ? a.id : "null") + ')">Save draft</button>' +
    '</div>',
    { wide: true, showCloseX: false, closeOnEscape: true }
  );
}

function applyAnnouncementPreset(index) {
  var p = ANNOUNCEMENT_PRESETS[index];
  if (!p) return;
  document.getElementById("cms-ann-type").value = p.type;
  document.getElementById("cms-ann-title").value = p.title;
  document.getElementById("cms-ann-desc").value = p.description;
}

async function saveCmsAnnouncementDraft(id) {
  var start = document.getElementById("cms-ann-start").value;
  var end = document.getElementById("cms-ann-end").value;
  var data = {
    title: document.getElementById("cms-ann-title").value.trim(),
    description: document.getElementById("cms-ann-desc").value.trim(),
    type: document.getElementById("cms-ann-type").value || "general",
    starts_at: start ? start + ":00+08:00" : "",
    ends_at: end ? end + ":00+08:00" : ""
  };
  if (!data.title || !data.description) {
    showMsg("cms-ann-editor-msg", "error", "Enter a title and a message.");
    return;
  }
  if (!start || !end || end <= start) {
    showMsg("cms-ann-editor-msg", "error", "Choose a start and an end. The end must be after the start.");
    return;
  }
  var btn = document.getElementById("cms-ann-save");
  btn.disabled = true;
  try {
    await securedContent("content/manage", { kind: "announcements", action: "save", id: id || null, data: data });
    closePopup();
    showMsg("cms-announcements-msg", "ok", "Announcement saved as a draft. Click Publish or Schedule to show it.");
    await renderCmsAnnouncementsTab();
  } catch (e) {
    showMsg("cms-ann-editor-msg", "error", e.message || "Could not save the announcement.");
    btn.disabled = false;
  }
}

function cmsAnnouncementAction(action, id) {
  var labels = {
    publish: ["Publish this announcement?", "It shows on the website now and unlocks website editing.", "Publish"],
    schedule: ["Schedule this announcement?", "It shows on the website at its start time and unlocks website editing.", "Schedule"],
    end: ["End this announcement?", "It is removed from the website. Website editing locks again if no other announcement is active.", "End"],
    archive: ["Archive this announcement?", "It moves to the archive.", "Archive"]
  };
  var text = labels[action];
  if (!text) return;
  openConfirmPopup(text[0], text[1], text[2], async function () {
    try {
      await securedContent("content/manage", { kind: "announcements", action: action, id: id });
      showMsg("cms-announcements-msg", "ok", "Announcement updated.");
      await renderCmsAnnouncementsTab();
      await loadCmsState();
    } catch (e) {
      showMsg("cms-announcements-msg", "error", e.message || "Could not update the announcement.");
    }
  }, action === "end" || action === "archive");
}

// ===== Plans tab: ISPs and their plans =====
var cmsIsps = [];
var cmsPlans = [];

async function renderCmsPlansTab() {
  var box = document.getElementById("cms-plans-list");
  if (!box) return;
  box.innerHTML = '<p class="muted" role="status">Loading providers...</p>';
  try {
    var data = await securedContent("content/isps");
    cmsIsps = (data && data.isps) || [];
    cmsPlans = (data && data.plans) || [];
  } catch (e) {
    box.innerHTML = '<div class="card muted">Unable to load providers. Please refresh.</div>';
    return;
  }
  if (!cmsIsps.length) {
    box.innerHTML = '<div class="card muted" style="text-align:center; padding:26px">No internet providers yet. Click "Register an ISP" to add one.</div>';
    return;
  }
  box.innerHTML = cmsIsps.map(function (isp) {
    var plans = cmsPlans.filter(function (p) { return p.isp_id === isp.id; });
    var rows = plans.map(function (p) {
      return '<tr><td>' + escapeHtml(p.name) + (p.featured ? ' <span class="badge badge-blue">Featured</span>' : '') + '</td>' +
        '<td>' + escapeHtml(String(p.speed)) + ' Mbps</td><td>&#8369;' + escapeHtml(String(p.price)) + '</td>' +
        '<td>' + escapeHtml(p.tag || "") + '</td>' +
        '<td>' + (p.active ? '<span class="badge badge-green">Shown</span>' : '<span class="badge badge-gray">Hidden</span>') + '</td>' +
        '<td><button type="button" class="btn btn-outline btn-sm" data-id="' + escapeHtml(p.id) + '" onclick="openPlanEditor(this.dataset.id)">Edit</button></td></tr>';
    }).join("");
    return '<article class="card cms-plan-card">' +
      '<div class="row between" style="align-items:center; gap:10px; flex-wrap:wrap">' +
        '<div class="row" style="gap:10px; align-items:center">' +
          (isp.logo_path ? '<img src="' + escapeHtml(getImageUrl(isp.logo_path)) + '" alt="" style="height:40px; width:auto; border:1px solid var(--line); border-radius:6px; background:#fff; padding:3px">' : '') +
          '<div><h3 style="margin:0">' + escapeHtml(isp.name) + (isp.active === false ? ' <span class="badge badge-gray">Hidden</span>' : '') + '</h3>' +
          '<p class="small muted" style="margin:0">' + escapeHtml(isp.description || "") + '</p></div>' +
        '</div>' +
        '<div class="row" style="gap:6px">' +
          '<button type="button" class="btn btn-outline btn-sm" data-id="' + escapeHtml(isp.id) + '" onclick="openIspEditor(this.dataset.id)">Edit ISP</button>' +
          '<button type="button" class="btn btn-primary btn-sm" data-isp="' + escapeHtml(isp.id) + '" onclick="openPlanEditor(null, this.dataset.isp)">+ Add plan</button>' +
        '</div>' +
      '</div>' +
      (plans.length ? '<div class="table-wrap mt"><table><thead><tr><th>Plan</th><th>Speed</th><th>Monthly price</th><th>Tag</th><th>Status</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<p class="muted small mt">No plans yet for this provider.</p>') +
    '</article>';
  }).join("");
}

function slugifyId(text, maxLength) {
  return String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, maxLength);
}

function openIspEditor(ispId) {
  if (!cmsUnlocked) { showMsg("cms-plans-msg", "error", CMS_LOCK_TEXT); return; }
  var isp = ispId ? cmsIsps.find(function (i) { return i.id === ispId; }) : null;
  openPopup(
    '<h3>' + (isp ? "Edit ISP" : "Register an ISP") + '</h3>' +
    '<div class="field mt"><label for="isp-name">Provider name</label><input id="isp-name" type="text" maxlength="80" value="' + escapeHtml(isp ? isp.name : "") + '" /></div>' +
    '<div class="field"><label for="isp-logo">Logo' + (isp && isp.logo_path ? ' (leave empty to keep the current logo)' : '') + '</label><input id="isp-logo" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" /></div>' +
    '<div class="field"><label for="isp-desc">Short description</label><textarea id="isp-desc" rows="3" maxlength="500">' + escapeHtml(isp ? (isp.description || "") : "") + '</textarea></div>' +
    (isp ? '<label class="check"><input type="checkbox" id="isp-active"' + (isp.active !== false ? ' checked' : '') + '> Show this provider on the website</label>' : '') +
    '<div id="isp-msg" class="msg"></div>' +
    '<div class="row mt" style="justify-content:flex-end; gap:8px;">' +
      '<button type="button" class="btn btn-outline" onclick="closePopup()">Cancel</button>' +
      '<button type="button" class="btn btn-primary" id="isp-save" data-id="' + escapeHtml(isp ? isp.id : "") + '" onclick="saveIsp(this.dataset.id)">Save</button>' +
    '</div>',
    { showCloseX: false, closeOnEscape: true }
  );
}

async function saveIsp(ispId) {
  var name = document.getElementById("isp-name").value.trim();
  var description = document.getElementById("isp-desc").value.trim();
  var file = document.getElementById("isp-logo").files[0];
  var existing = ispId ? cmsIsps.find(function (i) { return i.id === ispId; }) : null;
  var id = ispId || slugifyId(name, 30);
  if (!name || id.length < 2) { showMsg("isp-msg", "error", "Enter the provider name."); return; }
  if (!ispId && cmsIsps.some(function (i) { return i.id === id; })) { showMsg("isp-msg", "error", "A provider with this name is already registered."); return; }
  var btn = document.getElementById("isp-save");
  btn.disabled = true;
  try {
    var logo = existing ? (existing.logo_path || "") : "";
    if (file) {
      showMsg("isp-msg", "info", "Uploading logo...");
      logo = await dbUploadWebsiteAsset(file, "Logos");
    }
    var activeBox = document.getElementById("isp-active");
    await securedContent("content/isps", { id: id, name: name, logo_path: logo, description: description, active: activeBox ? activeBox.checked : true });
    closePopup();
    showMsg("cms-plans-msg", "ok", "Provider saved.");
    await renderCmsPlansTab();
  } catch (e) {
    showMsg("isp-msg", "error", e.message || "Could not save the provider.");
    btn.disabled = false;
  }
}

function openPlanEditor(planId, ispId) {
  if (!cmsUnlocked) { showMsg("cms-plans-msg", "error", CMS_LOCK_TEXT); return; }
  var plan = planId ? cmsPlans.find(function (p) { return String(p.id) === String(planId); }) : null;
  var isp = plan ? plan.isp_id : ispId;
  openPopup(
    '<h3>' + (plan ? "Edit plan" : "Add plan") + '</h3>' +
    '<div class="field mt"><label for="plan-name">Plan name</label><input id="plan-name" type="text" maxlength="80" value="' + escapeHtml(plan ? plan.name : "") + '" /></div>' +
    '<div class="grid-2"><div class="field"><label for="plan-speed">Speed (Mbps)</label><input id="plan-speed" type="number" min="1" step="1" value="' + escapeHtml(plan ? String(plan.speed) : "") + '" /></div>' +
    '<div class="field"><label for="plan-price">Monthly price (&#8369;)</label><input id="plan-price" type="number" min="1" step="0.01" value="' + escapeHtml(plan ? String(plan.price) : "") + '" /></div></div>' +
    '<div class="field"><label for="plan-tag">Short tag</label><input id="plan-tag" type="text" maxlength="60" value="' + escapeHtml(plan ? (plan.tag || "") : "Fiber for your home") + '" /></div>' +
    '<label class="check"><input type="checkbox" id="plan-featured"' + (plan && plan.featured ? ' checked' : '') + '> Featured (highlighted on the website)</label>' +
    '<label class="check"><input type="checkbox" id="plan-active"' + (!plan || plan.active ? ' checked' : '') + '> Show this plan on the website</label>' +
    '<div id="plan-msg" class="msg"></div>' +
    '<div class="row mt" style="justify-content:flex-end; gap:8px;">' +
      '<button type="button" class="btn btn-outline" onclick="closePopup()">Cancel</button>' +
      '<button type="button" class="btn btn-primary" id="plan-save" data-id="' + escapeHtml(plan ? String(plan.id) : "") + '" data-isp="' + escapeHtml(isp || "") + '" onclick="savePlan(this.dataset.id, this.dataset.isp)">Save</button>' +
    '</div>',
    { showCloseX: false, closeOnEscape: true }
  );
}

async function savePlan(planId, ispId) {
  var name = document.getElementById("plan-name").value.trim();
  var speed = Number(document.getElementById("plan-speed").value);
  var price = Number(document.getElementById("plan-price").value);
  if (!name || !Number.isInteger(speed) || speed < 1 || !(price > 0)) {
    showMsg("plan-msg", "error", "Enter a plan name, a whole-number speed, and a monthly price.");
    return;
  }
  var id = planId || (slugifyId(ispId + "-" + name, 32) + "-" + Date.now().toString(36)).slice(0, 40);
  var btn = document.getElementById("plan-save");
  btn.disabled = true;
  try {
    await securedContent("content/plans", {
      id: id, name: name, speed: speed, price: price,
      tag: document.getElementById("plan-tag").value.trim(),
      featured: document.getElementById("plan-featured").checked,
      active: document.getElementById("plan-active").checked,
      isp_id: ispId
    });
    closePopup();
    dbAddLog(getStaffIdentifier(currentManager), "Saved internet plan " + name);
    showMsg("cms-plans-msg", "ok", "Plan saved.");
    await renderCmsPlansTab();
  } catch (e) {
    showMsg("plan-msg", "error", e.message || "Could not save the plan.");
    btn.disabled = false;
  }
}

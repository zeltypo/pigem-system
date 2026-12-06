var currentManager = null;
var mgrApps = [];
var mgrUsers = [];
var mgrLogs = [];
var activeMgrTab = "overview";
var activeMgrReportTab = "apps";
var activeMgrAppId = null;
var isMgrScreeningOnline = false;

window.openDashTabById = function (tabId, targetId) {
  var tabMap = {
    "tab-overview": "overview",
    "tab-queue": "app-all",
    "tab-apps": "app-all",
    "tab-encoding": "app-encoding",
    "tab-correction": "app-override",
    "tab-override": "app-override",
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

function formatMgrEta(seconds) {
  var sec = Number(seconds || 0);
  if (!sec || sec <= 0) return "";
  if (sec >= 60) {
    var mins = Math.ceil(sec / 60);
    return "~" + mins + (mins === 1 ? " min" : " mins") + " left";
  }
  return "~" + sec + "s left";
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
      return '<span class="badge badge-green">Screening Passed</span>';
    }
    return '<span class="badge badge-yellow">Review Recommended</span>';
  }
  if (!isAiEnabled() || !isMgrScreeningOnline || documentCheckUnavailable(app.id) || state === "unavailable" || state === "paused" || scr.fallback_original_only) {
    return '<span class="badge badge-gray">Original ID Copy (Manual Review)</span>';
  }
  if (["pending_agent", "queued", "checking"].includes(state)) return '<span class="badge badge-blue">Checking Documents</span>';
  var eta = screeningTimeLabel(scr);

  if (state === "queued" || state === "layer1_running") {
    return '<span class="badge badge-blue">Screening in Progress' + (eta ? " (" + escapeHtml(eta) + ")" : "") + '</span>';
  }
  if (state === "layer2_running") {
    if (scr.severity === "warning") {
      return '<span class="badge badge-yellow">Enhancing Document' + (eta ? " (" + escapeHtml(eta) + ")" : "") + ' - Hold Recommended</span>';
    }
    return '<span class="badge badge-blue">Cropping and Verifying' + (eta ? " (" + escapeHtml(eta) + ")" : "") + '</span>';
  }
  if (scr.review_recommended && app.status !== "Approved" && app.status !== "Rejected") {
    return '<span class="badge badge-yellow">Preliminary Finding - Review Needed</span>';
  }
  if (scr.auto_correction_sent) {
    return '<span class="badge badge-yellow">Update Requested</span>';
  }

  var res = app.ai_result || {};
  var st = res.overall_status || "Checked";
  if (st === "Verified") {
    return '<span class="badge badge-green">Screening Passed</span>';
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
  var fix = mgrApps.filter(app => app.status === "Needs Correction").length;
  var approved = mgrApps.filter(app => ["Approved", "Submitted to Provider"].includes(app.status)).length;
  var rejected = mgrApps.filter(app => app.status === "Rejected").length;
  document.getElementById("st-total").textContent = mgrApps.length;
  document.getElementById("st-pending").textContent = encoding;
  document.getElementById("st-fix").textContent = fix;
  document.getElementById("st-approved").textContent = approved;
  overviewChart("chart-mgr-bars", [
    { label: "Other statuses", value: mgrApps.length - encoding - fix - approved - rejected, color: "#64748b" },
    { label: "Encoding", value: encoding, color: "#2563eb" },
    { label: "Needs correction", value: fix, color: "#b45309" },
    { label: "Approved / submitted", value: approved, color: "#15803d" },
    { label: "Rejected", value: rejected, color: "#b91c1c" }
  ], "No applications to summarize.");
  overviewTrend("chart-mgr-intake", mgrApps, "No submissions in the past 7 days.");
  overviewCalendar.update(mgrApps, openMgrAppModal, mgrLogs.map(log => ({
    timestamp: log.created_at, title: overviewActivityTitle(log.action),
    detail: log.actor_username ? "@" + log.actor_username : "Activity log"
  })));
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
  activeMgrTab = tab;
  var allNavs = [
    "overview", "calendar",
    "app-all", "app-encoding", "app-override", "app-approved", "app-rejected",
    "agent-perf", "agent-links",
    "cms-banners", "cms-assets", "cms-about", "cms-plans", "cms-faqs",
    "promo-broadcast", "reports"
  ];
  for (var i = 0; i < allNavs.length; i++) {
    var btn = document.getElementById("nav-" + allNavs[i]);
    if (btn) btn.classList.toggle("active", allNavs[i] === tab);
  }

  var isAppView = (
    tab === "app-all" ||
    tab === "app-encoding" ||
    tab === "app-override" ||
    tab === "app-approved" ||
    tab === "app-rejected"
  );
  var isCmsView = (tab.indexOf("cms-") === 0);

  document.getElementById("tab-overview").classList.toggle("hidden", tab !== "overview");
  document.getElementById("tab-calendar").classList.toggle("hidden", tab !== "calendar");
  document.getElementById("tab-apps").classList.toggle("hidden", !isAppView);
  document.getElementById("tab-agent-perf").classList.toggle("hidden", tab !== "agent-perf");
  document.getElementById("tab-agent-links").classList.toggle("hidden", tab !== "agent-links");
  document.getElementById("tab-cms-banners").classList.toggle("hidden", tab !== "cms-banners");
  var tabAssets = document.getElementById("tab-cms-assets");
  if (tabAssets) tabAssets.classList.toggle("hidden", tab !== "cms-assets");
  document.getElementById("tab-cms-about").classList.toggle("hidden", tab !== "cms-about");
  document.getElementById("tab-cms-plans").classList.toggle("hidden", tab !== "cms-plans");
  document.getElementById("tab-cms-faqs").classList.toggle("hidden", tab !== "cms-faqs");
  var tabPromo = document.getElementById("tab-promo-broadcast");
  if (tabPromo) tabPromo.classList.toggle("hidden", tab !== "promo-broadcast");
  var tabReports = document.getElementById("tab-reports");
  if (tabReports) tabReports.classList.toggle("hidden", tab !== "reports");
  if (tab === "reports") renderMgrReport();

  var maintBar = document.getElementById("cms-maint-bar");
  if (maintBar) {
    maintBar.classList.toggle("hidden", !isCmsView);
    if (isCmsView) {
      updateCmsMaintenanceBarUI();
      refreshCmsWebsiteAssetsFromBucket();
    }
  }

  if (isAppView) {
    var headings = {
      "app-all": "All Customer Applications",
      "app-encoding": "Encoding Applications (With Provider Validator)",
      "app-override": "Applications Needing Correction",
      "app-approved": "Approved Applications",
      "app-rejected": "Rejected Applications"
    };
    document.getElementById("mgr-apps-title").textContent = headings[tab] || "All Customer Applications";
    var subTabs = ["app-all", "app-encoding", "app-override", "app-approved", "app-rejected"];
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

function updateCmsMaintenanceBarUI() {
  var badge = document.getElementById("cms-maint-badge");
  var btn = document.getElementById("cms-maint-toggle-btn");
  if (!badge || !btn) return;
  if (isMaintenanceOn()) {
    badge.className = "badge badge-yellow";
    badge.textContent = "Maintenance Mode: ON (Customers Paused)";
    btn.className = "btn btn-green btn-sm";
    btn.textContent = "Return Website to Live";
  } else {
    badge.className = "badge badge-green";
    badge.textContent = "Website Status: LIVE";
    btn.className = "btn btn-outline btn-sm";
    btn.textContent = "Enable Maintenance Mode";
  }
}

function finishCmsAndDisableMaintenance() {
  if (isMaintenanceOn()) {
    openConfirmPopup(
      "Return Public Website to Live?",
      "Customers will immediately regain access to the public website, application form, and account activation.",
      "Yes, Make Website Live",
      async function () {
        await setMaintenanceOn(false);
        if (currentManager) await dbAddLog(getStaffIdentifier(currentManager), "Disabled Maintenance Mode from Website Content (CMS)");
        await dbAddNotification(null, "agent", "Website Restored to Live", "Public Maintenance Mode has been disabled. Customer website and application form are live.");
        updateCmsMaintenanceBarUI();
        showAlert("Website is Live", "Maintenance Mode is now OFF. Customers can browse plans and submit applications.");
      },
      false
    );
  } else {
    openConfirmPopup(
      "Enable Public Website Maintenance Mode?",
      "Turning ON Maintenance Mode will temporarily pause customer access to the public website and application form until you turn it back off.",
      "Yes, Enable Maintenance Mode",
      async function () {
        await setMaintenanceOn(true);
        if (currentManager) await dbAddLog(getStaffIdentifier(currentManager), "Enabled Maintenance Mode from Website Content (CMS)");
        await dbAddNotification(null, "agent", "Website Maintenance Mode Enabled", "Public Maintenance Mode is active while website content is being updated.");
        updateCmsMaintenanceBarUI();
      },
      true
    );
  }
}

function renderManagerApps() {
  var box = document.getElementById("mgr-apps-list");
  if (!box) return;
  var tab = activeMgrTab;
  var applications = mgrApps.filter(app => {
    if (tab === "app-encoding") return app.status === "Encoding";
    if (tab === "app-override") return app.status === "Needs Correction";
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
      '</div>' + applicationLocation(app) + '</section><section class="application-detail-section"><h4>Submitted documents</h4>' +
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
            '<option value="Rejected" ' + (app.status === "Rejected" ? "selected" : "") + '>Rejected - Validator Rejected</option>' +
            '<option value="Needs Correction" ' + (app.status === "Needs Correction" ? "selected" : "") + '>Needs Correction (Branch inside Processing)</option>' +
          '</select>' +
        '</div>' +
        '<div class="field"><label>Manager Remarks</label><textarea id="mgr-remarks" rows="2">' + escapeHtml(app.agent_remarks || "") + '</textarea></div>' +
        '<button type="button" class="btn btn-red" style="width:100%" onclick="saveMgrOverride()">Save Assignment and Status Override</button>' +
      '</section>' +
    '</div>';

  openApplicationDialog("mgr-modal", closeMgrModal);
}

function closeMgrModal() {
  closeApplicationDialog("mgr-modal");
}

async function saveMgrOverride() {
  var app = findMgrApp(activeMgrAppId);
  if (!app) return;
  var agentEmail = document.getElementById("mgr-assign-agent").value;
  var newStatus = document.getElementById("mgr-override-status").value;
  var remarks = document.getElementById("mgr-remarks").value.trim();
  if (!canChangeApplicationStatus(app.status, newStatus)) {
    showAlert("Check the current step", "A validator decision can only be recorded after encoding.");
    return;
  }
  if (newStatus === "Needs Correction" && app.status !== newStatus) {
    showAlert("Ask the assigned agent", "The agent must select the exact details the customer needs to update.");
    return;
  }

  if (newStatus === "Rejected" && newStatus !== app.status && (!remarks || remarks === (app.agent_remarks || "").trim())) {
    showAlert("Reason needed", "Enter a short reason the customer can understand.");
    document.getElementById("mgr-remarks").focus();
    return;
  }
  var changed = newStatus !== app.status;
  var effectiveRemarks = changed && (newStatus === "Approved" || newStatus === "Rejected")
    ? getApplicationStatusNotice(newStatus, remarks === (app.agent_remarks || "").trim() ? "" : remarks)
    : remarks || (newStatus === "Needs Correction" ? "Sign in to your account to see what needs to be updated." : (app.agent_remarks || ""));

  await dbUpdateApplication(app.id, {
    assigned_agent: agentEmail,
    status: newStatus,
    agent_remarks: effectiveRemarks,
    correction_note: newStatus === "Needs Correction" ? effectiveRemarks : (app.correction_note || ""),
    customer_instruction: effectiveRemarks,
    encoded: (newStatus === "Encoding" || newStatus === "Approved" || newStatus === "Submitted to Provider") ? true : app.encoded
  }, app.updated_at);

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

  var shouldNotifyCust = (newStatus === "Needs Correction") || (newStatus !== app.status && (newStatus === "Approved" || newStatus === "Rejected"));
  var mailResult;
  if (shouldNotifyCust) {
    var custLabel = (newStatus === "Needs Correction") ? "Update Needed" : newStatus;
    var custEmail = (app.corrected_copy && app.corrected_copy.contact_email) || app.email;
    await dbAddNotification({
      email: custEmail,
      role: "customer",
      title: "Application " + custLabel + " (" + app.reference_no + ")",
      message: effectiveRemarks || ("Your application status has been updated to " + custLabel + "."),
      target_tab: "tab-apps",
      target_id: app.id
    });
    if (newStatus === "Needs Correction") {
      mailResult = await apiSendCorrectionEmail(
        custEmail,
        app.full_name,
        app.reference_no,
        effectiveRemarks,
        "Information / Document Clarification Required"
      );
    } else {
      mailResult = await apiSendStatusEmail(custEmail, app.full_name, app.reference_no, newStatus, effectiveRemarks);
    }
  }

  closeMgrModal();
  await refreshManagerData();
  var mailNote = shouldNotifyCust
    ? (mailResult && mailResult.sent ? " The customer was emailed." : " The update is in the customer portal. The email could not be sent.")
    : "";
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

function renderAgentPerformance() {
  var body = document.getElementById("mgr-agent-body");
  if (!body) return;
  var q = (document.getElementById("mgr-agent-search") ? document.getElementById("mgr-agent-search").value : "").trim().toLowerCase();
  var html = "";
  for (var i = 0; i < mgrUsers.length; i++) {
    var u = mgrUsers[i];
    if (u.role !== "agent") continue;
    if (q) {
      var hay = [u.full_name, u.username, u.email].join(" ").toLowerCase();
      if (hay.indexOf(q) === -1) continue;
    }
    var active = 0, fix = 0, done = 0, total = 0;
    for (var j = 0; j < mgrApps.length; j++) {
      var a = mgrApps[j];
      if (isAssignedToStaff(a.assigned_agent, u)) {
        total++;
        if (a.status === "Pending Review" || a.status === "Under Agent Review") active++;
        else if (a.status === "Needs Correction") fix++;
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
        '<td><span class="badge badge-yellow">' + fix + '</span></td>' +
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

function openManagerInviteModal() {
  openPopup(
    '<h3>Create Agent Registration Link</h3>' +
    '<p class="small muted">Create a one-time link for a new agent to register their account.</p>' +
    '<div class="field mt"><label>Assigned Agent Note / Label</label><input id="mgr-invite-note" type="text" placeholder="e.g. Verification Agent - Cavite Team" /></div>' +
    '<button type="button" class="btn btn-red" style="width:100%" onclick="generateManagerAgentInvite()">Create Registration Link</button>' +
    '<div id="mgr-invite-msg" class="msg mt"></div>' +
    '<div id="mgr-invite-output-wrap" class="hidden" style="margin-top:12px; padding:12px; border:1px solid var(--line); border-radius:10px; background:var(--soft)">' +
      '<div class="tiny muted" style="font-weight:700; margin-bottom:4px">Registration link:</div>' +
      '<input id="mgr-invite-url" type="text" readonly style="margin-bottom:8px; font-size:12px" />' +
      '<button type="button" class="btn btn-outline btn-sm" onclick="copyManagerInviteUrl()">Copy Registration Link</button>' +
    '</div>'
  );
}

async function generateManagerAgentInvite() {
  var noteEl = document.getElementById("mgr-invite-note");
  var note = noteEl ? noteEl.value.trim() : "";
  try {
    var res = await dbCreateAgentInviteLink(getStaffIdentifier(currentManager), note || "Manager Private Agent Registration Invite");
    var url = getSiteBaseUrl() + "/agent-register.html?invite=" + encodeURIComponent(res.code);
    var wrap = document.getElementById("mgr-invite-output-wrap");
    var inp = document.getElementById("mgr-invite-url");
    if (inp) inp.value = url;
    if (wrap) wrap.classList.remove("hidden");
    if (noteEl) noteEl.value = "";
    showMsg("mgr-invite-msg", "ok", "Registration link created. Share it with your new agent.");
    await renderManagerLinks();
  } catch (err) {
    showMsg("mgr-invite-msg", "error", err.message || "Could not generate private registration link.");
  }
}

function copyManagerInviteUrl() {
  var inp = document.getElementById("mgr-invite-url");
  if (!inp || !inp.value) return;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(inp.value);
  } else {
    inp.select();
    document.execCommand("copy");
  }
  showAlert("Copied", "Private Agent Registration Link copied to clipboard.");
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

  var plansBox = document.getElementById("cms-plans-list");
  var plansHtml = "";
  var plans = getActivePlans();
  for (var i = 0; i < plans.length; i++) {
    var p = plans[i];
    plansHtml +=
      '<article class="card cms-plan-card" data-plan-editor-id="' + escapeHtml(p.id) + '">' +
        '<h3>' + escapeHtml(p.name) + '</h3><p class="small muted">Plan ID: ' + escapeHtml(p.id) +
        (p.active === false ? ' · Hidden' : ' · Available') + '</p>' +
        '<div class="grid-3">' +
          '<div class="field"><label for="pl-name-' + i + '">Plan name</label><input id="pl-name-' + i + '" type="text" value="' + escapeHtml(p.name) + '" /></div>' +
          '<div class="field"><label for="pl-speed-' + i + '">Speed (Mbps)</label><input id="pl-speed-' + i + '" type="text" value="' + escapeHtml(p.speed) + '" /></div>' +
          '<div class="field"><label for="pl-price-' + i + '">Monthly price (₱)</label><input id="pl-price-' + i + '" type="number" value="' + escapeHtml(p.price) + '" /></div>' +
        '</div>' +
        '<div class="field"><label for="pl-feat-' + i + '">Features (separate with commas)</label><input id="pl-feat-' + i + '" type="text" value="' + escapeHtml((p.features || CONFIG.PLAN_INCLUSIONS).join(", ")) + '" /></div>' +
      '</article>';
  }
  plansBox.innerHTML = plansHtml;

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
      '<div class="cms-banner-previews"><figure><figcaption>Desktop</figcaption><img alt="Desktop banner preview"></figure>' +
      '<figure><figcaption>Mobile</figcaption><img alt="Mobile banner preview"></figure></div></article>';
  }
  box.innerHTML = html;
  box.onchange = refreshBannerPreviews;
}


function refreshBannerPreviews() {
  const editor = document.getElementById("tab-cms-banners");
  const count = Number(document.getElementById("cms-hero-slide-count").value);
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
    card.querySelector("[data-banner-empty]").hidden = Boolean(path);
  });
}

function cancelBannerEdits() {
  const editor = document.getElementById("tab-cms-banners");
  const selections = editor.querySelectorAll("[data-published-image]");
  if (!selections.length) return;
  document.getElementById("cms-hero-slide-count").value = selections[0].dataset.publishedCount;
  selections.forEach(select => { select.value = select.dataset.publishedImage; });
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

async function saveCmsEditor(section, messageId, success, save, onSaved) {
  const button = document.querySelector("#" + section + " [data-cms-save]");
  if (button.disabled) return;
  button.disabled = true;
  showMsg(messageId, "info", "Saving changes…");
  try {
    await save();
    if (onSaved) onSaved();
    showMsg(messageId, "ok", success);
  } catch {
    showMsg(messageId, "error", "Changes could not be saved. Check your connection and try again.");
  } finally {
    button.disabled = false;
  }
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
  await saveCmsEditor("tab-cms-banners", "cms-banners-msg", "Banner settings saved.", async () => {
    const content = getWebsiteContent();
    const heroSlides = slides("home");
    const aboutSlides = slides("about");
    const mergeSlides = (existing, selections) => selections.map((slide, i) => ({...existing?.[i], ...slide}));
    await saveWebsiteContent({...content, hero_slide_count: count,
      hero_slides: mergeSlides(content.hero_slides, heroSlides),
      about_slides: mergeSlides(content.about_slides, aboutSlides)});
    dbAddLog(getStaffIdentifier(currentManager), "Updated homepage and About banner settings");
  }, () => {
    document.querySelectorAll("#tab-cms-banners [data-published-image]").forEach(select => {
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

async function savePlansCms() {
  const plans = getActivePlans();
  const cards = [...document.querySelectorAll("[data-plan-editor-id]")];
  if (plans.length !== cards.length || cards.some((card, i) => card.dataset.planEditorId !== String(plans[i].id))) {
    showMsg("cms-plans-msg", "error", "The plan list changed. Reopen the editor before saving.");
    return;
  }
  const field = (name, index) => document.getElementById("pl-" + name + "-" + index).value.trim();
  const edited = plans.map((plan, index) => ({
    ...plan,
    name: field("name", index),
    speed: Number(field("speed", index).replace(/\s*Mbps$/i, "")),
    price: Number(field("price", index)),
    features: field("feat", index).split(",").map(feature => feature.trim()).filter(Boolean)
  }));
  if (edited.some(plan => !plan.name || !Number.isSafeInteger(plan.speed) || plan.speed <= 0 ||
      !Number.isFinite(plan.price) || plan.price <= 0)) {
    showMsg("cms-plans-msg", "error", "Enter a plan name, a positive whole-number speed, and a positive monthly price.");
    return;
  }
  await saveCmsEditor("tab-cms-plans", "cms-plans-msg", "Plan changes submitted. Check the public plan cards to confirm.", async () => {
    await saveActivePlans(edited);
    dbAddLog(getStaffIdentifier(currentManager), "Updated internet plans");
  }, () => cards.forEach((card, i) => { card.querySelector("h3").textContent = edited[i].name; }));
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
  await saveCmsEditor("tab-cms-faqs", "cms-faqs-msg", "FAQs saved.", async () => {
    await saveWebsiteContent({...getWebsiteContent(),
      faqs: currentEditingFaqs.filter(item => item.q !== "")});
    dbAddLog(getStaffIdentifier(currentManager), "Updated website FAQs");
  });
}

function togglePromoTarget() {
  var t = document.getElementById("promo-target").value;
  var wrap = document.getElementById("promo-test-email-wrap");
  if (wrap) wrap.style.display = (t === "test") ? "block" : "none";
  document.getElementById("btn-send-promo").textContent = t === "test" ? "Send preview email" :
    t === "website_only" ? "Publish announcement" : "Publish and send email";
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

async function sendManagerPromoBroadcast() {
  var btn = document.getElementById("btn-send-promo");
  var headline = document.getElementById("promo-headline").value.trim();
  var target = document.getElementById("promo-target").value;
  var body = document.getElementById("promo-body").value.trim();
  var recipient = document.getElementById("promo-recipient").value.trim().toLowerCase();

  if (!headline || !body) {
    showMsg("promo-msg", "error", "Please provide both an announcement headline and message.");
    return;
  }

  btn.disabled = true;
  btn.textContent = "Publishing...";
  showMsg("promo-msg", "info", "Processing announcement...");

  try {
    var activePlans = getActivePlans().map(function (p) {
      return {
        name: p.name,
        speed: p.speed + " Mbps",
        price: "₱" + Number(p.price).toLocaleString("en-PH")
      };
    });

    if (target === "test") {
      if (!recipient || !isCustomerGmail(recipient)) {
        showMsg("promo-msg", "error", "Please enter a valid @gmail.com Customer email address.");
        return;
      }
      var res = await apiSendPromotionalEmail(recipient, "Valued Customer", headline, body, activePlans);
      if (res && res.sent) {
        showMsg("promo-msg", "ok", "Preview announcement email delivered via PIGEM Support Services to " + recipient + ".");
      } else {
        showMsg("promo-msg", "error", "Delivery failed: " + ((res && res.reason) || "Email service unavailable"));
      }
    } else if (target === "website_only") {
      var siteData = getSiteContent();
      siteData.announcement = { active: true, headline: headline, body: body };
      await saveSiteContent(siteData);
      if (typeof dbSaveLiveWebsiteContent === "function") {
        await dbSaveLiveWebsiteContent(getWebsiteContent());
      }
      for (var cu = 0; cu < mgrUsers.length; cu++) {
        var custUser = mgrUsers[cu];
        var custEmail = String(custUser.email || "").trim().toLowerCase();
        if (custUser.role === "customer" && custUser.active !== false && isCustomerGmail(custEmail)) {
          await dbAddNotification({ user_id: custUser.id, email: custEmail, title: headline, message: body });
        }
      }
      showMsg("promo-msg", "ok", "Announcement published on the public website banner and active customer notifications.");
    } else {
      var siteAll = getSiteContent();
      siteAll.announcement = { active: true, headline: headline, body: body };
      await saveSiteContent(siteAll);
      if (typeof dbSaveLiveWebsiteContent === "function") {
        await dbSaveLiveWebsiteContent(getWebsiteContent());
      }

      var optedEmails = {};
      var optedNames = {};
      for (var aIdx = 0; aIdx < mgrApps.length; aIdx++) {
        var ap = mgrApps[aIdx];
        var apEmail = String(ap.email || "").trim().toLowerCase();
        if (ap.agree_tu !== false && isCustomerGmail(apEmail)) {
          optedEmails[apEmail] = true;
          optedNames[apEmail] = ap.full_name || "Valued Subscriber";
        }
      }
      for (var uIdx = 0; uIdx < mgrUsers.length; uIdx++) {
        var u = mgrUsers[uIdx];
        var uEmail = String(u.email || "").trim().toLowerCase();
        if (u.role === "customer" && u.active !== false && isCustomerGmail(uEmail) && optedEmails[uEmail] === undefined) {
          optedEmails[uEmail] = true;
          optedNames[uEmail] = u.full_name || "Valued Subscriber";
        }
      }

      var targetList = Object.keys(optedEmails);
      var sentCount = 0;
      for (var k = 0; k < targetList.length; k++) {
        var cEmail = targetList[k];
        var mailOut = await apiSendPromotionalEmail(cEmail, optedNames[cEmail], headline, body, activePlans);
        if (mailOut && mailOut.sent) sentCount++;
        await dbAddNotification({ email: cEmail, title: headline, message: body });
      }
      showMsg(
        "promo-msg",
        "ok",
        "Announcement published on the website and dispatched via PIGEM Support Services to " + sentCount + " opted-in @gmail.com Customer(s)."
      );
    }

    if (currentManager) {
      await dbAddLog(getStaffIdentifier(currentManager), "Published Announcement: '" + headline + "' (" + target + ")");
    }
  } catch (err) {
    showMsg("promo-msg", "error", "Error: " + err.message);
  } finally {
    btn.disabled = false;
    togglePromoTarget();
    renderPromotionPreview();
  }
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
    '<option value="Needs Correction">Needs Correction</option>' +
    '<option value="Approved">Approved</option>' +
    '<option value="Rejected">Rejected</option>';
}

function onMgrReportTimeframeChange() {
  var tfEl = document.getElementById("rep-timeframe");
  var tf = tfEl ? tfEl.value : "all";
  var dw = document.getElementById("rep-date-wrap");
  var mw = document.getElementById("rep-month-wrap");
  if (dw) dw.classList.toggle("hidden", tf !== "daily");
  if (mw) mw.classList.toggle("hidden", tf !== "monthly");
  document.getElementById("rep-year-wrap").classList.toggle("hidden", tf !== "yearly");
  if (tf === "yearly" && !document.getElementById("rep-year").value) {
    document.getElementById("rep-year").value = getLocalTodayIso().slice(0, 4);
  }
  renderMgrReport();
}

function getMgrReportData() {
  var tfEl = document.getElementById("rep-timeframe");
  var dEl = document.getElementById("rep-date");
  var mEl = document.getElementById("rep-month");
  var fEl = document.getElementById("rep-filter-status");
  var tfMode = tfEl ? tfEl.value : "all";
  var exactDate = dEl ? dEl.value : "";
  var monthStr = mEl ? mEl.value : "";
  var filterVal = fEl ? fEl.value : "all";
  var tfLabel = getReportTimeframeLabel(tfMode, exactDate, monthStr);

  if (activeMgrReportTab === "agents") {
    var agents = (mgrUsers || []).filter(function (u) {
      if (u.role !== "agent") return false;
      if (filterVal === "active" && u.active === false) return false;
      if (filterVal === "inactive" && u.active !== false) return false;
      return true;
    });
    var scopedApps = mgrApps.filter(function (a) {
      return matchesReportTimeframeValue(a.created_at, tfMode, exactDate, monthStr);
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
    return {
      title: "Agent Workload Report",
      timeframeLabel: tfLabel,
      pieTitle: "Assigned Applications by Agent",
      barTitle: "Agent Workload Comparison",
      pieCenter: "Assigned",
      pieSlices: agentSlices,
      barRows: agentSlices,
      columns: ["Agent Name", "Username", "Status", "Assigned", "Approved", "Needs Correction", "Rejected"],
      rows: agents.map(function (ag) {
        var mine = scopedApps.filter(function (a) { return isAssignedToStaff(a.assigned_agent, ag); });
        return [
          ag.full_name || "-",
          "@" + (ag.username || "-"),
          ag.active === false ? "Disabled" : "Active",
          String(mine.length),
          String(mine.filter(function (a) { return a.status === "Approved"; }).length),
          String(mine.filter(function (a) { return a.status === "Needs Correction"; }).length),
          String(mine.filter(function (a) { return a.status === "Rejected"; }).length)
        ];
      }),
      badges: []
    };
  }

  var appRows = mgrApps.filter(function (a) {
    if (!matchesReportTimeframeValue(a.created_at, tfMode, exactDate, monthStr)) return false;
    if (filterVal === "all") return true;
    return String(a.status || "") === filterVal;
  });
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
  document.getElementById("rep-year").value = getLocalTodayIso().slice(0, 4);
  if (tfEl) tfEl.value = "all";
  if (dEl) dEl.value = getLocalTodayIso();
  if (mEl) mEl.value = getLocalMonthIso();
  if (fEl) fEl.value = "all";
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

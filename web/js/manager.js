var currentManager = null;
var mgrApps = [];
var mgrUsers = [];
var mgrLogs = [];
var activeMgrTab = "overview";
var activeMgrReportTab = "apps";
var activeMgrAppId = null;
var isMgrScreeningOnline = false;
var mgrOffers = [];
var mgrOffersPage = 0;
var mgrOffersFilter = "";
var mgrOffersSearch = "";
var supportedFormTypes = ["text", "email", "tel", "date", "select", "radio", "checkbox", "textarea", "document"];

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
    { label: "Encoding", value: encoding, color: "var(--status-blue)" },
    { label: "Needs correction", value: fix, color: "var(--status-red)" },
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
  activeMgrTab = tab;
  var allNavs = [
    "overview", "calendar",
    "app-all", "app-encoding", "app-override", "app-approved", "app-rejected",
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
    tab === "app-override" ||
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
  if (tab === "cms-plans") { loadAllCmsEditors(); }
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
    renderCmsPublishControls();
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

  var shouldNotifyCust = newStatus !== app.status && ["Encoding", "Approved", "Rejected", "Needs Correction"].includes(newStatus);
  var mailResult;
  if (shouldNotifyCust) {
    var custEmail = (app.corrected_copy && app.corrected_copy.contact_email) || app.email;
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
    ? (mailResult && mailResult.sent ? " The customer was emailed." : " The update is in the customer portal. No new email was sent.")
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
        '<td><span class="badge workflow-badge workflow-red">' + fix + '</span></td>' +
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

async function renderReferralLinksTab() {
  var body = document.getElementById("mgr-referral-links-body");
  if (!body) return;
  try {
    var links = await dbListAgentLinks();
    var referralLinks = links.filter(function(l) { return String(l.code || "").startsWith("REF-"); });
    if (!referralLinks.length) {
      body.innerHTML = '<tr><td colspan="5" class="muted">No referral links yet. Agents can create personal application links from their workspace.</td></tr>';
      return;
    }
    body.innerHTML = referralLinks.map(function(l) {
      var agent = mgrUsers.find(function(u) {return u.role === "agent" && agentOwnsLink(l,u);});
      var appCount = 0;
      for (var i = 0; i < mgrApps.length; i++) {
        if (mgrApps[i].agent_link_code === l.code) appCount++;
      }
      var url = getSiteBaseUrl() + "/apply.html?agent=" + encodeURIComponent(l.code);
      var action = '<button type="button" class="btn btn-outline btn-sm" data-url="' + escapeHtml(url) + '" onclick="navigator.clipboard.writeText(this.dataset.url).then(function(){showAlert(\'Copied\',\'Referral link copied.\')})">Copy Link</button>';
      if (appCount > 0) {
        action += ' <button type="button" class="btn btn-outline btn-sm" onclick="openManagerOverviewQueue(\'app-all\'); document.getElementById(\'mgr-filter\').value=\'' + escapeHtml(l.code) + '\'; renderManagerApps();">View ' + appCount + ' Application' + (appCount !== 1 ? 's' : '') + '</button>';
      }
      return '<tr><td><code>' + escapeHtml(l.code) + '</code></td><td>' + escapeHtml(agent ? agent.full_name : (l.agent_name || l.agent_email || "Manager")) + '</td><td><span class="badge badge-blue">' + appCount + '</span></td><td>' + action + '</td><td>' + formatDate(l.created_at) + '</td></tr>';
    }).join("");
  } catch (e) { body.innerHTML = '<tr><td colspan="5">Unable to load referral links. Please refresh.</td></tr>'; }
}

async function renderRegistrationLinksTab() {
  var body = document.getElementById("mgr-registration-links-body");
  if (!body) return;
  try {
    var links = await dbListAgentLinks();
    var regLinks = links.filter(function(l) { return String(l.code || "").startsWith("INV-"); });
    if (!regLinks.length) {
      body.innerHTML = '<tr><td colspan="5" class="muted">No registration links yet. Use "Create Registration Link" to invite new agents.</td></tr>';
      return;
    }
    body.innerHTML = regLinks.map(function(l) {
      var invite = true;
      var agent = mgrUsers.find(function(u) {return u.role === "agent" && agentOwnsLink(l,u);});
      var status = l.active ? "Ready" : "Used";
      var statusBadge = l.active ? "badge-green" : "badge-yellow";
      var action = "";
      if (l.active) {
        var url = getSiteBaseUrl() + "/agent-register.html?invite=" + encodeURIComponent(l.code);
        action = '<button type="button" class="btn btn-outline btn-sm" data-url="' + escapeHtml(url) + '" onclick="navigator.clipboard.writeText(this.dataset.url).then(function(){showAlert(\'Copied\',\'Registration link copied.\')})">Copy Link</button>';
      } else {
        action = '<span class="muted small">Link used or expired</span>';
      }
      return '<tr><td><code>' + escapeHtml(l.code) + '</code></td><td>' + escapeHtml(l.agent_name || l.agent_email || l.note || "—") + '</td><td><span class="badge ' + statusBadge + '">' + status + '</span></td><td>' + action + '</td><td>' + formatDate(l.created_at) + '</td></tr>';
    }).join("");
  } catch (e) { body.innerHTML = '<tr><td colspan="5">Unable to load registration links. Please refresh.</td></tr>'; }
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
    '<option value="Needs Correction">Needs Correction</option>' +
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
          String(mine.filter(function (a) { return a.status === "Needs Correction"; }).length),
          String(mine.filter(function (a) { return a.status === "Rejected"; }).length)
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
      columns: ["Agent Name", "Username", "Status", "Assigned", "Approved", "Needs Correction", "Rejected"],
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

function getOffersFromStorage() {
  if (!isDemoMode()) return [];
  try {
    var data = localStorage.getItem("pigem_offers_demo");
    if (data) return JSON.parse(data);
  } catch (e) {}
  return [];
}

function saveOffersToStorage(offers) {
  if (!isDemoMode()) return false;
  try {
    localStorage.setItem("pigem_offers_demo", JSON.stringify(offers));
    return true;
  } catch (e) {
    return false;
  }
}

function loadOffersData() {
  mgrOffers = getOffersFromStorage();
}

function isDemoMode() {
  return typeof IS_DEMO_MODE !== "undefined" && IS_DEMO_MODE === true;
}

var offersDraftSelection = new Set();
var offersPublishedSelection = new Set();

function renderOffersDraftTab() {
  var box = document.getElementById("offers-draft-list");
  if (!box) return;
  loadOffersData();
  var draftOffers = mgrOffers.filter(function(o) { return o.status === "draft"; });
  var toolbar = document.getElementById("offers-draft-toolbar");
  if (toolbar && !toolbar.dataset.initialized) {
    toolbar.innerHTML = '<label>Search<input type="search" id="offers-draft-search" placeholder="Search draft offers..." oninput="filterOffersDraft()"></label>' +
      '<label>Filter<select id="offers-draft-filter" onchange="filterOffersDraft()"><option value="">All scopes</option><option value="notifications">Internal notifications + Gmail (opted-in)</option><option value="test">Test email only</option></select></label>' +
      '<label>Rows<select id="offers-draft-size" onchange="filterOffersDraft()"><option value="8">8</option><option value="16">16</option><option value="32">32</option></select></label>' +
      '<div class="ui-toolbar-end" style="display:flex; align-items:center; gap:8px;">' +
        '<label style="display:flex; align-items:center; gap:6px; font-weight:600; cursor:pointer;">' +
          '<input type="checkbox" id="offers-draft-select-all" onchange="toggleOffersDraftSelectAll(this)"> Select All' +
        '</label>' +
        '<span id="offers-draft-selected-count" class="muted small" style="display:none">0 selected</span>' +
        '<button type="button" class="btn btn-outline btn-sm" id="offers-draft-bulk-delete" onclick="confirmBulkDeleteOffers(\'draft\')" style="display:none">Delete Selected</button>' +
      '</div>';
    toolbar.dataset.initialized = "true";
  }
  updateOffersDraftSelectionUI();
  var list = applicationListPage(box, draftOffers, renderOffersDraftTab, {
    search: document.getElementById("offers-draft-search"),
    statusFilter: document.getElementById("offers-draft-filter"),
    pageSize: document.getElementById("offers-draft-size"),
    defaultPageSize: 8,
    scope: "draft",
    status: function(o) { return o.target || "notifications"; },
    fields: function(o) { return [o.headline, o.body, o.target, o.testRecipient || ""]; }
  });
  if (list.length === 0) {
    box.innerHTML = '<div class="card muted" style="text-align:center; padding:26px">No draft offers. Click "+ Create Offer" to start.</div>';
    return;
  }
  var html = "";
  for (var i = 0; i < list.length; i++) {
    var o = list[i];
    var isSelected = offersDraftSelection.has(o.id);
    var scopeLabel = o.target === "test" ? "Test email to " + escapeHtml(o.testRecipient) : "Internal notifications + Gmail (opted-in customers)";
    var created = formatDate(o.created_at);
    html +=
      '<div class="q-card' + (isSelected ? ' selected' : '') + '">' +
        '<div class="q-head">' +
          '<div style="display:flex; align-items:flex-start; gap:8px;">' +
            '<input type="checkbox" class="offer-row-checkbox" value="' + escapeHtml(o.id) + '"' + (isSelected ? ' checked' : '') + ' onchange="toggleOffersDraftRowSelection(this)">' +
            '<div style="flex:1;">' +
              '<div class="q-name">' + escapeHtml(o.headline) + ' <span class="badge badge-gray">Draft</span></div>' +
              '<div class="q-sub" style="margin-top:6px; display:flex; gap:8px; align-items:center; flex-wrap:wrap">' +
                '<span class="muted small">Created: ' + escapeHtml(created) + '</span>' +
                '<span class="badge badge-blue">' + escapeHtml(scopeLabel) + '</span>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex; gap:6px; flex-wrap:wrap">' +
            '<button type="button" class="btn btn-outline btn-sm" onclick="openOfferEditorModal(\'' + escapeHtml(o.id) + '\')">Edit</button>' +
            '<button type="button" class="btn btn-outline btn-sm" onclick="previewOffer(\'' + escapeHtml(o.id) + '\')">See Details</button>' +
            '<button type="button" class="btn btn-primary btn-sm" onclick="confirmPublishOffer(\'' + escapeHtml(o.id) + '\')">Publish</button>' +
            '<button type="button" class="btn btn-outline btn-sm" style="color:var(--bad);border-color:#fecdca;" onclick="confirmDeleteOffer(\'' + escapeHtml(o.id) + '\')">Delete</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }
  box.innerHTML = html;
}

function updateOffersDraftSelectionUI() {
  var count = offersDraftSelection.size;
  var countEl = document.getElementById("offers-draft-selected-count");
  var bulkDeleteEl = document.getElementById("offers-draft-bulk-delete");
  var selectAllEl = document.getElementById("offers-draft-select-all");
  if (countEl) {
    countEl.textContent = count + " selected";
    countEl.style.display = count > 0 ? "inline" : "none";
  }
  if (bulkDeleteEl) bulkDeleteEl.style.display = count > 0 ? "inline-block" : "none";
  if (selectAllEl) selectAllEl.checked = false;
}

function toggleOffersDraftSelectAll(checkbox) {
  var rows = document.querySelectorAll("#offers-draft-list .offer-row-checkbox");
  if (checkbox.checked) {
    rows.forEach(function(cb) {
      cb.checked = true;
      offersDraftSelection.add(cb.value);
    });
  } else {
    rows.forEach(function(cb) {
      cb.checked = false;
      offersDraftSelection.delete(cb.value);
    });
  }
  updateOffersDraftSelectionUI();
}

function toggleOffersDraftRowSelection(checkbox) {
  if (checkbox.checked) {
    offersDraftSelection.add(checkbox.value);
  } else {
    offersDraftSelection.delete(checkbox.value);
  }
  updateOffersDraftSelectionUI();
}

function renderOffersPublishedTab() {
  var box = document.getElementById("offers-published-list");
  if (!box) return;
  loadOffersData();
  var pubOffers = mgrOffers.filter(function(o) { return o.status === "published"; });
  var toolbar = document.getElementById("offers-published-toolbar");
  if (toolbar && !toolbar.dataset.initialized) {
    toolbar.innerHTML = '<label>Search<input type="search" id="offers-pub-search" placeholder="Search published offers..." oninput="filterOffersPublished()"></label>' +
      '<label>Rows<select id="offers-pub-size" onchange="filterOffersPublished()"><option value="8">8</option><option value="16">16</option><option value="32">32</option></select></label>' +
      '<div class="ui-toolbar-end" style="display:flex; align-items:center; gap:8px;">' +
        '<label style="display:flex; align-items:center; gap:6px; font-weight:600; cursor:pointer;">' +
          '<input type="checkbox" id="offers-pub-select-all" onchange="toggleOffersPublishedSelectAll(this)"> Select All' +
        '</label>' +
        '<span id="offers-pub-selected-count" class="muted small" style="display:none">0 selected</span>' +
        '<button type="button" class="btn btn-outline btn-sm" id="offers-pub-bulk-delete" onclick="confirmBulkDeleteOffers(\'published\')" style="display:none">Delete Selected</button>' +
      '</div>';
    toolbar.dataset.initialized = "true";
  }
  updateOffersPublishedSelectionUI();
  var list = applicationListPage(box, pubOffers, renderOffersPublishedTab, {
    search: document.getElementById("offers-pub-search"),
    pageSize: document.getElementById("offers-pub-size"),
    defaultPageSize: 8,
    scope: "published",
    status: function(o) { return o.status; },
    fields: function(o) { return [o.headline, o.body, o.target, o.testRecipient || ""]; }
  });
  if (list.length === 0) {
    box.innerHTML = '<div class="card muted" style="text-align:center; padding:26px">No published offers yet.</div>';
    return;
  }
  var html = "";
  for (var i = 0; i < list.length; i++) {
    var o = list[i];
    var isSelected = offersPublishedSelection.has(o.id);
    var scopeLabel = o.target === "test" ? "Test email to " + escapeHtml(o.testRecipient) : "Internal notifications + Gmail (opted-in customers)";
    var sent = formatDate(o.published_at);
    var statusBadgeHtml = '<span class="badge badge-green">Published</span>';
    html +=
      '<div class="q-card' + (isSelected ? ' selected' : '') + '">' +
        '<div class="q-head">' +
          '<div style="display:flex; align-items:flex-start; gap:8px;">' +
            '<input type="checkbox" class="offer-row-checkbox" value="' + escapeHtml(o.id) + '"' + (isSelected ? ' checked' : '') + ' onchange="toggleOffersPublishedRowSelection(this)">' +
            '<div style="flex:1;">' +
              '<div class="q-name">' + escapeHtml(o.headline) + ' ' + statusBadgeHtml + '</div>' +
              '<div class="q-sub" style="margin-top:6px; display:flex; gap:8px; align-items:center; flex-wrap:wrap">' +
                '<span class="muted small">Sent: ' + escapeHtml(sent) + '</span>' +
                '<span class="badge badge-blue">' + escapeHtml(scopeLabel) + '</span>' +
                '<span class="badge badge-gray">Sent: Unavailable</span>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex; gap:6px; flex-wrap:wrap">' +
            '<button type="button" class="btn btn-outline btn-sm" onclick="previewOffer(\'' + escapeHtml(o.id) + '\')">See Details</button>' +
            '<button type="button" class="btn btn-outline btn-sm" style="color:var(--bad);border-color:#fecdca;" onclick="confirmDeleteOffer(\'' + escapeHtml(o.id) + '\')">Delete</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }
  box.innerHTML = html;
}

function updateOffersPublishedSelectionUI() {
  var count = offersPublishedSelection.size;
  var countEl = document.getElementById("offers-pub-selected-count");
  var bulkDeleteEl = document.getElementById("offers-pub-bulk-delete");
  var selectAllEl = document.getElementById("offers-pub-select-all");
  if (countEl) {
    countEl.textContent = count + " selected";
    countEl.style.display = count > 0 ? "inline" : "none";
  }
  if (bulkDeleteEl) bulkDeleteEl.style.display = count > 0 ? "inline-block" : "none";
  if (selectAllEl) selectAllEl.checked = false;
}

function toggleOffersPublishedSelectAll(checkbox) {
  var rows = document.querySelectorAll("#offers-published-list .offer-row-checkbox");
  if (checkbox.checked) {
    rows.forEach(function(cb) {
      cb.checked = true;
      offersPublishedSelection.add(cb.value);
    });
  } else {
    rows.forEach(function(cb) {
      cb.checked = false;
      offersPublishedSelection.delete(cb.value);
    });
  }
  updateOffersPublishedSelectionUI();
}

function toggleOffersPublishedRowSelection(checkbox) {
  if (checkbox.checked) {
    offersPublishedSelection.add(checkbox.value);
  } else {
    offersPublishedSelection.delete(checkbox.value);
  }
  updateOffersPublishedSelectionUI();
}

function filterOffersDraft() { renderOffersDraftTab(); }
function filterOffersPublished() { renderOffersPublishedTab(); }

function openOfferEditorModal(offerId) {
  var isEdit = Boolean(offerId);
  var offer = null;
  if (isEdit) {
    loadOffersData();
    offer = mgrOffers.find(function(o) { return o.id === offerId; });
    if (!offer) return;
  }
  var headline = isEdit ? offer.headline : "";
  var target = isEdit ? offer.target : "notifications";
  var testRecipient = isEdit ? (offer.testRecipient || "") : "";
  var body = isEdit ? offer.body : "";
  var targetOptions = [
    '<option value="notifications" ' + (target === "notifications" ? "selected" : "") + '>Internal notifications + Gmail (opted-in customers)</option>',
    '<option value="test" ' + (target === "test" ? "selected" : "") + '>Test email to one Gmail address</option>'
  ];
  openPopup(
    '<h3>' + (isEdit ? "Edit Offer" : "Create Offer") + '</h3>' +
    '<p class="small muted">Offers are sent to eligible customers via dashboard notification and Gmail (subject to consent).</p>' +
    '<form class="mt" novalidate onsubmit="saveOfferFromModal(event, \'' + (isEdit ? escapeHtml(offerId) : "") + '\')">' +
      '<div class="field"><label for="offer-headline">Headline</label><input id="offer-headline" type="text" required value="' + escapeHtml(headline) + '" placeholder="e.g. Special Speed Boost for Cavite" /></div>' +
      '<div class="field"><label for="offer-target">Recipient Scope</label><select id="offer-target" onchange="toggleOfferTestRecipient()">' + targetOptions.join("") + '</select></div>' +
      '<div class="field" id="offer-test-wrap" style="display:' + (target === "test" ? "block" : "none") + '"><label for="offer-test-recipient">Test Recipient (Gmail only)</label><input id="offer-test-recipient" type="email" value="' + escapeHtml(testRecipient) + '" placeholder="customer@gmail.com" /><small class="muted">Must be a valid @gmail.com address.</small></div>' +
      '<div class="field"><label for="offer-body">Message</label><textarea id="offer-body" rows="4" required placeholder="Describe the offer...">' + escapeHtml(body) + '</textarea></div>' +
      '<div id="offer-preview" class="card mt" style="background:var(--soft); padding:12px; border-radius:8px;"><h4 style="margin-top:0">Preview</h4><strong id="offer-preview-title">' + escapeHtml(headline || "Headline") + '</strong><p id="offer-preview-body">' + escapeHtml(body || "Message body") + '</p><p class="small muted" id="offer-preview-scope"></p></div>' +
      '<div id="offer-msg" class="msg mt"></div>' +
      '<div class="row mt" style="justify-content:flex-end; gap:8px;">' +
        '<button type="button" class="btn btn-outline btn-sm" onclick="closePopup()">Cancel</button>' +
        '<button type="submit" class="btn btn-primary" id="btn-save-offer">' + (isEdit ? "Save Changes" : "Save as Draft") + '</button>' +
      '</div>' +
    '</form>',
    { wide: true, showCloseX: true, closeOnBackdrop: true }
  );
  updateOfferPreview();
  document.getElementById("offer-headline").addEventListener("input", updateOfferPreview);
  document.getElementById("offer-body").addEventListener("input", updateOfferPreview);
  document.getElementById("offer-target").addEventListener("change", updateOfferPreview);
  document.getElementById("offer-test-recipient").addEventListener("input", updateOfferPreview);
}

function updateOfferPreview() {
  var headline = document.getElementById("offer-headline")?.value || "";
  var body = document.getElementById("offer-body")?.value || "";
  var target = document.getElementById("offer-target")?.value || "notifications";
  var testRecipient = document.getElementById("offer-test-recipient")?.value || "";
  var titleEl = document.getElementById("offer-preview-title");
  var bodyEl = document.getElementById("offer-preview-body");
  var scopeEl = document.getElementById("offer-preview-scope");
  if (titleEl) titleEl.textContent = headline || "Headline";
  if (bodyEl) bodyEl.textContent = body || "Message body";
  if (scopeEl) {
    if (target === "test") scopeEl.textContent = "Scope: Test email to " + (testRecipient || "[enter Gmail address]");
    else scopeEl.textContent = "Scope: Internal notifications + Gmail to opted-in customers";
  }
  toggleOfferTestRecipient();
}

function toggleOfferTestRecipient() {
  var target = document.getElementById("offer-target")?.value;
  var wrap = document.getElementById("offer-test-wrap");
  if (wrap) wrap.style.display = (target === "test") ? "block" : "none";
}

async function saveOfferFromModal(event, offerId) {
  event.preventDefault();
  var headline = document.getElementById("offer-headline").value.trim();
  var target = document.getElementById("offer-target").value;
  var testRecipient = document.getElementById("offer-test-recipient").value.trim().toLowerCase();
  var body = document.getElementById("offer-body").value.trim();
  if (!headline || !body) {
    showMsg("offer-msg", "error", "Headline and message are required.");
    return;
  }
  if (target === "test" && (!testRecipient || !testRecipient.endsWith("@gmail.com"))) {
    showMsg("offer-msg", "error", "Test recipient must be a valid @gmail.com address.");
    return;
  }
  loadOffersData();
  var now = new Date().toISOString();
  var offer;
  if (offerId) {
    offer = mgrOffers.find(function(o) { return o.id === offerId; });
    if (!offer) { showMsg("offer-msg", "error", "Offer not found."); return; }
    offer.headline = headline;
    offer.target = target;
    offer.testRecipient = target === "test" ? testRecipient : "";
    offer.body = body;
    offer.updated_at = now;
  } else {
    offer = {
      id: "offer-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8),
      headline: headline,
      target: target,
      testRecipient: target === "test" ? testRecipient : "",
      body: body,
      status: "draft",
      created_at: now,
      published_at: null,
      sent_count: 0
    };
    mgrOffers.push(offer);
  }
  var saved = saveOffersToStorage(mgrOffers);
  if (!saved) {
    showMsg("offer-msg", "error", "Cannot save: demo mode is disabled. Enable IS_DEMO_MODE in db.js to persist offers locally.");
    return;
  }
  closePopup();
  if (activeMgrTab === "offers-draft") renderOffersDraftTab();
  else if (activeMgrTab === "offers-published") renderOffersPublishedTab();
  showAlert("Saved", "Offer saved as draft (demo mode).", "good");
}

function previewOffer(offerId) {
  loadOffersData();
  var offer = mgrOffers.find(function(o) { return o.id === offerId; });
  if (!offer) return;
  var scopeLabel = offer.target === "test" ? "Test email to " + escapeHtml(offer.testRecipient) : "Internal notifications + Gmail (opted-in customers)";
  openPopup(
    '<h3>Offer Preview</h3>' +
    '<div class="card" style="background:var(--soft); padding:16px; border-radius:8px;">' +
      '<strong style="font-size:18px">' + escapeHtml(offer.headline) + '</strong>' +
      '<p class="mt">' + escapeHtml(offer.body) + '</p>' +
      '<p class="small muted mt">Scope: ' + escapeHtml(scopeLabel) + '</p>' +
      '<p class="small muted">Status: ' + escapeHtml(offer.status) + (offer.published_at ? ' · Published: ' + formatDate(offer.published_at) : '') + '</p>' +
    '</div>' +
    '<div class="row mt" style="justify-content:flex-end"><button type="button" class="btn btn-primary" onclick="closePopup()">Close</button></div>',
    { wide: true, showCloseX: true, closeOnBackdrop: true }
  );
}

function confirmPublishOffer(offerId) {
  loadOffersData();
  var offer = mgrOffers.find(function(o) { return o.id === offerId; });
  if (!offer) return;
  var scopeLabel = offer.target === "test" ? "Test email to " + escapeHtml(offer.testRecipient) : "Internal notifications + Gmail (opted-in customers)";
  openConfirmPopup(
    "Publish Offer?",
    "Publishing is not available. This action requires Batch 2 backend for consent tracking and notification dispatch.<br><br>" +
    "Recipient scope: <b>" + escapeHtml(scopeLabel) + "</b><br>" +
    "Estimated recipients: <b>Unavailable</b> (requires backend consent tracking).<br><br>" +
    "<span class='muted small'>This offer will remain in Draft status until publishing is enabled via backend.</span>",
    "Publish",
    async function() {
      showAlert("Publishing Disabled", "Offer publishing requires Batch 2 backend for consent tracking and notification dispatch. This offer remains in Draft status.", "warn");
    },
    true
  );
}

async function publishOffer(offerId) {
  showAlert("Publishing Disabled", "Offer publishing requires Batch 2 backend for consent tracking and notification dispatch. This offer remains in Draft status.", "warn");
}

function confirmDeleteOffer(offerId) {
  loadOffersData();
  var offer = mgrOffers.find(function(o) { return o.id === offerId; });
  if (!offer) return;
  openConfirmPopup(
    "Delete Offer?",
    "Permanently delete offer <b>" + escapeHtml(offer.headline) + "</b>? This cannot be undone.",
    "Delete",
    async function() { await deleteOffer(offerId); },
    true
  );
}

async function deleteOffer(offerId) {
  loadOffersData();
  mgrOffers = mgrOffers.filter(function(o) { return o.id !== offerId; });
  saveOffersToStorage(mgrOffers);
  offersDraftSelection.delete(offerId);
  offersPublishedSelection.delete(offerId);
  if (activeMgrTab === "offers-draft") renderOffersDraftTab();
  else if (activeMgrTab === "offers-published") renderOffersPublishedTab();
  showAlert("Deleted", "Offer removed.", "good");
}

function confirmBulkDeleteOffers(tab) {
  var selection = tab === "draft" ? offersDraftSelection : offersPublishedSelection;
  var count = selection.size;
  if (count === 0) return;
  var scope = tab === "draft" ? "Draft" : "Published";
  openConfirmPopup(
    "Delete " + count + " " + scope + " Offer" + (count !== 1 ? "s" : "") + "?",
    "Permanently delete <b>" + count + "</b> selected " + scope.toLowerCase() + " offer" + (count !== 1 ? "s" : "") + "? This cannot be undone.",
    "Delete",
    async function() { await bulkDeleteOffers(tab); },
    true
  );
}

async function bulkDeleteOffers(tab) {
  var selection = tab === "draft" ? offersDraftSelection : offersPublishedSelection;
  if (selection.size === 0) return;
  loadOffersData();
  var idsToDelete = Array.from(selection);
  mgrOffers = mgrOffers.filter(function(o) { return !idsToDelete.includes(o.id); });
  saveOffersToStorage(mgrOffers);
  selection.clear();
  if (activeMgrTab === "offers-draft") renderOffersDraftTab();
  else if (activeMgrTab === "offers-published") renderOffersPublishedTab();
  showAlert("Deleted", idsToDelete.length + " offer" + (idsToDelete.length !== 1 ? "s" : "") + " removed.", "good");
}

// ===== F-13 CMS Tab Handlers =====

function renderCmsAnnouncementsTab() {
  var box = document.getElementById("cms-announcements-list");
  if (!box) return;
  var c = getSiteContent();
  var announcements = c.announcements || [];
  var maintenance = c.maintenance || false;

  var toolbar = document.getElementById("cms-announcements-toolbar");
  if (toolbar) {
    toolbar.innerHTML = '<label>Status<select id="cms-ann-filter" onchange="renderCmsAnnouncementsTab()"><option value="">All</option><option value="draft">Draft</option><option value="scheduled">Scheduled</option><option value="published">Published</option><option value="ended">Ended</option><option value="archived">Archived</option></select></label>' +
      '<label>Rows<select id="cms-ann-size" onchange="renderCmsAnnouncementsTab()"><option value="8">8</option><option value="16">16</option><option value="32">32</option></select></label>';
  }

  var statusFilter = document.getElementById("cms-ann-filter")?.value || "";
  var filtered = announcements.filter(function(a) { return !statusFilter || a.state === statusFilter; });

  var list = applicationListPage(box, filtered, renderCmsAnnouncementsTab, {
    statusFilter: document.getElementById("cms-ann-filter"),
    pageSize: document.getElementById("cms-ann-size"),
    defaultPageSize: 8,
    status: function(a) { return a.state; },
    fields: function(a) { return [a.content?.title || "", a.content?.description || "", a.content?.type || ""]; }
  });

  if (list.length === 0) {
    box.innerHTML = '<div class="card muted" style="text-align:center; padding:26px">No announcements found. Use the content editor to create drafts.</div>';
    return;
  }

  var html = "";
  for (var i = 0; i < list.length; i++) {
    var a = list[i];
    var content = a.content || a.definition || {};
    var stateBadge = "";
    if (a.state === "draft") stateBadge = '<span class="badge badge-gray">Draft</span>';
    else if (a.state === "scheduled") stateBadge = '<span class="badge badge-blue">Scheduled</span>';
    else if (a.state === "published") stateBadge = '<span class="badge badge-green">Published</span>';
    else if (a.state === "ended") stateBadge = '<span class="badge badge-yellow">Ended</span>';
    else if (a.state === "archived") stateBadge = '<span class="badge badge-gray">Archived</span>';

    var actions = [];
    if (a.state === "draft" || a.state === "scheduled") {
      actions.push('<button type="button" class="btn btn-outline btn-sm" onclick="openCmsAnnouncementEditor(' + a.id + ')">Edit</button>');
      actions.push('<button type="button" class="btn btn-primary btn-sm" onclick="cmsAnnouncementAction(\'publish\', ' + a.id + ')">Publish</button>');
      if (a.state === "draft") actions.push('<button type="button" class="btn btn-outline btn-sm" onclick="cmsAnnouncementAction(\'schedule\', ' + a.id + ')">Schedule</button>');
    }
    if (a.state === "published" && content.type && content.type.endsWith("maintenance")) {
      actions.push('<button type="button" class="btn btn-outline btn-sm" onclick="cmsAnnouncementAction(\'start_maintenance\', ' + a.id + ')">Pause Applications</button>');
    }
    if (a.state === "published" || a.state === "scheduled") {
      actions.push('<button type="button" class="btn btn-outline btn-sm" onclick="cmsAnnouncementAction(\'end\', ' + a.id + ')">End</button>');
    }
    if (a.state === "ended" || a.state === "draft") {
      actions.push('<button type="button" class="btn btn-outline btn-sm" style="color:var(--bad);border-color:#fecdca;" onclick="cmsAnnouncementAction(\'archive\', ' + a.id + ')">Archive</button>');
    }
    actions.push('<button type="button" class="btn btn-outline btn-sm" onclick="cmsAnnouncementAction(\'preview\', ' + a.id + ')">Preview</button>');

    html +=
      '<div class="q-card">' +
        '<div class="q-head">' +
          '<div>' +
            '<div class="q-name">' + escapeHtml(content.title || "Untitled") + ' ' + stateBadge + '</div>' +
            '<div class="q-sub" style="margin-top:6px; display:flex; gap:8px; align-items:center; flex-wrap:wrap">' +
              '<span class="muted small">Type: ' + escapeHtml(content.type || "general") + '</span>' +
              '<span class="muted small">#' + a.id + '</span>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex; gap:6px; flex-wrap:wrap">' + actions.join("") + '</div>' +
        '</div>' +
      '</div>';
  }
  box.innerHTML = html;
}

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
  var c = getSiteContent();
  document.getElementById("cms-footer-msg").textContent = "";
  document.getElementById("cms-footer-copyright").value = c.footer_copyright || "© 2026 PIGEM. All rights reserved.";

  renderKeyValueEditor("cms-footer-nav-editor", "footer_nav", c.footer_nav || []);
  renderKeyValueEditor("cms-footer-social-editor", "footer_social", c.footer_social || []);
  renderKeyValueEditor("cms-footer-legal-editor", "footer_legal", c.footer_legal || []);
}

function renderCmsFormsTab() {
  var c = getSiteContent();
  document.getElementById("cms-forms-msg").textContent = "";
  document.getElementById("cms-forms-editor").innerHTML = renderFormsEditor(c.form || {});
}

function renderCmsPreviewTab() {
  var badge = document.getElementById("cms-preview-mode-badge");
  var toggle = document.getElementById("cms-preview-draft-toggle");
  var iframe = document.getElementById("cms-preview-iframe");
  var validation = document.getElementById("cms-preview-validation");

  if (badge) badge.textContent = toggle?.checked ? "Draft" : "Live";
  if (badge) badge.className = "badge " + (toggle?.checked ? "badge-blue" : "badge-green");

  if (iframe) {
    var src = "index.html" + (toggle?.checked ? "?preview_cms=1" : "");
    if (iframe.src !== window.location.origin + "/" + src) {
      iframe.src = src;
    }
  }

  var c = getSiteContent();
  var errors = validateCmsContent(c);
  if (validation && errors.length > 0) {
    validation.hidden = false;
    validation.innerHTML = '<h4 style="color:var(--bad); margin-top:0">Validation Issues (Draft)</h4><ul>' + errors.map(function(e) { return '<li>' + escapeHtml(e) + '</li>'; }).join("") + '</ul>';
  } else if (validation) {
    validation.hidden = true;
  }
}

function toggleCmsPreviewMode() {
  renderCmsPreviewTab();
}

function saveCmsHomeDraft() {
  var c = getSiteContent();
  c.hero_slide_count = Number(document.getElementById("cms-hero-slide-count")?.value || 3);
  c.home_slides = collectSlideSelections("home");
  c.promotions = collectContentEditorSection("cms-home-promotions-editor", "promotions");
  saveSiteContent(c);
  showMsg("cms-home-msg", "ok", "Home page draft saved. Changes are not live until published (Batch 2).");
}

function cancelCmsHomeEdits() {
  loadAllCmsEditors(true);
  showMsg("cms-home-msg", "info", "Unsaved Home page edits cleared.");
}

function saveCmsAboutDraft() {
  var c = getSiteContent();
  c.about = c.about || {};
  c.about.mission = document.getElementById("cms-about-lead").value.trim();
  c.about.story = document.getElementById("cms-about-s1").value.trim();
  c.about.story2 = document.getElementById("cms-about-s2").value.trim();
  c.contact_email = document.getElementById("cms-contact-email").value.trim();
  c.contact_phone = document.getElementById("cms-contact-phone").value.trim();
  c.contact_address = document.getElementById("cms-contact-addr").value.trim();
  c.hero_slide_count = Number(document.getElementById("cms-hero-slide-count")?.value || 3);
  c.about_slides = collectSlideSelections("about");
  saveMediaAssetsFromEditor(c);
  saveSiteContent(c);
  showMsg("cms-about-msg", "ok", "About Us draft saved. Changes are not live until published (Batch 2).");
}

function cancelCmsAboutEdits() {
  loadAllCmsEditors(true);
  showMsg("cms-about-msg", "info", "Unsaved About Us edits cleared.");
}

function saveCmsFooterDraft() {
  var c = getSiteContent();
  c.footer_copyright = document.getElementById("cms-footer-copyright").value.trim();
  c.footer_nav = collectKeyValueEditor("cms-footer-nav-editor");
  c.footer_social = collectKeyValueEditor("cms-footer-social-editor");
  c.footer_legal = collectKeyValueEditor("cms-footer-legal-editor");
  saveSiteContent(c);
  showMsg("cms-footer-msg", "ok", "Footer draft saved. Changes are not live until published (Batch 2).");
}

function cancelCmsFooterEdits() {
  loadAllCmsEditors(true);
  showMsg("cms-footer-msg", "info", "Unsaved Footer edits cleared.");
}

function saveCmsFormsDraft() {
  var c = getSiteContent();
  c.form = collectFormsEditor();
  saveSiteContent(c);
  showMsg("cms-forms-msg", "ok", "Application Forms draft saved. Changes are not live until published (Batch 2).");
}

function cancelCmsFormsEdits() {
  loadAllCmsEditors(true);
  showMsg("cms-forms-msg", "info", "Unsaved Application Forms edits cleared.");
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
  var c = getSiteContent();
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

function openCmsAnnouncementEditor(id) {
  var c = getSiteContent();
  var announcements = c.announcements || [];
  var a = announcements.find(function(item) { return item.id === id; });
  if (!a) {
    showAlert("Not Found", "Announcement #" + id + " not found.", "bad");
    return;
  }
  var content = a.content || a.definition || {};
  var state = a.state || "draft";
  var stateLabel = state.charAt(0).toUpperCase() + state.slice(1);
  var isDraft = state === "draft" || state === "scheduled";

  var typeOptions = ["general", "maintenance_scheduled", "maintenance_urgent", "promotion", "system_update"];
  var typeHtml = typeOptions.map(function(t) {
    return '<option value="' + t + '"' + (content.type === t ? ' selected' : '') + '>' + t.replace(/_/g, ' ') + '</option>';
  }).join("");

  var html = '<h2>' + (isDraft ? 'Edit' : 'View') + ' Announcement <span class="badge badge-' + (state === "published" ? "green" : state === "scheduled" ? "blue" : state === "ended" ? "yellow" : "gray") + '">' + stateLabel + '</span></h2>' +
    '<p class="small muted">ID: #' + a.id + (a.created_at ? ' · Created ' + formatDate(a.created_at) : '') + '</p>' +
    '<div id="cms-ann-editor-msg" class="msg"></div>' +
    '<div class="field"><label>Title</label><input id="cms-ann-title" type="text" value="' + escapeHtml(content.title || "") + '"' + (isDraft ? '' : ' readonly') + ' /></div>' +
    '<div class="field"><label>Type</label><select id="cms-ann-type"' + (isDraft ? '' : ' disabled') + '>' + typeHtml + '</select></div>' +
    '<div class="field"><label>Description</label><textarea id="cms-ann-desc" rows="4"' + (isDraft ? '' : ' readonly') + '>' + escapeHtml(content.description || "") + '</textarea></div>' +
    '<div class="field"><label>Link URL (optional)</label><input id="cms-ann-link" type="url" value="' + escapeHtml(content.link || "") + '"' + (isDraft ? '' : ' readonly') + ' placeholder="https://example.com" /></div>' +
    '<div class="field"><label>Publish Date (for scheduled)</label><input id="cms-ann-publish-date" type="datetime-local" value="' + (content.publish_at ? content.publish_at.replace('Z', '').replace(' ', 'T') : '') + '"' + (isDraft ? '' : ' disabled') + ' /></div>' +
    '<div class="field"><label>End Date (optional)</label><input id="cms-ann-end-date" type="datetime-local" value="' + (content.end_at ? content.end_at.replace('Z', '').replace(' ', 'T') : '') + '"' + (isDraft ? '' : ' disabled') + ' /></div>' +
    '<div class="row mt" style="justify-content:flex-end; gap:8px; flex-wrap:wrap">';

  if (isDraft) {
    html += '<button type="button" class="btn btn-outline btn-sm" onclick="closePopup()">Cancel</button>' +
      '<button type="button" class="btn btn-primary btn-sm" onclick="saveCmsAnnouncementDraft(' + id + ')">Save Draft</button>';
    if (state === "draft") {
      html += '<button type="button" class="btn btn-primary btn-sm" onclick="cmsAnnouncementAction(\'publish\', ' + id + ')">Publish Now</button>' +
        '<button type="button" class="btn btn-outline btn-sm" onclick="cmsAnnouncementAction(\'schedule\', ' + id + ')">Schedule</button>';
    }
  } else {
    if (state === "published") {
      html += '<button type="button" class="btn btn-outline btn-sm" onclick="cmsAnnouncementAction(\'end\', ' + id + ')">End</button>';
    }
    if (state === "published" || state === "scheduled") {
      html += '<button type="button" class="btn btn-outline btn-sm" onclick="cmsAnnouncementAction(\'preview\', ' + id + ')">Preview</button>';
    }
    if (state === "ended" || state === "draft") {
      html += '<button type="button" class="btn btn-outline btn-sm" style="color:var(--bad);border-color:#fecdca;" onclick="cmsAnnouncementAction(\'archive\', ' + id + ')">Archive</button>';
    }
    html += '<button type="button" class="btn btn-outline btn-sm" onclick="closePopup()">Close</button>';
  }
  html += '</div>';

  openPopup(html, { wide: true, showCloseX: true, closeOnBackdrop: true, closeOnEscape: true });
}

function saveCmsAnnouncementDraft(id) {
  var c = getSiteContent();
  var announcements = c.announcements || [];
  var idx = announcements.findIndex(function(item) { return item.id === id; });
  if (idx === -1) {
    showMsg("cms-ann-editor-msg", "error", "Announcement not found.");
    return;
  }
  var content = announcements[idx].content || announcements[idx].definition || {};
  content.title = document.getElementById("cms-ann-title").value.trim();
  content.description = document.getElementById("cms-ann-desc").value.trim();
  content.type = document.getElementById("cms-ann-type").value;
  content.link = document.getElementById("cms-ann-link").value.trim();
  var pubDate = document.getElementById("cms-ann-publish-date").value;
  var endDate = document.getElementById("cms-ann-end-date").value;
  if (pubDate) content.publish_at = pubDate + ":00";
  if (endDate) content.end_at = endDate + ":00";
  announcements[idx].content = content;
  announcements[idx].definition = content;
  c.announcements = announcements;
  try {
    saveSiteContent(c);
    closePopup();
    renderCmsAnnouncementsTab();
    showMsg("cms-announcements-msg", "ok", "Announcement draft saved (localStorage). Backend sync requires Batch 2.");
  } catch (e) {
    showMsg("cms-ann-editor-msg", "error", "Save failed: " + e.message);
  }
}

function createNewAnnouncement() {
  var c = getSiteContent();
  var announcements = c.announcements || [];
  var newId = announcements.length > 0 ? Math.max.apply(Math, announcements.map(function(a) { return a.id; })) + 1 : 1;
  var newAnn = {
    id: newId,
    state: "draft",
    content: { title: "", description: "", type: "general", link: "" },
    definition: { title: "", description: "", type: "general", link: "" },
    created_at: new Date().toISOString()
  };
  announcements.push(newAnn);
  c.announcements = announcements;
  saveSiteContent(c);
  renderCmsAnnouncementsTab();
  openCmsAnnouncementEditor(newId);
}

function cmsAnnouncementAction(action, id) {
  var c = getSiteContent();
  var announcements = c.announcements || [];
  var idx = announcements.findIndex(function(item) { return item.id === id; });
  if (idx === -1) {
    showAlert("Not Found", "Announcement #" + id + " not found.", "bad");
    return;
  }
  var a = announcements[idx];
  var content = a.content || a.definition || {};

  // All state transitions below are localStorage-only simulations.
  // Actual publishing, scheduling, and atomic operations require Batch 2 backend (B-04).
  var backendNotice = " (localStorage simulation — requires Batch 2 backend for production)";

  if (action === "publish") {
    if (a.state === "draft" || a.state === "scheduled") {
      a.state = "published";
      if (!content.publish_at) content.publish_at = new Date().toISOString();
      try {
        saveSiteContent(c);
        renderCmsAnnouncementsTab();
        showMsg("cms-announcements-msg", "ok", "Announcement #" + id + " marked published" + backendNotice);
      } catch (e) {
        showMsg("cms-announcements-msg", "error", "Publish failed: " + e.message);
      }
    }
  } else if (action === "schedule") {
    if (a.state === "draft") {
      var pubDate = document.getElementById("cms-ann-publish-date")?.value;
      if (!pubDate) {
        showAlert("Schedule", "Please set a publish date first in the editor.", "warn");
        return;
      }
      a.state = "scheduled";
      content.publish_at = pubDate + ":00";
      try {
        saveSiteContent(c);
        renderCmsAnnouncementsTab();
        showMsg("cms-announcements-msg", "ok", "Announcement #" + id + " scheduled" + backendNotice);
      } catch (e) {
        showMsg("cms-announcements-msg", "error", "Schedule failed: " + e.message);
      }
    }
  } else if (action === "end") {
    if (a.state === "published" || a.state === "scheduled") {
      a.state = "ended";
      content.end_at = new Date().toISOString();
      try {
        saveSiteContent(c);
        renderCmsAnnouncementsTab();
        showMsg("cms-announcements-msg", "ok", "Announcement #" + id + " ended" + backendNotice);
      } catch (e) {
        showMsg("cms-announcements-msg", "error", "End failed: " + e.message);
      }
    }
  } else if (action === "archive") {
    if (a.state === "ended" || a.state === "draft") {
      a.state = "archived";
      try {
        saveSiteContent(c);
        renderCmsAnnouncementsTab();
        showMsg("cms-announcements-msg", "ok", "Announcement #" + id + " archived" + backendNotice);
      } catch (e) {
        showMsg("cms-announcements-msg", "error", "Archive failed: " + e.message);
      }
    }
  } else if (action === "preview") {
    showAlert("Preview", "Preview requires Batch 2 backend integration. Current state: " + a.state + ".", "info");
  } else if (action === "start_maintenance") {
    showAlert("Maintenance Mode", "Starting maintenance mode requires Batch 2 backend (atomic publish/lock).", "info");
  }
}

function renderCmsLockIndicator(tabId, label) {
  var tabBtn = document.getElementById("nav-" + tabId);
  if (!tabBtn) return;
  var existingLock = tabBtn.querySelector(".cms-lock-indicator");
  var c = getSiteContent();
  var isLocked = c.cms_locked && c.cms_locked[tabId];
  if (isLocked) {
    if (!existingLock) {
      var lockHtml = '<span class="cms-lock-indicator" title="Content locked for atomic publication (Batch 2)" style="margin-left:6px; cursor:help;">🔒</span>';
      tabBtn.insertAdjacentHTML("beforeend", lockHtml);
    }
  } else if (existingLock) {
    existingLock.remove();
  }
}

function updateAllCmsLockIndicators() {
  ["cms-announcements", "cms-home", "cms-about", "cms-footer", "cms-forms", "cms-plans", "cms-preview"].forEach(function(tabId) {
    renderCmsLockIndicator(tabId);
  });
}

function renderCmsPublishControls() {
  var container = document.getElementById("cms-publish-controls");
  if (!container) return;
  var c = getSiteContent();
  var hasDraftChanges = c.cms_draft_version && c.cms_draft_version !== c.cms_live_version;
  var isLocked = c.cms_locked && Object.values(c.cms_locked).some(Boolean);

  var html = '<div class="ui-toolbar" style="margin-bottom:16px; padding:12px; background:var(--soft); border-radius:8px;">' +
    '<div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap;">' +
    '<span class="small muted">Draft version: <b>' + (c.cms_draft_version || 1) + '</b> · Live version: <b>' + (c.cms_live_version || 1) + '</b></span>' +
    '<button type="button" class="btn btn-primary btn-sm" data-cms-save onclick="saveAllCmsDrafts()"' + (isLocked ? ' disabled' : '') + '>Save All Drafts</button>' +
    '<button type="button" class="btn btn-success btn-sm" onclick="publishAllCmsChanges()"' + (isLocked || !hasDraftChanges ? ' disabled' : '') + '>Publish Changes</button>' +
    '<button type="button" class="btn btn-outline btn-sm" onclick="discardAllCmsDrafts()"' + (isLocked ? ' disabled' : '') + '>Discard Drafts</button>' +
    (isLocked ? '<span class="badge badge-yellow" style="font-size:11px;">🔒 Locked for atomic publication</span>' : '') +
    '</div>' +
    (hasDraftChanges ? '<div class="small muted mt">You have unpublished draft changes. Use Preview Website tab to review before publishing.</div>' : '') +
    '</div>';
  container.innerHTML = html;
}

async function saveAllCmsDrafts() {
  var results = [];
  try { saveCmsHomeDraft(); results.push("Home"); } catch (e) { results.push("Home (failed: " + e.message + ")"); }
  try { saveCmsAboutDraft(); results.push("About"); } catch (e) { results.push("About (failed: " + e.message + ")"); }
  try { saveCmsFooterDraft(); results.push("Footer"); } catch (e) { results.push("Footer (failed: " + e.message + ")"); }
  try { saveCmsFormsDraft(); results.push("Forms"); } catch (e) { results.push("Forms (failed: " + e.message + ")"); }
  try { await savePlansCms(); results.push("Plans"); } catch (e) { results.push("Plans (failed: " + e.message + ")"); }

  var c = getSiteContent();
  try {
    c.cms_draft_version = (c.cms_draft_version || 1) + 1;
    saveSiteContent(c);
    renderCmsPublishControls();
    showMsg("cms-home-msg", "ok", "Save All Drafts completed: " + results.join(", ") + " — Version " + c.cms_draft_version + " (localStorage). Backend sync requires Batch 2.");
  } catch (e) {
    showMsg("cms-home-msg", "error", "Version increment failed: " + e.message);
  }
  
  // Now sync to backend via API
  try {
    var token = await dbGetToken();
    if (!token) {
      showMsg("cms-home-msg", "warn", "Drafts saved locally. Sign in to sync with backend.");
      return;
    }
    var response = await fetch("/api/content/website/draft", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + token,
        "Cache-Control": "no-store"
      },
      cache: "no-store",
      body: JSON.stringify({ draft_data: c })
    });
    if (!response.ok) {
      var data = await response.json().catch(() => ({}));
      throw new Error(data.detail || ("Server error: " + response.status));
    }
    showMsg("cms-home-msg", "ok", "Drafts saved locally and synced to backend.");
  } catch (e) {
    showMsg("cms-home-msg", "warn", "Drafts saved locally. Backend sync failed: " + e.message);
  }
}

async function publishAllCmsChanges() {
  var c = getSiteContent();
  if (c.cms_locked && Object.values(c.cms_locked).some(Boolean)) {
    showAlert("Locked", "Cannot publish while content is locked for atomic publication. Unlock in Batch 2 backend.", "warn");
    return;
  }
  try {
    c.cms_live_version = c.cms_draft_version;
    c.cms_last_published = new Date().toISOString();
    saveSiteContent(c);
    renderCmsPublishControls();
    showMsg("cms-home-msg", "ok", "Publish Changes simulated (version " + c.cms_live_version + "). This is a localStorage version bump — atomic publication requires Batch 2 backend (B-04).");
  } catch (e) {
    showMsg("cms-home-msg", "error", "Publish simulation failed: " + e.message);
  }
  
  // Now publish via API
  try {
    var token = await dbGetToken();
    if (!token) {
      showMsg("cms-home-msg", "warn", "Local version bumped. Sign in to publish to backend.");
      return;
    }
    var response = await fetch("/api/content/website/publish", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + token,
        "Cache-Control": "no-store"
      },
      cache: "no-store"
    });
    if (!response.ok) {
      var data = await response.json().catch(() => ({}));
      throw new Error(data.detail || ("Server error: " + response.status));
    }
    showMsg("cms-home-msg", "ok", "Published successfully to backend!");
  } catch (e) {
    showMsg("cms-home-msg", "warn", "Local version bumped. Backend publish failed: " + e.message);
  }
}

async function discardAllCmsDrafts() {
  if (!confirm("Discard all unsaved draft changes across all CMS tabs?")) return;
  try {
    var token = await dbGetToken();
    if (!token) {
      showMsg("cms-home-msg", "error", "Authentication required. Please sign in again.");
      return;
    }
    var response = await fetch("/api/content/website/discard", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + token,
        "Cache-Control": "no-store"
      },
      cache: "no-store"
    });
    if (!response.ok) {
      var data = await response.json().catch(() => ({}));
      throw new Error(data.detail || ("Server error: " + response.status));
    }
    // API succeeded - update localStorage to reflect discarded state
    var c = getSiteContent();
    c.cms_draft_version = c.cms_live_version || 1;
    saveSiteContent(c);
    loadAllCmsEditors(true);
    renderCmsPublishControls();
    showMsg("cms-home-msg", "ok", "All drafts discarded successfully.");
  } catch (e) {
    showMsg("cms-home-msg", "error", "Discard failed: " + e.message);
  }
}

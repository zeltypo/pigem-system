var currentAgent = null;
var allApps = [];
var agentLinks = [];
var activeBranch = "overview";
var activeAgentReportTab = "apps";
var activeDetailAppId = null;
var expandedSummaryCards = {};

window.openDashTabById = function (tabId, targetId) {
  var cleanTab = String(tabId || "").replace(/^tab-/, "");
  var targetApp = targetId ? findAppById(targetId) : null;
  if (targetApp && (!cleanTab || cleanTab === "apps" || cleanTab === "queue")) {
    var st = targetApp.status || "Pending Review";
    if (st === "Encoding") cleanTab = "encoding";
    else if (st === "Approved" || st === "Submitted to Provider") cleanTab = "approved";
    else if (st === "Rejected") cleanTab = "rejected";
    else if (targetApp.assigned_agent && isAssignedToStaff(targetApp.assigned_agent, currentAgent)) cleanTab = targetApp.status === "Pending Review" ? "myqueue" : "claimed";
    else cleanTab = "queue";
  }
  if (cleanTab) {
    if (cleanTab === "apps") cleanTab = "queue";
    showTab(cleanTab);
  }
  if (targetApp) {
    openAppDetail(targetApp.id);
  }
};
var activeCopyMode = "latest";
var activePhotoCopyMode = "latest";
var activePersonalCopyMode = "latest";
var activeIdImgMode = "raw";
var pendingProofDataUrl = "";
var pendingProofFile = null;
var lastDetectedFields = null;
var isScreeningServiceOnline = false;
var backgroundScreeningEnabled = false;
var lastScreeningAvailability = false;
var visualScreeningRunningAppId = null;
var visualScreeningStage = 0;

var FIELD_SUMMARY_LABELS = {
  auto: "Information / Document Clarification",
  name: "Applicant Name Update",
  birth_date: "Birth Date Confirmation",
  id_photo: "Clearer Valid ID Photo Upload",
  id_number: "Primary ID Number Verification",
  email: "Alternate Email Address",
  phone: "Alternate Mobile Number",
  email_or_phone: "Email and Mobile Number Update",
  address: "Complete Installation Address / Landmark"
};

function agentScreeningAvailable() {
  return navigator.onLine !== false && isAiEnabled() && isScreeningServiceOnline;
}

async function checkAgentScreeningService() {
  var health = navigator.onLine !== false && isAiEnabled() ? await apiCheckHealth() : null;
  isScreeningServiceOnline = Boolean(health?.auto_screening_ready);
  if (health) backgroundScreeningEnabled = health.background_screening === true;
  if (!agentScreeningAvailable()) activeScreeningJob?.cancel();
  var available = agentScreeningAvailable();
  if (lastScreeningAvailability !== available) {
    lastScreeningAvailability = available;
    refreshScreeningVisibility();
    if (available) {
      Object.keys(expandedSummaryCards).forEach(function (id) {
        if (expandedSummaryCards[id]) checkAgentQueueDocument(id);
      });
    }
  }
  var banner = document.getElementById("agent-screening-banner");
  if (banner) banner.classList.remove("hidden");
  return agentScreeningAvailable();
}

var VALIDATOR_PRESETS = [
  { label: "-- Select a Common Validator / Screening Remark --", raw: "", field: "auto", msg: "" },
  { label: "[Duplicate] Front and Back ID Photos are Identical", raw: "Uploaded Front ID and Back ID are the exact same photo", field: "id_photo", msg: "We noticed that the same photo was uploaded for both the Front and Back of your Valid ID. Please sign in to your Customer Account and upload a clear photo of the actual Front side and Back side of your Valid ID." },
  { label: "[Duplicate] Same Unclear ID Photo Re-Uploaded", raw: "Re-uploaded ID photo is identical to previous unclear image", field: "id_photo", msg: "The Valid ID photo you uploaded is identical to the previous unclear image. Please capture a new, well-lit photo of your physical Valid ID and upload it in your Customer Account." },
  { label: "[Quality] Blurry / Out-of-Focus Valid ID Text", raw: "Uploaded valid ID photo is blurry or unreadable", field: "id_photo", msg: "Your uploaded Valid ID photo is slightly blurry and the printed details could not be clearly read. Please upload a sharper photo of your Valid ID in a well-lit area." },
  { label: "[Quality] Flash Glare Covering Name or ID Number", raw: "Lighting glare covering text on valid ID", field: "id_photo", msg: "There is flash or lighting glare covering important text on your Valid ID. Please take a new photo without camera flash so all printed details are readable." },
  { label: "[Quality] ID Card Corners / Edges Cut Off", raw: "Valid ID corners or borders are cut off", field: "id_photo", msg: "Some edges of your Valid ID are cut off in the photo. Please upload a full photo showing all 4 corners of your physical ID card." },
  { label: "[Details Do Not Match] Applicant Name Does Not Match Printed ID", raw: "Applicant name entered does not match Valid ID", field: "name", msg: "The name entered on your application form does not match the legal name printed on your Valid ID. Please review and update your name in your Customer Account." },
  { label: "[Details Do Not Match] Birth Date Does Not Match Printed ID", raw: "Birth date entered does not match Valid ID", field: "birth_date", msg: "The birth date entered on your application form does not match the birth date printed on your Valid ID. Please verify and update your birth date." },
  { label: "[Details Do Not Match] Primary ID Number Mismatch", raw: "ID number entered does not match number printed on ID", field: "id_number", msg: "The ID number entered in the form does not match the number printed on your Valid ID card. Please check and update your ID number." },
  { label: "[Details Do Not Match] Selected ID Type Does Not Match Uploaded Card", raw: "Selected ID type does not match uploaded government ID", field: "id_photo", msg: "The Valid ID photo uploaded does not match the ID type selected in your form. Please upload the matching government ID or update your ID details." },
  { label: "[Validator] Duplicate Email in Provider Portal", raw: "Duplicate email address in provider portal", field: "email", msg: "Your email address is already linked to an existing record with the provider. Please provide an alternate active email address." },
  { label: "[Validator] Duplicate Mobile Number in Provider Portal", raw: "Mobile number already exists in provider system", field: "phone", msg: "The mobile number provided is already registered in the provider system. Please update your mobile number." },
  { label: "[Validator] Address Incomplete / Missing Nearest Landmark", raw: "Installation address missing street detail or landmark", field: "address", msg: "Please add a clearer street detail, house description, or nearest landmark to help our field team locate your installation address." }
];

var STATUS_INSTRUCTION_PRESETS = {
  "Under Agent Review": [
    { label: "Standard In-Review Instruction", text: "Your application and Valid ID requirements are currently being reviewed by our verification team." }
  ],
  "Encoding": [
    { label: "Standard Encoding Instruction (Forwarded to Provider)", text: "Your application requirements passed initial verification and are now being encoded into the provider system for facility and account validation." },
    { label: "Encoding Complete - Awaiting Validator Reference", text: "Your application has been encoded into the provider portal and is awaiting final validator confirmation and port assignment." }
  ],
  "Approved": [
    { label: "Approved - Standard 3 to 5 Days Installation Schedule", text: "Congratulations! Your application has been approved by the provider validator. Please allow 3 to 5 business days for installation scheduling and keep your mobile number open for our dispatch call." },
    { label: "Approved - Prepare Valid ID and Installation Fee on Dispatch", text: "Your fiber application is approved! Please prepare one (1) original Valid ID and the 50% discounted installation fee (PHP 1,000) upon the arrival of our installation technicians." },
    { label: "Approved - Priority Barangay Dispatch Queue", text: "Your application is approved and assigned to our local Dasmariñas field installation team. Expect a coordination call or SMS within 3 to 5 business days." }
  ]
};

function renderStatusInstructionPresetOptions(statusValue) {
  var list = STATUS_INSTRUCTION_PRESETS[statusValue] || STATUS_INSTRUCTION_PRESETS["Encoding"];
  var html = '<option value="">-- Optional: Select a Common Instruction for ' + escapeHtml(statusValue) + ' (or type below) --</option>';
  for (var i = 0; i < list.length; i++) {
    html += '<option value="' + i + '">' + escapeHtml(list[i].label) + '</option>';
  }
  return html;
}

function onStatusSelectChange() {
  var stEl = document.getElementById("det-status-select");
  var presetEl = document.getElementById("det-status-preset");
  if (!stEl || !presetEl) return;
  presetEl.innerHTML = renderStatusInstructionPresetOptions(stEl.value);
}

function onStatusInstructionPresetChange(idxStr) {
  var stEl = document.getElementById("det-status-select");
  var remEl = document.getElementById("det-remarks");
  if (!stEl || !remEl || idxStr === "") return;
  var list = STATUS_INSTRUCTION_PRESETS[stEl.value] || [];
  var item = list[parseInt(idxStr, 10)];
  if (item && item.text) {
    remEl.value = item.text;
  }
}

function renderValidatorPresetOptions(filterText) {
  var term = String(filterText || "").toLowerCase().trim();
  var optionsHtml = "<option value=''>-- Select Common Validator / Screening Remark --</option>";

  for (var i = 1; i < VALIDATOR_PRESETS.length; i++) {
    var p = VALIDATOR_PRESETS[i];
    if (term) {
      var combined = (p.label + " " + p.raw + " " + p.msg).toLowerCase();
      if (combined.indexOf(term) === -1) continue;
    }
    optionsHtml += "<option value='" + i + "'>" + escapeHtml(p.label) + "</option>";
  }
  return optionsHtml;
}

function onValidatorPresetChange(val) {
  var idx = parseInt(val, 10);
  if (isNaN(idx) || idx <= 0 || idx >= VALIDATOR_PRESETS.length) return;

  var p = VALIDATOR_PRESETS[idx];
  var rawEl = document.getElementById("det-validator-raw");
  var fieldEl = document.getElementById("det-correction-field");
  var corrMsgEl = document.getElementById("det-correction-message");

  if (rawEl) rawEl.value = p.raw;
  if (fieldEl) fieldEl.value = p.field;
  if (corrMsgEl) corrMsgEl.value = p.msg;
}

function isScreeningActiveOnApp(app) {
  if (!app || !agentScreeningAvailable()) return false;
  var scr = app.screening || {};
  if (scr.manual_fallback || scr.state === "manual_fallback" || scr.background_state === "failed") return false;
  if (typeof getSavedAgentFindings === "function" && getSavedAgentFindings(app)) return false;
  var check = typeof getAgentAppIdCheck === "function" ? getAgentAppIdCheck(app, true) : null;
  if (check) return !check.result;
  var bgState = scr.background_state || "";
  if (bgState === "queued" || bgState === "running") return true;
  if (bgState === "completed" || scr.state === "completed") return false;
  return ["pending_agent", "checking", "layer1_running", "layer2_running"].includes(scr.state) || visualScreeningRunningAppId === app.id;
}

function getScreeningEtaLabel(app) {
  var scr = (app && app.screening) || {};
  return screeningTimeLabel(scr);
}

function cleanScreeningText(str) {
  return String(str || "")
    .replace(/\bAI Screening Engine\b/gi, "Application Screening")
    .replace(/\bAI Document Check\b/gi, "Application Screening")
    .replace(/\b(OpenCV|Dynamsoft|OpenAI|Gemini|FastAPI|Vercel|Qwen\S*|OCR|API|AI)\b/gi, "Screening")
    .replace(/\bScreening\s+Screening\b/gi, "Screening");
}

function detectClientSideDuplicateId(app) {
  if (!app) return { isDup: false, reason: "", type: "" };
  var scr = app.screening || {};
  var front = String(app.id_image_url || app.id_front_path || "").trim();
  var back = String(app.id_back_image_url || app.id_back_path || "").trim();
  if (front && back && front === back) {
    return {
      isDup: true,
      type: "front_back",
      reason: "Front ID and Back ID photos are identical. Separate photos of the Front and Back sides are required."
    };
  }
  if (scr.duplicate_check && scr.duplicate_check.has_duplicate) {
    if (scr.duplicate_check.front_equals_back) {
      return {
        isDup: true,
        type: "front_back",
        reason: "Uploaded Front ID and Back ID photos are the exact same image file."
      };
    }
    if (scr.duplicate_check.matched_other_refs && scr.duplicate_check.matched_other_refs.length > 0) {
      return {
        isDup: true,
        type: "cross_app",
        reason: "This exact ID photo was already submitted in application " + scr.duplicate_check.matched_other_refs.slice(0, 3).join(", ") + "."
      };
    }
    var origFront = app.original_submission ? String(app.original_submission.id_image_url || "").trim() : "";
    if (scr.duplicate_check.same_as_previous_upload && app.has_correction && origFront && front === origFront) {
      return {
        isDup: true,
        type: "reupload_same",
        reason: "Re-uploaded ID photo is identical to the previously flagged image."
      };
    }
  }
  for (var i = 0; i < allApps.length; i++) {
    var other = allApps[i];
    if (!other || other.id === app.id) continue;
    var oFront = String(other.id_image_url || other.id_front_path || "").trim();
    if (front && front.length > 40 && oFront === front && front.indexOf("logo.png") === -1) {
      return {
        isDup: true,
        type: "cross_app",
        reason: "Same ID photo was already submitted in application " + (other.reference_no || other.ref_no) + "."
      };
    }
  }
  return { isDup: false, reason: "", type: "" };
}

window.PORTAL_ALLOWED_ROLES = ["agent"];

window.addEventListener("DOMContentLoaded", async function () {
  currentAgent = await requireLogin(["agent"]);
  if (!currentAgent) return;

  var topUserEl = document.getElementById("top-user-name");
  if (topUserEl) topUserEl.textContent = currentAgent.full_name + " · Agent";
  var repDateEl = document.getElementById("rep-date");
  var repMonthEl = document.getElementById("rep-month");
  var today = typeof getLocalTodayIso === "function" ? getLocalTodayIso() : "";
  var currentMonth = today.slice(0, 7);
  if (repDateEl) { repDateEl.max = today; if (!repDateEl.value) repDateEl.value = today; }
  if (repMonthEl) { repMonthEl.max = currentMonth; if (!repMonthEl.value) repMonthEl.value = currentMonth; }
  populateAgentReportFilters();
  await checkAgentScreeningService();
  await refreshAgentData().catch(showOverviewLoadError);
  initDashUI(currentAgent, allApps, openAppDetail);

  setInterval(function () {
    checkAgentScreeningService();
  }, 20000);

  setInterval(async function () {
    if (visualScreeningRunningAppId) return;
    var anyRunning = false;
    for (var i = 0; i < allApps.length; i++) {
      if (isScreeningActiveOnApp(allApps[i])) {
        anyRunning = true;
        break;
      }
    }
    var activeTag = document.activeElement ? document.activeElement.tagName : "";
    var isTyping = (activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT");

    if (anyRunning || !isTyping) {
      await refreshAgentData(true).catch(showOverviewLoadError);
      var modal = document.getElementById("app-detail-modal");


    }
  }, 4500);
});

async function refreshAgentData(silent) {
  overviewCalendar.identify(currentAgent);
  var previousApp = findAppById(activeDetailAppId);
  var previousScreening = JSON.stringify(previousApp && previousApp.screening);
  allApps = await dbListAllApplications();
  var currentApp = findAppById(activeDetailAppId);
  if (silent && currentApp && previousScreening !== JSON.stringify(currentApp.screening)) {
    await renderDetailModalContent(true);
  }
  updateDashSearchApps(allApps);

  var unclaimed = 0;
  var myClaimed = 0;
  var myQueue = 0;
  var encodingCount = 0;
  var approvedCount = 0;
  var rejectedCount = 0;

  for (var i = 0; i < allApps.length; i++) {
    var a = allApps[i];
    var st = a.status || "Pending Review";

    if (!a.assigned_agent && st === "Pending Review") unclaimed++;
    if (isAssignedToStaff(a.assigned_agent, currentAgent) && st === "Pending Review") myQueue++;
    if (isAssignedToStaff(a.assigned_agent, currentAgent) && st === "Under Agent Review") myClaimed++;
    if (!isAssignedToStaff(a.assigned_agent, currentAgent) && !isUnassignedScreeningRejection(a)) continue;
    if (st === "Encoding") encodingCount++;
    if (st === "Approved") approvedCount++;
    if (st === "Rejected") rejectedCount++;

  }

  var setTxt = function (id, val) {
    var el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  setTxt("cnt-queue", unclaimed);
  setTxt("cnt-myqueue", myQueue);
  setTxt("cnt-claimed", myClaimed);
  setTxt("cnt-encoding", encodingCount);
  setTxt("cnt-approved", approvedCount);
  setTxt("cnt-rejected", rejectedCount);

  setTxt("st-unclaimed", unclaimed);
  setTxt("st-myqueue", myQueue);
  setTxt("st-myclaimed", myClaimed);
  setTxt("st-encoding", encodingCount);
  setTxt("st-approved", approvedCount);
  setTxt("st-rejected", rejectedCount);

  var workQueues = ["queue", "myqueue", "claimed", "encoding", "approved", "rejected"];
  var visibleApps = allApps.filter(app => workQueues.some(branch => isAppVisibleInAgentQueue(app, branch)));
  var assigned = visibleApps.filter(app => isAssignedToStaff(app.assigned_agent, currentAgent));
  var rows = [
    ["Public queue", unclaimed, "Pending Review"], ["My queue", myQueue, "Pending Review"],
    ["Claimed", myClaimed, "Under Agent Review"], ["Encoding", encodingCount, "Encoding"],
    ["Approved", approvedCount, "Approved"], ["Rejected", rejectedCount, "Rejected"]
  ];
  overviewChart("chart-agent-bars", rows.map(([label, value, status]) => ({label, value, color: "var(--status-" + applicationStatusTone(status) + ")"})), "No applications in your queues.");
  var intakeBox = document.getElementById("chart-agent-intake");
  if (intakeBox) {
    intakeBox.innerHTML = '<p class="muted small">Assignment dates are not available in the current data schema (Batch 2 dependency). Chart shows submission dates for reference only.</p>' +
      '<details style="margin-top:8px"><summary>Show submission trend (not assignment dates)</summary>' +
      '<div id="chart-agent-intake-sub" style="margin-top:8px"></div></details>';
    overviewTrend("chart-agent-intake-sub", assigned, "No assigned submissions in the past 7 days.");
  }
  overviewList("agent-recent", visibleApps.slice(0, 6).map(app => ({
    title: app.reference_no || app.ref_no || "Application", status: app.status || "Pending Review",
    action: () => openAppDetail(app.id)
  })), "No recent queue records.");
  overviewCalendar.update(visibleApps, openAppDetail);
  overviewStatus();
  showApplicationListError(false);
  renderDatedApplicationReport("agent-report-calendar", allApps.filter(function (a) { return isAssignedToStaff(a.assigned_agent, currentAgent); }));
  if (!silent || activeBranch === "myqueue" || activeBranch === "reports") await renderAgentLinks();

  renderAgentCards();
  if (activeBranch === "reports") renderAgentReport();
}

function openAgentOverviewQueue(branch) {
  document.getElementById("q-filter").value = "";
  resetApplicationList("agent-cards-box");
  showTab(branch);
  document.getElementById("main-content").focus();
}

function showTab(branch) {
  if (branch === "encoded") branch = "encoding";
  if (branch === "links") branch = "myqueue";
  activeBranch = branch;
  var navIds = ["overview", "calendar", "queue", "myqueue", "claimed", "encoding", "approved", "rejected", "reports"];
  for (var i = 0; i < navIds.length; i++) {
    var btn = document.getElementById("nav-" + navIds[i]);
    if (btn) btn.classList.toggle("active", navIds[i] === branch);
  }

  var pills = document.querySelectorAll("[data-pill]");
  for (var p = 0; p < pills.length; p++) {
    var isMatch = pills[p].getAttribute("data-pill") === branch;
    if (pills[p].classList.contains("sub-nav-btn")) {
      pills[p].classList.toggle("active", isMatch);
    } else {
      pills[p].classList.toggle("btn-red", isMatch);
      pills[p].classList.toggle("btn-outline", !isMatch);
    }
    pills[p].setAttribute("aria-selected", isMatch ? "true" : "false");
  }

  document.getElementById("tab-overview").classList.toggle("hidden", branch !== "overview");
  document.getElementById("tab-calendar").classList.toggle("hidden", branch !== "calendar");
  document.getElementById("agent-personal-link").classList.toggle("hidden", branch !== "myqueue");
  if (branch === "myqueue") renderAgentLinks();
  var repTabEl = document.getElementById("tab-reports");
  if (repTabEl) repTabEl.classList.toggle("hidden", branch !== "reports");

  var isAppBranch = (
    branch === "queue" || branch === "myqueue" ||
    branch === "claimed" ||
    branch === "encoding" ||
    branch === "approved" ||
    branch === "rejected"
  );
  document.getElementById("tab-apps").classList.toggle("hidden", !isAppBranch);
  document.getElementById("q-reject-filters").hidden = branch !== "rejected";
  updateOverviewOnlyVisibility(branch === "overview");
  if (branch === "reports") renderAgentReport();

  if (isAppBranch) {
    var titles = {
      queue: ["Public Queue", "Unassigned applications available to any agent."],
      myqueue: ["My Queue", "Applications received through your personal link or assigned to you."],
      claimed: ["My Claimed Applications", "Applications claimed by you for Valid ID review and provider encoding."],
      encoding: ["Encoding Queue", "Verified applications forwarded to the provider portal and awaiting validator decision."],
      approved: ["Approved Applications", "Applications approved by the provider validator and scheduled for installation."],
      rejected: ["Rejected Applications", "Rejected by screening, by you, or by the provider. Minor rejections can be corrected by the customer."]
    };
    document.getElementById("apps-heading").textContent = titles[branch][0];
    document.getElementById("apps-subtitle").textContent = titles[branch][1];
    renderAgentCards();
  }
}

function getScreeningCardBadge(app) {
  var dup = detectClientSideDuplicateId(app);
  if (dup.isDup) {
    return '<span class="badge badge-red">Duplicate ID Photo Flagged</span>';
  }
  var scr = app.screening || {};
  var state = scr.state || "";
  if (!isAiEnabled() || !isScreeningServiceOnline || documentCheckUnavailable(app.id) || state === "unavailable" || state === "paused" || state === "manual_fallback" || scr.manual_fallback || scr.background_state === "failed" || scr.fallback_original_only) {
    return '<span class="badge badge-yellow">Manual review needed</span>';
  }
  if (isScreeningActiveOnApp(app)) {
    var eta = screeningTimeLabel(scr);
    if (state === "layer2_running") {
      return '<span class="badge workflow-badge workflow-gray">Cropping and Verifying' + (eta ? " (" + escapeHtml(eta) + ")" : "") + '</span>';
    }
    return '<span class="badge workflow-badge workflow-gray">Check in progress' + (eta ? " (" + escapeHtml(eta) + ")" : "") + '</span>';
  }
  if (scr.overall_match === false || (scr.review_recommended && app.status !== "Approved" && app.status !== "Rejected")) {
    return '<span class="badge badge-yellow">Preliminary Finding - Review Needed</span>';
  }
  var res = app.ai_result || {};
  var st = res.overall_status || "Checked";
  if (st === "Verified" || scr.overall_match === true) {
    return '<span class="badge badge-green">No detected issues</span>';
  }
  if (st.indexOf("Needs") !== -1) {
    return '<span class="badge badge-yellow">Review Recommended</span>';
  }
  var hasResults = Boolean(
    (scr.state === "completed" && (scr.summary || scr.recommendation)) ||
    (res && Object.keys(res).length > 1) ||
    getSavedAgentFindings(app) ||
    (getAgentAppIdCheck(app, true) && getAgentAppIdCheck(app, true).result)
  );
  if (hasResults) {
    return '<span class="badge badge-gray">Check completed</span>';
  }
  return '<span class="badge badge-gray">No check performed</span>';
}

function stripFalseReuploadMsg(str, dup) {
  var s = String(str || "");
  if (!dup || !dup.isDup || dup.type !== "reupload_same") {
    s = s.replace(/Unchanged Re-Uploaded Image:[^.;]*[.;]?\s*/gi, "").trim();
  }
  return cleanScreeningText(s);
}

function agentBackgroundStatus(app) {
  if (!agentScreeningAvailable() || app?.screening?.manual_fallback || app?.screening?.state === "manual_fallback" || app?.screening?.background_state === "failed") {
    return "Manual review needed — Automated check is offline or unavailable. Compare the ID photos and applicant details manually below.";
  }
  var states = {
    queued: "Waiting for document check — " + getScreeningEtaLabel(app) + ".",
    running: (app?.screening?.phase || "Checking ID quality and details") + " — " + getScreeningEtaLabel(app) + ".",
    failed: "Manual review needed — Automated check could not finish. Inspect the ID photos and details manually."
  };
  return states[app?.screening?.background_state] || "No background findings are available yet. Review the original ID photos if needed.";
}

function getScreeningQuickSummary(app) {
  var duplicate = detectClientSideDuplicateId(app);
  if (duplicate.isDup) return escapeHtml(duplicate.reason);
  var saved = getSavedAgentFindings(app);
  if (saved) {
    return escapeHtml(saved.queueSummary || summarizeAgentIdFindings(saved));
  }
  if (!agentScreeningAvailable() || app?.screening?.manual_fallback || app?.screening?.state === "manual_fallback" || app?.screening?.background_state === "failed") {
    return "Manual review needed — Automated check is offline or unavailable. Click Check documents to review the ID photos and details manually.";
  }
  if (app && app.screening && app.screening.summary && app.screening.state === "completed" && !app.has_correction) {
    return escapeHtml(app.screening.summary);
  }
  var check = getAgentAppIdCheck(app, true);
  if (check && check.result) {
    if (check.result.failed) {
      return "Manual review needed — Automated check could not finish. Click Check documents to review the ID photos and details manually.";
    }
    return escapeHtml(check.result.queueSummary || summarizeAgentIdFindings(check.result));
  }
  if (check || isScreeningActiveOnApp(app)) return escapeHtml(getScreeningEtaLabel(app) + "…");
  if (backgroundScreeningEnabled) return escapeHtml(agentBackgroundStatus(app));
  return app.id_image_url || app.id_front_path ? "Click Check documents to run quality assessment & verification." : "No front ID photo is available.";
}

async function checkAgentQueueDocument(appId, button) {
  var app = findAppById(appId);
  if (!app) return;
  var check = getAgentAppIdCheck(app);
  if (!check) return;
  if (button) button.disabled = true;
  var node = document.getElementById("check-note-" + appId);
  if (node) node.textContent = getScreeningEtaLabel(app) + "…";
  renderAgentCards();
  var result = await check.pending;
  var summary = result.queueSummary || summarizeAgentIdFindings(result);
  node = document.getElementById("check-note-" + appId);
  if (node) node.textContent = summary;
  if (button) button.disabled = false;
  renderAgentCards();
}

function isAgentClaimable(app) {
  return app.status === "Pending Review" && !isScreeningActiveOnApp(app);
}

function getAgentQueueTone(app) {
  var dup = detectClientSideDuplicateId(app);
  if (dup.isDup && app.screening?.auto_correction_sent) return "red";
  if (dup.isDup) return "yellow";
  var saved = getSavedAgentFindings(app);
  if (saved && saved.triage) return saved.triage;
  if (app && app.screening && app.screening.triage) return app.screening.triage;
  if (app.status === "Rejected") return "red";
  if (isScreeningActiveOnApp(app)) return "neutral";
  var check = getAgentAppIdCheck(app, true)?.result;
  if (check) {
    if (check.triage) return check.triage;
    if (agentFindingsReadyForReview(check)) return "green";
    return "yellow";
  }
  if (app.screening?.upload_photo_warning) return "yellow";
  return "neutral";
}

function openTriageQuestionPopup(appId) {
  var app = findAppById(appId);
  if (!app) return;
  var tone = getAgentQueueTone(app);
  var saved = getSavedAgentFindings(app) || (getAgentAppIdCheck(app, true) && getAgentAppIdCheck(app, true).result) || {};
  var summary = saved.queueSummary || (app.screening && app.screening.summary) || getScreeningQuickSummary(app);
  var finalRec = saved.finalRecommendation || (app.screening && app.screening.final_recommendation) || summarizeAgentIdFindings(saved);
  var sentMsg = app.agent_remarks || saved.suggestedPoliteRemark || (app.screening && app.screening.Suggested_remark) || "";
  var id = escapeHtml(app.id);

  if (tone === "red" && app.screening?.auto_correction_sent) {
    openPopup(
      '<div style="border-left:4px solid #dc2626; padding-left:12px">' +
        '<span class="badge badge-red" style="margin-bottom:6px">Rejected by Screening (Minor)</span>' +
        '<h3>Why screening rejected this application</h3>' +
        '<p class="mt" style="font-size:13.5px; line-height:1.5"><b>Screening Summary:</b> ' + escapeHtml(summary) + '</p>' +
        (finalRec ? '<p class="small muted mt"><b>Preliminary recommendation:</b> ' + escapeHtml(finalRec) + '</p>' : '') +
        (sentMsg ? '<div class="notice warn mt" style="font-size:12.5px"><b>Automatic Instruction Sent to Customer:</b><br>' + escapeHtml(sentMsg) + '</div>' : '') +
        '<p class="tiny muted mt">The system confirmed an objective upload problem, such as identical, blank, tiny or unreadable photos. No provider decision has been made. The customer can correct and resubmit.</p>' +
      '</div>' +
      '<div class="row mt" style="gap:8px; justify-content:flex-end; flex-wrap:wrap">' +
        '<button type="button" class="btn btn-outline" data-id="' + id + '" onclick="closePopup(); openAppDetail(this.dataset.id, \'documents\')">Check documents</button>' +
        ((!app.assigned_agent || isAssignedToStaff(app.assigned_agent, currentAgent)) && isAgentClaimable(app)
          ? '<button type="button" class="btn btn-red" data-id="' + id + '" onclick="closePopup(); claimApplication(this.dataset.id)">Claim anyway</button>'
          : '') +
      '</div>'
    );
    return;
  }

  openPopup(
    '<div style="border-left:4px solid #d97706; padding-left:12px">' +
      '<span class="badge badge-yellow" style="margin-bottom:6px">Agent review required</span>' +
      '<h3>Please review this finding before claiming</h3>' +
      '<p class="mt" style="font-size:13.5px; line-height:1.5"><b>Screening Summary:</b> ' + escapeHtml(summary) + '</p>' +
      (finalRec ? '<p class="small muted mt"><b>Preliminary recommendation:</b> ' + escapeHtml(finalRec) + '</p>' : '') +
      '<p class="tiny muted mt">The applicant\'s submission is reasonable and was NOT automatically rejected. Please inspect the ID photo and details before deciding whether to claim for ISP Encoding or reject it.</p>' +
    '</div>' +
    '<div class="row mt" style="gap:8px; justify-content:flex-end; flex-wrap:wrap">' +
      '<button type="button" class="btn btn-outline" onclick="closePopup()">Cancel</button>' +
      '<button type="button" class="btn btn-outline" data-id="' + id + '" onclick="closePopup(); openAppDetail(this.dataset.id, \'documents\')">Check documents first</button>' +
      ((!app.assigned_agent || isAssignedToStaff(app.assigned_agent, currentAgent)) && isAgentClaimable(app)
        ? '<button type="button" class="btn btn-red" data-id="' + id + '" onclick="closePopup(); claimApplication(this.dataset.id)">Proceed &amp; Claim</button>'
        : '') +
    '</div>'
  );
}

const queueScreeningLabels = new Map([
  ["neutral", ["Not Yet Screened", "gray", "Screening has not produced a result yet."]],
  ["green", ["No Issues Found", "green", "The preliminary check found no issues. The provider still decides."]],
  ["yellow", ["Needs Review", "amber", "Review the flagged details and documents."]],
  ["red", ["Clear Defect", "red", "Screening confirmed a clear upload problem and rejected the application as minor."]]
]);

function showQueueGuide() {
  const rows = items => '<ul class="queue-guide-list">' + items.map(([label, tone, description]) =>
    '<li>' + workflowBadge(label, tone) + '<span>' + escapeHtml(description) + '</span></li>'
  ).join("") + '</ul>';
  openPopup(
    '<div class="queue-guide"><h2>Queue Guide</h2>' +
    '<section aria-labelledby="queue-guide-screening"><h3 id="queue-guide-screening">Document Check</h3>' +
    '<p class="muted">Preliminary findings for Agent review. The provider makes the final decision.</p>' +
    rows(Array.from(queueScreeningLabels.values())) + '</section>' +
    '<section aria-labelledby="queue-guide-provider"><h3 id="queue-guide-provider">Provider Review</h3>' +
    rows([
      ["For Encoding", "blue", "The application is authorized for encoding or has been forwarded for provider review."],
      ["Approved", "green", "The provider approved the application."],
      ["Rejected · Minor", "red", "Rejected by screening, an Agent or the provider. The customer can correct and resubmit."],
      ["Rejected · Major", "red", "Rejected and cannot be corrected (for example an outstanding balance or a duplicate account)."]
    ]) + '</section><div class="queue-guide-actions">' +
    '<button type="button" class="btn btn-primary" onclick="closePopup()">Got it</button></div></div>',
    {wide: true, closeOnEscape: true}
  );
}

// A screening rejection that no Agent claimed yet (still shown in the Rejected tab).
function isUnassignedScreeningRejection(app) {
  return !app.assigned_agent && app.status === "Rejected" && app.rejection_source === "screening";
}

function isAppVisibleInAgentQueue(app, branch) {
  var status = app.status || "Pending Review";
  if (branch === "queue") return !app.assigned_agent && status === "Pending Review";
  var visible = isAssignedToStaff(app.assigned_agent, currentAgent) ||
    (branch === "rejected" && isUnassignedScreeningRejection(app));
  var statuses = {
    myqueue: "Pending Review", claimed: "Under Agent Review", encoding: "Encoding",
    approved: "Approved", rejected: "Rejected"
  };
  return visible && (!statuses[branch] || status === statuses[branch]);
}

// Rejected tab filters: who rejected it, and minor or major.
function matchesRejectionFilters(app) {
  var source = document.getElementById("q-reject-source").value;
  var level = document.getElementById("q-reject-level").value;
  return (source === "all" || app.rejection_source === source) && (level === "all" || app.rejection_level === level);
}

function renderAgentCards() {
  var box = document.getElementById("agent-cards-box");
  var pager = document.getElementById("agent-cards-pager");
  var toolbar = document.querySelector("#tab-apps .ui-toolbar");
  if (!box || (document.activeElement && box.contains(document.activeElement) && document.activeElement.tagName === "SELECT")) return;
  var q = document.getElementById("q-filter");
  var statusFilter = document.getElementById("q-status-filter");
  var sizeFilter = document.getElementById("q-size");
  var branchApps = allApps.filter(app => isAppVisibleInAgentQueue(app, activeBranch) &&
    (activeBranch !== "rejected" || matchesRejectionFilters(app)));
  var filtered = applicationListPage(box, branchApps, renderAgentCards, {
    toolbar: toolbar,
    pager: pager,
    search: q,
    statusFilter: statusFilter,
    pageSize: sizeFilter,
    scope: activeBranch,
    dateFilter: true,
    defaultPageSize: 12,
    fields: app => [app.full_name, app.reference_no || app.ref_no, app.city, app.email]
  });
  if (filtered.length === 0) {
    box.innerHTML = '<div class="card muted" style="text-align:center; padding:28px">' +
      (q && q.value ? 'No applications match your search. Try a different name, reference number, city, or email.'
         : 'No applications in this view right now.') + '</div>';
    if (pager) pager.hidden = true;
    return;
  }
  if (pager) pager.hidden = false;

  var html = filtered.map(function (app) {
    var id = escapeHtml(app.id);
    var shared = activeBranch === "queue" || activeBranch === "myqueue";
    var owned = isAssignedToStaff(app.assigned_agent, currentAgent);
    var place = [app.barangay, app.city, app.province].filter(Boolean).join(", ");
    var tone = getAgentQueueTone(app);
    var running = isScreeningActiveOnApp(app);
    const screenedQueue = ["Pending Review", "Under Agent Review"].includes(app.status);
    const screenUnavailable = !agentScreeningAvailable() || app.screening?.manual_fallback ||
      app.screening?.state === "manual_fallback" || app.screening?.background_state === "failed";
    const [screeningLabel, screeningTone] = running ? ["Check in progress", "gray"] :
      (screenUnavailable && tone === "neutral" ? ["Check unavailable · Manual review needed", "gray"] :
        queueScreeningLabels.get(tone) || queueScreeningLabels.get("neutral"));
    const cardTone = screenedQueue ? screeningTone : applicationStatusTone(app.status);
    const submitted = overviewDateKey(app.created_at);
    const today = overviewDateKey(Date.now());
    const days = submitted ? Math.floor((Date.parse(today) - Date.parse(submitted)) / 86400000) : -1;
    const age = screenedQueue && days >= 0 ?
      (days === 0 ? "Submitted today" : "Submitted " + days + (days === 1 ? " day ago" : " days ago")) : "";

    var actions = '<option value="">Choose an action</option><option value="documents">Check documents (Document Check)</option>';
    if (owned) {
      actions += '<option value="status">Provider decision</option>' +
        '<option value="Encoding">ISP Encoding</option><option value="Approved">ISP Approved</option>';
      if (canChangeApplicationStatus(app.status, "Rejected")) {
        actions += '<option value="correction">Reject - customer can correct (minor)</option><option value="reject">Reject...</option>';
      }
      if (activeBranch === "claimed") actions += '<option value="unclaim">Unclaim and return to Public Queue</option>';
      if (canHandOver(app)) actions += '<option value="handover">Hand over to another agent</option>';
    }

    var publish = activeBranch === "myqueue" && owned && app.agent_link_code &&
      String(app.agent_id) === String(currentAgent.id)
      ? '<button type="button" class="btn btn-outline btn-sm" data-id="' + id + '" onclick="confirmReleaseReferral(this.dataset.id)">Move to Public Queue</button>' : "";
    if (owned && canHandOver(app)) {
      publish += '<button type="button" class="btn btn-outline btn-sm" data-id="' + id + '" onclick="openHandOverPopup(this.dataset.id)">Hand over</button>';
    }
    var yourCustomer = isYourCustomer(app) ? '<span class="badge badge-green">Your customer</span>' : "";
    var review = getSavedAgentFindings(app)?.uploadReview || getAgentAppIdCheck(app, true)?.result?.uploadReview;
    var nonIdPhoto = review?.kind === "not_id" || /does not appear to show an ID card/i.test(review?.finding || "");
    var correctionBadge = nonIdPhoto && ["Pending Review", "Under Agent Review"].includes(app.status)
      ? '<span class="badge workflow-badge workflow-red" title="' + escapeHtml(review.finding) + '">ID photo needs correction</span>' : "";

    var control = "";
    var isEncodingBranch = activeBranch === "encoding";
    var encodingAssistBtn = isEncodingBranch
      ? '<button type="button" class="btn btn-outline btn-sm" data-id="' + id + '" onclick="openEncodingPreparation(this.dataset.id)" title="Open encoding preparation workspace">🛠️ Encoding Prep</button>'
      : "";
    if (running) {
      control = '<span class="badge workflow-badge workflow-gray" role="status" style="display:inline-flex; align-items:center; gap:6px; padding:6px 10px">' +
        '<span class="inline-spinner" style="width:12px; height:12px"></span> ' + escapeHtml(getScreeningEtaLabel(app)) + '</span>';
    } else if (shared) {
      control = '<div class="row" style="gap:6px; align-items:center">' +
        '<button type="button" class="btn btn-success btn-sm" data-id="' + id + '" onclick="confirmAgentClaim(this.dataset.id)">Claim</button>' +
      '</div>';
    } else {
      control = '<div class="row" style="gap:6px; align-items:center">' +
        '<select class="agent-queue-action" aria-label="Application action" data-id="' + id + '" onchange="runAgentQueueAction(this)">' + actions + '</select>' +
        encodingAssistBtn +
      '</div>';
    }

    var corrTrackBadge = app.status === "Rejected" ? workflowBadge(rejectionLabel(app), "red") : "";

    return '<div class="q-card agent-queue-item workflow-' + cardTone + '"><div class="agent-queue-header"><details class="agent-queue-toggle" data-id="' + id + '"' + (expandedSummaryCards[app.id] ? " open" : "") +
      ' ontoggle="expandedSummaryCards[this.dataset.id] = this.open; if(this.open && !getAgentAppIdCheck(findAppById(this.dataset.id), true)) checkAgentQueueDocument(this.dataset.id)">' +
      '<summary aria-controls="queue-details-' + id + '"><strong>' + escapeHtml(app.full_name) + '</strong><span>' + escapeHtml(app.reference_no) + '</span></summary></details>' +
       '<div class="agent-queue-header-action">' + (screenedQueue ? workflowBadge(screeningLabel, screeningTone) : statusBadge(app.status)) + correctionBadge + yourCustomer + '<button type="button" class="btn btn-outline btn-sm" data-id="' + id + '" onclick="openAppDetail(this.dataset.id)">View details</button>' + control + publish + '</div></div>' +
      '<div class="agent-queue-details" id="queue-details-' + id + '">' +
        '<div class="agent-screening-note">' +
          '<div class="row between" style="align-items:center; gap:8px; flex-wrap:wrap">' +
            '<b>' + (agentScreeningAvailable() ? 'Check summary' : 'Manual review needed') + '</b>' +
            '<button type="button" class="btn btn-outline btn-sm" style="padding:2px 8px; font-size:11.5px; font-weight:700" data-id="' + id + '" onclick="openAppDetail(this.dataset.id, \'documents\')">Check documents &rarr;</button>' +
          '</div>' +
          '<div role="status" id="check-note-' + id + '" style="margin-top:4px">' + getScreeningQuickSummary(app) + '</div>' +
        '</div>' +
        '<p class="small muted">' + escapeHtml(app.plan_name || "Red Fiber Plan") + (place ? ' &bull; ' + escapeHtml(place) : '') +
          ' &bull; Submitted ' + escapeHtml(formatDate(app.created_at)) + (age ? ' &bull; ' + age : '') +
          (app.assigned_agent ? ' &bull; Assigned Agent: ' + escapeHtml(app.assigned_agent) : '') + '</p>' +
        '<div class="agent-queue-controls">' + (screenedQueue ? statusBadge(app.status) : '') + corrTrackBadge +
        (app.agent_link_code ? '<span class="badge badge-blue">Referral · ' + escapeHtml(app.agent_link_code) + '</span>' : '') +
        '</div>' +
      '</div></div>';
  }).join("");
  box.innerHTML = html;

}

function runAgentQueueAction(select) {
  var action = select.value;
  select.value = "";
  if (action === "unclaim") {
    confirmReleaseClaim(select.dataset.id);
  } else if (action === "handover") {
    openHandOverPopup(select.dataset.id);
  } else if (action === "reject") {
    openAgentReject(select.dataset.id);
  } else if (["Encoding", "Approved"].includes(action)) {
    openAppDetail(select.dataset.id, "status", action);
  } else if (action) {
    openAppDetail(select.dataset.id, action);
  }
}

function confirmAgentClaim(appId) {
  var app = findAppById(appId);
  if (!app || (app.assigned_agent && !isAssignedToStaff(app.assigned_agent, currentAgent)) || !isAgentClaimable(app)) return;
  if (isScreeningActiveOnApp(app)) {
    showAlert("Document check in progress", getScreeningEtaLabel(app) + ". Please wait for the preliminary findings before claiming.");
    return;
  }
  var tone = getAgentQueueTone(app);
  if (tone === "yellow" || tone === "red") {
    openTriageQuestionPopup(appId);
    return;
  }
  var id = escapeHtml(appId);
  openPopup(
    '<h3>Claim this application?</h3>' +
    '<p class="mt">The preliminary screening found no issues. If you claim this application, you will be responsible for reviewing it and encoding to the ISP. Would you like to check the documents first?</p>' +
    '<div class="row mt" style="gap:8px;justify-content:flex-end;flex-wrap:wrap">' +
      '<button type="button" class="btn btn-outline" onclick="closePopup()">Cancel</button>' +
      '<button type="button" class="btn btn-outline" data-id="' + id + '" onclick="closePopup(); openAppDetail(this.dataset.id)">Check documents first</button>' +
      '<button type="button" class="btn btn-red" data-id="' + id + '" onclick="closePopup(); claimApplication(this.dataset.id)">Yes, claim</button>' +
    '</div>');
}

async function claimApplication(appId) {
  var app = findAppById(appId);
  if (!app || (app.assigned_agent && !isAssignedToStaff(app.assigned_agent, currentAgent)) || !isAgentClaimable(app)) return;
  var staffId = getStaffIdentifier(currentAgent);
  try {
    var claimed = await dbClaimApplication(appId, staffId, app.assigned_agent, app.status);
    if (!claimed) {
      showAlert("Application unavailable", "This application is no longer available to claim.");
      await refreshAgentData();
      return;
    }
    await dbAddLog(staffId, "Claimed application " + app.reference_no);
    await refreshAgentData();
    expandedSummaryCards[appId] = true;
    showTab("claimed");
  } catch (error) {
    showAlert("Could not claim", "Refresh the queue and try again.");
  }
}

function confirmReleaseReferral(appId) {
  var app = findAppById(appId);
  if (!app) return;
  openConfirmPopup("Move to Public Queue?", "Any agent will be able to claim this application.", "Move to Public Queue", async function () {
    try {
      if (!await dbReleaseReferralApplication(app, currentAgent)) {
        showAlert("Application unavailable", "Refresh My Queue and try again.");
        return;
      }
      await refreshAgentData();
      showTab("queue");
    } catch (error) {
      showAlert("Could not move application", "Refresh My Queue and try again.");
    }
  });
}

function confirmReleaseClaim(appId) {
  var app = findAppById(appId);
  if (!app || app.status !== "Under Agent Review" || !isAssignedToStaff(app.assigned_agent, currentAgent)) return;
  openConfirmPopup("Unclaim this application?", "The application will return to the Public Queue with its saved screening results.", "Unclaim", async function () {
    try {
      if (!await dbReleaseClaim(appId, currentAgent)) {
        await refreshAgentData();
        showAlert("Application unavailable", "The application may have been reassigned or moved to another stage.");
        return;
      }
      await refreshAgentData();
      showTab("queue");
    } catch (error) {
      showAlert("Could not unclaim application", "Refresh the queue and try again.");
    }
  });
}

// An application that came to this agent automatically because they own the customer:
// it is assigned to the agent (agent_id) without a referral link.
function isYourCustomer(app) {
  return Boolean(app && currentAgent && app.agent_id && String(app.agent_id) === String(currentAgent.id) && !app.agent_link_code);
}

function canHandOver(app) {
  return Boolean(app) && ["Pending Review", "Under Agent Review"].includes(app.status) &&
    isAssignedToStaff(app.assigned_agent, currentAgent);
}

async function openHandOverPopup(appId) {
  var app = findAppById(appId);
  if (!canHandOver(app)) return;
  var users = [];
  try { users = await dbListUsers(); } catch (e) {}
  var agents = (users || []).filter(function (u) {
    return u.role === "agent" && u.active !== false && u.username && String(u.id) !== String(currentAgent.id);
  });
  if (!agents.length) {
    showAlert("No other agents", "There is no other active agent to hand this application over to.");
    return;
  }
  openPopup(
    '<h3>Hand over to another agent</h3>' +
    '<p class="small muted">' + escapeHtml(app.reference_no) + ' - ' + escapeHtml(app.full_name) + '</p>' +
    '<div class="field mt"><label for="handover-agent">Agent</label><select id="handover-agent">' +
      agents.map(function (u) {
        return '<option value="' + escapeHtml(u.username) + '">' + escapeHtml(u.full_name || u.username) + ' (@' + escapeHtml(u.username) + ')</option>';
      }).join("") +
    '</select></div>' +
    '<div id="handover-msg" class="msg"></div>' +
    '<div class="row mt" style="justify-content:flex-end; gap:8px;">' +
      '<button type="button" class="btn btn-outline" onclick="closePopup()">Cancel</button>' +
      '<button type="button" class="btn btn-red" id="btn-handover" data-id="' + escapeHtml(appId) + '" onclick="submitHandOver(this.dataset.id)">Hand over</button>' +
    '</div>',
    { showCloseX: false, closeOnEscape: true }
  );
}

async function submitHandOver(appId) {
  var btn = document.getElementById("btn-handover");
  var username = document.getElementById("handover-agent").value;
  btn.disabled = true;
  try {
    await securedContent("applications/" + encodeURIComponent(appId) + "/hand-over", { username: username });
    closePopup();
    if (activeDetailAppId === appId) closeDetailModal();
    await refreshAgentData();
    showAlert("Handed over", "The application was handed over to @" + escapeHtml(username) + ".", "good");
  } catch (e) {
    showMsg("handover-msg", "error", e.message || "Could not hand over this application.");
    btn.disabled = false;
  }
}

function findAppById(id) {
  for (var i = 0; i < allApps.length; i++) {
    if (allApps[i].id === id) return allApps[i];
  }
  return null;
}

var agentDetailMode = "documents";

async function openAppDetail(appId, mode, requestedStatus) {
  var record = findAppById(appId);
  if (!record) return;
  agentDetailMode = ["status", "correction"].includes(mode) && isAssignedToStaff(record.assigned_agent, currentAgent) ? mode : "documents";
  var exports = document.getElementById("det-export-actions");
  if (exports) exports.hidden = !agentScreeningAvailable() || agentDetailMode !== "documents";
  lastDetectedFields = null;
  activeDetailAppId = appId;
  activeCopyMode = "latest";
  activePhotoCopyMode = "latest";
  activePersonalCopyMode = "latest";
  var app = findAppById(appId);
  activeIdImgMode = "raw";
  pendingProofDataUrl = "";
  pendingProofFile = null;
  var opener = document.activeElement;
  await renderDetailModalContent();
  var statusSelect = document.getElementById("det-status-select");
  if (statusSelect && requestedStatus) {
    statusSelect.value = requestedStatus;
    var statusRemarks = document.getElementById("det-remarks");
    if (statusRemarks && requestedStatus !== record.status) statusRemarks.value = "";
    onStatusSelectChange();
  }
  openApplicationDialog("app-detail-modal", closeDetailModal, opener);

}

function closeDetailModal() {
  closeApplicationDialog("app-detail-modal");
}

function switchCopyMode(mode, section) {
  if (section === "photo") activePhotoCopyMode = mode;
  else if (section === "personal") activePersonalCopyMode = mode;
  else {
    activeCopyMode = mode;
    activePhotoCopyMode = mode;
    activePersonalCopyMode = mode;
  }
  activeIdImgMode = "raw";
  renderDetailModalContent();
}

function switchIdImgMode(mode) {
  activeIdImgMode = mode;
  renderDetailModalContent();
}

function renderVisualScreeningProgressBox(app) {
  if (!isAiEnabled() || !isScreeningServiceOnline || documentCheckUnavailable(app.id)) return "";
  if (!["pending_agent", "queued", "checking"].includes((app.screening || {}).state)) return "";

  return '<div class="screening-live-box" role="status" aria-live="polite" style="margin-bottom:14px">' +
    '<span class="inline-spinner"></span> <b>' +
    ((app.screening || {}).state === "checking" ? "Checking documents..." : "Waiting for the document check...") + '</b>' +
    '<div class="small muted">Reading both ID photos and comparing the application details. Please wait for the saved result.</div></div>';
}


function normalizeAgentBirthDate(value) {
  var months = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];
  function monthNumber(name) {
    return months.findIndex(function (month) { return month === name || month.slice(0, 3) === name; }) + 1;
  }
  var text = value.trim().toUpperCase();
  var year, month, day;
  var iso = text.match(/^(\d{4})[-/. ](\d{1,2})[-/. ](\d{1,2})$/);
  var dayFirst = text.match(/^(\d{1,2})[\s-]+([A-Z]{3,9})[\s,-]+(\d{4})$/);
  var monthFirst = text.match(/^([A-Z]{3,9})[\s-]+(\d{1,2}),?[\s-]+(\d{4})$/);
  var numeric = text.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/);
  if (iso) [, year, month, day] = iso;
  else if (dayFirst) {
    [, day, month, year] = dayFirst;
    month = monthNumber(month);
  } else if (monthFirst) {
    [, month, day, year] = monthFirst;
    month = monthNumber(month);
  } else if (numeric && (Number(numeric[1]) > 12 || Number(numeric[2]) > 12 || numeric[1] === numeric[2])) {
    year = numeric[3];
    day = Number(numeric[1]) > 12 ? numeric[1] : numeric[2];
    month = Number(numeric[1]) > 12 ? numeric[2] : numeric[1];
  } else return "";
  var date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() + 1 !== Number(month) || date.getUTCDate() !== Number(day)) return "";
  return date.toISOString().slice(0, 10);
}

var agentIdLabels = {
  name: "full name|name|pangalan",
  given: "given names?|first name|mga pangalan",
  middle: "middle name|gitnang apelyido",
  family: "last name|surname|family name|apelyido",
  birth_date: "date of birth|birth date|birthdate|d\\.?o\\.?b\\.?|petsa ng kapanganakan|petsa ng pagsilang",
  id_number: "(?:student id|id card|id|student|license|passport|document|pcn|crn)[ \\t]*(?:number|no\\.?|#)|(?:pcn|crn)"
};
var agentIdOtherLabels = "date of issue|date of expiry|expiration date|expiry date|address|address of residence|sex|gender|nationality|signature|blood type";
var agentIdLabelLine = new RegExp("^(?:" + Object.values(agentIdLabels).concat(agentIdOtherLabels).join("|") + ")(?:$|[:.\u2013\u2014 \\t-])", "i");

function readAgentIdLabelValues(lines, key) {
  var label = agentIdLabels[key];
  var pattern = new RegExp("^(?:" + label + ")(?:[ \\t]*[:.\u2013\u2014-][ \\t]*(.*)|[ \\t]+(.*)|)$", "i");
  return lines.reduce(function (values, line, index) {
    if (!line || !agentIdLabelLine.test(line)) return values;
    var match = line.match(pattern);
    if (!match) return values;
    var candidate = (match[1] || match[2] || "").trim();

    if (!candidate && lines[index + 1] && !agentIdLabelLine.test(lines[index + 1])) candidate = lines[index + 1];
    if (candidate) values.push(candidate);
    return values;
  }, []);
}

function compareAgentIdFields(text, expected) {
  var lines = String(text || "").split(/\r?\n/).map(function (line) { return line.trim(); });
  var given = readAgentIdLabelValues(lines, "given");
  var family = readAgentIdLabelValues(lines, "family");
  var middle = readAgentIdLabelValues(lines, "middle");
  var checks = [
    { key: "name", label: "Name", entered: expected.name },
    { key: "birth_date", label: "Birth date", entered: expected.birth },
    { key: "id_number", label: "ID number", entered: expected.number }
  ];
  function normalizeName(value) {
    var comma = value.split(",").map(function (part) { return part.trim(); });
    var ordered = comma.length === 2 ? comma[1] + " " + comma[0] : value;
    return ordered.normalize("NFC").trim().toUpperCase().replace(/\s+/g, " ");
  }
  return checks.map(function (field) {
    var values = readAgentIdLabelValues(lines, field.key);
    var partialName = false;
    if (field.key === "name" && !values.length && given.length === 1 && family.length === 1 && middle.length <= 1) {
      values.push([given[0], middle[0], family[0]].filter(Boolean).join(" "));
      partialName = !middle.length;
    }
    var normalize = field.key === "birth_date" ? normalizeAgentBirthDate : field.key === "name" ? normalizeName :
      function (value) { return value.toUpperCase().replace(/[\s-]+/g, ""); };
    var candidates = new Map(values.filter(function (value) {
      if (field.key === "name") return !/^of\s/i.test(value) && /^[\p{L} .,'’-]+$/u.test(value) && value.trim().includes(" ");
      if (field.key === "id_number") return /^[a-z0-9\s-]+$/i.test(value) && /\d/.test(value);
      return true;
    }).map(function (value) { return [normalize(value), value]; }).filter(function (entry) { return entry[0]; }));
    var entered = normalize(String(field.entered || ""));
    var result = { key: field.key, label: field.label, status: "unreadable" };
    if (!entered || candidates.size !== 1) return result;
    var entry = candidates.entries().next().value;
    var found = entry[0];
    if (found !== entered && partialName) return result;
    function similarId(value) { return value.replace(/O/g, "0").replace(/[IL]/g, "1"); }
    if (field.key === "id_number" && found !== entered && similarId(found) === similarId(entered)) return result;
    return { key: field.key, label: field.label, status: found === entered ? "match" : "difference", found: entry[1] };
  });
}

function describeAgentIdField(field) {
  if (field.status === "match") return field.label + ": Matches";
  if (field.status === "difference") return field.label + ": Check difference" + (field.found ? " (photo reads " + field.found + ")" : "");
  if (field.status === "partial") return field.label + ": Partially matches";
  if (field.status === "missing") return field.label + ": No value extracted";
  if (field.status === "low_confidence") return field.label + ": Reading uncertain";
  return field.label + ": Could not verify";
}

function compareAgentIdDetails(text, expected) {
  return compareAgentIdFields(text, expected).map(describeAgentIdField);
}

var agentDocumentChecks = new Map();
function withAgentReadTimeout(work, milliseconds) {
  var timer;
  return Promise.race([
    work,
    new Promise(function (_, reject) {
      timer = setTimeout(function () { reject(new Error("Document check timed out")); }, milliseconds);
    })
  ]).finally(function () { clearTimeout(timer); });
}

function agentEnhancedPhoto(app, side) {
  if (!app || activePhotoCopyMode === "original") return null;
  const copy = getAgentPreviewCopy(app, activePhotoCopyMode);
  const findings = activePhotoCopyMode === "latest" ? getSavedAgentFindings(app) : copy.screening_findings;
  const preparation = findings?.stages?.photoPreparation?.[side];
  if (preparation?.engine !== "dynamsoft" || !preparation.preview_data_url ||
      (preparation.cropped && (preparation.crop_revision !== 2 ||
        !(preparation.crop_verified || preparation.suggested_preview_crop)))) return null;
  return preparation;
}

async function showAgentPreparedPhoto(container) {
  var image = container.querySelector("img");
  var status = container.querySelector("[data-photo-status]");
  var source = container.dataset.photo;
  if (!image || !status || !source) return;
  var url = source;
  var app = findAppById(activeDetailAppId);
  var preparation = agentEnhancedPhoto(app, container.dataset.photoSide || "front");
  var preview = preparation?.preview_data_url || "";
  var showPreview = activeIdImgMode === "cropped";
  const copyMode = activePhotoCopyMode;
  const imageMode = activeIdImgMode;
  const links = await Promise.allSettled([
    dbGetDocumentLink(source),
    showPreview && preview && !preview.startsWith("data:") ? dbGetDocumentLink(preview) : preview
  ]);
  if (!container.isConnected || activeDetailAppId !== app?.id ||
      copyMode !== activePhotoCopyMode || imageMode !== activeIdImgMode) return;
  url = links[0].status === "fulfilled" ? links[0].value : "";
  preview = links[1].status === "fulfilled" ? links[1].value : "";
  if (!url) {
    status.textContent = "Original photo unavailable.";
    return;
  }
  container.dataset.originalPreview = url;
  var usingPreview = Boolean(showPreview && preview);
  image.dataset.suggestedCrop = String(Boolean(usingPreview && preparation.suggested_preview_crop));
  image.onerror = usingPreview ? function () {
    image.onerror = null;
    image.dataset.suggestedCrop = "false";
    status.textContent = "Enhanced reading copy unavailable. Showing the original photo.";
    image.src = url;
  } : null;
  image.src = usingPreview ? preview : url;
  status.textContent = usingPreview
    ? (preparation.suggested_preview_crop ? "Suggested crop. Compare with the original to check all edges."
      : preparation.cropped ? "Cropped reading copy" : "Adjusted reading copy")
    : "Original uploaded photo";
  if (showPreview && !usingPreview) {
    status.textContent += ". No enhanced copy for this photo.";
  }
}

var agentDocumentTypes = [
  { label: "Driver's License", choice: /driver|lto/i, heading: /^driver'?s licen[cs]e$/im },
  { label: "National ID", choice: /national|philsys/i, heading: /^(?:philippine identification card|philippine identification system|national id)$/im },
  { label: "Passport", choice: /passport/i, heading: /^(?:passport|pasaporte)$/im },
  { label: "Student ID", choice: /student/i, heading: /^(?:student id|student identification card)$/im },
  { label: "Postal ID", choice: /postal/i, heading: /^(?:postal id|postal identity card)$/im },
  { label: "UMID", choice: /umid/i, heading: /^(?:umid|unified multi-purpose id)$/im }
];

function compareAgentDocumentType(text, selected) {
  var choice = agentDocumentTypes.find(function (type) { return type.choice.test(selected || ""); });
  var evidence = agentDocumentTypes.filter(function (type) { return type.heading.test(text); });
  if (!choice || evidence.length !== 1 || evidence[0] === choice) return "";
  return evidence[0].label;
}

async function collectAgentIdFindings(sources, expected, job) {
  var unclearSides = [];
  var unavailableSides = [];
  var failedReads = [];
  var photoIssues = [];

  var sessionStatus = await apiCheckScreeningSession(job.controller.signal);
  if (sessionStatus !== 200) {
    return { fields: [], unclearSides: [], unavailableSides: [], failedReads: ["Staff session"],
      accessDenied: sessionStatus === 401 || sessionStatus === 403 };
  }

  try {
    if (job.expired || job.controller.signal.aborted) throw new Error("Document check cancelled");
    const screenData = await withAgentReadTimeout(
      apiRunScreening(sources[0]?.url, {
        full_name: expected.name || "", birth_date: expected.birth || "",
        id_type: expected.type || "", id_number: expected.number || ""
      }, sources[1]?.url, job.controller.signal),
      100000
    );
    const duplicatePhotos = Boolean(screenData?.quality?.duplicate_front_back);
    const backUpload = Boolean(sources[1]?.url);

    if (!screenData || screenData.status === "offline" || !(screenData.ocr?.available || screenData.quality?.upload_review || screenData.quality?.confirmed_defects?.length)) {
      return {
        fields: [
          { key: "name", label: "Name", status: "unreadable" },
          { key: "birth_date", label: "Birth date", status: "unreadable" },
          { key: "id_number", label: "ID number", status: "unreadable" }
        ],
        unclearSides: unclearSides,
        unavailableSides: unavailableSides,
        failedReads: ["Check service"],
        accessDenied: [401, 403].includes(screenData?.status_code),
        uploadTooLarge: screenData?.status_code === 413,
        duplicatePhotos: duplicatePhotos,
        photoIssues: photoIssues
      };
    }

    var ocr = screenData.ocr || {};
    if (ocr.front_readable === false) unclearSides.push("Front");
    if (backUpload && ocr.back_readable === false) unclearSides.push("Back");

    var comps = Array.isArray(screenData.comparisons) ? screenData.comparisons : [];
    function mapField(key, label) {
      var foundComp = comps.find(function (c) { return c.key === key; });
      if (!foundComp) return { key: key, label: label, status: "unreadable" };
      if (foundComp.status === "match") {
        return { key: key, label: label, status: "match", found: foundComp.found_on_id };
      }
      if (foundComp.status === "mismatch") {
        return { key: key, label: label, status: "difference", found: foundComp.found_on_id };
      }
      if (["partial", "missing", "low_confidence"].includes(foundComp.status)) {
        return { key: key, label: label, status: foundComp.status };
      }
      return { key: key, label: label, status: "unreadable" };
    }

    var mappedFields = [
      mapField("name", "Name"),
      mapField("birth_date", "Birth date"),
      mapField("id_number", "ID number")
    ];

    var detectedOtherType = "";
    if (ocr.id_type_matches_declared === false && ocr.detected_document_type) {
      detectedOtherType = ocr.detected_document_type;
    } else if (ocr.lines && ocr.lines.length) {
      detectedOtherType = compareAgentDocumentType(ocr.lines.join("\n"), expected.type);
    }

    var aiObj = screenData.ai || {};
    var nlpObj = screenData.nlp_validation || {};
    var qualObj = screenData.quality || {};
    if (Array.isArray(qualObj.issues) && qualObj.issues.length && (qualObj.verdict !== "good" || qualObj.upload_review)) {
      photoIssues = qualObj.issues.slice();
    }

    return {
      route: screenData.route || qualObj.verdict || "good",
      triage: screenData.triage || aiObj.triage || "yellow",
      autoNeedsCorrection: Boolean(aiObj.auto_needs_correction),
      correctionType: aiObj.correction_type || "none",
      targetFields: aiObj.target_fields || [],
      queueSummary: aiObj.queue_summary || "",
      finalRecommendation: aiObj.final_recommendation || "",
      openaiResponseId: screenData.openai_response_id || aiObj.response_id || "",
      fields: mappedFields,
      unclearSides: unclearSides,
      unavailableSides: unavailableSides,
      failedReads: failedReads,
      duplicatePhotos: Boolean(duplicatePhotos || qualObj.duplicate_front_back),
      photoIssues: photoIssues,
      uploadReview: qualObj.upload_review || null,
      detectedOtherType: detectedOtherType,
      stages: {
        checkId: screenData.check_id || "",
        qualityGate: {
          model: qualObj.model || "gpt-6.2-sol",
          verdict: qualObj.verdict || "good",
          score: qualObj.quality_score != null ? qualObj.quality_score : 85
        },
        photoPreparation: qualObj.preprocessed || null,
        extraction: {
          provider: ocr.provider || "",
          earlyStopped: Boolean(ocr.early_stopped),
          frontReadable: ocr.front_readable === true,
          backReadable: backUpload ? ocr.back_readable === true : null
        },
        validation: "completed",
        messageDraft: aiObj.available === true ? "generated" : "standard"
      },
      nlpValidation: nlpObj,
      aiRecommendation: aiObj.recommendation || "",
      aiFindings: Array.isArray(aiObj.findings) ? aiObj.findings : [],
      tamperingFlags: Array.isArray(aiObj.tampering_flags) ? aiObj.tampering_flags : [],
      suggestedPoliteRemark: aiObj.suggested_polite_remark || ""
    };
  } catch (error) {
    return { fields: [], unclearSides: [], unavailableSides: [], failed: true };
  }
}

var agentScreeningQueue = Promise.resolve();
var activeScreeningJob = null;

function showScreeningConnection(message) {
  var notice = document.getElementById("screening-connection");
  if (!notice) {
    notice = document.createElement("div");
    notice.id = "screening-connection";
    notice.className = "notice warn";
    notice.setAttribute("role", "status");
    document.getElementById("agent-cards-box")?.before(notice);
  }
  notice.textContent = message;
}

function refreshScreeningVisibility() {
  renderAgentCards();
  if (activeDetailAppId && !document.getElementById("app-detail-modal")?.classList.contains("hidden")) {
    renderDetailModalContent(true);
  }
}

window.addEventListener("offline", function () {
  lastScreeningAvailability = false;
  refreshScreeningVisibility();
  showScreeningConnection("Connection lost. Document check is paused.");
  activeScreeningJob?.cancel();
});

window.addEventListener("online", async function () {
  await checkAgentScreeningService();
  if (!agentScreeningAvailable()) return;
  showScreeningConnection("Connection restored. Retrying open document checks.");
  agentDocumentChecks.forEach(function (check, key) {
    if (check.result?.failed || check.result?.unavailableSides?.length || check.result?.failedReads?.length) {
      agentDocumentChecks.delete(key);
    }
  });
  Object.keys(expandedSummaryCards).forEach(function (id) {
    if (expandedSummaryCards[id]) checkAgentQueueDocument(id);
  });
  if (activeDetailAppId && !document.getElementById("app-detail-modal")?.classList.contains("hidden")) {
    renderDetailModalContent(true);
  }
});

function runAgentIdCheck(sources, expected) {
  var next = agentScreeningQueue.then(function () { return runAgentIdCheckNow(sources, expected); });
  agentScreeningQueue = next.catch(function () {});
  return next;
}

async function runAgentIdCheckNow(sources, expected) {
  if (!agentScreeningAvailable()) {
    return { fields: [], unclearSides: [], unavailableSides: [], failedReads: [], failed: true, offline: true };
  }
  var job = { expired: false, worker: null, terminated: false, controller: new AbortController() };
  var cancelled = new Promise(function (_, reject) {
    job.cancel = function () { reject(new Error("Connection lost")); };
  });
  activeScreeningJob = job;
  try {
    return await withAgentReadTimeout(Promise.race([collectAgentIdFindings(sources, expected, job), cancelled]), 140000);
  } catch (error) {
    job.expired = true;
    return { fields: [], unclearSides: [], unavailableSides: [], failedReads: [], failed: true,
      offline: navigator.onLine === false, timedOut: navigator.onLine !== false };
  } finally {
    job.controller.abort();
    if (job.worker && !job.terminated) {
      job.terminated = true;
      Promise.resolve(job.worker.terminate()).catch(function () {});
    }
    if (activeScreeningJob === job) activeScreeningJob = null;
  }
}

function agentFindingsReadyForReview(result) {
  return !result.failed && !result.unavailableSides?.length && !result.failedReads?.length &&
    result.fields.length === 3 && result.fields.every(function (field) { return field.status === "match"; }) &&
    !result.unclearSides?.length && !result.photoIssues?.length && !result.duplicatePhotos &&
    !result.detectedOtherType && !result.tamperingFlags?.length &&
    result.nlpValidation?.age_eligible !== false && !result.nlpValidation?.is_expired &&
    result.nlpValidation?.id_format_valid !== false &&
    (!result.aiRecommendation || result.aiRecommendation === "approve");
}

function summarizeAgentIdFindings(result) {
  if (result.uploadTooLarge) return "The ID photos are too large to send for checking. Try smaller clear copies.";
  if (result.accessDenied) return "Screening access is missing or expired. Sign in again with your screening-enabled username or ask your administrator to enable it.";
  if (result.offline) return "Connection lost. Document check will resume when you are online.";
  if (result.unavailableSides?.length || result.failedReads?.length) {
    return "Document check incomplete. The photo could not be downloaded or read. Reopen the application to retry.";
  }
  if (result.timedOut) return "The document check took too long. Reopen this application to try again, or check the original photos.";
  if (result.failed) return "The IDP screening service could not finish. Refresh and reopen the application, or check the original photos.";
  if (result.uploadReview?.finding) return result.uploadReview.finding + " Check the original uploads before requesting a correction.";
  var notes = [];
  var unclear = result.unclearSides || [];
  var differences = (result.fields || []).filter(function (field) { return field.status === "difference"; });
  var labels = differences.map(function (field) { return field.label.toLowerCase(); }).join(", ");
  if (result.nlpValidation?.age_eligible === false) {
    notes.push("Applicant does not meet the age requirement. Confirm before deciding.");
  } else if (unclear.length && differences.length) {
    notes.push("Some ID text is unreadable. Review the readable differences (" + labels + ") and request a clearer photo first.");
  } else if (unclear.length) {
    notes.push("ID text is unreadable. Check the marked photo before comparing details.");
  } else if (differences.length) {
    notes.push("Details to review: " + labels + ".");
  } else if (result.duplicatePhotos || result.detectedOtherType || result.nlpValidation?.is_expired ||
             result.nlpValidation?.id_format_valid === false || result.tamperingFlags?.length) {
    notes.push("ID needs review. See the findings below.");
  }
  if (result.duplicatePhotos) notes.push("Front and back contain the same photo. Check the back upload.");
  if (result.detectedOtherType) notes.push("The photo appears to show a " + result.detectedOtherType + ". Check the selected ID type.");
  if (result.nlpValidation) {
    if (result.nlpValidation.age_eligible === false && result.nlpValidation.age_note) notes.push(result.nlpValidation.age_note);
    if (result.nlpValidation.is_expired && result.nlpValidation.expiry_note) notes.push(result.nlpValidation.expiry_note);
    if (result.nlpValidation.id_format_valid === false && result.nlpValidation.id_format_note) notes.push(result.nlpValidation.id_format_note);
  }
  if (result.tamperingFlags && result.tamperingFlags.length) {
    notes.push(result.tamperingFlags.join(" "));
  }
  if (result.unclearSides.length) notes.push(result.unclearSides.join(" and ") + " ID photo" + (result.unclearSides.length > 1 ? "s: Printed text could not be read. Check the photos." : ": Printed text could not be read. Check the photo."));
  if (result.unavailableSides.length) notes.push(result.unavailableSides.join(" and ") + " photo could not be opened.");
  if (result.photoIssues && result.photoIssues.length) notes.push(result.photoIssues.join(" "));

  if (notes.length) {
    if (result.fields.some(function (field) { return field.key === "birth_date" && field.status === "unreadable"; })) {
      notes.push("Birth date could not be verified. Check the original ID; if no date is printed, ask for an ID that shows it.");
    }
    return notes.join(" ");
  }
  if (agentFindingsReadyForReview(result)) {
    return "Name, birth date, and ID number match. Ready for Agent review.";
  }
  var unreadable = result.fields.filter(function (field) { return field.status === "unreadable"; });
  if (!unreadable.length) return "Manual review recommended. Compare the ID with the application before proceeding.";
  if (unreadable.length === 1 && unreadable[0].key === "birth_date") {
    return "Birth date could not be verified. Check the original ID; if no date is printed, ask for an ID that shows it.";
  }
  return "Could not verify " + unreadable.map(function (field) { return field.label.toLowerCase(); }).join(", ") + ". Check the printed details on the ID.";
}

function getAgentIdCheck(front, back, expected, existingOnly, revisionKey) {
  if (!agentScreeningAvailable()) return null;
  var sources = [{ label: "Front", url: front }, { label: "Back", url: back }].filter(function (side) { return side.url; });
  if (!sources.length) return null;
  var key = JSON.stringify([revisionKey || "", sources, expected]);
  var existing = agentDocumentChecks.get(key);
  if (existingOnly) return existing;
  if (!existing || (existing.retryAt && existing.retryAt <= Date.now())) {
    var check = { result: null };

    check.pending = runAgentIdCheck(sources, expected).then(function (result) {
      if (result.failed || result.unavailableSides.length || (result.failedReads || []).length) check.retryAt = Date.now() + 15000;
      check.result = result;
      return result;
    });
    agentDocumentChecks.set(key, check);
    if (agentDocumentChecks.size > 40) agentDocumentChecks.delete(agentDocumentChecks.keys().next().value);
  }
  return agentDocumentChecks.get(key);
}

function agentScreeningRevision(app) {
  return (app.corrected_copy && app.corrected_copy.submitted_at) || app.created_at;
}

function getSavedAgentFindings(app) {
  if (!app || !app.screening) return null;
  var rev = agentScreeningRevision(app);
  var stored = app.screening.browser_check;
  if (stored && stored.reader_version === 5 && stored.revision === rev && stored.findings) {
    return stored.findings;
  }
  if (app.screening.background_state === "completed" && app.screening.background_findings) {
    if (app.corrected_copy && app.corrected_copy.submitted_at) {
      if (app.screening.background_revision === rev) {
        return app.screening.background_findings;
      }
      return null;
    }
    return app.screening.background_findings;
  }
  return null;
}

function buildSavedAgentFindings(result) {
  return {
    route: result.route || "good",
    triage: result.triage || (agentFindingsReadyForReview(result) ? "green" : "yellow"),
    autoNeedsCorrection: Boolean(result.autoNeedsCorrection),
    correctionType: result.correctionType || "none",
    targetFields: result.targetFields || [],
    queueSummary: result.queueSummary || "",
    finalRecommendation: result.finalRecommendation || "",
    openaiResponseId: result.openaiResponseId || "",
    fields: result.fields.map(function (field) {
      return { key: field.key, label: field.label, status: field.status };
    }),
    unclearSides: result.unclearSides,
    unavailableSides: [],
    failedReads: [],
    duplicatePhotos: Boolean(result.duplicatePhotos),
    detectedOtherType: result.detectedOtherType || "",
    photoIssues: result.photoIssues || [],
    uploadReview: result.uploadReview || null,
    stages: result.stages || null,
    nlpValidation: result.nlpValidation || null,
    aiRecommendation: result.aiRecommendation || "",
    aiFindings: result.aiFindings || [],
    tamperingFlags: result.tamperingFlags || [],
    suggestedPoliteRemark: result.suggestedPoliteRemark || ""
  };
}

function getAgentAppIdCheck(app, existingOnly) {
  var saved = getSavedAgentFindings(app);
  if (saved) return { result: saved, pending: Promise.resolve(saved) };
  if (!app || ["queued", "running"].includes(app.screening?.background_state)) return null;
  return getAgentIdCheck(app.id_front_path || app.id_image_url, app.id_back_path || app.id_back_image_url,
    {name: app.full_name, birth: app.birth_date, type: app.id_type, number: app.id_number},
    existingOnly, app.id + "|" + agentScreeningRevision(app));
}

async function showAgentIdFindings(panel, app, copySnapshot) {
  if (!panel) return;
  if (!app && copySnapshot && (copySnapshot.screening_findings || copySnapshot.reviewed_findings)) {
    var histResult = copySnapshot.screening_findings || copySnapshot.reviewed_findings;
    panel._documentFindings = histResult;
    var histHeader = histResult.finalRecommendation || summarizeAgentIdFindings(histResult);
    var histLines = [histHeader];
    if (histResult.aiFindings?.length) histLines.push(histResult.aiFindings.join("\n"));
    if (Array.isArray(histResult.fields) && histResult.fields.some(function (f) { return f.status !== "unreadable"; })) {
      histLines.push(histResult.fields.filter(function (f) { return f.status !== "unreadable"; }).map(describeAgentIdField).join("\n"));
    }
    panel.textContent = histLines.join("\n");
    return;
  }
  if (!agentScreeningAvailable() && !(app && getSavedAgentFindings(app))) {
    panel.textContent = "Manual review needed: Automated check is currently offline or paused. Please visually compare the applicant's Front & Back Valid ID photos below against the submitted Name, Birth Date, and ID Number, then proceed with your Agent decision.";
    return;
  }
  var check = app ? getAgentAppIdCheck(app) : null;
  if (!check) {
    panel.textContent = app ? agentBackgroundStatus(app) : "No saved findings for this copy. Review the original photo manually.";
    return;
  }
  var result = await check.pending;
  if (panel.isConnected === false) return;
  panel._documentFindings = result;

  if (result.failed || result.offline || result.timedOut || (result.unavailableSides && result.unavailableSides.length) || (result.failedReads && result.failedReads.length)) {
    panel.textContent = "Manual review needed: " + summarizeAgentIdFindings(result) + " Please visually inspect the Valid ID photos and applicant details below to complete your review manually.";
    if (document.querySelectorAll) {
      document.querySelectorAll("#det-body [data-photo-container]").forEach(showAgentPreparedPhoto);
    }
    return;
  }

  var headerLine = result.finalRecommendation || summarizeAgentIdFindings(result);
  var linesOut = [headerLine];
  if (result.aiFindings?.length) linesOut.push(result.aiFindings.join("\n"));
  var readableFields = (result.fields || []).filter(function (field) {
    return field.status !== "unreadable";
  });
  if (readableFields.length) linesOut.push(readableFields.map(describeAgentIdField).join("\n"));
  if (!result.failed && result.nlpValidation) {
    var nlpLines = [];
    if (result.nlpValidation.age_note) nlpLines.push("Age check: " + result.nlpValidation.age_note);
    if (result.nlpValidation.expiry_note) nlpLines.push("Validity: " + result.nlpValidation.expiry_note);
    if (result.nlpValidation.id_format_note) nlpLines.push("ID number format: " + result.nlpValidation.id_format_note);
    if (nlpLines.length) linesOut.push(nlpLines.join("\n"));
  }
  panel.textContent = linesOut.join("\n");
  if ("speechSynthesis" in window && "SpeechSynthesisUtterance" in window) {
    let read = panel.parentElement.querySelector("[data-read-findings]");
    if (!read) {
      read = document.createElement("button");
      read.type = "button";
      read.className = "btn btn-outline btn-small mt";
      read.dataset.readFindings = "";
      read.textContent = "Read Aloud";
      panel.after(read);
    }
    read.onclick = () => {
      if (window.speechSynthesis.speaking) {
        window.speechSynthesis.cancel();
        return;
      }
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(panel.textContent));
    };
  }

  if (document.querySelectorAll) {
    document.querySelectorAll("#det-body [data-photo-container]").forEach(showAgentPreparedPhoto);
  }

  var field = document.getElementById("det-correction-field");
  var note = document.getElementById("det-validator-raw");
  var message = document.getElementById("det-correction-message");
  var draft = getFindingCorrectionDraft(result);
  if (draft && field && field.value === "auto" && note && !note.value.trim() && message && !message.value.trim()) {
    message.value = draft.message;
    lastDetectedFields = draft.fields;
  }
}

function getCurrentCorrectionFindings() {
  var panel = document.querySelector("#det-body [data-id-text-result]");
  return panel && panel._documentFindings;
}

function getFindingCorrectionDraft(result) {
  if (!result || result.failed || result.unavailableSides?.length || result.failedReads?.length) return null;
  if (result.duplicatePhotos) {
    return { fields: ["id_photo"], sides: ["back"], message: "Hello! The front and back uploads show the same photo. Please sign in and upload a separate photo of the back of your ID." };
  }
  if (result.uploadReview?.sides?.length && result.uploadReview.instruction) {
    return { fields: ["id_photo"], sides: result.uploadReview.sides, message: result.uploadReview.instruction };
  }
  if (result.detectedOtherType) {
    return { fields: ["id_photo"], message: "Hello! Please sign in and upload a clear photo of the ID type selected on your application." };
  }
  if (result.nlpValidation && result.nlpValidation.is_expired) {
    return { fields: ["id_photo"], message: "Hello! Your uploaded ID appears to be expired. Please sign in and upload a valid, unexpired government ID." };
  }
  var poorPhotos = result.unclearSides.filter(function (side) {
    return (result.photoIssues || []).some(function (issue) {
      return issue.startsWith(side + " photo:") && /looks blurry|too dark|washed out/i.test(issue);
    });
  });
  if (!poorPhotos.length) {
    if (result.unclearSides.length) return null;
    var differences = result.fields.filter(function (field) { return field.status === "difference"; });
    if (differences.length === 1) {
      var field = differences[0];
      var preset = VALIDATOR_PRESETS.find(function (item) { return item.field === field.key; });
      if (preset) return { fields: [field.key], message: preset.msg };
    }
    return null;
  }
  var sides = poorPhotos.join(" and ").toLowerCase();
  return { fields: ["id_photo"], sides: poorPhotos.map(function (side) { return side.toLowerCase(); }), message: "Hello! Please upload a clearer photo of the " + sides +
    " of your ID in your account. Make sure the printed details are readable." };
}

async function renderDetailModalContent(updateResultsOnly) {
  var app = findAppById(activeDetailAppId);
  if (!app) return;

  var detTitle = document.getElementById("det-title");
  detTitle.textContent = app.reference_no + " - " + app.full_name;
  if (isYourCustomer(app)) detTitle.insertAdjacentHTML("beforeend", ' <span class="badge badge-green">Your customer</span>');
  var handoverBtn = document.getElementById("det-handover-btn");
  if (handoverBtn) handoverBtn.hidden = !canHandOver(app);
  var viewData = getAgentPreviewCopy(app);
  var photoData = getAgentPreviewCopy(app, activePhotoCopyMode);
  var personalData = getAgentPreviewCopy(app, activePersonalCopyMode);
  var scr = app.screening || {};
  var res = app.ai_result || {};
  var dupCheck = detectClientSideDuplicateId(app);
  var cleanIssuesList = ((res.issues && res.issues.length) ? res.issues : [])
    .map(function (x) { return stripFalseReuploadMsg(x, dupCheck); })
    .filter(Boolean);
  var cleanSuggestedRemark = stripFalseReuploadMsg(scr.Suggested_remark || "", dupCheck);

  var copySwitcher = renderAgentSubmissionPicker(app);

  var frontIdPhotoUrl = photoData.id_image_url || photoData.id_front_path || "";
  var rawFrontUrl = frontIdPhotoUrl || "/api/assets/black-logo-white-mode.png";
  var displayedFrontUrl = rawFrontUrl;
  var idBackPhotoUrl = photoData.id_back_image_url || photoData.id_back_path || "";
  const hasEnhancedPhoto = Boolean((frontIdPhotoUrl && agentEnhancedPhoto(app, "front")) ||
    (idBackPhotoUrl && agentEnhancedPhoto(app, "back")));
  if (!hasEnhancedPhoto) activeIdImgMode = "raw";
  var displayedBackUrl = idBackPhotoUrl;
  var providerProofUrl = "";
  if (secureAccountSessions) {
    const requestedCopy = activePhotoCopyMode;
    const links = await Promise.allSettled([
      dbGetDocumentLink(frontIdPhotoUrl), dbGetDocumentLink(idBackPhotoUrl),
      dbGetDocumentLink(app.encoding_proof_url)
    ]);
    if (activeDetailAppId !== app.id || activePhotoCopyMode !== requestedCopy) return;
    displayedFrontUrl = rawFrontUrl = links[0].status === "fulfilled" && links[0].value
      ? links[0].value : "/api/assets/black-logo-white-mode.png";
    displayedBackUrl = links[1].status === "fulfilled" ? links[1].value || "" : "";
    providerProofUrl = links[2].status === "fulfilled" ? links[2].value || "" : "";
  }

  var currentSt = app.status || "Under Agent Review";
  var selectedReqStatus = (currentSt === "Approved" || currentSt === "Encoding" || currentSt === "Under Agent Review")
    ? currentSt
    : "Encoding";
  var hasRealQualityOrFieldConcern = Boolean(
    dupCheck.isDup ||
    res.name_match === false || res.name_match === "not_found" ||
    res.birth_date_match === false || res.birth_date_match === "not_found" ||
    res.id_number_match === false || res.id_number_match === "not_found" ||
    Number(res.blur_score) < 55 ||
    cleanIssuesList.length > 0
  );
  var hasPrelimConcern = Boolean(hasRealQualityOrFieldConcern && currentSt !== "Approved" && currentSt !== "Rejected");
  var activeCorrFields = dupCheck.isDup
    ? "id_photo"
    : ((app.correction_fields && app.correction_fields.length)
      ? app.correction_fields.join(",")
      : ((scr.suggested_fields && scr.suggested_fields.length) ? scr.suggested_fields[0] : (Number(res.blur_score) < 55 ? "id_photo" : "")));
  var waitingForCustomer = currentSt === "Rejected" && app.rejection_level === "minor";
  var prefillRawNote = (waitingForCustomer && app.validator_raw_remark)
    ? stripFalseReuploadMsg(app.validator_raw_remark, dupCheck)
    : (dupCheck.isDup ? dupCheck.reason : (hasPrelimConcern ? (cleanIssuesList[0] || "") : ""));
  var dupPoliteDefault = dupCheck.type === "front_back"
    ? "We noticed that the same photo was uploaded for both the Front and Back of your Valid ID. Please sign in to your Customer Account and upload clear, separate photos of the Front and Back sides of your Valid ID so your application can proceed."
    : (dupCheck.type === "reupload_same"
      ? "The re-uploaded Valid ID photo is identical to the previous unclear image. Please capture a new, clearer photo of the Front and Back of your Valid ID and upload it in your Customer Account."
      : "The uploaded Valid ID photo matches an image already used in another record. Please sign in to your Customer Account and upload clear photos of the Front and Back of your own Valid ID.");
  var prefillPoliteMsg = waitingForCustomer
    ? (app.rejection_reason || app.agent_remarks || "")
    : (dupCheck.isDup
      ? dupPoliteDefault
      : (hasPrelimConcern ? (cleanSuggestedRemark || "") : ""));
  var displayEmail = personalData.contact_email || personalData.email || app.email;
  var displayPhone = personalData.phone || app.phone;
  var emailContact = displayEmail ? '<a href="mailto:' + escapeHtml(encodeURIComponent(displayEmail)) + '">' + escapeHtml(displayEmail) + '</a>' : "-";
  var phoneContact = displayPhone ? '<a href="tel:' + escapeHtml(String(displayPhone).replace(/[^+\d]/g, "")) + '">' + escapeHtml(displayPhone) + '</a>' : "-";

  var applicantSection =
    '<div class="section-card">' +
      '<div class="section-head">' +
        '<div class="section-head-title"><span class="step-badge">3</span>Applicant Details</div>' +
        renderAgentSubmissionPicker(app, "personal") +
      '</div>' +
      '<h4>Customer Account</h4><p data-agent-customer-association>' +
        (app.customer_id ? 'Account associated' : 'Awaiting Account Setup') + '</p>' +
      '<div class="grid-2" style="align-items:start">' +
        '<div>' +
          '<div class="tiny muted" style="font-weight:700; text-transform:uppercase; margin-bottom:6px">Personal and ID Details</div>' +
          '<div class="kv">' +
            '<div><span>Full Name</span><b>' + escapeHtml(personalData.full_name || app.full_name) + '</b></div>' +
            '<div><span>Birth Date</span><b>' + escapeHtml(personalData.birth_date || app.birth_date || "-") + '</b></div>' +
            '<div><span>Application Email</span><b>' + emailContact + '</b></div>' +
            '<div><span>Application Mobile</span><b>' + phoneContact + '</b></div>' +
            '<div><span>Plan</span><b>' + escapeHtml(app.plan_name || '-') + '</b></div>' +
            '<div><span>Status</span><b>' + statusBadge(app.status) + '</b></div>' +
            '<div><span>Valid ID Type</span><b>' + escapeHtml(personalData.id_type || app.id_type || "-") + '</b></div>' +
            '<div><span>Primary ID Number</span><b>' + escapeHtml(personalData.id_number || app.id_number || "-") + '</b></div>' +
          '</div>' +
        '</div>' +
        '<div>' +
          '<div class="tiny muted" style="font-weight:700; text-transform:uppercase; margin-bottom:6px">Installation Location</div>' +
          '<div class="kv">' +
            '<div><span>House / Bldg / Street</span><b>' + escapeHtml(((personalData.house_no ? personalData.house_no + " " : "") + (personalData.building_name && personalData.building_name !== "N/A" ? personalData.building_name + " " : "") + (personalData.street || app.street || "")).trim() || "-") + '</b></div>' +
            '<div><span>Subdivision and Brgy</span><b>' + escapeHtml([personalData.subdivision, personalData.barangay].filter(Boolean).join(", ") || "-") + '</b></div>' +
            '<div><span>City and Province</span><b>' + escapeHtml([personalData.city, personalData.province].filter(Boolean).join(", ") || "-") + '</b></div>' +
            '<div><span>Nearest Landmark</span><b>' + escapeHtml(personalData.landmark || "-") + '</b></div>' +
            '<div><span>Recorded service location</span><b>' + applicationLocation(personalData) + '</b></div>' +
            '<div><span>Service Coverage</span><b>' + (typeof getCoverageBadgeHtml === "function" ? getCoverageBadgeHtml(app, true) : "-") + '</b></div>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  var photosSection =
    '<div class="section-card">' +
      '<div class="section-head">' +
        '<div class="section-head-title"><span class="step-badge">2</span>Valid ID Photos</div>' +
        renderAgentSubmissionPicker(app, "photo") +
      '</div>' +
      (hasEnhancedPhoto
        ? '<div class="row" style="margin-bottom:12px"><label for="photo-display-mode">Photo view</label><select id="photo-display-mode" onchange="switchIdImgMode(this.value)">' +
          '<option value="raw"' + (activeIdImgMode === "raw" ? " selected" : "") + '>Original image</option>' +
          '<option value="cropped"' + (activeIdImgMode === "cropped" ? " selected" : "") + '>Enhanced reading copy</option></select></div>'
        : '<p class="small muted">Photo view: Original image</p>') +
      '<div class="grid-2" style="margin-bottom:12px">' +
        '<div data-photo-container data-photo-side="front" data-photo="' + escapeHtml(frontIdPhotoUrl) + '" style="border:1px solid var(--line); border-radius:10px; padding:10px; background:var(--soft); text-align:center">' +
          '<div style="font-size:11.5px; font-weight:700; margin-bottom:6px">' + "FRONT ID" + '</div>' +
          (frontIdPhotoUrl ? '<img src="' + escapeHtml(displayedFrontUrl) + '" alt="Front ID" style="max-height:280px; max-width:100%; margin:0 auto; border-radius:6px; object-fit:contain; cursor:pointer" onclick="window.open(this.src, \'_blank\')" title="Click to open full size in new tab" />' +
            '<button type="button" class="btn btn-outline btn-sm mt" onclick="window.open(this.parentElement.querySelector(&quot;img&quot;).src, &quot;_blank&quot;, &quot;noopener&quot;)">Enlarge front</button> ' +
            '<button type="button" class="btn btn-outline btn-sm mt" data-side="front" onclick="downloadAgentIdPhoto(this.dataset.side)">Download front</button>' +
            '<div class="small muted" role="status" data-photo-status></div>' : '<span class="muted">No front photo uploaded</span>') +
        '</div>' +
        '<div data-photo-container data-photo-side="back" data-photo="' + escapeHtml(idBackPhotoUrl) + '" style="border:1px solid var(--line); border-radius:10px; padding:10px; background:var(--soft); text-align:center">' +
          '<div style="font-size:11.5px; font-weight:700; margin-bottom:6px">' + "BACK ID" + '</div>' +
          (displayedBackUrl
            ? '<img src="' + escapeHtml(displayedBackUrl) + '" alt="Back ID" style="max-height:280px; max-width:100%; margin:0 auto; border-radius:6px; object-fit:contain; cursor:pointer" onclick="window.open(this.src, \'_blank\')" title="Click to open full size in new tab" />'
              + '<button type="button" class="btn btn-outline btn-sm mt" onclick="window.open(this.parentElement.querySelector(&quot;img&quot;).src, &quot;_blank&quot;, &quot;noopener&quot;)">Enlarge back</button> ' +
            '<button type="button" class="btn btn-outline btn-sm mt" data-side="back" onclick="downloadAgentIdPhoto(this.dataset.side)">Download back</button>' +
            '<div class="small muted" role="status" data-photo-status></div>'
            : '<span class="muted small" style="display:block; padding:54px 0">No Back ID uploaded</span>') +
        '</div>' +
      '</div>' +

      '</div>';
  var recommendation = '<section id="document-check-results">' +
      ((frontIdPhotoUrl || idBackPhotoUrl)
        ? '<div class="agent-screening-note"><b>' + (agentScreeningAvailable() ? 'Preliminary automated findings' : 'Manual review needed') + '</b><div class="small muted">' +
          (agentScreeningAvailable() ? 'Review the findings and original documents. The provider makes the final decision.' : 'Automated check is offline or paused. Compare the ID photos and applicant details manually below.') + '</div>' +
          '<div class="small" data-id-text-result role="status" style="white-space:pre-wrap; overflow-wrap:anywhere" data-front="' + escapeHtml(frontIdPhotoUrl) +
          '" data-back="' + escapeHtml(idBackPhotoUrl) + '" data-name="' + escapeHtml(viewData.full_name || app.full_name || "") +
          '" data-birth="' + escapeHtml(viewData.birth_date || "") + '" data-number="' + escapeHtml(viewData.id_number || "") +
          '" data-type="' + escapeHtml(viewData.id_type || app.id_type || "") +
          '">' + (agentScreeningAvailable() ? 'Checking the ID photos…' : 'Manual review needed: Please visually compare the Front & Back Valid ID photos below against the applicant details.') + '</div></div>'
        : '<div class="agent-screening-note"><b>Screening recommendation</b><div class="small muted">Review the findings before sending a correction request.</div><div>No ID photo was uploaded.</div></div>');

  if (dupCheck.isDup) recommendation += '<p class="notice warn">' + escapeHtml(dupCheck.reason) + '</p>';
  recommendation += "</section>";
  var exportActions = document.getElementById("det-export-actions");
  if (exportActions) exportActions.hidden = agentDetailMode !== "documents";
  var statusSection =
    '<div class="section-card">' +
      '<div class="section-head">' +
        '<div class="section-head-title">Application Status and Validator Decision</div>' +
        '' +
      '</div>' +
      '<div class="grid-3" style="margin-bottom:10px">' +
        '<div class="field" style="margin-bottom:0">' +
          '<label>Select Status</label>' +
          '<select id="det-status-select" onchange="onStatusSelectChange()">' +
            '<option value="Under Agent Review" ' + (selectedReqStatus === "Under Agent Review" ? "selected" : "") + '>Under Agent Review (In Progress)</option>' +
            '<option value="Encoding" ' + (selectedReqStatus === "Encoding" ? "selected" : "") + '>Encoding (Forwarded to Validator)</option>' +
            '<option value="Approved" ' + (selectedReqStatus === "Approved" ? "selected" : "") + '>Approved (Validator Decision)</option>' +
          '</select>' +
        '</div>' +
        '<div class="field" style="margin-bottom:0">' +
          '<label>Validator Reference # (Optional)</label>' +
          '<input id="det-provider-ref" type="text" placeholder="e.g. RF-10492" value="' + escapeHtml(app.provider_ref || "") + '" />' +
        '</div>' +
        '<div class="field" style="margin-bottom:0">' +
          (selectedReqStatus === "Encoding" ? '<button type="button" class="btn btn-outline" style="margin-top:24px; width:100%" onclick="openEncodingPreparation(\'' + escapeHtml(app.id) + '\')">🛠️ Open Encoding Preparation</button>' : '') +
        '</div>' +
        '</div>' +
        '<div class="field" style="margin-bottom:0">' +
          '<label>Encoding Proof Screenshot (Optional)</label>' +
          '<input type="file" accept="image/*" onchange="onEncodingProofPick(this)" />' +
          (app.encoding_proof_url ? '<div style="margin-top:4px"><span class="badge badge-green">Proof Attached</span>' +
            (providerProofUrl ? ' <a target="_blank" rel="noopener noreferrer" href="' + escapeHtml(providerProofUrl) + '">View proof</a>' : '') + '</div>' : '') +
        '</div>' +
      '</div>' +
      '<div class="field" style="margin-bottom:8px">' +
        '<label>Common Instructions for Selected Status (Optional)</label>' +
        '<select id="det-status-preset" onchange="onStatusInstructionPresetChange(this.value)">' +
          renderStatusInstructionPresetOptions(selectedReqStatus) +
        '</select>' +
      '</div>' +
      '<div class="field" style="margin-bottom:12px">' +
        '<label>Customer Instruction / Validator Remarks (Agent Can Type or Customize)</label>' +
        '<textarea id="det-remarks" rows="2" placeholder="Select a common instruction above or type the specific instruction for Approved or Encoding...">' + escapeHtml(currentSt !== "Rejected" ? (app.agent_remarks || "") : "") + '</textarea>' +
      '</div>' +
      (currentSt === "Rejected" ? '<p class="notice bad">' + escapeHtml(rejectionLabel(app)) + ': ' + escapeHtml(app.rejection_reason || "") + '</p>' : '') +
      '<div class="row" style="justify-content:flex-end; gap:8px">' +
        (canChangeApplicationStatus(currentSt, "Rejected")
          ? '<button type="button" class="btn btn-outline" onclick="openAgentReject(activeDetailAppId)">' + (currentSt === "Encoding" ? "Record Provider Rejection..." : "Reject...") + '</button>' : '') +
        '<button type="button" class="btn btn-red" onclick="saveSelectedStatus()">Save Status Update</button>' +
      '</div>' +
    '</div>';
  var correctionSection =
    (waitingForCustomer
      ? '<div class="section-card notice warn">' +
          '<div class="section-head" style="margin-bottom:8px">' +
            '<div class="section-head-title">' + escapeHtml(rejectionLabel(app)) + ' (Awaiting Customer Resubmission)</div>' +
            '<span class="badge badge-yellow">Waiting for Customer</span>' +
          '</div>' +
          '<div class="small">' +
            '<div><b>Requested Field(s):</b> ' + escapeHtml(FIELD_SUMMARY_LABELS[activeCorrFields] || activeCorrFields || "Application / Valid ID Update") + '</div>' +
            (prefillRawNote ? '<div style="margin-top:4px"><b>Review / Validator Note:</b> ' + escapeHtml(prefillRawNote) + '</div>' : '') +
            '<div style="margin-top:4px"><b>Instruction Sent to Customer:</b> ' + escapeHtml(app.agent_remarks || prefillPoliteMsg || "Please submit the requested correction in your Customer Account.") + '</div>' +
            '<div class="tiny muted" style="margin-top:8px">This form is hidden while the customer corrects the application. When they resubmit, it returns to you as Under Agent Review.</div>' +
          '</div>' +
        '</div>'
      : '<details open' + ' class="section-card" style="background:var(--soft)">' +
          '<summary style="cursor:pointer; font-weight:700; font-size:14.5px; color:var(--text); display:flex; align-items:center; gap:8px">' +
              '<span>Reject - Customer Can Correct (Minor)</span>' +
            (app.has_correction ? '<span class="badge badge-blue" style="margin-left:auto">Customer Resubmitted - Reopened for Review</span>' : '') +
          '</summary>' +
          '<div style="margin-top:12px; padding-top:10px; border-top:1px solid var(--line)">' +
            '<p class="muted" style="font-size:12.5px; margin-bottom:12px">Use this when the customer can fix the problem: a wrong detail or unclear Front and Back Valid ID photos. The application is rejected as minor and the customer can correct and resubmit it.</p>' +

            '<div class="grid-2" style="margin-bottom:10px">' +
              '<div class="field" style="margin-bottom:0">' +
                '<label>Field for Customer to Update</label>' +
                '<select id="det-correction-field">' +
                  '<option value="auto">Use document findings</option>' +
                  '<option value="id_photo" ' + (activeCorrFields === "id_photo" ? "selected" : "") + '>Valid ID Photos - Front &amp; Back (Blurry / Glare / Duplicate)</option>' +
                  '<option value="name" ' + (activeCorrFields === "name" ? "selected" : "") + '>Applicant Name</option>' +
                  '<option value="birth_date" ' + (activeCorrFields === "birth_date" ? "selected" : "") + '>Birth Date</option>' +
                  '<option value="id_number" ' + (activeCorrFields === "id_number" ? "selected" : "") + '>Primary ID Number</option>' +
                  '<option value="email" ' + (activeCorrFields === "email" ? "selected" : "") + '>Email Address</option>' +
                  '<option value="phone" ' + (activeCorrFields === "phone" ? "selected" : "") + '>Mobile Number</option>' +
                  '<option value="email_or_phone" ' + (activeCorrFields === "email,phone" ? "selected" : "") + '>Both Email and Mobile</option>' +
                  '<option value="address" ' + (activeCorrFields === "address" ? "selected" : "") + '>Installation Address</option>' +
                '</select>' +
              '</div>' +
              '<div class="field" style="margin-bottom:0">' +
                '<label>Common Screening / Validator Remark Preset</label>' +
                '<select id="det-preset-select" onchange="onValidatorPresetChange(this.value)">' +
                  renderValidatorPresetOptions() +
                '</select>' +
              '</div>' +
            '</div>' +

            '<div class="field" style="margin-bottom:10px">' +
              '<label>Short Review / Validator Note</label>' +
              '<input id="det-validator-raw" type="text" value="' + escapeHtml(prefillRawNote) + '" placeholder="e.g. Blurry ID photo, duplicate Front/Back image, or name mismatch..." />' +
            '</div>' +

            '<div class="field" style="margin-bottom:12px">' +
              '<div class="row between" style="margin-bottom:4px">' +
                '<label style="margin:0">Polite Instruction Shown to Customer</label>' +
                '<button type="button" id="btn-polite-gen" class="btn btn-outline btn-sm" style="padding:3px 10px; font-size:12px" onclick="convertValidatorToPoliteRemark()">Draft message</button>' +
              '</div>' +
              '<span id="polite-running-spinner" class="badge badge-blue" style="display:none; margin-bottom:6px">Composing message...</span>' +
              '<textarea id="det-correction-message" rows="2" placeholder="Select a preset above, click Draft message, or type your instruction for the customer...">' + escapeHtml(prefillPoliteMsg) + '</textarea>' +
            '</div>' +

            '<div class="row" style="justify-content:flex-end">' +
              '<button type="button" class="btn btn-outline" style="border-color:#d97706; color:#b45309; font-weight:700" onclick="saveAgentDecision(\'Rejected\', \'minor\')">Reject as Minor and Ask Customer to Correct</button>' +
            '</div>' +
          '</div>' +
        '</details>');
  var detailHtml = agentDetailMode === "status" ? statusSection :
    agentDetailMode === "correction" ? recommendation + correctionSection :
      (copySwitcher ? '<div class="agent-copy-toolbar"><b>Application copy</b>' + copySwitcher + '</div>' : '') + '<div class="application-detail-grid"><div>' + recommendation + photosSection +
      '</div><div>' + applicantSection + '<section class="application-detail-section"><h3>Application history</h3>' +
      applicationRecordHistory(app) + '</section></div></div>';
  if (activeDetailAppId !== app.id) return;
  if (updateResultsOnly) {
    var template = document.createElement("template");
    template.innerHTML = detailHtml;
    var currentResults = document.getElementById("document-check-results");
    var nextResults = template.content.querySelector("#document-check-results");
    if (currentResults && nextResults) currentResults.replaceWith(nextResults);
  } else {
    document.getElementById("det-body").innerHTML = detailHtml + applicationFormSummary(app);
    const association = document.querySelector("[data-agent-customer-association]");
    if (association && app.customer_id && typeof securedContent === "function") {
      void securedContent("applications/" + encodeURIComponent(app.id) + "/customer-association")
        .then(account => {
          if (association.isConnected) {
            association.textContent = [account.status, account.username && "Username: " + account.username,
              account.id && "Customer ID: " + account.id, account.verification].filter(Boolean).join(" · ");
          }
        }).catch(() => {});
    }
  }
  var findings = document.querySelector && document.querySelector("#det-body [data-id-text-result]");
  if (findings) showAgentIdFindings(findings, activeCopyMode === "latest" ? app : null, viewData);
  if (document.querySelectorAll) {
    document.querySelectorAll("#det-body [data-photo-container]").forEach(showAgentPreparedPhoto);
  }

}

function saveSelectedStatus() {
  var sel = document.getElementById("det-status-select");
  var chosen = sel ? sel.value : "Encoding";
  saveAgentDecision(chosen);
}

// Opens the shared Reject dialog (minor or major + reason) for one application.
function openAgentReject(appId) {
  var app = findAppById(appId);
  if (!app || !isAssignedToStaff(app.assigned_agent, currentAgent)) return;
  openRejectDialog(app, function (choice) {
    activeDetailAppId = app.id;
    return saveAgentDecision("Rejected", choice.level, choice.reason);
  });
}

async function convertValidatorToPoliteRemark() {
  if (!agentScreeningAvailable()) return;
  var rawEl = document.getElementById("det-validator-raw");
  var corrEl = document.getElementById("det-correction-message");
  var fieldEl = document.getElementById("det-correction-field");
  var btn = document.getElementById("btn-polite-gen");
  var spin = document.getElementById("polite-running-spinner");

  var rawText = (rawEl && rawEl.value.trim()) || (corrEl && corrEl.value.trim()) || "";
  var chosenField = fieldEl ? fieldEl.value : "auto";

  if (!rawText && chosenField === "auto") {
    var draft = getFindingCorrectionDraft(getCurrentCorrectionFindings());
    if (draft) {
      if (corrEl) corrEl.value = draft.message;
      lastDetectedFields = draft.fields;
      return { polite_message: draft.message, target_fields: draft.fields };
    }
    showAlert("Note Needed", "Please select a field, choose a preset, or type a short note first so a polite customer message can be composed.");
    return null;
  }

  if (btn) {
    btn.disabled = true;
    btn.textContent = "Composing...";
  }
  if (spin) spin.style.display = "inline-block";

  try {
    var res = await apiGeneratePoliteRemark(rawText || chosenField, chosenField);
    if (corrEl && res.polite_message) {
      corrEl.value = res.polite_message;
    }
    lastDetectedFields = res.target_fields || [];
    return res;
  } catch (err) {
    var fallbackLabel = FIELD_SUMMARY_LABELS[chosenField] || "application details";
    var localPolite = "Hello! While reviewing your application, we noticed that your " + fallbackLabel.toLowerCase() + " needs a quick update" + (rawText ? " (" + rawText + ")" : "") + ". Please sign in to your Customer Account to submit the updated information so we can continue processing.";
    if (corrEl) corrEl.value = localPolite;
    return { polite_message: localPolite, target_fields: chosenField !== "auto" ? [chosenField] : [] };
  } finally {
    if (spin) spin.style.display = "none";
    if (btn) {
      btn.disabled = false;
      btn.textContent = "Draft message";
    }
  }
}

function onEncodingProofPick(inputEl) {
  var file = inputEl.files && inputEl.files[0];
  if (!file) return;
  pendingProofFile = file;
  var reader = new FileReader();
  reader.onload = function () {
    pendingProofDataUrl = reader.result;
  };
  reader.readAsDataURL(file);
}

// Encoding Preparation Workspace — practical application data review for encoding
function renderEncodingPreparationModal(app) {
  var copy = getAgentPreviewCopy(app);
  var location = [copy.house_no || app.house_no, copy.street || app.street, copy.subdivision || app.subdivision,
    copy.barangay || app.barangay, copy.city || app.city, copy.province || app.province].filter(Boolean).join(", ");
  var landmark = copy.landmark || app.landmark || "—";
  var provider = (app.provider_name || "").trim();
  var providerRef = app.provider_ref || "—";
  var encodingProofUrl = app.encoding_proof_url || "";
  var hasEncodingProof = Boolean(encodingProofUrl);
  var providerProofUrl = "";
  if (secureAccountSessions && encodingProofUrl) {
    dbGetDocumentLink(encodingProofUrl).then(function(url) { providerProofUrl = url || ""; });
  }

  var status = app.status || "—";
  var canEncode = ["Encoding", "Under Agent Review", "Approved"].includes(status);

  var fields = [
    { label: "Reference No.", value: app.reference_no, copyKey: "reference_no" },
    { label: "Full Name", value: copy.full_name || app.full_name, copyKey: "full_name" },
    { label: "Date of Birth", value: copy.birth_date || app.birth_date, copyKey: "birth_date" },
    { label: "Valid ID Type", value: copy.id_type || app.id_type, copyKey: "id_type" },
    { label: "ID Number", value: copy.id_number || app.id_number, copyKey: "id_number" },
    { label: "Email", value: copy.contact_email || copy.email || app.email, copyKey: "email" },
    { label: "Mobile Number", value: copy.phone || app.phone, copyKey: "phone" },
    { label: "Plan", value: app.plan_name, copyKey: "plan_name" },
    { label: "Installation Address", value: location, copyKey: "address" },
    { label: "Nearest Landmark", value: landmark, copyKey: "landmark" },
    { label: "Provider", value: provider || "Not specified", copyKey: "provider_name" },
    { label: "Provider Reference #", value: providerRef, copyKey: "provider_ref" }
  ];

  var rowsHtml = fields.map(function(f) {
    var val = f.value === "—" || f.value === "" ? '<span class="muted">—</span>' : escapeHtml(String(f.value));
    return '<tr>' +
      '<td style="font-weight:600; width:220px">' + escapeHtml(f.label) + '</td>' +
      '<td style="font-family:monospace; font-size:13px">' + val + '</td>' +
      '<td style="width:80px"><button type="button" class="btn btn-outline btn-sm" onclick="copyToClipboard(\'' + escapeHtml(String(f.value || "")) + '\')" title="Copy value" ' + (f.value === "—" || f.value === "" ? 'disabled' : '') + '>Copy</button></td>' +
    '</tr>';
  }).join("");

  var docStatus = app.screening || {};
  var hasFrontId = Boolean(copy.id_image_url || copy.id_front_path || app.id_image_url || app.id_front_path);
  var hasBackId = Boolean(copy.id_back_image_url || copy.id_back_path || app.id_back_image_url || app.id_back_path);
  var frontEnhanced = Boolean(agentEnhancedPhoto(app, "front"));
  var backEnhanced = Boolean(agentEnhancedPhoto(app, "back"));
  var screeningTriage = docStatus.triage || "unknown";
  var screeningUnavailable = !agentScreeningAvailable() || docStatus.manual_fallback || docStatus.background_state === "failed" || docStatus.fallback_original_only;

  var encodingProofHtml = hasEncodingProof
    ? '<div class="field"><label>Encoding Proof Screenshot</label><div style="margin-top:8px"><img src="' + escapeHtml(encodingProofUrl) + '" alt="Encoding Proof" style="max-width:100%; max-height:300px; border:1px solid var(--line); border-radius:6px; cursor:pointer" onclick="window.open(this.src)">' + (providerProofUrl ? ' <a target="_blank" rel="noopener noreferrer" href="' + escapeHtml(providerProofUrl) + '" class="btn btn-outline btn-sm">Open via Authorized Link</a>' : '') + '</div></div>'
    : '<div class="field"><label>Encoding Proof Screenshot</label><div class="muted small">No encoding proof uploaded. Attach after provider portal entry.</div></div>';

  var missingFields = fields.filter(function(f) { return f.value === "—" || f.value === ""; }).map(function(f) { return f.label; });

  return '<div class="encoding-preparation-modal">' +
    '<h3 style="margin-bottom:12px">🛠️ Encoding Preparation — ' + escapeHtml(app.reference_no) + ' <span class="badge badge-' + (canEncode ? 'blue' : 'gray') + '">' + escapeHtml(status) + '</span></h3>' +

    (missingFields.length > 0
      ? '<div class="card" style="margin-bottom:16px; border-left:3px solid var(--bad); background:#fff5f5">' +
        '<strong>⚠️ Missing information:</strong> ' + escapeHtml(missingFields.join(", ")) +
        '<div class="muted small mt">Complete these fields before encoding to avoid provider rejection.</div>' +
        '</div>'
      : '<div class="card" style="margin-bottom:16px; border-left:3px solid var(--ok); background:#f0fdf4">' +
        '<strong>✅ All required fields present.</strong> Agent review recommended before provider encoding.' +
        '</div>') +

    '<div style="display:grid; grid-template-columns: 1fr 1fr; gap:16px">' +
      '<div class="card">' +
        '<h4 style="margin-bottom:8px">📋 Applicant Details (Quick-Copy)</h4>' +
        '<table style="width:100%; font-size:13px; border-collapse:collapse">' + rowsHtml + '</table>' +
      '</div>' +
      '<div class="card">' +
        '<h4 style="margin-bottom:8px">📄 Documents & Screening</h4>' +
        '<div class="field"><label>Front ID Photo</label>' +
        (hasFrontId
          ? '<span class="badge badge-' + (frontEnhanced ? 'green' : 'blue') + '">' + (frontEnhanced ? "Enhanced available" : "Original only") + '</span>'
          : '<span class="badge badge-red">Missing</span>') + '</div>' +
        '<div class="field"><label>Back ID Photo</label>' +
        (hasBackId
          ? '<span class="badge badge-' + (backEnhanced ? 'green' : 'blue') + '">' + (backEnhanced ? "Enhanced available" : "Original only") + '</span>'
          : '<span class="badge badge-red">Missing</span>') + '</div>' +
        '<div class="field"><label>AI Screening</label>' +
        (screeningUnavailable
          ? '<span class="badge badge-gray">Unavailable — Manual review required</span>'
          : '<span class="badge badge-' + (screeningTriage === "green" ? 'green' : screeningTriage === "yellow" ? 'yellow' : 'red') + '">' + escapeHtml(screeningTriage) + '</span>') + '</div>' +
        '<div class="field"><label>Application PDF</label>' +
        '<button type="button" class="btn btn-primary btn-sm" onclick="downloadApplicantCopy()">📥 Download PDF</button>' +
        '<button type="button" class="btn btn-outline btn-sm" onclick="printApplicantCopy()">🖨️ Print</button>' +
        '</div>' +
      '</div>' +
    '</div>' +

    '<div class="card" style="margin-top:16px">' +
      '<h4 style="margin-bottom:8px">📎 Encoding Proof & Provider Reference</h4>' +
      encodingProofHtml +
      '<div class="field" style="margin-top:12px">' +
        '<label for="encoding-prep-proof">Attach Encoding Proof Screenshot</label>' +
        '<input type="file" id="encoding-prep-proof" accept="image/*" onchange="onEncodingPrepProofPick(this)" />' +
        '<div class="muted small">Upload screenshot from provider portal showing validator reference number. Uses existing authorized document storage.</div>' +
        '<div id="encoding-prep-proof-preview"></div>' +
      '</div>' +
      '<div class="field" style="margin-top:12px">' +
        '<label for="encoding-provider-ref">Provider Reference #</label>' +
        '<input type="text" id="encoding-provider-ref" value="' + escapeHtml(providerRef) + '" placeholder="e.g. RF-10492, GRN-12345, CAR-67890" onchange="saveEncodingProviderRef(this.value, \'' + escapeHtml(app.id) + '\')" />' +
      '</div>' +
    '</div>' +

    '<div class="card" style="margin-top:16px">' +
      '<h4 style="margin-bottom:8px">🔗 Quick Actions</h4>' +
      '<div class="row" style="gap:8px; flex-wrap:wrap">' +
        '<button type="button" class="btn btn-primary" onclick="openAppDetail(\'' + escapeHtml(app.id) + '\', \'documents\')">📄 Review Documents</button>' +
        '<button type="button" class="btn btn-success" onclick="saveEncodingPrepProof(\'' + escapeHtml(app.id) + '\')">💾 Save Encoding Proof</button>' +
        '<button type="button" class="btn btn-outline" onclick="downloadApplicantCopy()">📥 Download Application PDF</button>' +
        '<button type="button" class="btn btn-outline" onclick="openAppDetail(\'' + escapeHtml(app.id) + '\', \'status\', \'Encoding\')">✅ Set Status: Encoding</button>' +
      '</div>' +
      '<div class="muted small mt" style="margin-top:8px">Note: Provider-specific procedures and portal URLs are managed by your team lead. This workspace consolidates application data for efficient encoding.</div>' +
    '</div>' +
  '</div>';
}

var pendingEncodingPrepProof = null;
var pendingEncodingPrepDataUrl = null;

function onEncodingPrepProofPick(inputEl) {
  var file = inputEl.files && inputEl.files[0];
  if (!file) return;
  var limit = window.PIGEM_DOCUMENT_LIMIT || 10 * 1024 * 1024;
  if (file.size && file.size > limit) {
    showAlert("File too large", "Encoding proof screenshot must not exceed " + (limit / 1000000) + " MB.");
    inputEl.value = "";
    return;
  }
  var formats = window.PIGEM_IMAGE_MIME || {"image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp"};
  if (!Object.values(formats).includes(file.type)) {
    showAlert("Invalid file type", "Please upload JPG, PNG, or WebP.");
    inputEl.value = "";
    return;
  }
  pendingEncodingPrepProof = file;
  var reader = new FileReader();
  reader.onload = function () {
    pendingEncodingPrepDataUrl = reader.result;
    var preview = document.getElementById("encoding-prep-proof-preview");
    if (preview) {
      preview.innerHTML = '<img src="' + escapeHtml(reader.result) + '" alt="Preview" style="max-width:100%; max-height:200px; border:1px solid var(--line); border-radius:6px; margin-top:8px">';
    }
  };
  reader.readAsDataURL(file);
}

async function saveEncodingPrepProof(appId) {
  var file = pendingEncodingPrepProof;
  if (!file) {
    showAlert("No file selected", "Please select an encoding proof screenshot first.");
    return;
  }
  var btn = event?.target;
  if (btn) { btn.disabled = true; btn.textContent = "Uploading..."; }

  try {
    var path = await secureDocumentUpload("provider-evidence", file, appId);
    if (!path) throw new Error("Upload returned empty path");
    var app = findAppById(appId);
    if (app) {
      app.encoding_proof_url = path;
      await dbUpdateApplication(appId, { encoding_proof_url: path });
      if (typeof dbAddAiLog === "function") {
        await dbAddAiLog(appId, app.reference_no, "Agent (" + currentAgent.full_name + ")", "Uploaded encoding proof screenshot");
      }
      showAlert("Proof Saved", "Encoding proof uploaded successfully. You can now record the validator reference in the application details.");
      closePopup();
      await refreshAgentData();
    }
  } catch (e) {
    showAlert("Upload Failed", "Could not upload encoding proof: " + (e.message || e));
    if (btn) { btn.disabled = false; btn.textContent = "💾 Save Encoding Proof"; }
  }
}

async function saveEncodingProviderRef(ref, appId) {
  var app = findAppById(appId);
  if (!app) return;
  app.provider_ref = ref;
  await dbUpdateApplication(appId, { provider_ref: ref });
}

function openEncodingPreparation(appId) {
  var app = findAppById(appId);
  if (!app) return;
  openPopup(renderEncodingPreparationModal(app), { wide: true, title: "Encoding Preparation" });
}

// rejectionLevel is "minor" or "major" when newStatus is "Rejected".
// dialogReason comes from the Reject dialog; the minor panel uses its own message box.
async function saveAgentDecision(newStatus, rejectionLevel, dialogReason) {
  var app = findAppById(activeDetailAppId);
  if (!app || !isAssignedToStaff(app.assigned_agent, currentAgent)) return;
  if (!canChangeApplicationStatus(app.status, newStatus)) {
    showAlert("Check the current step", "Review the application before encoding. Record a validator decision only after encoding.");
    return;
  }

  var rawValidator = document.getElementById("det-validator-raw") ? document.getElementById("det-validator-raw").value.trim() : "";
  var chosenField = document.getElementById("det-correction-field") ? document.getElementById("det-correction-field").value : "auto";
  var statusRemarks = document.getElementById("det-remarks") ? document.getElementById("det-remarks").value.trim() : "";
  var corrRemarks = document.getElementById("det-correction-message") ? document.getElementById("det-correction-message").value.trim() : "";
  var isFixable = newStatus === "Rejected" && rejectionLevel === "minor";
  var remarks = dialogReason || (isFixable ? (corrRemarks || statusRemarks) : statusRemarks);
  var providerRef = document.getElementById("det-provider-ref") ? document.getElementById("det-provider-ref").value.trim() : (app.provider_ref || "");
  var isEncoded = Boolean(app.encoded || newStatus === "Encoding" || newStatus === "Approved");

  var targetFields = lastDetectedFields || [];
  if (chosenField === "email") targetFields = ["email"];
  else if (chosenField === "phone") targetFields = ["phone"];
  else if (chosenField === "email_or_phone") targetFields = ["email", "phone"];
  else if (chosenField !== "auto") targetFields = [chosenField];

  if ((newStatus === "Encoding" || newStatus === "Under Agent Review") && !remarks) {
    remarks = "Your application requirements passed initial verification and are now being encoded into the provider portal.";
  } else if (newStatus === "Approved" && !remarks) {
    remarks = getApplicationStatusNotice(newStatus);
  } else if (newStatus === "Rejected" && !isFixable && !remarks) {
    showAlert("Reason needed", "Enter a short reason the customer can understand.");
    return;
  } else if (isFixable && !remarks) {
    if (rawValidator || chosenField !== "auto" || getFindingCorrectionDraft(getCurrentCorrectionFindings())) {
      var gen = await convertValidatorToPoliteRemark();
      if (gen && gen.polite_message) {
        remarks = gen.polite_message;
        targetFields = gen.target_fields || targetFields;
      }
    }
    if (!remarks) {
      remarks = rawValidator || "Please review your application details and submit the requested update in your Customer Account.";
    }
  }

  if (isFixable && !dialogReason && !targetFields.length) {
    showAlert("Choose a correction", "Select the exact detail or photo the customer needs to update.");
    document.getElementById("det-correction-field")?.focus();
    return;
  }

  var proofUrl = app.encoding_proof_url || "";
  if (pendingProofFile) {
    proofUrl = await secureDocumentUpload("provider-evidence", pendingProofFile, app.id);
    pendingProofFile = null;
    pendingProofDataUrl = "";
  }
  var autoDraft = chosenField === "auto" ? getFindingCorrectionDraft(getCurrentCorrectionFindings()) : null;
  var requestedSides = autoDraft && autoDraft.sides && targetFields.length === 1 && targetFields[0] === "id_photo"
    ? autoDraft.sides
    : [];
  var observed = getCurrentCorrectionFindings() || getSavedAgentFindings(app);
  var observedFindings = observed && !observed.failed ? buildSavedAgentFindings(observed) : null;
  var updatedScreening = Object.assign({}, app.screening || {}, {
    correction_findings: isFixable ? observedFindings : null,
    correction_photo_sides: isFixable ? requestedSides : [],
    correction_fields: isFixable ? targetFields : [],
    auto_correction_sent: false,
    validator_raw_remark: rawValidator,
    flagged_front_sha256: isFixable ? ((app.screening && app.screening.front_sha256) || "") : "",
    flagged_back_sha256: isFixable ? ((app.screening && app.screening.back_sha256) || "") : ""
  });



  var staffId = getStaffIdentifier(currentAgent);
  await dbUpdateApplication(app.id, {
    status: newStatus,
    assigned_agent: staffId,
    agent_remarks: remarks,
    correction_note: remarks,
    correction_fields: isFixable ? targetFields : [],
    rejection_source: newStatus === "Rejected" ? rejectionSourceFor(app) : null,
    rejection_level: newStatus === "Rejected" ? rejectionLevel : null,
    rejection_reason: newStatus === "Rejected" ? remarks : null,
    validator_raw_remark: rawValidator,
    customer_instruction: remarks,
    has_correction: isFixable ? false : app.has_correction,
    encoded: isEncoded,
    provider_ref: providerRef,
    encoding_proof_url: proofUrl
  }, app.updated_at);

  if (typeof dbRecordProviderUpdate === "function" && (newStatus === "Encoding" || newStatus === "Approved" || newStatus === "Rejected" || providerRef)) {
    await dbRecordProviderUpdate(app.id, providerRef, newStatus, rawValidator || remarks, remarks);
  }

  lastDetectedFields = null;

  await dbAddAiLog(
    app.id,
    app.reference_no,
    "Agent (" + currentAgent.full_name + ")",
    "Updated status to " + newStatus + (providerRef ? " (Ref: " + providerRef + ")" : "") + " - " + remarks
  );

  var emailNoticeNote = "";
  // The server sends the customer email (and SMS for Approved / Rejected) from the notification outbox.
  if (newStatus !== app.status && ["Approved", "Rejected"].includes(newStatus)) {
    emailNoticeNote = " The customer will get an email and an in-app notice.";
  }

  await dbAddLog(staffId, "Set application " + app.reference_no + " status to " + newStatus);

  closeDetailModal();
  await refreshAgentData();
  var statusTab = { "Under Agent Review": "claimed", "Encoding": "encoding", "Approved": "approved", "Rejected": "rejected" };
  if (statusTab[newStatus]) {
    expandedSummaryCards[app.id] = true;
    showTab(statusTab[newStatus]);
  }
  var statusName = newStatus === "Rejected" ? rejectionLabel({ status: newStatus, rejection_source: rejectionSourceFor(app), rejection_level: rejectionLevel }) : newStatus;
  showAlert("Status Updated", "Application " + app.reference_no + " is now marked as " + statusName + "." + emailNoticeNote);
}

function getAgentSubmissionCopies(app) {
  var latest = app.corrected_copy;
  var rawOrig = (app.original_submission && app.original_submission.full_name)
    ? app.original_submission
    : ((app.original_copy && app.original_copy.full_name) ? app.original_copy : null);
  var origData = rawOrig
    ? Object.assign({}, app, rawOrig, {
        id_image_url: rawOrig.id_image_url || rawOrig.id_front_path || "",
        id_front_path: rawOrig.id_front_path || rawOrig.id_image_url || "",
        id_back_image_url: rawOrig.id_back_image_url || rawOrig.id_back_path || "",
        id_back_path: rawOrig.id_back_path || rawOrig.id_back_image_url || "",
        screening_findings: rawOrig.screening_findings || (app.screening && app.screening.correction_findings) || null
      })
    : app;

  if (!latest || !latest.submitted_at) return [
    { key: "latest", label: "Latest copy", data: app },
    { key: "original", label: "Original submission (untouched)", data: origData }
  ];
  var earlier = Array.isArray(latest.previous_submissions) ? latest.previous_submissions : [];
  var copies = earlier.map(function (snapshot, index) {
    return {
      key: "correction-" + index,
      label: "Resubmission " + (index + 1) + " · " + formatDate(snapshot.submitted_at),
      data: Object.assign({}, origData, snapshot, {
        id_image_url: snapshot.id_image_url || snapshot.id_front_path || "",
        id_front_path: snapshot.id_front_path || snapshot.id_image_url || "",
        id_back_image_url: snapshot.id_back_image_url || snapshot.id_back_path || "",
        id_back_path: snapshot.id_back_path || snapshot.id_back_image_url || ""
      })
    };
  });
  copies.unshift({
    key: "latest",
    label: "Latest resubmission (" + (earlier.length + 1) + ") · " + formatDate(latest.submitted_at),
    data: Object.assign({}, app, latest, {
      id_image_url: latest.id_image_url || latest.id_front_path || app.id_image_url || app.id_front_path || "",
      id_front_path: latest.id_front_path || latest.id_image_url || app.id_front_path || app.id_image_url || "",
      id_back_image_url: latest.id_back_image_url || latest.id_back_path || app.id_back_image_url || app.id_back_path || "",
      id_back_path: latest.id_back_path || latest.id_back_image_url || app.id_back_path || app.id_back_image_url || ""
    })
  });
  copies.push({ key: "original", label: "Original submission (untouched)", data: origData });
  return copies;
}

function renderAgentSubmissionPicker(app, section) {
  var copies = getAgentSubmissionCopies(app);
  var currentMode = section === "photo" ? activePhotoCopyMode : section === "personal" ? activePersonalCopyMode : activeCopyMode;
  return '<div class="agent-copy-controls"><select aria-label="' + escapeHtml(section || "All") + ' copy history" onchange="switchCopyMode(this.value,\'' + (section || "all") + '\')">' +
      copies.map(function (copy) {
        return '<option value="' + escapeHtml(copy.key) + '"' + (copy.key === currentMode ? ' selected' : '') + '>' + escapeHtml(copy.label) + '</option>';
      }).join("") + '</select></div>';
}

function getAgentPreviewCopy(app, mode) {
  var chosen = getAgentSubmissionCopies(app).find(function (copy) { return copy.key === (mode || activeCopyMode); });
  return chosen ? chosen.data : app;
}

async function downloadAgentIdPhoto(side) {
  var app = findAppById(activeDetailAppId);
  if (!app) return;
  var copy = getAgentPreviewCopy(app, activePhotoCopyMode);
  var version = activePhotoCopyMode;
  var container = document.querySelector('#det-body [data-photo-container][data-photo-side="' + side + '"]');
  var imgEl = container ? container.querySelector("img") : null;
  var url = imgEl?.dataset.suggestedCrop === "true"
    ? container.dataset.originalPreview || container.dataset.photo : imgEl?.src;
  url = url || (side === "front" ? copy.id_image_url || copy.id_front_path : copy.id_back_image_url || copy.id_back_path);
  if (!url) return;
  try {
    var response = await fetch(url, { referrerPolicy: "no-referrer" });
    if (!response.ok) throw new Error("Photo unavailable");
    var photo = await response.blob();
    var extension = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" }[photo.type] || "jpg";
    savePigemExport(photo, app.reference_no + "-" + version + "-" + side + "-ID." + extension);
  } catch (error) {
    showAlert("Photo unavailable", "The photo could not be downloaded. Please try again.");
  }
}

function printApplicantCopy() {
  return exportApplicantCopy(true);
}

function downloadApplicantCopy() {
  return exportApplicantCopy(false);
}

function exportApplicantCopy(print) {
  var app = findAppById(activeDetailAppId);
  if (!app) return;
  var copy = getAgentPreviewCopy(app);
  var panel = document.querySelector("#det-body [data-id-text-result]");
  var docFindings = panel ? panel._documentFindings : null;
  var duplicate = detectClientSideDuplicateId(app);
  const clearScreening = Boolean(docFindings?.triage === "green" && !docFindings.manualFallback && !duplicate.isDup);
  const screeningRemark = clearScreening ? "" : docFindings
    ? (docFindings.queueSummary || summarizeAgentIdFindings(docFindings))
    : (app.screening?.summary || (!agentScreeningAvailable() ? "Screening unavailable. Manual review required." : ""));
  var remarks = [...new Set([app.agent_remarks, screeningRemark, duplicate.isDup ? duplicate.reason : ""].filter(Boolean))].join(" ");
  var location = [copy.house_no || app.house_no, copy.street || app.street, copy.subdivision || app.subdivision,
    copy.barangay || app.barangay, copy.city || app.city, copy.province || app.province].filter(Boolean).join(", ");
  var rows = [
    ["Full name", copy.full_name || app.full_name],
    ["Plan", app.plan_name],
    ["Status", app.status],
    ["Submitted", formatDate(app.created_at)],
    ["Date of birth", copy.birth_date],
    ["ID type", copy.id_type || app.id_type],
    ["ID number", copy.id_number || app.id_number],
    ["Email", copy.contact_email || copy.email || app.email],
    ["Mobile number", copy.phone || app.phone],
    ["Installation address", location],
    ["Nearest landmark", copy.landmark || app.landmark],
    ["Assigned Agent", app.assigned_agent || "Unassigned"]
  ];
  exportPigemPdf({
    title: "Internet Service Application",
    subtitle: "Reference " + app.reference_no,
    section: "Applicant details",
    columns: ["Field", "Details"],
    rows: rows,
    widths: [0.3, 0.7],
    remarks: remarks
  }, "PIGEM-" + app.reference_no + (activeCopyMode === "latest" ? "" : "-" + activeCopyMode) + ".pdf", print);
}

async function createNewAgentLink(button) {
  if (button) button.disabled = true;
  try {
    await dbRequestAgentLink(currentAgent);
    await renderAgentLinks();
  } catch (error) {
    showAlert("Request not sent", "Please try again.");
    if (button) button.disabled = false;
  }
}

async function renderAgentLinks() {
  var box = document.getElementById("agent-personal-link");
  if (!box || !currentAgent) return;
  try {
    agentLinks = await dbListAgentLinks();
    var matches = agentLinks.filter(function(l) { return agentOwnsLink(l, currentAgent); });
    var link = matches.find(function(l) {return l.active !== false;}) || matches[0];
    var heading = '<h3>My Application Link</h3>';
    if (!link) {
      box.innerHTML = heading + '<p class="muted">Request your personal application link from your manager.</p><button type="button" class="btn btn-red btn-sm" onclick="createNewAgentLink(this)">Request Application Link</button>';
    } else if (link.active === false) {
      box.innerHTML = heading + '<span class="badge badge-yellow">Waiting for manager approval</span>';
    } else {
      var url = _getPortalBaseUrl() + "/apply.html?agent=" + encodeURIComponent(link.code);
      box.innerHTML = heading + '<p class="muted">Share this link. Applications submitted through it will appear in My Queue.</p><div class="agent-referral-controls"><input readonly aria-label="My application link" value="' + escapeHtml(url) + '"><button type="button" class="btn btn-primary btn-sm" data-url="' + escapeHtml(url) + '" onclick="navigator.clipboard.writeText(this.dataset.url).then(function(){showAlert(\'Copied\',\'Application link copied.\')})">Copy Application Link</button></div>';
    }
  } catch (error) {
    box.innerHTML = '<p>Application link unavailable. Please refresh.</p>';
  }
}

function setAgentReportSubTab(subTab) {
  activeAgentReportTab = subTab || "apps";
  var tabs = ["apps", "mine", "links"];
  for (var i = 0; i < tabs.length; i++) {
    var b = document.getElementById("rep-sub-" + tabs[i]);
    if (b) b.classList.toggle("active", tabs[i] === activeAgentReportTab);
  }
  populateAgentReportFilters();
  renderAgentReport();
}

function populateAgentReportFilters() {
  var sel = document.getElementById("rep-filter-status");
  if (!sel) return;
  if (activeAgentReportTab === "links") {
    sel.innerHTML = '<option value="all">All Referral Links</option>';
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

function onAgentReportTimeframeChange() {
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
  var currentWeek = getLocalWeekIso();
  var weekEl = document.getElementById("rep-week");
  if (weekEl) weekEl.max = currentWeek;
  if (tf === "yearly" && !document.getElementById("rep-year").value) {
    document.getElementById("rep-year").value = today.slice(0, 4);
  }
  renderAgentReport();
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

function getAgentReportData() {
  var tfEl = document.getElementById("rep-timeframe");
  var dEl = document.getElementById("rep-date");
  var mEl = document.getElementById("rep-month");
  var fEl = document.getElementById("rep-filter-status");
  var tfMode = tfEl ? tfEl.value : "all";
  var exactDate = dEl ? dEl.value : "";
  var monthStr = mEl ? mEl.value : "";
  var weekStr = document.getElementById("rep-week") ? document.getElementById("rep-week").value : "";
  var filterVal = fEl ? fEl.value : "all";
  var tfLabel = getReportTimeframeLabel(tfMode, exactDate, monthStr, weekStr);

  if (activeAgentReportTab === "links") {
    var referralOnly = (agentLinks || []).filter(function (l) {
      return agentOwnsLink(l, currentAgent) && l.active !== false && matchesReportTimeframeValue(l.created_at, tfMode, exactDate, monthStr, weekStr);
    });
    var codeAppCounts = {};
    for (var ai = 0; ai < allApps.length; ai++) {
      var refCode = allApps[ai].agent_link_code || "";
      if (refCode) codeAppCounts[refCode] = (codeAppCounts[refCode] || 0) + 1;
    }
    var usedCnt = referralOnly.filter(function (l) { return (codeAppCounts[l.code] || 0) > 0; }).length;
    var unusedCnt = referralOnly.length - usedCnt;
    return {
      title: "Referral Links Report",
      timeframeLabel: tfLabel,
      pieTitle: "Link Conversion Status",
      barTitle: "Link Utilization Breakdown",
      pieCenter: "Links",
      pieSlices: [
        { label: "With Applications", value: usedCnt, color: "#15803d" },
        { label: "No Applications Yet", value: unusedCnt, color: "#64748b" }
      ],
      barRows: [
        { label: "With Applications", value: usedCnt, color: "#15803d" },
        { label: "No Applications Yet", value: unusedCnt, color: "#64748b" }
      ],
      columns: ["Referral Code", "Customer / Note", "Applications Received", "Created By", "Created At"],
      rows: referralOnly.map(function (l) {
        return [
          l.code || "-",
          l.note || "-",
          String(codeAppCounts[l.code] || 0),
          l.agent_id || "-",
          formatReportDate(l.created_at)
        ];
      }),
      badges: []
    };
  }

  var baseList = activeAgentReportTab === "mine"
    ? allApps.filter(function (a) { return isAssignedToStaff(a.assigned_agent, currentAgent); })
    : allApps.slice();

  var appRows = baseList.filter(function (a) {
    if (!matchesReportTimeframeValue(a.created_at, tfMode, exactDate, monthStr, weekStr)) return false;
    if (filterVal === "all") return true;
    return String(a.status || "") === filterVal;
  });

  var statuses = reportApplicationStatuses(appRows);

  return {
    title: activeAgentReportTab === "mine" ? "My Handled Applications Report" : "Applications Queue Report",
    timeframeLabel: tfLabel,
    pieTitle: "Applications by Status",
    barTitle: "Verification Pipeline Summary",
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

function renderAgentReport() {
  renderDashReportView({
    data: getAgentReportData(),
    summaryId: "rep-summary-header",
    pieTitleId: "rep-pie-title",
    barTitleId: "rep-bar-title",
    pieBoxId: "chart-report-pie",
    barBoxId: "chart-report-bars",
    tableWrapId: "report-table-wrap",
    actorLabel: getStaffIdentifier(currentAgent)
  });
}

function resetAgentReportFilters() {
  var tfEl = document.getElementById("rep-timeframe");
  var dEl = document.getElementById("rep-date");
  var mEl = document.getElementById("rep-month");
  var fEl = document.getElementById("rep-filter-status");
  document.getElementById("rep-year").value = getLocalTodayIso().slice(0, 4);
  if (tfEl) tfEl.value = "all";
  if (dEl) dEl.value = getLocalTodayIso();
  if (mEl) mEl.value = getLocalMonthIso();
  if (fEl) fEl.value = "all";
  onAgentReportTimeframeChange();
}

function exportAgentReportCsv() {
  var data = getAgentReportData();
  exportReportToCsv(data.columns, data.rows, "PIGEM-agent-" + activeAgentReportTab + "-report.csv");
}

function downloadFormattedAgentReport() {
  var data = getAgentReportData();
  exportDashboardReport(data.title, data.timeframeLabel, data.pieSlices, data.columns, data.rows, "PIGEM-agent-" + activeAgentReportTab + "-report.pdf");
}

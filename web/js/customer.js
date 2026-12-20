function previousCustomerSubmissions(latest, currentScreening) {
  if (!latest || !latest.submitted_at) return [];
  var history = Array.isArray(latest.previous_submissions) ? latest.previous_submissions : [];
  var snapshot = Object.assign({}, latest);
  delete snapshot.previous_submissions;
  if (!snapshot.screening_findings && currentScreening) {
    snapshot.screening_findings =
      currentScreening.correction_findings ||
      currentScreening.background_findings ||
      (currentScreening.browser_check && currentScreening.browser_check.findings) ||
      null;
  }
  return history.concat(snapshot);
}

var currentCustomer = null;

var myApps = [];
var selectedAppId = null;

var _custQrPollTimer = null;
var _custQrLoadedUrls = { front: "", back: "" };
var custQrFrontFile = null;
var custQrBackFile = null;

function isCustomerDesktopMode() {
  var isMobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || "");
  return !isMobileUa && (typeof window === "undefined" || window.innerWidth > 768);
}

function updateCustomerQrButtonVisibility() {
  var btn = document.getElementById("btn-cust-phone-qr");
  if (!btn) return;
  btn.style.display = isCustomerDesktopMode() ? "inline-flex" : "none";
}

function stopCustomerPhoneQrPolling() {
  if (_custQrPollTimer) {
    clearInterval(_custQrPollTimer);
    _custQrPollTimer = null;
  }
}

async function applyCustomerQrRemoteFile(side, url) {
  if (!url || _custQrLoadedUrls[side] === url) return;
  _custQrLoadedUrls[side] = url;
  try {
    var blob;
    if (url.indexOf("data:") === 0) {
      var parts = url.split(",");
      var mime = (parts[0].match(/:(.*?);/) || [])[1] || "image/jpeg";
      var bin = atob(parts[1]);
      var arr = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      blob = new Blob([arr], { type: mime });
    } else {
      var resp = await fetch(url);
      if (!resp.ok) return;
      blob = await resp.blob();
    }
    var file = new File([blob], "phone-id-" + side + "-corrected.jpg", { type: blob.type || "image/jpeg" });
    if (side === "front") {
      custQrFrontFile = file;
      var fnF = document.getElementById("fix-front-qr-status");
      if (fnF) fnF.innerHTML = "<b style='color:var(--good)'>Received from Phone:</b> Front ID Photo";
      var boxF = document.getElementById("fix-front-preview-box");
      var imgF = document.getElementById("fix-front-preview");
      if (boxF && imgF) { imgF.src = url; boxF.hidden = false; }
      var qfStat = document.getElementById("cust-qr-sync-front-state");
      if (qfStat) qfStat.innerHTML = "<b style='color:var(--good)'>Received!</b>";
      if (typeof clearFieldError === "function") clearFieldError("fix-file");
      checkCustomerFixPhotoQuality("front", file);
    } else {
      custQrBackFile = file;
      var fnB = document.getElementById("fix-back-qr-status");
      if (fnB) fnB.innerHTML = "<b style='color:var(--good)'>Received from Phone:</b> Back ID Photo";
      var boxB = document.getElementById("fix-back-preview-box");
      var imgB = document.getElementById("fix-back-preview");
      if (boxB && imgB) { imgB.src = url; boxB.hidden = false; }
      var qbStat = document.getElementById("cust-qr-sync-back-state");
      if (qbStat) qbStat.innerHTML = "<b style='color:var(--good)'>Received!</b>";
      if (typeof clearFieldError === "function") clearFieldError("fix-file-back");
      checkCustomerFixPhotoQuality("back", file);
    }
  } catch (e) {}
}

async function openCustomerPhoneQrModal() {
  var button = document.getElementById("btn-cust-phone-qr");
  var status = document.getElementById("cust-phone-status");
  var applicationId = selectedAppId;
  var session = getActiveSessionPair(["customer"]);
  button.disabled = true;
  status.textContent = "Creating phone link…";
  stopCustomerPhoneQrPolling();
  try {
    if (secureAccountSessions) {
      session = { id: currentCustomer?.id, tok: await dbGetToken() };
    }
    var link = await phoneTransfer("create", { mode: "correction", customer_id: session.id, credential: session.tok });
    if (selectedAppId !== applicationId || !button.isConnected) return;
    status.textContent = "";
    var qr = document.getElementById("cust-phone-transfer");
    qr.innerHTML = phoneTransferLinkContent(link, "Send ID photos from your phone", "Scan to upload the requested ID photos. The photos will appear here. " + phonePhotoLimitMessage());
    qr.hidden = false;
    document.getElementById("phone-transfer-link").focus();
    var modal = document.getElementById("popup-modal");
    var receiving = false;
    _custQrPollTimer = setInterval(async function () {
      if (!modal.isConnected || selectedAppId !== applicationId) {
        stopCustomerPhoneQrPolling();
        return;
      }
      if (receiving) return;
      receiving = true;
      try {
        var photos = await phoneTransfer("receive", { token: link.receiver });
        if (!modal.isConnected || selectedAppId !== applicationId) return;
        if (!photos.front && !photos.back) return;
        if (photos.front) await applyCustomerQrRemoteFile("front", photos.front);
        if (photos.back) await applyCustomerQrRemoteFile("back", photos.back);
        if ((photos.front && !custQrFrontFile) || (photos.back && !custQrBackFile)) return;
        stopCustomerPhoneQrPolling();
        document.getElementById("phone-transfer-status").textContent = "Photos received. Review them below, then resubmit your application.";
        phoneTransfer("finish", { token: link.receiver }).catch(function () {});
      } catch (error) {
        var message = document.getElementById("phone-transfer-status");
        if (message && modal.isConnected) message.textContent = error.message || "Waiting to reconnect…";
        if (error.message && error.message.includes("expired")) stopCustomerPhoneQrPolling();
      } finally {
        receiving = false;
      }
    }, 3000);
  } catch (error) {
    status.textContent = error.message || "Could not create a phone link. Try again.";
  } finally {
    button.disabled = false;
  }
}

async function checkCustomerFixPhotoQuality(side, file) {
  var inputId = side === "back" ? "fix-file-back" : "fix-file";
  var inputEl = document.getElementById(inputId);
  var boxId = inputId + "-quality";
  var box = document.getElementById(boxId);
  if (!box && inputEl) {
    box = document.createElement("div");
    box.id = boxId;
    box.setAttribute("role", "status");
    box.setAttribute("aria-live", "polite");
    inputEl.insertAdjacentElement("afterend", box);
  }
  if (!box) return;
  if (!file) {
    box.hidden = true;
    box.textContent = "";
    return;
  }
  box.hidden = false;
  box.className = "notice mt";
  box.textContent = "Checking photo...";
  if (typeof analyzeClientIdQuality !== "function") return;
  var result = await analyzeClientIdQuality(file);
  box.className = "notice mt " + (result.passed ? "ok" : "warn");
  box.textContent = result.passed
    ? "Photo quality check passed. Check that all printed details are visible."
    : "Photo check: " + result.issues.join(" ") + " You can upload a clearer photo or continue.";
  var front = custQrFrontFile || document.getElementById("fix-file")?.files?.[0];
  var back = custQrBackFile || document.getElementById("fix-file-back")?.files?.[0];
  var duplicateBox = document.getElementById("fix-duplicate-warning");
  if (!duplicateBox) {
    duplicateBox = document.createElement("div");
    duplicateBox.id = "fix-duplicate-warning";
    duplicateBox.className = "notice warn mt";
    duplicateBox.setAttribute("role", "status");
    box.insertAdjacentElement("afterend", duplicateBox);
  }
  duplicateBox.hidden = !(await sameIdPhotoFiles(front, back));
  duplicateBox.textContent = "Warning: The selected ID photos are identical. You can upload separate photos or continue; another correction may be requested.";
}

function onCustomerLocalFixFileChange(side, inputEl) {
  const file = inputEl.files[0];
  const problem = file ? documentPhotoError(file) : "";
  if (problem) inputEl.value = "";
  clearFieldError(inputEl);
  if (side === "front") {
    custQrFrontFile = null;
    var stF = document.getElementById("fix-front-qr-status");
    if (stF) stF.innerHTML = "";
    var boxF = document.getElementById("fix-front-preview-box");
    var imgF = document.getElementById("fix-front-preview");
    if (boxF && imgF) {
      var f = inputEl && inputEl.files && inputEl.files[0];
      if (f) {
        imgF.src = URL.createObjectURL(f);
        boxF.hidden = false;
      } else {
        boxF.hidden = true;
      }
    }
  } else {
    custQrBackFile = null;
    var stB = document.getElementById("fix-back-qr-status");
    if (stB) stB.innerHTML = "";
    var boxB = document.getElementById("fix-back-preview-box");
    var imgB = document.getElementById("fix-back-preview");
    if (boxB && imgB) {
      var b = inputEl && inputEl.files && inputEl.files[0];
      if (b) {
        imgB.src = URL.createObjectURL(b);
        boxB.hidden = false;
      } else {
        boxB.hidden = true;
      }
    }
  }
  if (problem) setFieldError(inputEl, problem);
  else if (typeof showSelectedPhotoQuality === "function") showSelectedPhotoQuality(inputEl);
}

window.openDashTabById = function (tabId, targetId) {
  if (targetId && findMyApp(targetId)) {
    selectMyApp(targetId);
  }
};

function showCustomerNotificationDetail(item, opener) {
  const dialog = document.getElementById("customer-notification-detail");
  const reference = dialog.querySelector("[data-notification-reference]");
  const action = dialog.querySelector("[data-notification-action]");
  const stamp = dialog.querySelector("time");
  const application = item.target_id ? findMyApp(item.target_id) : null;
  const ref = application?.reference_no || application?.ref_no;
  const validTime = item.created_at && Number.isFinite(Date.parse(item.created_at));
  const canCorrect = application && canCustomerCorrect(application);
  dialog.querySelector("h2").textContent = item.title || "Notification";
  dialog.querySelector("[data-notification-message]").textContent = item.message || "";
  stamp.textContent = validTime ? formatDate(item.created_at) : "";
  if (validTime) stamp.dateTime = item.created_at;
  else stamp.removeAttribute("datetime");
  reference.textContent = ref ? "Application " + ref : "";
  reference.hidden = !ref;
  dialog.querySelector("[data-notification-status]").innerHTML = applicationNotificationBadge(item);
  action.hidden = !application;
  action.textContent = canCorrect ? "Correct and resubmit" : "View Application";
  let navigating = false;
  action.onclick = () => {
    const current = findMyApp(item.target_id);
    if (!current) { action.hidden = true; return; }
    navigating = true;
    portalShell.overview();
    dialog.close();
    document.getElementById("notif-btn")?.focus();
    if (canCustomerCorrect(current)) openCustomerCorrection(current.id);
    else selectMyApp(current.id, true);
  };
  dialog.addEventListener("close", () => {
    if (navigating) return;
    const target = opener?.isConnected && opener.getClientRects().length ? opener : document.getElementById("notif-btn");
    target?.focus();
  }, { once: true });
  dialog.onkeydown = event => {
    if (event.key === "Escape") event.stopPropagation();
  };
  if (!dialog.open) dialog.showModal();
}

window.PORTAL_ALLOWED_ROLES = ["customer"];

window.addEventListener("DOMContentLoaded", async function () {
  currentCustomer = await requireLogin(["customer"]);
  if (!currentCustomer) return;

  initDashUI(currentCustomer, myApps, function (id) { selectMyApp(id, true); });
  window.addEventListener("resize", updateCustomerQrButtonVisibility);

  await loadMyApplications();

  setInterval(async function () {
    if (document.hidden || navigator.onLine === false || document.getElementById("popup-modal")) return;
    var activeTag = document.activeElement ? document.activeElement.tagName : "";

    if (custQrFrontFile ||
        custQrBackFile ||
        _custQrPollTimer ||
        document.getElementById("fix-file")?.files?.length ||
        document.getElementById("fix-file-back")?.files?.length ||
        document.getElementById("btn-fix")?.disabled) return;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(activeTag) || document.activeElement?.closest("#my-applications, #profile-drawer")) return;
    await loadMyApplications();
    if (typeof refreshNotifBell === "function") refreshNotifBell(currentCustomer);
  }, 15000);
});

function showCustomerLoginUpdates() {
  if (!myApps.length || sessionStorage.getItem("pigem_show_application_updates") !== String(currentCustomer.id)) return;
  if (document.getElementById("popup-modal")) return;
  sessionStorage.removeItem("pigem_show_application_updates");
  var items = myApps.map(function (app) {
    return '<li><b>' + escapeHtml(app.reference_no || app.ref_no || "Application") + '</b> ' +
      customerStatusBadge(app.status) + '</li>';
  }).join("");
  openPopup(
    '<h2>Application updates</h2><ul class="customer-update-list">' + items + '</ul>' +
    '<div class="row mt" style="justify-content:flex-end"><button class="btn btn-red" type="button" onclick="closePopup()">View applications</button></div>',
    { showCloseX: false, closeOnBackdrop: true, closeOnEscape: true }
  );
}

// Customers see 3 statuses: Processing (Pending Review, Under Agent Review, Encoding), Approved, Rejected.
function customerApplicationStatus(app) {
  return getCustomerStatus(app.status);
}

// Only a minor rejection can be corrected and resubmitted.
function canCustomerCorrect(app) {
  return app.status === "Rejected" && app.rejection_level === "minor";
}

let monitoredApplicationId = "";
let customerOverviewMarkup = "";

function customerNextStep(app) {
  if (canCustomerCorrect(app)) return "Your application needs a small fix. Read the reason, then choose Correct and resubmit.";
  if (app.status === "Rejected") return "This cannot be corrected. Contact PIGEM or submit a new application.";
  return {
    Processing: "We are reviewing your application. Check here for updates.",
    Approved: "The provider approved your application. Open its details for any instructions and keep your registered phone available."
  }[customerApplicationStatus(app)];
}

function rejectionReasonText(app) {
  return app.rejection_reason || app.agent_remarks || "";
}

var CUSTOMER_STATUSES = ["Processing", "Approved", "Rejected"];

// Opens My Applications, optionally filtered to one customer status.
function openCustomerApplications(status) {
  document.querySelector('.dash-side [data-nav-target="applications"]').click();
  const state = document.getElementById("cust-app-list").applicationList;
  if (state?.status) {
    state.status.value = status || "";
    state.status.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

function renderCustomerProgress() {
  const box = document.getElementById("customer-progress-summary");
  const recent = [...myApps].sort((a, b) => new Date(b.updated_at || b.created_at) - new Date(a.updated_at || a.created_at));
  if (!recent.length) {
    const empty = '<section class="card overview-panel customer-next-card"><h2>Apply for internet service</h2>' +
      '<p class="muted mt">You have no applications yet. When you apply, your status and next steps appear here.</p>' +
      '<div class="row mt"><a class="btn btn-primary" href="apply.html?customer=1">Apply now</a></div></section>';
    if (customerOverviewMarkup !== empty) {
      box.innerHTML = empty;
      customerOverviewMarkup = empty;
    }
    return;
  }
  const counts = {Processing: 0, Approved: 0, Rejected: 0};
  recent.forEach(item => { counts[customerApplicationStatus(item)]++; });
  const app = myApps.find(item => item.id === monitoredApplicationId) ||
    recent.find(item => canCustomerCorrect(item)) || recent[0];
  monitoredApplicationId = app.id;
  const status = customerApplicationStatus(app);
  const ref = item => escapeHtml(item.reference_no || item.ref_no || "Application");
  const hints = {Processing: "We are reviewing these", Approved: "Ready for installation", Rejected: "Open to see why"};
  const cards = '<div class="customer-status-cards" role="group" aria-label="Applications by status">' +
    CUSTOMER_STATUSES.map(name => '<button type="button" class="card customer-status-card status-card-' + name.toLowerCase() +
      '" data-status-card="' + name + '"><span class="customer-status-count">' + counts[name] + '</span>' +
      customerStatusBadge(name) + '<small>' + hints[name] + '</small></button>').join("") + '</div>';
  const selection = recent.length > 1 ? '<label class="customer-next-choice">Application <select data-monitor-choice>' +
    recent.map((item, i) => '<option value="' + i + '"' + (item.id === app.id ? ' selected' : '') + '>' + ref(item) + ' · ' +
      escapeHtml(customerApplicationStatus(item)) + '</option>').join("") + '</select></label>' : "";
  const major = app.status === "Rejected" && !canCustomerCorrect(app);
  const reason = status === "Rejected" && rejectionReasonText(app) ? '<p class="mt"><b>Reason:</b> ' + escapeHtml(rejectionReasonText(app)) + '</p>' : '';
  const actions = '<div class="row mt customer-next-actions"><button class="btn btn-outline" type="button" data-monitor-details>View details</button>' +
    (canCustomerCorrect(app) ? '<button class="btn btn-red" type="button" data-monitor-correct>Correct and resubmit</button>' : '') +
    (major ? '<a class="btn btn-primary" href="apply.html?customer=1">New application</a><button class="btn btn-outline" type="button" onclick="openSupportPopup()">Contact PIGEM</button>' : '') +
    '</div>';
  const next = '<section class="card overview-panel customer-next-card' + (status === "Rejected" ? ' is-rejected' : '') + '">' +
    '<div class="overview-panel-head"><h2>What to do next</h2>' + selection + '</div>' +
    '<div class="customer-next-head"><div><strong>' + ref(app) + '</strong><p class="muted small">' +
    escapeHtml(app.plan_name || "Internet service application") + ' · Updated ' + escapeHtml(formatDate(app.updated_at || app.created_at)) +
    '</p></div>' + customerStatusBadge(app.status) + '</div>' +
    '<p class="mt">' + escapeHtml(customerNextStep(app)) + '</p>' + reason + actions + '</section>';
  const html = cards + next;
  if (customerOverviewMarkup !== html) {
    box.innerHTML = html;
    customerOverviewMarkup = html;
  }
  box.querySelectorAll("[data-status-card]").forEach(card => {
    card.onclick = () => openCustomerApplications(card.dataset.statusCard);
  });
  const choice = box.querySelector("[data-monitor-choice]");
  if (choice) choice.onchange = () => {
    monitoredApplicationId = recent[Number(choice.value)].id;
    renderCustomerProgress();
    box.querySelector("[data-monitor-choice]").focus();
  };
  box.querySelector("[data-monitor-details]").onclick = () => selectMyApp(app.id, true);
  const correct = box.querySelector("[data-monitor-correct]");
  if (correct) correct.onclick = () => openCustomerCorrection(app.id);
}

function renderAppList() {
  var listEl = document.getElementById("cust-app-list");
  if (!listEl) return;
  renderCustomerProgress();
  const visibleApps = applicationListPage(listEl, myApps, renderAppList, {status: customerApplicationStatus, statusOptions: CUSTOMER_STATUSES});
  if (visibleApps.length === 0) {
    listEl.innerHTML =
      '<div class="muted" style="padding:18px 0; text-align:center">' +
      (myApps.length ? 'No applications match these filters.' : 'You have not submitted any applications yet.') +
      '</div>';
    return;
  }

  var html = visibleApps.map(function (app) {
    var id = escapeHtml(app.id);
    var status = customerApplicationStatus(app);
    var needsFix = canCustomerCorrect(app);
    var badge = customerStatusBadge(app.status);
    return '<div class="q-card customer-application-row">' +
      '<div class="q-head"><div><div class="q-name">' + escapeHtml(app.plan_name || "Internet application") + '</div>' +
      '<div class="small muted"><span data-customer-reference="' + id + '"></span> ' + formatDate(app.created_at) + '</div>' +
      '<div class="q-sub mt">' + badge + '</div><p class="muted small">' + escapeHtml(customerNextStep(app)) + '</p></div>' +
      '<div class="row customer-application-actions">' +
      '<button type="button" class="btn btn-outline" data-view="' + id + '">View details</button>' +
      (needsFix ? '<button type="button" class="btn btn-red" data-correct="' + id + '">Correct and resubmit</button>' : '') +
      '</div></div></div>';
  }).join("");
  listEl.innerHTML = html;
  listEl.querySelectorAll("[data-customer-reference]").forEach(slot => {
    const application = findMyApp(slot.dataset.customerReference);
    if (application) slot.replaceWith(referenceControls(application.reference_no || application.ref_no));
  });
  listEl.querySelectorAll("[data-view]").forEach(function (button) {
    button.onclick = function () { selectMyApp(button.dataset.view, true); };
  });
  listEl.querySelectorAll("[data-correct]").forEach(function (button) {
    button.onclick = function () { openCustomerCorrection(button.dataset.correct); };
  });
}

async function loadMyApplications() {
  var failed = false;
  try {
    myApps = await dbListApplicationsForCustomer(currentCustomer || "");
  } catch (e) {
    failed = true;
    myApps = myApps || [];
  }
  if (typeof updateDashSearchApps === "function") {
    updateDashSearchApps(myApps);
  }

  renderAppList();
  if (failed) showOverviewLoadError();
  else {
    overviewStatus();
    showApplicationListError(false);
  }
  showCustomerLoginUpdates();
}

function findMyApp(id) {
  for (var i = 0; i < myApps.length; i++) {
    if (myApps[i].id === id) return myApps[i];
  }
  return null;
}

async function selectMyApp(id, showModal) {
  if (selectedAppId !== id) {
    stopCustomerPhoneQrPolling();
    _custQrLoadedUrls = { front: "", back: "" };
    custQrFrontFile = null;
    custQrBackFile = null;
  }
  selectedAppId = id;
  var app = findMyApp(id);
  if (showModal && app && typeof openPopup === "function") {
    var displayEmail = (app.corrected_copy && app.corrected_copy.contact_email) || app.email || "-";
    var addrStr = [app.house_no, app.street, app.subdivision, app.barangay, app.city, app.province].filter(Boolean).join(", ");
    var frontImg = app.cropped_id_url || app.id_image_url || app.id_front_path || "";
    var backImg = app.cropped_back_url || app.id_back_image_url || app.id_back_path || "";
    if (secureAccountSessions) {
      const previews = await Promise.allSettled([dbGetDocumentLink(frontImg), dbGetDocumentLink(backImg)]);
      if (selectedAppId !== id) return;
      frontImg = previews[0].status === "fulfilled" ? previews[0].value : null;
      backImg = previews[1].status === "fulfilled" ? previews[1].value : null;
    }
    var modalHtml =
      '<div style="text-align:left;">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding-bottom:10px;border-bottom:1px solid var(--line);margin-bottom:12px;">' +
          '<div>' +
            '<div class="muted" style="font-size:11px;text-transform:uppercase;font-weight:700;">Application Summary</div>' +
            '<h3 style="font-size:18px;margin:2px 0 0;">' + escapeHtml(app.reference_no || "-") + '</h3>' +
          '</div>' +
          '<div>' + customerStatusBadge(app.status) + '</div>' +
        '</div>' +
         '<section class="application-detail-section"><h4>Plan, contact and service address</h4><div class="kv">' +
          '<div><span>Selected Plan</span><b>' + escapeHtml(app.plan_name || "-") + '</b></div>' +
          '<div><span>Applicant Name</span><b>' + escapeHtml(app.full_name || "-") + '</b></div>' +
          '<div><span>Birth Date</span><b>' + escapeHtml(app.birth_date || "-") + '</b></div>' +
          '<div><span>Email Address</span><b>' + escapeHtml(displayEmail) + '</b></div>' +
          '<div><span>Mobile Number</span><b>' + escapeHtml(app.phone || "-") + '</b></div>' +
          '<div><span>Primary Valid ID</span><b>' + escapeHtml((app.id_type || "-") + " — " + (app.id_number || "-")) + '</b></div>' +
          '<div><span>Installation Address</span><b>' + escapeHtml(addrStr || "-") + '</b></div>' +
          '<div><span>Nearest Landmark</span><b>' + escapeHtml(app.landmark || "-") + '</b></div>' +
          '<div><span>Submitted Date</span><b>' + formatDate(app.created_at) + '</b></div>' +
        '</div>' +
        applicationLocation(app) + '</section><section class="application-detail-section"><h4>Application history</h4>' +
        applicationRecordHistory(app) + '</section>' +
        (app.status === "Approved" && !app.agent_remarks ? '<p class="notice good mt">Please wait 3–5 business days for installation scheduling.</p>' : '') +
        (app.status === "Rejected"
          ? '<div class="notice bad mt"><b>Reason:</b> ' + escapeHtml(rejectionReasonText(app) || "No reason was recorded.") +
            '<p>' + escapeHtml(customerNextStep(app)) + '</p>' +
            (canCustomerCorrect(app) ? '<button type="button" class="btn btn-red" onclick="openCustomerCorrection(\'' + escapeHtml(app.id) + '\')">Correct and resubmit</button>' : '') +
            '</div>'
          : app.agent_remarks
            ? '<div class="msg info show" style="margin-bottom:12px;"><b>Verification Team Note:</b><br>' + escapeHtml(app.agent_remarks) + '</div>'
            : '') +
        ((frontImg || backImg)
          ? '<section class="application-detail-section"><h4>Submitted requirements</h4><div class="application-detail-grid">' +
              (frontImg ? '<div style="border:1px solid var(--line);border-radius:8px;padding:8px;text-align:center;"><div style="font-size:11px;font-weight:700;margin-bottom:4px;">Front of Valid ID</div><img src="' + escapeHtml(frontImg) + '" alt="Front ID" style="max-height:120px;margin:0 auto;border-radius:6px;object-fit:contain;" /></div>' : '') +
              (backImg ? '<div style="border:1px solid var(--line);border-radius:8px;padding:8px;text-align:center;"><div style="font-size:11px;font-weight:700;margin-bottom:4px;">Back of Valid ID</div><img src="' + escapeHtml(backImg) + '" alt="Back ID" style="max-height:120px;margin:0 auto;border-radius:6px;object-fit:contain;" /></div>' : '') +
            '</div></section>'
          : '') +
        '<div class="row mt" style="justify-content:flex-end"><button type="button" class="btn btn-outline" onclick="closePopup()">Close</button></div>' +
      '</div>';
    openPopup(modalHtml, { closeOnBackdrop: true, closeOnEscape: true, showCloseX: false });
    document.getElementById("popup-modal").addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closePopup();
    });
  }
}

function handleCorrectionIdTypeChange(select) {
  var changed = select.value !== select.dataset.originalType;
  var number = document.getElementById("fix-idno");
  number.value = changed ? "" : number.defaultValue;
  var hint = document.getElementById("fix-idtype-hint");
  hint.textContent = changed ? "Enter the new ID number and upload its front photo. Add its back if needed." : "";
  clearFieldError(select);
  clearFieldError(number);
}

function openCustomerCorrection(id) {
  var app = findMyApp(id);
  if (!app || !canCustomerCorrect(app)) return;
  selectMyApp(id, false);
  stopCustomerPhoneQrPolling();
  _custQrLoadedUrls = { front: "", back: "" };
  custQrFrontFile = null;
  custQrBackFile = null;
  var fields = app.correction_fields || [];
  var displayEmail = app.corrected_copy?.contact_email || app.email || "";
  var currentIdType = app.id_type || "";
  var idTypes = CONFIG.ID_TYPES.map(function (type) { return type.name; });
  if (currentIdType && !idTypes.includes(currentIdType)) idTypes.unshift(currentIdType);
  var idTypeOptions = idTypes.map(function (type) {
    return '<option value="' + escapeHtml(type) + '"' + (type === currentIdType ? ' selected' : '') + '>' + escapeHtml(type) + '</option>';
  }).join("");
  var html = '<h2>Correct application</h2><p class="small muted mt">' +
    escapeHtml(app.reference_no || app.ref_no) + '</p><p class="notice warn mt">' +
    escapeHtml(rejectionReasonText(app) || "Update the requested details or ID photos.") + '</p>';

  var hiName  = fields.indexOf("name") !== -1 ? 'class="correction-highlight"' : '';
  var hiBdate = fields.indexOf("birth_date") !== -1 ? 'class="correction-highlight"' : '';
  var hiEmail = fields.indexOf("email") !== -1 ? 'class="correction-highlight"' : '';
  var hiPhone = fields.indexOf("phone") !== -1 ? 'class="correction-highlight"' : '';
  var hiIdNo  = fields.indexOf("id_number") !== -1 ? 'class="correction-highlight"' : '';
  var hiAddr  = fields.indexOf("address") !== -1 ? 'class="correction-highlight"' : '';
  var photoSides = (app.screening && app.screening.correction_photo_sides) || [];
  var needsFront = fields.includes("id_photo") && photoSides.includes("front");
  var needsBack = fields.includes("id_photo") && photoSides.includes("back");
  var hiPhoto = fields.indexOf("id_photo") !== -1 ? ' correction-highlight correction-photo' : '';

  var cleanExistingMid = (app.middle_name && String(app.middle_name).toUpperCase() !== "N/A") ? app.middle_name : "";

  html +=
    '<div style="margin-top:18px; padding-top:16px; border-top:2px solid var(--bad)">' +
      '<h3 style="margin-bottom:6px; color:var(--bad)">Correct and resubmit</h3>' +
      '<p class="muted" style="font-size:13px; margin-bottom:12px">Update only the requested details or photos, then select <b>Resubmit Application</b>.</p>' +
      '<div id="fix-msg" class="msg"></div>' +
      '<div class="grid-3">' +
        '<div class="field">' +
          '<label>First Name ' + (fields.indexOf("name") !== -1 ? '<span class="badge badge-red">Update</span>' : '') + '</label>' +
          '<input id="fix-fname" type="text" ' + hiName + ' value="' + escapeHtml(app.first_name || "") + '" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" />' +
        '</div>' +
        '<div class="field">' +
          '<label>Middle Name <span class="muted">(Optional)</span></label>' +
          '<input id="fix-mname" type="text" ' + hiName + ' placeholder="Optional" value="' + escapeHtml(cleanExistingMid) + '" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" />' +
        '</div>' +
        '<div class="field">' +
          '<label>Last Name ' + (fields.indexOf("name") !== -1 ? '<span class="badge badge-red">Update</span>' : '') + '</label>' +
          '<input id="fix-lname" type="text" ' + hiName + ' value="' + escapeHtml(app.last_name || "") + '" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" />' +
        '</div>' +
      '</div>' +
      '<div class="field"><label for="fix-idtype">Valid ID Type</label>' +
        '<select id="fix-idtype" data-original-type="' + escapeHtml(currentIdType) + '" onchange="handleCorrectionIdTypeChange(this)" aria-describedby="fix-idtype-hint">' +
        '<option value="">Select a valid ID</option>' + idTypeOptions + '</select>' +
        '<p id="fix-idtype-hint" class="small muted mt" role="status"></p></div>' +
      '<div class="grid-2">' +
        '<div class="field">' +
          '<label>Birth Date ' + (fields.indexOf("birth_date") !== -1 ? '<span class="badge badge-red">Update Required</span>' : '') + '</label>' +
          '<input id="fix-bdate" type="date" ' + hiBdate + ' value="' + escapeHtml(app.birth_date || "") + '" />' +
        '</div>' +
        '<div class="field">' +
          '<label for="fix-idno">Primary ID Number ' + (fields.indexOf("id_number") !== -1 ? '<span class="badge badge-red">Update Required</span>' : '') + '</label>' +
          '<input id="fix-idno" type="text" maxlength="36" ' + hiIdNo + ' value="' + escapeHtml(app.id_number || "") + '" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" />' +
        '</div>' +
      '</div>' +
      '<div class="grid-2">' +
        '<div class="field">' +
          '<label>Application Email Address ' + (fields.indexOf("email") !== -1 ? '<span class="badge badge-red">Update Required</span>' : '') + '</label>' +
          '<input id="fix-email" type="text" inputmode="email" ' + hiEmail + ' value="' + escapeHtml(displayEmail || "") + '" placeholder="Gmail username or address" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" />' +
        '</div>' +
        '<div class="field">' +
          '<label>Mobile Number ' + (fields.indexOf("phone") !== -1 ? '<span class="badge badge-red">Update Required</span>' : '') + '</label>' +
          '<input id="fix-phone" type="tel" inputmode="numeric" ' + hiPhone + ' value="' + escapeHtml(app.phone || "") + '" placeholder="09XXXXXXXXX" maxlength="11" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" />' +
        '</div>' +
      '</div>' +
      '<div class="field">' +
        '<label>Street / Barangay / City ' + (fields.indexOf("address") !== -1 ? '<span class="badge badge-red">Update Required</span>' : '') + '</label>' +
        '<input id="fix-street" type="text" ' + hiAddr + ' value="' + escapeHtml(app.street || "") + '" oninput="if(typeof clearFieldError===\'function\') clearFieldError(this)" />' +
      '</div>' +
      '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px">' +
        '<div>' +
          '<b style="font-size:13.5px">Valid ID Photos (Front &amp; Back)</b>' +
          '<div class="tiny muted">Upload clear photos from this computer or scan the QR code to capture with your phone.</div>' +
        '</div>' +
        '<button type="button" id="btn-cust-phone-qr" class="btn btn-red btn-sm" style="display:' + (isCustomerDesktopMode() ? 'inline-flex' : 'none') + '; align-items:center; gap:6px" onclick="openCustomerPhoneQrModal()">' +
          '<img data-img="icons/qr-phone.png" src="/api/assets/icons/qr-phone.png" alt="" class="icon-img" style="width:16px;height:16px" /> Upload ID photos from phone' +
        '</button>' +
      '</div>' +
      '<p id="cust-phone-status" class="small muted" role="status"></p><div id="cust-phone-transfer" class="notice mt" hidden></div>' +
      '<p class="small mt">' + escapeHtml(documentPhotoLimitMessage()) + ' Lay the ID flat in good light, keep all four corners in the photo, and check that all printed details are readable. Avoid glare and shadows.</p>' +
      '<div class="grid-2' + hiPhoto + '">' +
        '<div class="field" style="margin-bottom:0">' +
          '<label for="fix-file">Front of Valid ID Photo ' + (needsFront ? '<span class="badge badge-red">Upload Clear Front</span>' : '(Optional)') + '</label>' +
          '<input id="fix-file" type="file" accept="image/jpeg,image/png,image/webp" onchange="onCustomerLocalFixFileChange(\'front\', this)" />' +
          '<div id="fix-front-qr-status" class="small" style="margin-top:4px"></div>' +
          '<div id="fix-front-preview-box" class="mt" hidden>' +
            '<img id="fix-front-preview" alt="Front ID Preview" style="max-height:110px; border-radius:6px; border:1px solid var(--line); object-fit:contain" />' +
          '</div>' +
          '<div class="tiny muted" style="margin-top:3px">Clear, well-lit photo of the Front side showing your name, photo, and ID number.</div>' +
        '</div>' +
        '<div class="field" style="margin-bottom:0">' +
          '<label for="fix-file-back">Back of Valid ID Photo ' + (needsBack ? '<span class="badge badge-red">Upload Clear Back</span>' : '(Optional)') + '</label>' +
          '<input id="fix-file-back" type="file" accept="image/jpeg,image/png,image/webp" onchange="onCustomerLocalFixFileChange(\'back\', this)" />' +
          '<div id="fix-back-qr-status" class="small" style="margin-top:4px"></div>' +
          '<div id="fix-back-preview-box" class="mt" hidden>' +
            '<img id="fix-back-preview" alt="Back ID Preview" style="max-height:110px; border-radius:6px; border:1px solid var(--line); object-fit:contain" />' +
          '</div>' +
          '<div class="tiny muted" style="margin-top:3px">Clear, well-lit photo of the Back side of the same Valid ID card.</div>' +
        '</div>' +
      '</div>' +
      '<div class="row mt" style="justify-content:flex-end;gap:10px;flex-wrap:wrap;">' +
        '<button type="button" class="btn btn-outline" onclick="cancelCustomerCorrection()">Cancel</button>' +
        '<button id="btn-fix" type="button" class="btn btn-red" onclick="confirmCustomerCorrection(\'' + escapeHtml(app.id) + '\')">Resubmit application</button>' +
      '</div>' +
    '</div>';

  openPopup(html, { wide: true, showCloseX: false, closeOnBackdrop: false, closeOnEscape: false });
  correctionStartValues = correctionFormValues();
  if (fields.length) {
    const correctionInputs = {
      name: ["fix-fname", "fix-mname", "fix-lname"],
      birth_date: ["fix-bdate"], email: ["fix-email"], phone: ["fix-phone"], address: ["fix-street"]
    };
    for (const [field, ids] of Object.entries(correctionInputs)) {
      if (fields.includes(field) || (["email", "phone"].includes(field) && fields.includes("email_or_phone"))) continue;
      ids.forEach(id => { document.getElementById(id).readOnly = true; });
    }
    const editableId = fields.includes("id_photo") || fields.includes("id_number");
    document.getElementById("fix-idtype").disabled = !editableId;
    document.getElementById("fix-idno").readOnly = !editableId;
    const canReplacePhoto = fields.some(field => ["id_photo", "name", "birth_date", "id_number"].includes(field));
    if (!canReplacePhoto) {
      document.getElementById("fix-file").disabled = true;
      document.getElementById("fix-file-back").disabled = true;
      document.getElementById("btn-cust-phone-qr").disabled = true;
    }
  }
  updateCustomerQrButtonVisibility();
}

var correctionStartValues = "";

function correctionFormValues() {
  return JSON.stringify(Array.from(document.querySelectorAll("#popup-modal input:not([type=file]), #popup-modal select"), el => el.value)) +
    Boolean(custQrFrontFile || custQrBackFile || document.getElementById("fix-file")?.files?.length || document.getElementById("fix-file-back")?.files?.length);
}

function cancelCustomerCorrection() {
  if (correctionFormValues() === correctionStartValues) {
    stopCustomerPhoneQrPolling();
    closePopup();
    return;
  }
  // The question replaces the form, so keep it until the customer decides.
  const form = document.querySelector("#popup-modal .popup-content");
  const question = document.createElement("div");
  question.className = "notice warn mt";
  question.setAttribute("role", "alertdialog");
  question.innerHTML = '<b>Discard your changes?</b><div class="row mt" style="justify-content:flex-end;gap:8px">' +
    '<button type="button" class="btn btn-outline" data-keep>Keep editing</button>' +
    '<button type="button" class="btn btn-red" data-discard>Discard</button></div>';
  form.append(question);
  question.querySelector("[data-keep]").onclick = () => question.remove();
  question.querySelector("[data-discard]").onclick = () => {
    stopCustomerPhoneQrPolling();
    closePopup();
  };
  question.querySelector("[data-keep]").focus();
}

function confirmCustomerCorrection(appId) {
  const button = document.getElementById("btn-fix");
  if (!button || button.disabled) return;
  if (document.getElementById("fix-resubmit-confirm")) return;
  const question = document.createElement("div");
  question.id = "fix-resubmit-confirm";
  question.className = "notice mt";
  question.innerHTML = '<b>Resubmit this application?</b><p class="small">Your updates go back to PIGEM for review.</p>' +
    '<div class="row mt" style="justify-content:flex-end;gap:8px"><button type="button" class="btn btn-outline" data-no>Not yet</button>' +
    '<button type="button" class="btn btn-red" data-yes>Resubmit</button></div>';
  button.parentElement.after(question);
  question.querySelector("[data-no]").onclick = () => { question.remove(); button.focus(); };
  question.querySelector("[data-yes]").onclick = () => {
    question.remove();
    submitCustomerCorrection(appId);
  };
  question.querySelector("[data-yes]").focus();
}

async function submitCustomerCorrection(appId) {
  var app = findMyApp(appId);
  if (!app) return;

  var btn = document.getElementById("btn-fix");
  if (!btn || btn.disabled || !canCustomerCorrect(app)) return;
  btn.disabled = true;
  hideMsg("fix-msg");
  if (typeof clearAllFieldErrors === "function") clearAllFieldErrors();

  try {
    var oldName = String(app.full_name || "").trim();
    var oldBdate = String(app.birth_date || "").trim();
    var oldEmail = String((app.corrected_copy && app.corrected_copy.contact_email) || app.email || "").trim().toLowerCase();
    var oldPhone = String(app.phone || "").trim();
    var oldIdNo = String(app.id_number || "").trim();
    var oldStreet = String(app.street || "").trim();

    var fname = document.getElementById("fix-fname").value.trim();
    var mname = document.getElementById("fix-mname") ? document.getElementById("fix-mname").value.trim() : "";
    var lname = document.getElementById("fix-lname").value.trim();
    var cleanMid = (mname && mname.toUpperCase() !== "N/A") ? mname : "";
    var nameChanged = [fname, cleanMid, lname].some(function (value, index) {
      var previous = [app.first_name, app.middle_name, app.last_name][index];
      previous = String(previous || "").trim();
      return value !== (index === 1 && previous.toUpperCase() === "N/A" ? "" : previous);
    });
    var fullName = nameChanged ? [fname, cleanMid, lname].filter(Boolean).join(" ").trim() : oldName;
    var bdate = document.getElementById("fix-bdate") ? document.getElementById("fix-bdate").value : oldBdate;
    var emailInput = document.getElementById("fix-email");
    var newEmail = emailInput.value.trim().toLowerCase() || oldEmail;
    if (/^[a-z0-9][a-z0-9._+-]*$/.test(newEmail)) newEmail += "@gmail.com";
    emailInput.value = newEmail;
    var phone = document.getElementById("fix-phone").value.replace(/\D/g, "") || oldPhone;
    var oldIdType = app.id_type || "";
    var idType = document.getElementById("fix-idtype").value;
    var idTypeChanged = idType !== oldIdType;
    var idNo = document.getElementById("fix-idno").value.trim();
    if (!idTypeChanged && !idNo) idNo = oldIdNo;
    var street = document.getElementById("fix-street").value.trim() || app.street;

    var fileInput = document.getElementById("fix-file");
    var file = (fileInput && fileInput.files && fileInput.files[0]) || custQrFrontFile || null;
    var fileBackInput = document.getElementById("fix-file-back");
    var fileBack = (fileBackInput && fileBackInput.files && fileBackInput.files[0]) || custQrBackFile || null;

    var hasErr = false;
    var fields = app.correction_fields || [];
    if (nameChanged) {
      var fnCheck = typeof validatePersonName === "function" ? validatePersonName(fname, "First Name", false, false) : { valid: Boolean(fname) };
      if (!fnCheck.valid) { setFieldError("fix-fname", fnCheck.message || "First Name is required."); hasErr = true; }
      var mnCheck = typeof validatePersonName === "function" ? validatePersonName(cleanMid, "Middle Name", false, true) : { valid: true };
      if (!mnCheck.valid) { setFieldError("fix-mname", mnCheck.message); hasErr = true; }
      var lnCheck = typeof validatePersonName === "function" ? validatePersonName(lname, "Last Name", false, false) : { valid: Boolean(lname) };
      if (!lnCheck.valid) { setFieldError("fix-lname", lnCheck.message || "Last Name is required."); hasErr = true; }
    }
    var bdCheck = typeof validateAdultBirthDate === "function" ? validateAdultBirthDate(bdate, 18) : { valid: Boolean(bdate) };
    if (bdate !== oldBdate && !bdCheck.valid) { setFieldError("fix-bdate", bdCheck.message || "Applicant must be at least 18 years old."); hasErr = true; }
    if (phone !== oldPhone && !/^09\d{9}$/.test(phone)) { setFieldError("fix-phone", "Mobile number must be 11 digits starting with 09."); hasErr = true; }

    if (idTypeChanged && !CONFIG.ID_TYPES.some(function (type) { return type.name === idType; })) {
      setFieldError("fix-idtype", "Select a valid ID type.");
      hasErr = true;
    }
    if (idTypeChanged && !file) {
      setFieldError("fix-file", "Upload the front photo of your new ID.");
      hasErr = true;
    }
    if (idTypeChanged || idNo !== oldIdNo) {
      var idError = getApplicationIdNumberError(idNo);
      if (idError) { setFieldError("fix-idno", idError); hasErr = true; }
    }
    if (!idTypeChanged && fields.includes("id_number") && idNo === oldIdNo && !file && !fileBack) {
      setFieldError("fix-idno", "Enter the corrected ID number.");
      hasErr = true;
    }
    if (fields.includes("address") && street === oldStreet) {
      setFieldError("fix-street", "Enter the corrected installation address.");
      hasErr = true;
    }
    if (fields.indexOf("name") !== -1 && fullName === oldName && !file && !fileBack) {
      setFieldError("fix-fname", "Update your Name to match your Valid ID or upload a new photo.");
      hasErr = true;
    }
    if (fields.indexOf("birth_date") !== -1 && bdate === oldBdate && !file && !fileBack) {
      setFieldError("fix-bdate", "Update your Birth Date to match your Valid ID.");
      hasErr = true;
    }
    if (newEmail !== oldEmail && typeof isCustomerGmail === "function" && !isCustomerGmail(newEmail)) {
      setFieldError("fix-email", "Customer email updates must use a valid @gmail.com address.");
      hasErr = true;
    }
    if (fields.indexOf("email") !== -1 && fields.indexOf("phone") === -1 && newEmail === oldEmail) {
      setFieldError("fix-email", "Please enter an updated @gmail.com Email Address.");
      hasErr = true;
    }
    if (fields.indexOf("phone") !== -1 && fields.indexOf("email") === -1 && phone === oldPhone) {
      setFieldError("fix-phone", "Please enter an updated Mobile Number.");
      hasErr = true;
    }
    var requestedSides = (app.screening && app.screening.correction_photo_sides) || [];
    if (!idTypeChanged && fields.includes("id_photo") && requestedSides.includes("front") && !file) {
      setFieldError("fix-file", "Upload a clearer photo of the front of your ID.");
      hasErr = true;
    }
    if (!idTypeChanged && fields.includes("id_photo") && requestedSides.includes("back") && !fileBack) {
      setFieldError("fix-file-back", "Upload a clearer photo of the back of your ID.");
      hasErr = true;
    }
    if (fields.indexOf("id_photo") !== -1 && !requestedSides.length && !file && !fileBack) {
      setFieldError("fix-file", "Please upload a clearer Front and/or Back photo of your Valid ID before resubmitting.");
      hasErr = true;
    }
    if (hasErr) {
      showMsg("fix-msg", "error", "Check the highlighted fields before resubmitting.");
      var invalid = document.querySelector("#popup-modal [aria-invalid='true']");
      if (invalid) invalid.focus();
      return;
    }
    var earlyQualityWarnings = [];
    if (await sameIdPhotoFiles(file, fileBack)) earlyQualityWarnings.push("Front and back ID photos are identical. Separate photos are recommended.");
    for (var item of [{ file: file, side: "Front", id: "fix-file" }, { file: fileBack, side: "Back", id: "fix-file-back" }]) {
      if (!item.file || typeof analyzeClientIdQuality !== "function") continue;
      var quality = await analyzeClientIdQuality(item.file);
      if (!quality.passed && Array.isArray(quality.issues) && quality.issues.length) {
        earlyQualityWarnings.push(item.side + " ID: " + quality.issues.join(" "));
      }
    }

    var changedList = [];
    if (fullName !== oldName) changedList.push("Name (" + fullName + ")");
    if (bdate !== oldBdate) changedList.push("Birth Date (" + bdate + ")");
    if (newEmail !== oldEmail) changedList.push("Email Address (" + newEmail + ")");
    if (phone !== oldPhone) changedList.push("Mobile Number (" + phone + ")");
    if (idTypeChanged) changedList.push("Valid ID type");
    if (idNo !== oldIdNo) changedList.push("ID Number (" + idNo + ")");
    if (street !== oldStreet) changedList.push("Address");
    if (file) changedList.push("New Front Valid ID Photo");
    if (fileBack) changedList.push("New Back Valid ID Photo");
    if (changedList.length === 0) {
      showMsg("fix-msg", "error", "No changes detected. Please update the requested detail or upload clearer Front / Back Valid ID photos.");
      return;
    }

    btn.disabled = true;
    btn.textContent = "Submitting Update...";

    var existingOrig = (app.original_submission && app.original_submission.full_name)
      ? app.original_submission
      : ((app.original_copy && app.original_copy.full_name) ? app.original_copy : null);
    var orig = existingOrig ? Object.assign({}, existingOrig) : {
      full_name: app.full_name,
      first_name: app.first_name,
      middle_name: app.middle_name,
      last_name: app.last_name,
      birth_date: app.birth_date,
      email: app.email,
      contact_email: app.email,
      phone: app.phone,
      id_type: app.id_type,
      id_number: app.id_number,
      house_no: app.house_no,
      building_name: app.building_name,
      street: app.street,
      subdivision: app.subdivision,
      barangay: app.barangay,
      city: app.city,
      province: app.province,
      landmark: app.landmark,
      latitude: app.latitude != null ? app.latitude : app.lat,
      longitude: app.longitude != null ? app.longitude : app.lng,
      id_image_url: app.id_image_url || app.id_front_path || "",
      id_front_path: app.id_front_path || app.id_image_url || "",
      id_back_image_url: app.id_back_image_url || app.id_back_path || "",
      id_back_path: app.id_back_path || app.id_back_image_url || "",
      submitted_at: app.created_at
    };
    if (!orig.screening_findings && app.screening && !app.has_correction) {
      orig.screening_findings =
        app.screening.correction_findings ||
        app.screening.background_findings ||
        (app.screening.browser_check && app.screening.browser_check.findings) ||
        null;
    }

    var idUrl = app.id_image_url || app.id_front_path;
    var idBackUrl = idTypeChanged ? "" : (app.id_back_image_url || app.id_back_path || "");
    var ownerId = app.customer_id || (currentCustomer && currentCustomer.id);
    var refTag = app.reference_no || app.ref_no || "app";
    if (file) {
      idUrl = await dbUploadIdPhoto(file, refTag + "-front-corrected", ownerId, app.id);
    }
    if (fileBack) {
      idBackUrl = await dbUploadIdPhoto(fileBack, refTag + "-back-corrected", ownerId, app.id);
    }

    var correctedSnapshot = {
      previous_submissions: previousCustomerSubmissions(app.corrected_copy, app.screening),
      requested_fields: Array.isArray(app.correction_fields) ? app.correction_fields : [],
      reviewed_findings: (app.screening && app.screening.correction_findings) || null,
      id_type: idType,
      full_name: fullName,
      first_name: fname,
      middle_name: cleanMid,
      last_name: lname,
      birth_date: bdate,
      contact_email: newEmail,
      phone: phone,
      id_number: idNo,
      house_no: app.house_no,
      building_name: app.building_name,
      street: street,
      subdivision: app.subdivision,
      barangay: app.barangay,
      city: app.city,
      province: app.province,
      landmark: app.landmark,
      latitude: app.latitude != null ? app.latitude : app.lat,
      longitude: app.longitude != null ? app.longitude : app.lng,
      id_image_url: idUrl,
      id_front_path: idUrl,
      id_back_image_url: idBackUrl,
      id_back_path: idBackUrl,
      changed_fields: changedList,
      submitted_at: new Date().toISOString()
    };

    var updatedScreening = {
      state: "queued",
      background_state: "queued",
      phase: "Waiting for document check",
      eta_seconds: 0,
      fallback_original_only: false,
      upload_photo_warning: earlyQualityWarnings.length > 0,
      early_quality_warnings: earlyQualityWarnings,
      openai_response_id: (app.screening && app.screening.openai_response_id) || "",
      flagged_front_sha256: app.screening && app.screening.flagged_front_sha256,
      flagged_back_sha256: app.screening && app.screening.flagged_back_sha256,
      last_customer_changes: changedList
    };

    var resumeStatus = app.assigned_agent ? "Under Agent Review" : "Pending Review";

    const changes = {
      first_name: fname,
      middle_name: cleanMid,
      last_name: lname,
      full_name: fullName,
      customer_name: fullName,
      birth_date: bdate,
      phone: phone,
      id_type: idType,
      id_number: idNo,
      street: street,
      id_front_path: idUrl,
      id_image_url: idUrl,
      id_back_path: idBackUrl,
      id_back_image_url: idBackUrl,
      id_cropped_url: file ? "" : (app.id_cropped_url || ""),
      cropped_id_path: file ? "" : (app.cropped_id_path || ""),
      cropped_id_url: file ? "" : (app.cropped_id_url || ""),
      id_back_cropped_url: fileBack || idTypeChanged ? "" : (app.id_back_cropped_url || ""),
      cropped_back_url: fileBack || idTypeChanged ? "" : (app.cropped_back_url || ""),
      ai_result: null,
      screening: updatedScreening,
      original_copy: orig,
      original_submission: orig,
      corrected_copy: correctedSnapshot,
      has_correction: true,
      status: resumeStatus,
      correction_note: "Customer updated: " + changedList.join(", "),
      customer_instruction: "Your updated details (" + changedList.join(", ") + ") were received and your application is continuing in Processing.",
      agent_remarks: "Customer submitted update: " + changedList.join(", ")
    };
    const saved = await supabaseClient.rpc("pigem_resubmit", {
      application_key: app.id, changes, expected_update: app.updated_at
    });
    if (saved.error) throw new Error(saved.error.message);

    void Promise.allSettled([
      dbAddAiLog(app.id, app.reference_no, "Customer (" + fullName + ")",
        "Submitted requested update. Returned to Processing."),
      securedContent("communication/resubmitted/" + encodeURIComponent(app.id), {}),
      dbAddLog(currentCustomer.email, "Customer submitted update for " + app.reference_no)
    ]);
    stopCustomerPhoneQrPolling();
    _custQrLoadedUrls = { front: "", back: "" };
    custQrFrontFile = null;
    custQrBackFile = null;
    showAlert("Update Received", "Thank you! Your updates (" + changedList.join(", ") + ") have been submitted and your application continues in Processing.");
    await loadMyApplications();
  } catch (err) {
    showMsg("fix-msg", "error", err.message || "Could not submit update.");
  } finally {
    btn.disabled = false;
    btn.textContent = "Resubmit application";
  }
}

var dashCurrentUser = null;
var dashSearchApps = [];
var dashOnSelectApp = null;
var dashNotifItems = [];
var dashNotifState = "loading";
var dashNotifPending = null;
var _dashSecurityStarted = false;
var _dashSessionTimer = null;
var _dashIdleTimer = null;
var DASH_IDLE_TIMEOUT_MS = 15 * 60 * 1000;
var _dashSessionRedirecting = false;

function copyToClipboard(text) {
  if (!text) return Promise.resolve();
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text);
  }
  return new Promise(function(resolve, reject) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      resolve();
    } catch (e) {
      reject(e);
    } finally {
      document.body.removeChild(ta);
    }
  });
}

function confirmDashboardSignOut() {
  if (dashCurrentUser?.role !== "customer") {
    openConfirmPopup("Sign out?", "Are you sure you want to sign out?", "Sign Out",
      function () { return signOutAndGoLogin("", true); }, true);
    return;
  }
  openPopup(
    '<div class="row between"><h2>Sign out?</h2><button type="button" class="btn btn-outline" onclick="closePopup()">Cancel</button></div>' +
    '<p class="mt muted">You can sign in again to view your applications.</p>' +
    '<div class="row mt" style="justify-content:flex-end"><button type="button" class="btn btn-red" onclick="signOutAndGoLogin(&quot;&quot;, true)">Sign Out</button></div>',
    { closeOnBackdrop: true, closeOnEscape: true }
  );
}

function startDashSecurityWatchers() {
  if (_dashSecurityStarted || !dashCurrentUser) return;
  _dashSecurityStarted = true;
  var verifySingleDevice = async function () {
    if (!dashCurrentUser || _dashSessionRedirecting || typeof dbVerifyActiveSession !== "function") return;
    if (navigator.onLine === false) return;
    try {
      var chk = await dbVerifyActiveSession(dashCurrentUser.id, window.PORTAL_ALLOWED_ROLES || null);
      if (chk && chk.valid === false) {
        _dashSessionRedirecting = true;
        clearInterval(_dashIdleTimer);
        clearInterval(_dashSessionTimer);
        if (chk.reason === "wrong_portal") {
          window.location.replace(chk.redirectUrl || (typeof getLoginPage === "function" ? getLoginPage() : "index.html"));
          return;
        }
        if (chk.reason === "missing") {
          window.location.replace(typeof getLoginPage === "function" ? getLoginPage() : "index.html");
          return;
        }
        if (["other_device", "account_switched", "disabled"].includes(chk.reason)) {
          signOutAndGoLogin(chk.reason, false);
        } else {
          signOutAndGoLogin("", false);
        }
      }
    } catch (e) {}
  };

  _dashSessionTimer = setInterval(verifySingleDevice, 8000);
  window.addEventListener("focus", verifySingleDevice);
  window.addEventListener("online", verifySingleDevice);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) verifySingleDevice();
  });
}

var _dashNotifTimer = null;

function goToPortalOverview() {
  return portalShell.overview();
}

function initDashUI(user, apps, onSelectAppCallback) {
  dashCurrentUser = user;
  dashSearchApps = apps || [];
  dashOnSelectApp = onSelectAppCallback || null;

  if (user) {
    try {
      sessionStorage.setItem("pigem_user_cache", JSON.stringify({
        email: user.email || ("@" + (user.username || "")),
        role: user.role
      }));
      if (user.id && typeof SESSION_KEY !== "undefined") {
        var curTok = sessionStorage.getItem(SESSION_TOKEN_KEY) || localStorage.getItem(SESSION_TOKEN_KEY) || user.session_token || "";
        sessionStorage.setItem(SESSION_KEY, user.id);
        if (curTok) sessionStorage.setItem(SESSION_TOKEN_KEY, curTok);
        if (user.role) {
          sessionStorage.setItem(SESSION_KEY + "_role", String(user.role).toLowerCase());
          if (typeof getRoleSessionKey === "function") {
            var rKey = getRoleSessionKey(user.role);
            localStorage.setItem(rKey, user.id);
            if (curTok) localStorage.setItem(rKey + "_tok", curTok);
          }
        }
      }
    } catch (e) {}
  }

  var splash = document.getElementById("splash");
  if (splash) {
    splash.classList.add("hide");
  }

  var topNameEl = document.getElementById("top-user-name");
  if (topNameEl && user) {
    topNameEl.textContent = user.full_name || user.username || "My Profile";
  }

  renderAvatarBtn(user);
  renderProfileDrawer(user);
  refreshNotifBell(user);
  portalShell?.headerMenus.renderSearch();
  updateOverviewOnlyVisibility(true);
  startDashSecurityWatchers();

  if (_dashNotifTimer) clearInterval(_dashNotifTimer);
  _dashNotifTimer = setInterval(function () {
    if (dashCurrentUser && !document.hidden && !_dashSessionRedirecting) {
      refreshNotifBell(dashCurrentUser);
    }
  }, 10000);
}

function updateOverviewOnlyVisibility() {
  closeAccountWorkspace();
  portalShell?.sync();
  var notifBtn = document.getElementById("notif-btn");
  if (notifBtn) {
    notifBtn.classList.remove("overview-hidden");
  }
  var avatarBtn = document.getElementById("avatar-btn");
  if (avatarBtn) {
    avatarBtn.classList.remove("overview-hidden");
  }
}

function updateDashSearchApps(apps) {
  dashSearchApps = apps || [];
  portalShell?.headerMenus.renderSearch();
}

function setThemeMode(mode) {
  writeSaved("pigem_theme", mode);
  applyTheme(mode);
  loadPageImages();
  document.querySelectorAll("[data-theme-btn]").forEach(function (button) {
    button.setAttribute("aria-pressed", String(button.dataset.themeBtn === mode));
  });
}

function getPortalSearchGroups(query) {
  const matches = (...values) => values.join(" ").toLowerCase().includes(query);
  const destinations = Array.from(document.querySelectorAll(".dash-side [data-nav-target]"), control => ({
    title: control.dataset.navLabel || control.querySelector(".portal-nav-label")?.textContent.trim(),
    select: trigger => {
      if (control.matches(".dash-settings")) {
        toggleProfileDrawer(trigger, "settings");
      } else {
        control.click();
        if (control.tagName === "BUTTON") {
          document.getElementById("main-content")?.focus({ preventScroll: true });
          window.scrollTo(0, 0);
        }
      }
    }
  })).filter(item => item.title && matches(item.title)).slice(0, 6);
  const groups = [{ label: "Sections", items: destinations }];
  if (!dashCurrentUser || !dashOnSelectApp) return groups;

  const role = dashCurrentUser.role;
  const applications = dashSearchApps.filter(app =>
    app?.id && matches(app.reference_no || app.ref_no, app.full_name, app.status) &&
    (role !== "agent" || ["queue", "myqueue", "claimed", "encoding", "correction", "approved", "rejected"]
      .some(branch => isAppVisibleInAgentQueue(app, branch)))
  ).slice(0, 6).map(app => ({
    title: [app.reference_no || app.ref_no, app.full_name].filter(Boolean).join(" · "),
    detail: app.status,
    select: () => dashOnSelectApp(app.id)
  }));
  groups.push({ label: "Applications", items: applications });

  if (role === "admin" && typeof getAdminHeaderAccounts === "function") {
    groups.push({ label: "Accounts", items: getAdminHeaderAccounts(matches) });
  }
  if (role === "manager" && typeof getManagerHeaderAgents === "function") {
    groups.push({ label: "Agent accounts", items: getManagerHeaderAgents(matches) });
  }
  return groups;
}

function autoLinkUrls(text) {
  var escaped = escapeHtml(text || "");
  return escaped.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" style="color:var(--red); text-decoration:underline; word-break:break-all;">$1</a>');
}

async function refreshNotifBell(user) {
  if (!user) return;
  if (dashNotifPending) return dashNotifPending;
  dashNotifPending = loadDashNotifications(user).then(function () {
    dashNotifState = "ready";
  }, function () {
    dashNotifState = "error";
  }).finally(function () {
    dashNotifPending = null;
    renderNotifBellState();
  });
  return dashNotifPending;
}

async function loadDashNotifications(user) {
  var list = await dbListNotifications(user, user.role);
  var localReadMap = (typeof getLocalReadNotifMap === "function") ? getLocalReadNotifMap(user) : {};

  if (user.role === "manager") {
    var notified = new Set(list.filter(function (item) {
      return /^New (Application|personal-link application)/i.test(item.title || "");
    }).map(function (item) { return String(item.target_id); }));
    var cutoff = Date.now() - 7 * 86400000;
    dashSearchApps.filter(function (app) {
      return app.agent_link_code && new Date(app.created_at).getTime() >= cutoff && !notified.has(String(app.id));
    }).slice(0, 20).forEach(function (app) {
      var id = "referral-" + app.id;
      list.push({ id: id, title: "New personal-link application " + (app.reference_no || app.ref_no),
        message: "An application was received through an agent link.", target_tab: "tab-app-all",
        target_id: app.id, created_at: app.created_at, is_read: Boolean(localReadMap[id]) });
    });
    list.sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); });
  }

  if (user.role === "admin" && typeof checkApiHealth === "function") {
    try {
      var health = await checkApiHealth();
      if (health && Array.isArray(health.services)) {
        for (var hIdx = 0; hIdx < health.services.length; hIdx++) {
          var svc = health.services[hIdx];
          if (svc && !svc.online) {
            var sysNotifId = "sys-api-" + hIdx;
            list.unshift({
              id: sysNotifId,
              title: "API Reminder: " + (svc.name || "Service") + " Not Configured / Offline",
              message: svc.detail || "Review API keys and Vercel environment configuration in the APIs section.",
              target_tab: "tab-apis",
              target_id: svc.name || "",
              is_read: Boolean(localReadMap[sysNotifId]),
              created_at: new Date().toISOString()
            });
          }
        }
      }
    } catch (e) {}
  }

  dashNotifItems = list || [];
}

var _expandedNotifIndex = -1;
let notificationPage = 0;
const notificationPageSize = 10;
let notificationSearch = "";
let notificationFilter = "";

function notificationCategory(item) {
  if (item.event_key?.startsWith("announcement:")) return "Announcement";
  if (item.target_id && (item.target_tab === "tab-apps" || item.title?.startsWith("Application"))) return "Application";
  return "Account and system";
}

function filterNotifications() {
  notificationSearch = document.getElementById("notification-search").value;
  notificationFilter = document.getElementById("notification-filter").value;
  notificationPage = 0;
  renderNotifBellState();
  document.getElementById("notification-search").focus();
}

function changeNotificationPage(step) {
  notificationPage += step;
  renderNotifBellState();
  document.querySelector("#notif-list [data-notification-page='" + step + "']:not(:disabled)")?.focus();
}

function applicationNotificationBadge(item) {
  if (!item.target_id || item.target_tab !== "tab-apps") return "";
  const match = /^Application (Approved|Rejected|Encoding)(?:\s|$)/.exec(item.title || "");
  if (match) return statusBadge(match[1]);
  return /^Update Needed for Application\b/.test(item.title || "") ? statusBadge("Needs Correction") : "";
}

function renderNotifBellState() {
  var countEl = document.getElementById("notif-count");
  var bodyEl = document.getElementById("notif-list");
  var unreadCount = 0;
  for (var u = 0; u < dashNotifItems.length; u++) {
    if (!dashNotifItems[u].is_read) unreadCount++;
  }
  if (countEl) {
    countEl.textContent = unreadCount;
    countEl.classList.toggle("hidden", unreadCount === 0);
  }
  renderNotificationPreview(unreadCount);
  if (bodyEl) {
    if (dashNotifItems.length === 0) {
      const message = {loading: "Loading notifications…", error: "Could not load notifications.", ready: "No notifications yet."}[dashNotifState] || "No notifications yet.";
      const empty = '<p class="muted small">' + message + '</p>';
      if (bodyEl.notificationMarkup !== empty) {
        bodyEl.notificationMarkup = empty;
        bodyEl.innerHTML = empty;
      }
    } else {
      var h = '<div class="content-editor-grid"><label>Search notifications<input id="notification-search" type="search" value="' +
        escapeHtml(notificationSearch) + '" onchange="filterNotifications()"></label><label>Category<select id="notification-filter" onchange="filterNotifications()">' +
        ["", "Unread", "Application", "Announcement", "Account and system"].map(value => '<option' +
          (value === notificationFilter ? ' selected' : '') + ' value="' + value + '">' + (value || "All categories") + '</option>').join("") + '</select></label></div>';
      const query = notificationSearch.trim().toLowerCase();
      const matching = dashNotifItems.map((item,index) => ({item,index})).filter(({item}) =>
        (!query || ((item.title || "") + " " + (item.message || "")).toLowerCase().includes(query)) &&
        (!notificationFilter || (notificationFilter === "Unread" ? !item.is_read : notificationCategory(item) === notificationFilter)));
      if (!matching.length) h += '<p class="muted" role="status">No notifications match these filters.</p>';
      if (unreadCount > 0) {
        h += '<div style="display:flex; justify-content:space-between; align-items:center; padding:0 2px 10px; margin-bottom:6px; border-bottom:1px solid var(--line); font-size:12px;">' +
          '<span class="muted"><b>' + unreadCount + '</b> unread notification' + (unreadCount === 1 ? '' : 's') + '</span>' +
          '<button type="button" class="link-btn" style="font-size:12px;" onclick="markAllDashNotificationsRead()">Mark all as read</button>' +
        '</div>';
      }
      const pages = Math.max(1, Math.ceil(matching.length / notificationPageSize));
      notificationPage = Math.min(pages - 1, Math.max(0, notificationPage));
      const start = notificationPage * notificationPageSize;
      for (const {item:n, index:i} of matching.slice(start, start + notificationPageSize)) {
        var isUnread = !n.is_read;
        if (dashCurrentUser?.role === "customer") {
          h += '<button type="button" class="portal-panel-action notif-item-clickable' + (isUnread ? ' notif-unread' : '') +
            '" data-customer-notification="' + i + '" onclick="onNotificationItemClick(' + i + ', true, this)"><strong>' + escapeHtml(n.title || "Notification") +
            '</strong>' + applicationNotificationBadge(n) + '<small>' + escapeHtml(formatDate(n.created_at)) + (isUnread ? ' · Unread' : '') +
            '</small><span>' + notificationCategory(n) + ' · View notification</span></button>';
          continue;
        }
        var isExpanded = (_expandedNotifIndex === i);
        h += '<div class="notif-item-clickable' + (isUnread ? ' notif-unread' : '') + '" onclick="onNotificationItemClick(' + i + ', false)">' +
          '<div style="display:flex; align-items:flex-start; justify-content:space-between; gap:8px; margin-bottom:3px;">' +
            '<b style="font-size:13px; color:var(--text);">' + escapeHtml(staffNotificationText(n.title)) + '</b>' +
            (isUnread ? '<span class="notif-unread-dot" title="Unread"></span>' : '<span class="muted" style="font-size:10.5px;">Read</span>') +
          '</div>' +
          '<div style="line-height:1.5; font-size:12.5px; color:var(--muted);' + (isExpanded ? ' white-space:pre-wrap; color:var(--text); margin-top:4px; padding:8px 10px; background:var(--soft); border-radius:6px;' : '') + '">' + autoLinkUrls(staffNotificationText(n.message)) + '</div>' + applicationNotificationBadge(n) +
          '<div class="muted" style="font-size:11px; margin-top:6px; display:flex; justify-content:space-between; align-items:center; gap:8px;">' +
            '<span>' + notificationCategory(n) + ' · ' + formatDate(n.created_at) + '</span>' +
            '<span style="display:inline-flex; gap:10px; align-items:center;">' +
              '<button type="button" class="link-btn" style="font-size:11.5px; font-weight:700;" onclick="event.stopPropagation(); onNotificationItemClick(' + i + ', false)">' + (isExpanded ? 'Hide Details' : 'View') + '</button>' +
              '<button type="button" class="link-btn" style="font-size:11.5px; font-weight:700; color:var(--red);" onclick="event.stopPropagation(); onNotificationItemClick(' + i + ', true)">Go to Record &rarr;</button>' +
            '</span>' +
          '</div>' +
          '</div>';
      }
      if (pages > 1) {
        h += '<div class="application-pager"><p role="status">Page ' + (notificationPage + 1) + ' of ' + pages +
          '</p><div class="row"><button type="button" data-notification-page="-1" class="btn btn-outline btn-sm" onclick="changeNotificationPage(-1)"' +
          (notificationPage === 0 ? ' disabled' : '') + '>Previous</button>' +
          '<button type="button" data-notification-page="1" class="btn btn-outline btn-sm" onclick="changeNotificationPage(1)"' +
          (notificationPage === pages - 1 ? ' disabled' : '') + '>Next</button></div></div>';
      }
      if (bodyEl.notificationMarkup !== h) {
        bodyEl.notificationMarkup = h;
        bodyEl.innerHTML = h;
      }
    }
  }
}

function renderNotificationPreview(unreadCount) {
  var bell = document.getElementById("notif-btn");
  var preview = document.getElementById("portal-notification-list");
  if (!preview || !bell) return;
  bell.setAttribute("aria-label", unreadCount ? "Notifications, " + unreadCount + " unread" : "Notifications");
  document.getElementById("portal-notification-unread").textContent = unreadCount ? unreadCount + " unread" : "";
  var markAll = document.getElementById("portal-notification-read");
  var viewAll = document.getElementById("portal-notification-all");
  if (unreadCount === 0 && document.activeElement === markAll) viewAll.focus();
  markAll.hidden = unreadCount === 0;
  var focusedId = preview.contains(document.activeElement) ? document.activeElement.dataset.notificationId : null;
  var html = dashNotifItems.slice(0, 5).map(function (item, index) {
    var date = item.created_at ? '<small>' + escapeHtml(formatDate(item.created_at)) + '</small>' : '';
    var data = ' data-notification-index="' + index + '" data-notification-id="' + escapeHtml(String(item.id ?? index)) + '"';
    return '<div class="portal-notification-item"><button type="button" class="portal-panel-action"' + data + '>' +
      '<strong>' + (!item.is_read ? '<span class="portal-unread-dot" aria-label="Unread"></span>' : '') +
      escapeHtml(staffNotificationText(item.title) || "Notification") + '</strong>' + applicationNotificationBadge(item) +
      (item.message ? '<span>' + escapeHtml(staffNotificationText(item.message)) + '</span>' : '') + date + '</button>' +
      (!item.is_read ? '<button type="button" class="link-btn portal-mark-read" data-mark-read' + data + '>Mark as read</button>' : '') + '</div>';
  }).join("");
  if (!html) {
    var note = {
      loading: "Loading notifications…", ready: "No notifications yet.", error: "Notifications are unavailable. Try again shortly."
    }[dashNotifState];
    html = '<p class="portal-header-note" role="status">' + note + '</p>';
  }
  if (preview.innerHTML === html) return;
  preview.innerHTML = html;
  if (focusedId != null) {
    var match = Array.from(preview.querySelectorAll("button")).find(button => button.dataset.notificationId === focusedId);
    (match || viewAll).focus({ preventScroll: true });
  }
}

async function markAllDashNotificationsRead() {
  for (var i = 0; i < dashNotifItems.length; i++) {
    dashNotifItems[i].is_read = true;
    if (dashNotifItems[i].id && /^(sys-api-|referral-)/.test(String(dashNotifItems[i].id)) && typeof dbMarkNotificationRead === "function") {
      await dbMarkNotificationRead(dashNotifItems[i].id, dashCurrentUser);
    }
  }
  if (typeof dbMarkAllNotificationsRead === "function") {
    await dbMarkAllNotificationsRead(dashCurrentUser);
  }
  renderNotifBellState();
}

function onNotificationItemClick(index, navigateOut, opener) {
  var item = dashNotifItems[index];
  if (!item) return;

  item.is_read = true;
  if (item.id != null && typeof dbMarkNotificationRead === "function") {
    dbMarkNotificationRead(item.id, dashCurrentUser);
  }
  _expandedNotifIndex = (_expandedNotifIndex === index && !navigateOut) ? -1 : index;
  renderNotifBellState();

  if (dashCurrentUser?.role === "customer") {
    if (navigateOut) showCustomerNotificationDetail(item, opener ?
      document.querySelector('[data-customer-notification="' + index + '"]') : null);
    return;
  }

  if (!navigateOut) {
    return;
  }

  closeAccountWorkspace();
  portalShell.sync();

  var targetTab = item.target_tab || "";
  var targetId = item.target_id || "";
  var titleLow = String(item.title || "").toLowerCase();
  var msgLow = String(item.message || "").toLowerCase();
  var combinedLow = titleLow + " " + msgLow;
  var role = (dashCurrentUser && dashCurrentUser.role) ? String(dashCurrentUser.role).toLowerCase() : "";

  if (!targetId && dashSearchApps && dashSearchApps.length) {
    for (var i = 0; i < dashSearchApps.length; i++) {
      var ref = String(dashSearchApps[i].reference_no || dashSearchApps[i].ref_no || "").toLowerCase();
      if (ref && combinedLow.indexOf(ref) !== -1) {
        targetId = dashSearchApps[i].id;
        break;
      }
    }
  }

  if (!targetTab) {
    if (titleLow.indexOf("password reset") !== -1) {
      targetTab = "tab-accounts";
      if (!targetId) targetId = "reset";
    } else if (titleLow.indexOf("api") !== -1) {
      targetTab = role === "admin" ? "tab-apis" : "tab-overview";
    } else if (titleLow.indexOf("screening") !== -1) {
      if (role === "admin") targetTab = "tab-ai";
      else if (role === "manager") targetTab = "tab-app-all";
      else if (role === "agent") targetTab = "tab-queue";
      else targetTab = "tab-overview";
    } else if (titleLow.indexOf("maintenance") !== -1 || titleLow.indexOf("website") !== -1) {
      if (role === "admin") targetTab = "tab-maintenance";
      else if (role === "manager") targetTab = "cms-announcements";
      else targetTab = "tab-overview";
    } else if (targetId || titleLow.indexOf("application") !== -1 || titleLow.indexOf("correction") !== -1 || titleLow.indexOf("update") !== -1) {
      if (role === "agent") targetTab = "tab-queue";
      else if (role === "manager") targetTab = "tab-app-all";
      else if (role === "customer") targetTab = "tab-apps";
    }
  }

  if (targetTab && typeof window.openDashTabById === "function") {
    window.openDashTabById(targetTab, targetId);
    return;
  }
  if (targetTab) {
    var navBtn = document.querySelector('[data-tab="' + targetTab + '"], [data-nav-target="' + String(targetTab).replace(/^tab-/, "") + '"]');
    if (navBtn) {
      navBtn.click();
    }
  }
  if (targetId && typeof dashOnSelectApp === "function") {
    dashOnSelectApp(targetId);
  }
}

function toggleNotifModal() {
  toggleProfileDrawer(document.getElementById("notif-btn"), "notifications");
  if (dashCurrentUser) refreshNotifBell(dashCurrentUser);
}

function getInitials(name) {
  var parts = (String(name || "").trim() || "U").split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  return parts[0].slice(0, 2).toUpperCase();
}

function directoryAvatar(user, name) {
  const photo = String(user.avatar_url || "");
  const isImageUpload = /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(photo);
  return '<span class="directory-avatar" aria-hidden="true">' + escapeHtml(getInitials(name)) +
    (isImageUpload ? '<img src="' + photo + '" alt="" loading="lazy" onerror="this.remove()">' : '') + '</span>';
}

function renderAvatarBtn(user) {
  var btn = document.getElementById("avatar-btn");
  if (!btn || !user) return;
  var menuName = document.getElementById("portal-account-name");
  if (menuName) menuName.textContent = user.full_name || user.username || "Account";
  if (user.avatar_url) {
    btn.innerHTML = '<img src="' + escapeHtml(user.avatar_url) + '" alt="" />';
  } else {
    btn.textContent = getInitials(user.full_name || user.username || user.email || "U");
  }
}

function toggleProfileDrawer(trigger, section = "settings") {
  const workspace = document.getElementById("profile-drawer");
  if (!workspace || !dashCurrentUser) return;
  portalShell.headerMenus.close();
  portalShell.closePhone(false);
  portalShell.closeFlyout();
  if (!workspace.dataset.bound) {
    workspace.dataset.bound = "true";
    workspace.querySelectorAll("[data-account-section]").forEach(button => {
      button.onclick = () => toggleProfileDrawer(button, button.dataset.accountSection);
    });
  }
  if (workspace.querySelector("#profile-drawer-body").dataset.renderedUser !== String(dashCurrentUser.id || dashCurrentUser.email || "1")) {
    renderProfileDrawer(dashCurrentUser);
  }
  if (workspace.dataset.section === "password" && section !== "password") clearAccountPasswordInputs(workspace);
  // Consolidated section: "settings" now includes contact verification, notifications & appearance
  workspace.dataset.section = section;
  workspace.classList.remove("hidden");
  workspace.parentElement.classList.add("account-workspace-open");
  workspace.querySelectorAll("[data-account-section]").forEach(button => {
    if (button.dataset.accountSection === section) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  reflectAccountSection();
  // Load customer channels when settings section opens (includes contact verification)
  if (section === "settings" && dashCurrentUser.role === "customer") loadCustomerChannels();
  portalShell.sync();
  const panel = workspace.querySelector("[data-account-panel]:not([hidden]), #account-notifications:not([hidden])");
  panel?.querySelector("h2, h3")?.focus();
  window.scrollTo(0, 0);
}

function reflectAccountSection() {
  const workspace = document.getElementById("profile-drawer");
  if (!workspace) return;
  const section = workspace.dataset.section || "summary";
  workspace.querySelectorAll("[data-account-panel]").forEach(panel => { panel.hidden = panel.dataset.accountPanel !== section; });
  document.getElementById("account-notifications").hidden = section !== "notifications";
}

function closeAccountWorkspace() {
  const workspace = document.getElementById("profile-drawer");
  if (!workspace || workspace.classList.contains("hidden")) return;
  workspace.classList.add("hidden");
  workspace.parentElement.classList.remove("account-workspace-open");
  clearAccountPasswordInputs(workspace);
}

function clearAccountPasswordInputs(workspace) {
  for (const input of workspace.querySelectorAll("[data-pw-field]")) {
    input.value = "";
    if (input.type === "text") input.parentElement.querySelector(".pw-eye")?.click();
    clearFieldError(input);
  }
  if (document.getElementById("prof-pw-msg")) hideMsg("prof-pw-msg");
}

function renderProfileDrawer(user) {
  var box = document.getElementById("profile-drawer-body");
  if (!box || !user) return;
  box.setAttribute("data-rendered-user", String(user.id || user.email || "1"));
  var savedTheme = readSaved("pigem_theme", "light");
  var avatarHtml = user.avatar_url
    ? '<img class="profile-avatar" src="' + escapeHtml(user.avatar_url) + '" alt="" />'
    : '<span class="profile-avatar" aria-hidden="true">' + escapeHtml(getInitials(user.full_name || user.username)) + '</span>';
  var name = escapeHtml(user.full_name || user.username || user.email || "Account");
  var role = escapeHtml(user.role || "");
  var themes = [["light", "Light"], ["dark", "Dark"], ["device", "Device"]];
  var themeButtons = themes.map(function (option) {
    var mode = option[0];
    return '<button type="button" data-theme-btn="' + mode + '" aria-pressed="' + (savedTheme === mode) +
      '" class="btn btn-sm btn-selection" onclick="setThemeMode(this.dataset.themeBtn)">' + option[1] + '</button>';
  }).join("");

  var pwSection = '<div class="card account-panel" data-account-panel="password">' +
        '<h3 tabindex="-1">Change Password</h3>' +
        '<div id="prof-pw-msg" class="msg" role="status"></div>' +
        '<div class="field"><label for="prof-pw-current">Current Password</label><input id="prof-pw-current" type="password" autocomplete="current-password" required placeholder="Enter current password" /></div>' +
        '<div class="field"><label for="prof-pw-new">New Password</label><input id="prof-pw-new" type="password" autocomplete="new-password" required data-pw-check="1" placeholder="Strong new password" /></div>' +
        '<div class="field"><label for="prof-pw-confirm">Confirm New Password</label><input id="prof-pw-confirm" type="password" autocomplete="new-password" required placeholder="Enter new password again"></div>' +
        '<button id="prof-pw-save" type="button" class="btn btn-primary btn-sm" onclick="confirmDirectProfilePassword()">Update Password</button>' +
      '</div>';

  // Consolidated settings panel for customers: Contact Verification, Notifications & Appearance
  var settingsPanel = "";
  if (user.role === "customer" && typeof customerChannelSettings === "function") {
    var channelSettings = customerChannelSettings();
    // Extract the inner content from the communication panel and merge with appearance
    var channelContent = channelSettings.replace(/^<section[^>]*>/, "").replace(/<\/section>$/, "");
    settingsPanel = '<section class="card account-panel" data-account-panel="settings">' +
      '<h3 tabindex="-1">Contact Verification, Notifications &amp; Appearance</h3>' +
      channelContent +
      '<h3 id="profile-appearance" tabindex="-1" style="margin-top:24px">Appearance</h3>' +
      '<div class="profile-themes" role="group" aria-labelledby="profile-appearance">' + themeButtons + '</div>' +
    '</section>';
  } else {
    settingsPanel = '<section class="card account-panel" data-account-panel="settings">' +
      '<h3 id="profile-appearance" tabindex="-1">Appearance</h3>' +
      '<div class="profile-themes" role="group" aria-labelledby="profile-appearance">' + themeButtons + '</div>' +
    '</section>';
  }

  box.innerHTML =
    '<section class="card account-panel" data-account-panel="summary"><h2 tabindex="-1">My Profile</h2><div class="profile-summary">' + avatarHtml +
      '<div class="profile-identity">' +
        '<strong>' + name + '</strong>' +
        (user.username ? '<p class="small muted">@' + escapeHtml(user.username) + '</p>' : '') +
        (user.email ? '<p class="small muted">' + escapeHtml(user.email) + '</p>' : '') +
        '<p class="profile-role">' + role + '</p>' +
        (user.intro ? '<p class="small">' + escapeHtml(user.intro) + '</p>' : '') +
      '</div>' +
    '</div></section>' +

    settingsPanel +

    '<section class="card account-panel" data-account-panel="personal">' +
      '<h3 tabindex="-1">Personal Information</h3><p class="muted small">Your account role and sign-in email are shown in My Profile.</p>' +
      '<div id="prof-msg" class="msg" role="status"></div>' +
      '<div class="field"><label for="prof-name">Display Name</label><input id="prof-name" type="text" value="' + escapeHtml(user.full_name || "") + '" /></div>' +
      '<div class="field"><label for="prof-username">Username</label><input id="prof-username" type="text" minlength="3" maxlength="30" value="' + escapeHtml(user.username || "") + '" placeholder="username" /></div>' +
      '<div class="field"><label for="prof-intro">' + (user.role === "customer" ? "Short Bio" : "Short Bio / Role Note") + '</label><input id="prof-intro" type="text" value="' + escapeHtml(user.intro || "") + '" placeholder="' + (user.role === "customer" ? "Add a short bio or note" : "e.g. Senior Fiber Verification Agent") + '" /></div>' +
      '<div class="field"><label for="prof-photo">Profile Photo</label><input id="prof-photo" type="file" accept="image/*" onchange="onProfilePhotoPick(this)" /></div>' +
      '<button type="button" class="btn btn-primary btn-sm" onclick="saveProfileChanges()">Save Profile</button>' +
    '</section>' +

    pwSection;
  if (typeof initPasswordEyeToggles === "function") initPasswordEyeToggles(box);
  box.querySelectorAll(".pw-eye").forEach(button => {
    const input = button.parentElement.querySelector("input");
    const label = box.querySelector('label[for="' + input.id + '"]').textContent;
    button.setAttribute("aria-label", "Show " + label.toLowerCase());
    button.setAttribute("aria-controls", input.id);
    button.addEventListener("click", () => button.setAttribute("aria-label",
      (input.type === "text" ? "Hide " : "Show ") + label.toLowerCase()));
  });
  const newPassword = box.querySelector("#prof-pw-new");
  const confirmation = box.querySelector("#prof-pw-confirm");
  [newPassword, confirmation].forEach(input => {
    input.addEventListener("input", () => validatePasswordConfirmation(newPassword, confirmation));
  });
  reflectAccountSection();
}

var pendingAvatarDataUrl = "";

function onProfilePhotoPick(inputEl) {
  var file = inputEl.files && inputEl.files[0];
  if (!file) return;
  var reader = new FileReader();
  reader.onload = function () {
    pendingAvatarDataUrl = reader.result;
  };
  reader.readAsDataURL(file);
}

async function saveProfileChanges() {
  if (!dashCurrentUser) return;
  hideMsg("prof-msg");
  var newName = document.getElementById("prof-name").value.trim() || dashCurrentUser.full_name;
  var usernameEl = document.getElementById("prof-username");
  var newUsername = usernameEl ? usernameEl.value.trim().replace(/^@/, "") : (dashCurrentUser.username || "");
  var newIntro = document.getElementById("prof-intro").value.trim();

  var changes = {
    full_name: newName,
    intro: newIntro
  };
  if (newUsername) {
    changes.username = newUsername;
  }
  if (pendingAvatarDataUrl) {
    changes.avatar_url = pendingAvatarDataUrl;
  }

  try {
    var updated = (typeof dbUpdateMyProfile === "function")
      ? await dbUpdateMyProfile(dashCurrentUser.id, changes)
      : null;
    dashCurrentUser = Object.assign({}, dashCurrentUser, changes, updated || {});
    try {
      sessionStorage.setItem("pigem_user_cache", JSON.stringify({ user: dashCurrentUser, ts: Date.now() }));
    } catch (e) {}
    pendingAvatarDataUrl = "";
    renderAvatarBtn(dashCurrentUser);
    renderProfileDrawer(dashCurrentUser);
    var nameLabel = document.getElementById("top-user-name");
    if (nameLabel) nameLabel.textContent = dashCurrentUser.full_name;
    showMsg("prof-msg", "ok", "Profile updated!");
  } catch (err) {
    showMsg("prof-msg", "error", err.message || "Could not update profile.");
  }
}

async function sendProfilePwOtp() {
  if (!dashCurrentUser) return;
  try {
    var code = await dbStartPasswordReset(dashCurrentUser.email);
    await apiSendOtpEmail(dashCurrentUser.email, code, "Password Change Verification");
    document.getElementById("prof-pw-step2").classList.remove("hidden");
    showMsg("prof-pw-msg", "info", "Verification code sent to your email. Please check your inbox or spam folder.");
  } catch (err) {
    showMsg("prof-pw-msg", "error", err.message);
  }
}

async function confirmDirectProfilePassword() {
  if (!dashCurrentUser) return;
  const submit = document.getElementById("prof-pw-save");
  if (submit?.disabled) return;
  hideMsg("prof-pw-msg");
  if (typeof clearFieldError === "function") {
    clearFieldError("prof-pw-current");
    clearFieldError("prof-pw-new");
  }
  var curEl = document.getElementById("prof-pw-current");
  var newEl = document.getElementById("prof-pw-new");
  var curPw = curEl ? curEl.value : "";
  var newPw = newEl ? newEl.value : "";
  var confirmEl = document.getElementById("prof-pw-confirm");
  const matches = validatePasswordConfirmation(newEl, confirmEl);
  if (!curPw) {
    if (typeof setFieldError === "function") setFieldError("prof-pw-current", "Please enter your current password.");
    else showMsg("prof-pw-msg", "error", "Please enter your current password.");
    return;
  }
  if (typeof isStrongPassword === "function" && !isStrongPassword(newPw)) {
    if (typeof setFieldError === "function") setFieldError("prof-pw-new", "Password must be at least 8 characters with uppercase, lowercase, number, and special symbol.");
    else showMsg("prof-pw-msg", "error", "New password must be at least 8 characters with uppercase, lowercase, number, and special symbol.");
    return;
  }
  if (!confirmEl.value) {
    setFieldError(confirmEl, "Please confirm your new password.");
    confirmEl.focus();
    return;
  }
  if (!matches) {
    confirmEl.focus();
    return;
  }
  try {
    if (submit) submit.disabled = true;
    await dbChangeStaffPasswordDirect(dashCurrentUser.id, curPw, newPw);
    if (curEl) curEl.value = "";
    if (newEl) newEl.value = "";
    if (confirmEl) confirmEl.value = "";
    showMsg("prof-pw-msg", "ok", "Password updated successfully.");
  } catch (err) {
    var errMsg = err.message || "Could not update password.";
    if (typeof setFieldError === "function" && errMsg.toLowerCase().indexOf("current password") !== -1) {
      setFieldError("prof-pw-current", errMsg);
    } else if (typeof setFieldError === "function" && errMsg.toLowerCase().indexOf("reuse") !== -1) {
      setFieldError("prof-pw-new", errMsg);
    } else {
      showMsg("prof-pw-msg", "error", errMsg);
    }
  } finally {
    if (submit) submit.disabled = false;
  }
}

async function confirmProfilePwOtp() {
  if (!dashCurrentUser) return;
  hideMsg("prof-pw-msg");
  if (typeof clearFieldError === "function") {
    clearFieldError("prof-pw-code");
    clearFieldError("prof-pw-new");
  }
  var code = document.getElementById("prof-pw-code").value.trim();
  var newPw = document.getElementById("prof-pw-new").value;
  if (!code || code.length < 6) {
    if (typeof setFieldError === "function") setFieldError("prof-pw-code", "Please enter the 6-digit verification code.");
    return;
  }
  if (typeof isStrongPassword === "function" && !isStrongPassword(newPw)) {
    if (typeof setFieldError === "function") setFieldError("prof-pw-new", "Password must be at least 8 characters with uppercase, lowercase, number, and special symbol.");
    else showMsg("prof-pw-msg", "error", "Password must be at least 8 characters with uppercase, lowercase, number, and special symbol.");
    return;
  }
  try {
    await dbFinishPasswordReset(dashCurrentUser.email, code, newPw);
    document.getElementById("prof-pw-step2").classList.add("hidden");
    showMsg("prof-pw-msg", "ok", "Password updated!");
  } catch (err) {
    var msg = err.message || "Could not update password.";
    if (typeof setFieldError === "function" && msg.toLowerCase().indexOf("code") !== -1) {
      setFieldError("prof-pw-code", msg);
    } else if (typeof setFieldError === "function" && msg.toLowerCase().indexOf("reuse") !== -1) {
      setFieldError("prof-pw-new", msg);
    } else {
      showMsg("prof-pw-msg", "error", msg);
    }
  }
}

function renderPieChart(boxId, slices, centerTitle) {
  var box = document.getElementById(boxId);
  if (!box) return;
  var list = (slices || []).filter(function (s) { return Number(s.value || 0) > 0; });
  var total = 0;
  for (var i = 0; i < (slices || []).length; i++) {
    total += Number(slices[i].value || 0);
  }
  var r = 56;
  var c = 2 * Math.PI * r;
  var circlesHtml = "";
  var offset = 0;

  if (total <= 0) {
    circlesHtml = '<circle cx="78" cy="78" r="' + r + '" fill="none" stroke="#e4e7ec" stroke-width="22"></circle>';
  } else {
    for (var j = 0; j < list.length; j++) {
      var val = Number(list[j].value || 0);
      var dash = (val / total) * c;
      circlesHtml += '<circle cx="78" cy="78" r="' + r + '" fill="none" stroke="' + (list[j].color || "#c8102e") + '" stroke-width="22" ' +
        'stroke-dasharray="' + dash.toFixed(2) + " " + c.toFixed(2) + '" stroke-dashoffset="-' + offset.toFixed(2) + '" ' +
        'transform="rotate(-90 78 78)"></circle>';
      offset += dash;
    }
  }

  var legendHtml = "";
  for (var k = 0; k < (slices || []).length; k++) {
    var sl = slices[k];
    var cnt = Number(sl.value || 0);
    var pct = total > 0 ? Math.round((cnt / total) * 100) : 0;
    legendHtml +=
      '<div class="pie-legend-row">' +
        '<div style="display:flex;align-items:center;gap:8px;min-width:0;">' +
          '<span class="pie-dot" style="background:' + (sl.color || "#c8102e") + ';"></span>' +
          '<span>' + escapeHtml(sl.label) + '</span>' +
        '</div>' +
        '<b>' + cnt + ' <span class="muted" style="font-weight:500;">(' + pct + '%)</span></b>' +
      '</div>';
  }

  box.innerHTML =
    '<div class="pie-wrap">' +
      '<div class="pie-svg-box">' +
        '<svg viewBox="0 0 156 156" width="156" height="156">' + circlesHtml + '</svg>' +
        '<div class="pie-center-label"><b>' + total + '</b><span>' + escapeHtml(centerTitle || "Total") + '</span></div>' +
      '</div>' +
      '<div class="pie-legend">' + legendHtml + '</div>' +
    '</div>';
}

function getOverviewStatusCounts(apps) {
  var counts = { pending: 0, fix: 0, approved: 0, rejected: 0 };
  apps.forEach(function (app) {
    if (app.status === "Needs Correction") counts.fix++;
    else if (["Approved", "Installed"].includes(app.status)) counts.approved++;
    else if (app.status === "Rejected") counts.rejected++;
    else counts.pending++;
  });
  return counts;
}

function getOverviewPlanCounts(apps) {
  var plans = getActivePlans();
  var counts = new Map(plans.map(function (plan) {
    return [String(plan.id), { label: plan.name, value: 0 }];
  }));
  apps.forEach(function (app) {
    var raw = String(app.plan_id || app.plan || app.plan_name || "");
    var plan = plans.find(function (item) {
      return String(item.id) === raw || item.name === raw;
    });
    var key = plan ? String(plan.id) : raw || "Unknown plan";
    if (!counts.has(key)) counts.set(key, { label: app.plan_name || key, value: 0 });
    counts.get(key).value++;
  });
  var colors = ["#c8102e", "#475569", "#2563eb", "#7c3aed", "#15803d"];
  return Array.from(counts.values(), function (row, index) {
    return { ...row, color: colors[index % colors.length] };
  });
}

function renderOverviewIntake(boxId, apps) {
  var keyFormat = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", year: "numeric", month: "numeric", day: "numeric" });
  var labelFormat = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric" });
  var days = new Map();
  var now = Date.now();
  for (var offset = 6; offset >= 0; offset--) {
    var date = new Date(now - offset * 86400000);
    days.set(keyFormat.format(date), { label: labelFormat.format(date), value: 0, color: "#2563eb" });
  }
  apps.forEach(function (app) {
    var date = new Date(app.created_at);
    if (!app.created_at || Number.isNaN(date.getTime())) return;
    var day = days.get(keyFormat.format(date));
    if (day) day.value++;
  });
  renderColumns(boxId, Array.from(days.values()));
}

function renderBars(boxId, rows) {
  var box = document.getElementById(boxId);
  if (!box) return;
  if (!rows.length || rows.every(row => !row.value)) {
    box.innerHTML = '<p class="small muted">No matching values to chart.</p>';
    return;
  }
  var maxVal = 1;
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].value > maxVal) maxVal = rows[i].value;
  }
  var html = '<div class="bars">';
  for (var j = 0; j < rows.length; j++) {
    var r = rows[j];
    var pct = Math.round((r.value / maxVal) * 100);
    var inside = pct >= 30 && r.value > 0;
    html += '<div class="bar-row report-bar-row">' +
      '<span>' + escapeHtml(r.label) + '</span>' +
      '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%">' +
      (inside ? '<b>' + escapeHtml(r.value) + '</b>' : '') + '</div></div>' +
      (inside ? '<span></span>' : '<b>' + escapeHtml(r.value) + '</b>') +
      '</div>';
  }
  html += '</div>';
  box.innerHTML = html;
}

function renderColumns(boxId, cols) {
  var box = document.getElementById(boxId);
  if (!box) return;
  var maxVal = 1;
  for (var i = 0; i < cols.length; i++) {
    if (cols[i].value > maxVal) maxVal = cols[i].value;
  }
  var html = '<div class="columns">';
  for (var j = 0; j < cols.length; j++) {
    var c = cols[j];
    var pct = c.value > 0 ? Math.max(6, Math.round((c.value / maxVal) * 100)) : 0;
    html += '<div class="col">' +
      '<b>' + c.value + '</b>' +
      '<div class="col-bar" aria-hidden="true" style="height:' + pct + '%; background:' + (pct ? c.color || "#c8102e" : "transparent") + '"></div>' +
      '<span>' + escapeHtml(c.label) + '</span>' +
      '</div>';
  }
  html += '</div>';
  box.innerHTML = html;
}


const datedApplicationReports = new Map();
const reportDateTime = new Intl.DateTimeFormat("en-PH", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila"
});

function formatReportDate(value) {
  return overviewDateKey(value) ? reportDateTime.format(new Date(value)) : "-";
}

function datedReportPeriod(state) {
  const input = state[state.period.value];
  return input.validity.valid && input.value ? input.value : input.defaultValue;
}

function reportApplicationStatuses(apps) {
  const counts = new Map();
  apps.forEach(app => {
    const label = app.status || "No status recorded";
    counts.set(label, (counts.get(label) || 0) + 1);
  });
  return Array.from(counts, ([label, value]) => ({label, value, color: "var(--status-" + applicationStatusTone(label) + ")"}));
}

function buildDatedApplicationReport(state) {
  const mode = state.period.value;
  const period = datedReportPeriod(state);
  const status = state.status.value;
  const matched = state.apps.filter(app => overviewDateKey(app.created_at).startsWith(period) &&
    (!status || app.status === status));
  return {
    title: "Applications by date",
    timeframeLabel: period + " · Asia/Manila" + (status ? " · " + status : ""),
    matched,
    slices: reportApplicationStatuses(matched),
    columns: ["Reference No.", "Applicant Name", "Plan", "City", "Assigned Agent", "Status", "Submitted At"],
    rows: matched.map(app => [app.reference_no || app.ref_no || "-", app.full_name || "-",
      app.plan_name || "-", app.city || "-", app.assigned_agent || "Unassigned",
      app.status || "-", formatReportDate(app.created_at)]),
    fileBase: "PIGEM-applications-" + period
  };
}

function renderDatedApplicationReport(boxId, apps) {
  const box = document.getElementById(boxId);
  if (!box) return;
  let state = datedApplicationReports.get(box);
  if (!state) {
    box.innerHTML = '<div class="report-controls"><label>Report period<select data-period>' +
      '<option value="daily">Daily</option><option value="monthly" selected>Monthly</option><option value="yearly">Yearly</option></select></label>' +
      '<label data-date-field>Date<input type="date" data-daily max=""></label>' +
      '<label data-date-field>Month<input type="month" data-monthly max=""></label>' +
      '<label data-date-field>Year<input type="number" min="1900" max="9999" step="1" data-yearly></label>' +
      '<label>Status<select data-status aria-label="Application status"></select></label>' +
      '<label class="check"><input type="checkbox" data-compare> Compare with previous period</label></div>' +
      '<p class="report-total" role="status"></p><p class="small muted" data-comparison hidden></p><div class="dated-report-trend"></div>' +
      '<div class="report-actions"><button type="button" class="btn btn-outline btn-sm" data-table-toggle aria-expanded="false">View Table</button>' +
      '<button type="button" class="btn btn-outline btn-sm" data-export="csv">Export CSV</button>' +
      '<button type="button" class="btn btn-outline btn-sm" data-export="print">Print</button>' +
      '<button type="button" class="btn btn-primary btn-sm" data-export="pdf">Download PDF</button></div>' +
      '<div class="dated-report-results" hidden><div class="table-wrap" tabindex="0" aria-label="Application report table"></div></div>';
    state = Object.fromEntries(["period", "daily", "monthly", "yearly", "status", "compare"].map(key =>
      [key, box.querySelector("[data-" + key + "]")]));
    datedApplicationReports.set(box, state);
    const today = getLocalTodayIso();
    const currentMonth = today.slice(0, 7);
    state.daily.max = today;
    state.monthly.max = currentMonth;
    state.daily.defaultValue = today;
    state.monthly.defaultValue = currentMonth;
    state.yearly.defaultValue = today.slice(0, 4);
    box.addEventListener("change", event => {
      if (Object.values(state).includes(event.target)) updateDatedApplicationReport(box, state);
    });
    const results = box.querySelector(".dated-report-results");
    const toggle = box.querySelector("[data-table-toggle]");
    toggle.onclick = () => {
      results.hidden = !results.hidden;
      toggle.setAttribute("aria-expanded", String(!results.hidden));
      toggle.textContent = results.hidden ? "View Table" : "Hide Table";
      if (!results.hidden) updateDatedApplicationReport(box, state);
    };
    box.querySelectorAll("[data-export]").forEach(button => {
      button.onclick = () => {
        const report = buildDatedApplicationReport(state);
        const action = button.dataset.export;
        if (action === "csv") exportReportToCsv(report.columns, report.rows, report.fileBase + ".csv");
        else exportDashboardReport(report.title, report.timeframeLabel, report.slices,
          report.columns, report.rows, report.fileBase + ".pdf", action === "print");
      };
    });
  }
  state.apps = apps;
  const statuses = [...new Set(apps.map(app => app.status).filter(Boolean))].sort();
  const options = '<option value="">All statuses</option>' + statuses.map(status =>
    '<option value="' + escapeHtml(status) + '">' + escapeHtml(status) + '</option>').join("");
  if (state.options !== options) {
    const current = state.status.value;
    state.status.innerHTML = options;
    state.status.value = statuses.includes(current) ? current : "";
    state.options = options;
  }
  updateDatedApplicationReport(box, state);
}

function updateDatedApplicationReport(box, state) {
  const mode = state.period.value;
  ["daily", "monthly", "yearly"].forEach(key => {
    state[key].parentElement.hidden = key !== mode;
  });
  const report = buildDatedApplicationReport(state);
  box.querySelector(".report-total").textContent = report.rows.length + " matching applications · " + report.timeframeLabel;
  const comparison = box.querySelector("[data-comparison]");
  comparison.hidden = !state.compare.checked;
  if (state.compare.checked) {
    const period = datedReportPeriod(state);
    const previous = mode === "yearly" ? String(Number(period) - 1) :
      mode === "monthly" ? shiftOverviewDate(period + "-01", 0, -1).slice(0, 7) : shiftOverviewDate(period, -1);
    const previousTotal = state.apps.filter(app => overviewDateKey(app.created_at).startsWith(previous) &&
      (!state.status.value || app.status === state.status.value)).length;
    comparison.textContent = previous + ": " + previousTotal + " matching applications. Comparison uses submitted dates and current statuses.";
  }
  renderReportTrend(box.querySelector(".dated-report-trend"), report.matched, mode, datedReportPeriod(state));
  const results = box.querySelector(".dated-report-results");
  if (!results.hidden) renderReportTable(results.querySelector(".table-wrap"), report, -1);
}

function renderReportTrend(box, records, mode, period) {
  if (!records.length) {
    box.innerHTML = '<p class="small muted">No applications match this period and status.</p>';
    return;
  }
  if (mode === "daily") {
    box.replaceChildren();
    return;
  }
  const count = mode === "yearly" ? 12 : new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5, 7)), 0)).getUTCDate();
  const buckets = Array(count).fill(0);
  records.forEach(record => {
    const key = overviewDateKey(record.created_at);
    const index = Number(mode === "yearly" ? key.slice(5, 7) : key.slice(8, 10)) - 1;
    if (index >= 0 && index < count) buckets[index]++;
  });
  const max = Math.max(1, ...buckets);
  const x = index => 22 + index * 556 / Math.max(1, count - 1);
  const y = value => 98 - value * 80 / max;
  const points = buckets.map((value, index) => x(index) + "," + y(value)).join(" ");
  const labels = buckets.map((value, index) =>
    '<li>' + (mode === "yearly" ? new Date(Date.UTC(2020, index, 1)).toLocaleString("en", {month: "short", timeZone: "UTC"}) : index + 1) +
    ': ' + value + '</li>').join("");
  box.innerHTML = '<h3>Applications received by ' + (mode === "yearly" ? "month" : "day") + '</h3>' +
    '<svg viewBox="0 0 600 112" aria-hidden="true"><path d="M22 18V98H578" fill="none" stroke="currentColor" />' +
    '<text x="0" y="22">' + max + '</text><text x="4" y="101">0</text>' +
    '<polyline points="' + points + '" fill="none" stroke="currentColor" stroke-width="2.5" vector-effect="non-scaling-stroke" />' +
    '</svg><div class="row between small muted"><span>' + (mode === "yearly" ? "Jan" : "Day 1") +
    '</span><span>' + (mode === "yearly" ? "Dec" : "Day " + count) + '</span></div>' +
    '<details><summary>Show chart values</summary><ul>' + labels + '</ul></details>';
}

function getLocalTodayIso() {
  return overviewDateKey(Date.now());
}

function getLocalMonthIso() {
  return getLocalTodayIso().slice(0, 7);
}

function getLocalWeekIso() {
  return getIsoWeekString(getLocalTodayIso());
}

function getIsoWeekString(dateKey) {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    return getIsoWeekString(getLocalTodayIso());
  }
  const d = new Date(dateKey + "T00:00:00Z");
  const day = d.getUTCDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  var diff = 4 - day;
  if (diff > 3) diff -= 7; // Sun: 4->-3, Mon: 3, Tue: 2, Wed: 1, Thu: 0, Fri: -1, Sat: -2
  const thursday = new Date(d);
  thursday.setUTCDate(d.getUTCDate() + diff);
  const year = thursday.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(year, 0, 1));
  const firstDay = firstThursday.getUTCDay();
  const firstDiff = (4 - firstDay + 7) % 7; // First Thursday ON OR AFTER Jan 1
  firstThursday.setUTCDate(1 + firstDiff);
  const weekNum = Math.ceil((thursday - firstThursday) / 604800000) + 1;
  return year + "-W" + String(weekNum).padStart(2, "0");
}

function hasIsoWeek53(year) {
  const jan1 = new Date(Date.UTC(year, 0, 1));
  const day = jan1.getUTCDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
  return day === 4 || (day === 3 && isLeap); // Jan 1 is Thursday, or Wednesday in leap year
}

function getIsoWeekRange(weekString) {
  if (!weekString || !/^\d{4}-W\d{2}$/.test(weekString)) return null;
  const year = parseInt(weekString.slice(0, 4), 10);
  const week = parseInt(weekString.slice(6), 10);
  if (week < 1 || week > 53) return null;
  if (week === 53 && !hasIsoWeek53(year)) return null;
  const firstThursday = new Date(Date.UTC(year, 0, 1));
  firstThursday.setUTCDate(1 + ((4 - firstThursday.getUTCDay() + 7) % 7));
  const targetThursday = new Date(firstThursday);
  targetThursday.setUTCDate(firstThursday.getUTCDate() + (week - 1) * 7);
  const monday = new Date(targetThursday);
  monday.setUTCDate(targetThursday.getUTCDate() - 3);
  const sunday = new Date(targetThursday);
  sunday.setUTCDate(targetThursday.getUTCDate() + 3);
  const toIso = d => d.toISOString().slice(0, 10);
  return { start: toIso(monday), end: toIso(sunday), year: year };
}

function validateIsoWeek(weekString) {
  const range = getIsoWeekRange(weekString);
  if (!range) return { valid: false, message: "Invalid week. Year " + (weekString ? weekString.slice(0, 4) : "—") + " does not have week 53." };
  return { valid: true, range: range };
}

function getMaxWeekString() {
  return getLocalWeekIso();
}

function reportYear() {
  const year = document.getElementById("rep-year");
  return year?.validity.valid && /^\d{4}$/.test(year.value) ? year.value : getLocalTodayIso().slice(0, 4);
}

function getReportTimeframeLabel(mode, day, month, week) {
  if (mode === "daily") return "Daily (" + (day || getLocalTodayIso()) + ") · Asia/Manila";
  if (mode === "weekly") {
    const weekStr = week || day || getLocalWeekIso();
    const range = getIsoWeekRange(weekStr);
    if (range) return "Weekly (" + range.start + " to " + range.end + ") · Asia/Manila";
    return "Weekly (" + weekStr + ") · Asia/Manila";
  }
  if (mode === "monthly") return "Monthly (" + (month || getLocalMonthIso()) + ") · Asia/Manila";
  if (mode === "yearly") return "Yearly (" + reportYear() + ") · Asia/Manila";
  return "All dates · Asia/Manila";
}

function matchesReportTimeframeValue(value, mode, day, month, week) {
  if (mode === "all") return true;
  const key = overviewDateKey(value);
  if (!key) return false;
  if (mode === "daily") return key === (day || getLocalTodayIso());
  if (mode === "weekly") {
    const weekStr = week || day || getLocalWeekIso();
    const range = getIsoWeekRange(weekStr);
    if (!range) return false;
    return key >= range.start && key <= range.end;
  }
  if (mode === "monthly") return key.startsWith(month || getLocalMonthIso());
  if (mode === "yearly") return key.startsWith(reportYear());
  return true;
}



window.addEventListener("DOMContentLoaded", function () {
  var splash = document.getElementById("splash");
  if (splash) {
    setTimeout(function () {
      splash.classList.add("hide");
    }, 250);
  }
});

function renderDashReportView(opts) {
  var data = opts.data || {};
  var sumEl = document.getElementById(opts.summaryId);
  if (sumEl) {
    sumEl.innerHTML = '<div><strong>' + (data.rows || []).length + '</strong><span>Matching records</span></div>' +
      '<div><strong>' + escapeHtml(data.title || "Report") + '</strong><span>' +
      escapeHtml(data.timeframeLabel || "All dates") + '</span></div>' +
      (opts.actorLabel ? '<div><strong>' + escapeHtml(opts.actorLabel) + '</strong><span>Generated by</span></div>' : '');
  }

  var pTitle = document.getElementById(opts.pieTitleId);
  var bTitle = document.getElementById(opts.barTitleId);
  if (pTitle) pTitle.textContent = data.pieTitle || "Distribution";
  if (bTitle) bTitle.textContent = data.barTitle || "Breakdown";

  renderPieChart(opts.pieBoxId, data.pieSlices || [], data.pieCenter || "Total");
  renderBars(opts.barBoxId, data.barRows || []);

  var wrap = document.getElementById(opts.tableWrapId);
  if (!wrap) return;
  renderReportTable(wrap, data, opts.badgeColIdx);
}


function renderReportTable(wrap, data, badgeCol, focusIndex) {
  let state = wrap.reportTable;
  if (!state) {
    const controls = document.createElement("div");
    controls.className = "report-table-controls no-print";
    controls.innerHTML = '<label>Search report rows<input type="search"></label>' +
      '<label>Sort by<select data-sort></select></label>' +
      '<label>Rows per page<select data-size><option>10</option><option>25</option><option>50</option></select></label>';
    const pager = document.createElement("div");
    pager.className = "application-pager no-print";
    pager.innerHTML = '<p role="status"></p><div class="report-actions">' +
      '<button type="button" class="btn btn-outline btn-sm">Previous</button>' +
      '<button type="button" class="btn btn-outline btn-sm">Next</button></div>';
    wrap.before(controls);
    wrap.after(pager);
    state = wrap.reportTable = {controls, pager, page: 0};
    const update = (reset = false) => {
      if (reset) state.page = 0;
      renderReportTable(wrap, state.data, state.badgeCol);
    };
    controls.oninput = () => update(true);
    pager.querySelector("button:first-child").onclick = () => { state.page--; update(); };
    pager.querySelector("button:last-child").onclick = () => { state.page++; update(); };
  }
  state.data = data;
  state.badgeCol = badgeCol;
  const columns = data.columns || [];
  const rows = data.rows || [];
  const sort = state.controls.querySelector("[data-sort]");
  const key = JSON.stringify([data.title, data.timeframeLabel]);
  const search = state.controls.querySelector("input");
  if (state.key !== key) {
    sort.innerHTML = '<option value="">Report order</option>' + columns.map((label, index) =>
      '<option value="' + index + '">' + escapeHtml(label) + ' (A–Z)</option>').join("");
    state.key = key;
    state.page = 0;
    search.value = "";
  }
  if (focusIndex != null) {
    search.value = "";
    sort.value = "";
  }
  const query = search.value.trim().toLowerCase();
  const matched = rows.map((row, index) => ({row, index})).filter(({row}) =>
    !query || row.some(value => String(value ?? "").toLowerCase().includes(query)));
  if (sort.value !== "") {
    const col = Number(sort.value);
    matched.sort((a, b) => String(a.row[col] ?? "").localeCompare(String(b.row[col] ?? ""), undefined, {numeric: true}));
  }
  const size = Number(state.controls.querySelector("[data-size]").value);
  const pages = Math.max(1, Math.ceil(matched.length / size));
  if (focusIndex != null) state.page = Math.floor(focusIndex / size);
  state.page = Math.min(pages - 1, Math.max(0, state.page));
  state.pager.querySelector("p").textContent = matched.length + " matching of " + rows.length +
    " report rows · Page " + (state.page + 1) + " of " + pages +
    (query ? " · Exports use report filters and include all report rows." : "");
  state.pager.querySelector("button:first-child").disabled = state.page === 0;
  state.pager.querySelector("button:last-child").disabled = state.page === pages - 1;
  const body = matched.slice(state.page * size, (state.page + 1) * size).map(({row, index}) =>
    '<tr data-report-row="' + index + '">' + row.map((value, i) => {
      const badge = data.badges?.[index];
      const content = /^(?:Application )?Status$/i.test(columns[i]) && applicationStatusTones.has(value) ? statusBadge(value) :
        i === badgeCol && badge ? '<span class="badge ' + escapeHtml(badge) + '">' + escapeHtml(value) + '</span>' :
        escapeHtml(value);
      return '<td>' + content + '</td>';
    }).join("") + '</tr>').join("");
  const html = '<table><thead><tr>' + columns.map(label => '<th scope="col">' + escapeHtml(label) + '</th>').join("") +
    '</tr></thead><tbody>' + (body || '<tr><td colspan="' + Math.max(1, columns.length) +
    '" class="muted">No rows match. Try another date, status, or search term.</td></tr>') + '</tbody></table>';
  if (state.markup !== html) {
    wrap.innerHTML = html;
    state.markup = html;
  }
}



function exportReportToCsv(columns, rows, filename) {
  var safeName = (filename || "PIGEM-report.csv").replace(/[^a-zA-Z0-9._-]/g, "_");
  if (!/\.csv$/i.test(safeName)) safeName += ".csv";
  var csvRows = [(columns || []).map(function (h) { return '"' + String(h || "").replace(/"/g, '""') + '"'; }).join(",")];
  for (var i = 0; i < (rows || []).length; i++) {
    csvRows.push((rows[i] || []).map(function (v) {
      var cell = String(v == null ? "" : v);
      if (/^[\s\uFEFF]*[=+@-]/.test(cell) && cell !== "-") cell = "'" + cell;
      return '"' + cell.replace(/"/g, '""') + '"';
    }).join(","));
  }
  var csvContent = "\uFEFF" + csvRows.join("\r\n");
  try {
    if (window.navigator && typeof window.navigator.msSaveOrOpenBlob === "function") {
      var msBlob = new Blob([csvContent], { type: "application/octet-stream" });
      window.navigator.msSaveOrOpenBlob(msBlob, safeName);
      return;
    }
    var blob = new Blob([csvContent], { type: "application/octet-stream" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.style.display = "none";
    link.href = url;
    link.setAttribute("download", safeName);
    link.setAttribute("target", "_self");
    document.body.appendChild(link);
    link.click();
    setTimeout(function () {
      if (link.parentNode) document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }, 30000);
    if (typeof showAlert === "function") {
      showAlert("CSV Report Downloaded", "Your CSV spreadsheet (<b>" + escapeHtml(safeName) + "</b>) has been generated and downloaded (" + (rows || []).length + " records).", "good");
    }
  } catch (err) {
    var dataUri = "data:application/octet-stream;charset=utf-8," + encodeURIComponent(csvContent);
    var dlLink = document.createElement("a");
    dlLink.href = dataUri;
    dlLink.download = safeName;
    document.body.appendChild(dlLink);
    dlLink.click();
    document.body.removeChild(dlLink);
  }
}

function exportDashboardReport(title, timeframe, slices, columns, rows, filename, print) {
  var metrics = (slices || []).map(function (slice) { return slice.label + " " + slice.value; });
  exportPigemPdf({
    title: title,
    subtitle: (timeframe || "All dates") + " | " + (rows || []).length + " records",
    noteTitle: "Summary", note: metrics.join("  |  "),
    section: "Report details", columns: columns, rows: rows
  }, (filename || "PIGEM-report.pdf").replace(/\.html$/, ".pdf"), print);
}

function printActiveDashboardReport() {
  var data = typeof getAgentReportData === "function" ? getAgentReportData() :
    typeof getMgrReportData === "function" ? getMgrReportData() :
    typeof getActiveReportData === "function" ? getActiveReportData() : null;
  if (data) exportDashboardReport(data.title, data.timeframeLabel, data.pieSlices, data.columns, data.rows, null, true);
}

window.addEventListener("keydown", function (e) {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  if (portalShell?.closeFlyout(true) || portalShell?.closePhone()) return;
  var popBg = document.getElementById("popup-bg");
  if (popBg && popBg.classList.contains("show") && typeof closePopup === "function") {
    closePopup();
    return;
  }
  var agModal = document.getElementById("ag-modal");
  if (agModal && agModal.classList.contains("show") && typeof closeDetailModal === "function") {
    closeDetailModal();
    return;
  }
  var mgrModal = document.getElementById("mgr-modal");
  if (mgrModal && mgrModal.classList.contains("show") && typeof closeMgrModal === "function") {
    closeMgrModal();
    return;
  }
  var notifPanel = document.getElementById("notif-panel");
  if (notifPanel && notifPanel.classList.contains("show") && typeof toggleNotifPanel === "function") {
    toggleNotifPanel();
    return;
  }
});


function staffNotificationText(value) {
  var text = String(value || "");
  if (dashCurrentUser && ["agent", "manager"].includes(dashCurrentUser.role)) {
    text = text.replace(/\b(OpenAI|Dynamsoft|OpenCV|Gemini|FastAPI|OCR|API|AI)\b/gi, "document check");
  }
  return text;
}

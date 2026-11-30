function portalIcon(name) {
  const paths = {
    home: '<path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-7h6v7"/>',
    applications: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 9h6m-6 4h6m-6 4h4"/>',
    reports: '<path d="M4 3v17h17M8 15v2m4-6v6m4-10v10m4-13v13"/>',
    users: '<circle cx="10" cy="8" r="3"/><path d="M3 20v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2M16 5a3 3 0 0 1 0 6m3 3a4 4 0 0 1 2 4v2"/>',
    content: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18m-12 4h7m-7 3h5"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
    tools: '<path d="M11 4a5 5 0 0 0-6 6L2 17a2 2 0 0 0 3 3l7-3a5 5 0 0 0 6-6l-3 3-4-1-1-4 3-3z"/>',
    screening: '<path d="M8 4H4v4m12-4h4v4m0 8v4h-4M4 16v4h4m0-8 3 3 5-6"/>',
    plug: '<path d="M8 3v5m8-5v5M6 8h12v2a6 6 0 0 1-12 0zm6 8v5"/>',
    logs: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h6"/>',
    settings: '<path d="M4 7h16M4 12h16M4 17h16"/><circle cx="8" cy="7" r="2" fill="var(--portal-nav)"/><circle cx="15" cy="12" r="2" fill="var(--portal-nav)"/><circle cx="10" cy="17" r="2" fill="var(--portal-nav)"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    collapse: '<path d="m13 6-6 6 6 6m6-12-6 6 6 6"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-14 5h3m4 0h3"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9m-8 12a2.2 2.2 0 0 0 4 0"/>'
  };
  return '<svg class="portal-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' + paths[name] + '</svg>';
}

function initPortalShell(shell) {
  if (!shell) return null;
  const header = shell.querySelector(".portal-header");
  const rail = shell.querySelector(".dash-side");
  const workspace = shell.querySelector("main");
  const phone = window.matchMedia("(max-width: 760px)");
  const wide = window.matchMedia("(min-width: 1100px)");
  const mouse = window.matchMedia("(hover: hover) and (pointer: fine)");
  const calendar = document.getElementById(shell.dataset.calendar);
  const name = shell.dataset.workspace;
  const customer = name === "Customer";
  const preferenceKey = "pigem_portal_nav_collapsed";
  let compact = null;
  let activeGroup = null;
  let flyout = null;
  let flyoutPinned = false;
  let leaveTimer;
  let phoneOpen = false;
  let phoneGroup = null;
  try {
    const saved = localStorage.getItem(preferenceKey);
    if (saved === "true" || saved === "false") compact = saved === "true";
  } catch {}

  header.innerHTML =
    '<div class="portal-heading">' +
      '<button type="button" class="portal-control portal-menu" aria-label="Open navigation" aria-controls="dash-navigation" aria-expanded="false">' + portalIcon("menu") + '</button>' +
      '<div class="portal-heading-copy"><span class="portal-workspace-name"></span><strong class="portal-current-title"></strong></div>' +
    '</div>' +
    (shell.dataset.search ? '<div class="top-search"><input type="search" oninput="onTopSearchInput(this)"><div id="top-search-results" class="search-drop hidden"></div></div>' : '') +
    '<div class="top-actions">' +
      (calendar ? '<a class="portal-control" href="#' + calendar.id + '" aria-label="Overview calendar" title="Overview calendar">' + portalIcon("calendar") + '</a>' : '') +
      '<button id="notif-btn" type="button" class="portal-control" onclick="toggleNotifModal()" aria-controls="notif-modal" aria-label="Notifications" title="Notifications">' + portalIcon("bell") + '<span id="notif-count" class="badge badge-red hidden">0</span></button>' +
      '<span id="top-user-name" class="topbar-user-pill"></span>' +
      '<button id="avatar-btn" type="button" class="avatar-btn" onclick="toggleProfileDrawer()" aria-controls="profile-drawer" aria-haspopup="dialog" aria-expanded="false" aria-label="Account settings" title="Account settings"></button>' +
    '</div>';
  header.querySelector(".portal-workspace-name").textContent = name + " workspace";
  header.querySelector("#avatar-btn").textContent = name.slice(0, 2).toUpperCase();
  const search = header.querySelector('input[type="search"]');
  if (search) {
    search.placeholder = shell.dataset.search;
    search.setAttribute("aria-label", shell.dataset.search);
  }

  rail.insertAdjacentHTML("afterbegin",
    '<div class="portal-brand-row">' +
      '<a class="brand portal-brand" onclick="return goToPortalOverview()">' +
        '<img data-img="black-logo-white-mode.png" src="/api/assets/black-logo-white-mode.png" alt="">' +
        '<strong>PIGEM</strong>' +
      '</a>' +
      '<button type="button" class="portal-control portal-close-nav" aria-label="Close navigation">' + portalIcon("close") + '</button>' +
    '</div>' +
      '<button type="button" class="portal-collapse" aria-controls="dash-navigation" aria-expanded="true">' +
        portalIcon("collapse") + '<span class="portal-nav-label">Collapse</span>' +
      '</button>');
  const brand = rail.querySelector(".portal-brand");
  brand.setAttribute("aria-label", name + " overview");
  brand.href = customer ? "#main-content" : "#tab-overview";

  const backdrop = document.createElement("div");
  backdrop.className = "dash-side-backdrop no-print";
  backdrop.setAttribute("aria-hidden", "true");
  shell.append(backdrop);

  const opener = header.querySelector(".portal-menu");
  const collapse = rail.querySelector(".portal-collapse");
  const title = header.querySelector(".portal-current-title");
  const tooltip = document.createElement("div");
  tooltip.className = "portal-nav-tooltip";
  tooltip.setAttribute("aria-hidden", "true");
  tooltip.hidden = true;
  shell.append(tooltip);
  const destinations = rail.querySelectorAll("[data-nav-target]:not(.dash-settings)");
  const groups = Array.from(rail.querySelectorAll('[aria-controls^="nav-group-"]'), function (trigger) {
    const panel = document.getElementById(trigger.getAttribute("aria-controls"));
    const label = trigger.querySelector(".portal-nav-label").textContent.trim();
    const heading = document.createElement("p");
    heading.className = "portal-group-title";
    heading.textContent = label;
    panel.prepend(heading);
    panel.setAttribute("role", "group");
    panel.setAttribute("aria-label", label);
    return { trigger, panel };
  });

  rail.querySelectorAll(".portal-nav-label[data-icon]").forEach(function (label) {
    const control = label.parentElement;
    const text = label.textContent.trim();
    control.setAttribute("aria-label", text);
    control.insertAdjacentHTML("afterbegin", portalIcon(label.dataset.icon));
    if (control.parentElement === rail) bindNavTooltip(control);
  });
  bindNavTooltip(collapse);

  function bindNavTooltip(control) {
    function showTooltip() {
      if (!shell.classList.contains("portal-compact") || control.getAttribute("aria-expanded") === "true") return;
      tooltip.textContent = control.getAttribute("aria-label");
      tooltip.hidden = false;
      const rect = control.getBoundingClientRect();
      const height = tooltip.offsetHeight;
      tooltip.style.top = Math.max(8, Math.min(rect.top + (rect.height - height) / 2, innerHeight - height - 8)) + "px";
    }

    control.addEventListener("focus", showTooltip);
    control.addEventListener("blur", hideTooltip);
    if (!control.matches('[aria-controls^="nav-group-"]')) {
      control.addEventListener("pointerenter", function (event) {
        if (event.pointerType === "mouse") showTooltip();
      });
    }
    control.addEventListener("pointerleave", hideTooltip);
  }

  function hideTooltip() {
    tooltip.hidden = true;
  }

  function refreshLayout() {
    const contextual = wide.matches ? activeGroup : null;
    if (contextual && flyout === contextual) {
      clearTimeout(leaveTimer);
      flyout = null;
      flyoutPinned = false;
    }
    const isCompact = !phone.matches && (compact ?? Boolean(contextual));
    if (!isCompact) hideTooltip();
    shell.classList.toggle("portal-compact", isCompact);
    shell.classList.toggle("portal-has-context", Boolean(contextual));
    collapse.setAttribute("aria-expanded", String(!isCompact));
    collapse.setAttribute("aria-label", isCompact ? "Expand sidebar" : "Collapse sidebar");

    groups.forEach(function (group) {
      const isContext = group === contextual;
      const floating = group === flyout && !isContext;
      const open = isContext || floating || (phoneOpen && phoneGroup === group);
      group.trigger.setAttribute("aria-expanded", String(open));
      group.trigger.classList.toggle("active", group === activeGroup);
      group.panel.classList.toggle("hidden", !open);
      group.panel.classList.toggle("portal-context", isContext);
      group.panel.classList.toggle("portal-flyout", floating);
    });
    positionFlyout();
  }

  function positionFlyout() {
    if (!flyout) return;
    const rect = flyout.trigger.getBoundingClientRect();
    const maxHeight = window.innerHeight - 16;
    if (rect.bottom < 0 || rect.top > window.innerHeight) {
      closeFlyout();
      return;
    }
    const height = Math.min(flyout.panel.scrollHeight + 2, maxHeight);
    const top = Math.min(Math.max(rect.top, 8), Math.max(8, window.innerHeight - height - 8));
    flyout.panel.style.setProperty("--flyout-top", top + "px");
  }

  function closeFlyout(restoreFocus) {
    if (!flyout) return false;
    clearTimeout(leaveTimer);
    const previous = flyout;
    const returnFocus = restoreFocus || previous.panel.contains(document.activeElement);
    flyout = null;
    flyoutPinned = false;
    refreshLayout();
    if (returnFocus) previous.trigger.focus({ preventScroll: true });
    return true;
  }

  function showGroup(group, moveFocus, pin) {
    clearTimeout(leaveTimer);
    hideTooltip();
    if (phone.matches) phoneGroup = group;
    else if (!wide.matches || group !== activeGroup) {
      flyout = group;
      flyoutPinned = Boolean(pin);
    } else closeFlyout();
    refreshLayout();
    if (moveFocus) group.panel.querySelector("[data-nav-target]")?.focus();
  }

  function scheduleFlyoutClose(group) {
    clearTimeout(leaveTimer);
    if (flyout === group && !flyoutPinned) leaveTimer = setTimeout(function () {
      if (flyout === group && !group.panel.contains(document.activeElement)) closeFlyout();
    }, 160);
  }

  groups.forEach(function (group) {
    group.trigger.addEventListener("pointerenter", function (event) {
      if (!phone.matches && mouse.matches && event.pointerType === "mouse" && !flyoutPinned) showGroup(group);
    });
    group.trigger.addEventListener("pointerleave", function () { scheduleFlyoutClose(group); });
    group.panel.addEventListener("pointerenter", function () { clearTimeout(leaveTimer); });
    group.panel.addEventListener("pointerleave", function () { scheduleFlyoutClose(group); });
    group.trigger.addEventListener("click", function (event) {
      if (phoneOpen && phoneGroup === group) {
        phoneGroup = null;
        refreshLayout();
      } else if (flyout === group && flyoutPinned && event.detail !== 0) {
        closeFlyout();
      } else {
        showGroup(group, event.detail === 0 && !phoneOpen, !phone.matches);
      }
    });
    group.trigger.addEventListener("keydown", function (event) {
      if (event.key !== "ArrowDown" && event.key !== "ArrowRight") return;
      event.preventDefault();
      showGroup(group, true, !phone.matches);
    });
  });

  function setPhoneOpen(open, restoreFocus, focusCurrent) {
    phoneOpen = open;
    phoneGroup = open ? activeGroup : null;
    shell.classList.toggle("dash-sidebar-open", open);
    opener.setAttribute("aria-expanded", String(open));
    header.inert = open;
    workspace.inert = open;
    refreshLayout();
    if (open && focusCurrent) rail.querySelector('[aria-current="page"]')?.focus();
    else if (!open && restoreFocus && phone.matches) opener.focus();
  }

  function closePhone(restoreFocus) {
    if (!phoneOpen) return false;
    setPhoneOpen(false, restoreFocus !== false);
    return true;
  }

  function sync() {
    const current = rail.querySelector("[data-nav-target].active:not(.dash-settings)");
    const nextGroup = groups.find(function (group) { return current && group.panel.contains(current); }) || null;
    activeGroup = nextGroup;
    title.textContent = current?.querySelector(".portal-nav-label")?.textContent.trim() || current?.querySelector("span")?.textContent.trim() || "Overview";
    title.title = title.textContent;
    destinations.forEach(function (control) {
      if (control === current) control.setAttribute("aria-current", "page");
      else control.removeAttribute("aria-current");
    });
    refreshLayout();
  }

  function focusWorkspace() {
    workspace.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  rail.addEventListener("click", function (event) {
    const control = event.target.closest("[data-nav-target]");
    if (!control || control.matches(".dash-settings")) return;
    if (customer) {
      destinations.forEach(function (item) { item.classList.toggle("active", item === control); });
      sync();
    }
    closePhone(false);
    closeFlyout();
    if (customer && control.dataset.navTarget === "applications") {
      event.preventDefault();
      focusAnchor(document.getElementById("my-applications"));
    } else if (event.isTrusted) {
      focusWorkspace();
    }
  });

  function focusAnchor(target) {
    if (!target) return;
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
  }

  function overview() {
    if (customer) {
      destinations.forEach(function (item) { item.classList.toggle("active", item.dataset.navTarget === "overview"); });
      sync();
    } else if (typeof window.showTab === "function") {
      window.showTab("overview");
    }
    closePhone(false);
    closeFlyout();
    focusWorkspace();
    return false;
  }

  if (calendar) header.querySelector('a[href="#' + calendar.id + '"]').addEventListener("click", function (event) {
    event.preventDefault();
    overview();
    focusAnchor(calendar);
  });
  opener.addEventListener("click", function () { setPhoneOpen(true, false, true); });
  rail.querySelector(".portal-close-nav").addEventListener("click", function () { closePhone(); });
  backdrop.addEventListener("click", function () { closePhone(); });
  rail.addEventListener("keydown", function (event) {
    if (phoneOpen) keepFocusInDialog(event, rail);
    if (event.key === "Escape") hideTooltip();
  });
  collapse.addEventListener("click", function () {
    shell.classList.add("portal-sidebar-motion");
    compact = !shell.classList.contains("portal-compact");
    try { localStorage.setItem(preferenceKey, String(compact)); } catch {}
    refreshLayout();
  });
  window.addEventListener("storage", function (event) {
    if (event.storageArea !== localStorage || (event.key !== preferenceKey && event.key !== null)) return;
    shell.classList.add("portal-sidebar-motion");
    compact = event.newValue === null ? null : event.newValue === "true";
    refreshLayout();
  });
  document.addEventListener("pointerdown", function (event) {
    if (flyout && !flyout.panel.contains(event.target) && !flyout.trigger.contains(event.target)) closeFlyout();
  });
  document.addEventListener("focusin", function (event) {
    if (flyout && !flyout.panel.contains(event.target) && !flyout.trigger.contains(event.target)) closeFlyout();
  });
  phone.addEventListener("change", function () {
    closeFlyout();
    if (!phone.matches) closePhone(false);
    refreshLayout();
  });
  wide.addEventListener("change", function () {
    const returnFocus = !wide.matches && activeGroup?.panel.contains(document.activeElement);
    refreshLayout();
    if (returnFocus) activeGroup.trigger.focus({ preventScroll: true });
  });
  function repositionNavigation() {
    hideTooltip();
    positionFlyout();
  }
  window.addEventListener("resize", repositionNavigation);
  rail.addEventListener("scroll", repositionNavigation);

  sync();
  return {
    sync, overview, closePhone, closeFlyout,
    revealTourTarget: function (target) {
      if (!rail.contains(target)) return;
      if (phone.matches && !phoneOpen) setPhoneOpen(true, false, false);
      const group = groups.find(function (item) { return item.panel.contains(target); });
      if (group) showGroup(group);
    }
  };
}

const portalShell = initPortalShell(document.querySelector(".portal-shell"));

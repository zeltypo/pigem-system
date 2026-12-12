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
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9m-8 12a2.2 2.2 0 0 0 4 0"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>'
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
    '<div class="top-search">' + portalIcon("search") +
      '<input type="search" role="combobox" autocomplete="off" aria-autocomplete="list" aria-expanded="false" aria-controls="top-search-results">' +
      '<div class="portal-header-panel portal-search-panel" hidden>' +
        '<div id="top-search-results" role="listbox" aria-label="Search results"></div><p class="portal-header-note" role="status"></p>' +
      '</div>' +
    '</div>' +
    '<div class="top-actions">' +
      (calendar ? '<a class="portal-control portal-calendar" href="#' + calendar.id + '" aria-label="Calendar" title="Calendar">' + portalIcon("calendar") + '</a>' : '') +
      '<div class="portal-header-anchor">' +
        '<button id="notif-btn" type="button" class="portal-control" aria-controls="portal-notifications" aria-expanded="false" aria-label="Notifications" title="Notifications">' + portalIcon("bell") + '<span id="notif-count" class="badge badge-red hidden" aria-hidden="true">0</span></button>' +
        '<section id="portal-notifications" class="portal-header-panel" aria-labelledby="portal-notification-heading" hidden>' +
          '<div class="portal-panel-heading"><h2 id="portal-notification-heading">Notifications</h2><span class="muted" id="portal-notification-unread"></span></div>' +
          '<div id="portal-notification-list"><p class="portal-header-note" role="status">Loading notifications…</p></div>' +
          '<div class="portal-panel-footer"><button type="button" class="link-btn" id="portal-notification-read" hidden>Mark all as read</button>' +
            '<button type="button" class="link-btn" id="portal-notification-all">View all</button></div>' +
        '</section>' +
      '</div>' +
      '<span class="topbar-user-pill" id="top-user-name"></span>' +
      '<div class="portal-header-anchor">' +
        '<button type="button" id="portal-account-btn" class="portal-account-btn" aria-controls="portal-account" aria-expanded="false" aria-label="Account menu">' +
          '<span id="avatar-btn" class="avatar-btn" aria-hidden="true"></span>' + portalIcon("chevron") +
        '</button>' +
        '<section id="portal-account" class="portal-header-panel" aria-label="Account menu" hidden>' +
          '<div class="portal-panel-heading"><h2 id="portal-account-name">Account</h2></div>' +
          '<button type="button" class="portal-panel-action" data-open-profile="personal">' + portalIcon("users") + 'Edit Profile</button>' +
          '<button type="button" class="portal-panel-action" data-open-profile="password">' + portalIcon("settings") + 'Change Password</button>' +
          '<a class="portal-panel-action" href="index.html" target="_blank" rel="noopener">' + portalIcon("home") + 'Public Website</a>' +
          '<div class="portal-theme-row" role="group" aria-label="Theme">' +
            '<button type="button" data-theme-btn="light">Light</button><button type="button" data-theme-btn="dark">Dark</button>' +
          '</div>' +
          (customer ? '<a class="portal-panel-action" href="index.html#faq" target="_blank" rel="noopener">' + portalIcon("content") + 'Help and Support</a>' : '') +
          '<button type="button" class="portal-panel-action portal-logout" id="portal-logout">' + portalIcon("close") + 'Logout</button>' +
        '</section>' +
      '</div>' +
    '</div>';
  header.querySelector(".portal-workspace-name").textContent = name + " workspace";
  header.querySelector("#avatar-btn").textContent = name.slice(0, 2).toUpperCase();
  const headerMenus = initPortalHeader(header, shell.dataset.search || "Search applications or sections");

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
    if (open) headerMenus.close();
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
    const accountOpen = workspace.classList.contains("account-workspace-open");
    const current = accountOpen ? rail.querySelector(".dash-settings") :
      rail.querySelector("[data-nav-target].active:not(.dash-settings)");
    rail.querySelector(".dash-settings").classList.toggle("active", accountOpen);
    const nextGroup = groups.find(function (group) { return current && group.panel.contains(current); }) || null;
    activeGroup = nextGroup;
    title.textContent = current?.querySelector(".portal-nav-label")?.textContent.trim() || current?.querySelector("span")?.textContent.trim() || "Overview";
    if (accountOpen) title.textContent = document.querySelector("#profile-drawer [aria-current='page']")?.textContent || "Account settings";
    title.title = title.textContent;
    const settings = rail.querySelector(".dash-settings");
    if (accountOpen) settings.setAttribute("aria-current", "page");
    else settings.removeAttribute("aria-current");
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
    closeAccountWorkspace();
    if (customer && control.dataset.navTarget === "applications") {
      calendar?.classList.add("hidden");
      document.getElementById("customer-overview").classList.add("hidden");
      document.getElementById("my-applications").classList.remove("hidden");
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
    closeAccountWorkspace();
    if (customer) {
      calendar?.classList.add("hidden");
      document.getElementById("my-applications").classList.add("hidden");
      document.getElementById("customer-overview").classList.remove("hidden");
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

  function openCustomerCalendar() {
    closeAccountWorkspace();
    closePhone(false);
    closeFlyout();
    document.getElementById("customer-overview").classList.add("hidden");
    document.getElementById("my-applications").classList.add("hidden");
    calendar.classList.remove("hidden");
    destinations.forEach(item => item.classList.toggle("active", item.dataset.navTarget === "calendar"));
    sync();
  }

  if (calendar) header.querySelector('a[href="#' + calendar.id + '"]').addEventListener("click", function (event) {
    event.preventDefault();
    closePhone(false);
    closeFlyout();
    overviewCalendar.open();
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
    sync, overview, openCustomerCalendar, closePhone, closeFlyout, headerMenus,
    revealTourTarget: function (target) {
      if (!rail.contains(target)) return;
      if (phone.matches && !phoneOpen) setPhoneOpen(true, false, false);
      const group = groups.find(function (item) { return item.panel.contains(target); });
      if (group) showGroup(group);
    }
  };
}

function initPortalHeader(header, placeholder) {
  const search = header.querySelector('input[type="search"]');
  const list = header.querySelector("#top-search-results");
  const searchPanel = list.parentElement;
  const searchNote = searchPanel.querySelector("[role=status]");
  const account = header.querySelector("#portal-account-btn");
  const bell = header.querySelector("#notif-btn");
  let active = null;
  let results = [];
  let selected = -1;
  let previousQuery = "";

  search.placeholder = "Search portal";
  search.setAttribute("aria-label", placeholder);

  function close(restoreFocus) {
    if (!active) return;
    const { trigger, panel } = active;
    active = null;
    panel.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    if (trigger === search) selectResult(-1);
    if (restoreFocus && trigger !== search) trigger.focus({ preventScroll: true });
  }

  function open(trigger, panel) {
    if (active?.trigger === trigger) return;
    close();
    active = { trigger, panel };
    panel.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
  }

  function openSearch() {
    open(search, searchPanel);
    renderSearch();
  }

  function renderSearch() {
    if (active?.trigger !== search) return;
    const query = search.value.trim().toLowerCase();
    const previousTitle = query === previousQuery ? results[selected]?.item.title : null;
    previousQuery = query;
    selectResult(-1);
    results = [];
    list.replaceChildren();
    searchNote.textContent = "";
    searchNote.classList.remove("portal-sr-only");
    if (!query) {
      searchNote.textContent = "Type to search.";
      return;
    }
    try {
      const groups = getPortalSearchGroups(query);
      for (const { label, items } of groups) {
        if (!items.length) continue;
        const group = document.createElement("div");
        group.setAttribute("role", "group");
        group.setAttribute("aria-label", label);
        const heading = document.createElement("p");
        heading.className = "portal-result-heading";
        heading.textContent = label;
        heading.setAttribute("aria-hidden", "true");
        group.append(heading);
        for (const item of items) {
          const option = document.createElement("div");
          option.id = "portal-search-option-" + results.length;
          option.setAttribute("role", "option");
          option.setAttribute("aria-selected", "false");
          option.className = "portal-panel-action";
          const title = document.createElement("strong");
          title.textContent = item.title;
          option.append(title);
          if (item.detail) {
            const detail = document.createElement("small");
            detail.textContent = item.detail;
            option.append(detail);
          }
          option.addEventListener("mousedown", event => event.preventDefault());
          option.addEventListener("click", () => runResult(item));
          results.push({ option, item });
          group.append(option);
        }
        list.append(group);
      }
      searchNote.textContent = results.length
        ? results.length + (results.length === 1 ? " result." : " results.")
        : dashCurrentUser ? "No matching results." : "Loading search data…";
      searchNote.classList.toggle("portal-sr-only", results.length > 0);
      if (previousTitle) selectResult(results.findIndex(result => result.item.title === previousTitle));
    } catch {
      results = [];
      list.replaceChildren();
      searchNote.textContent = "Search is unavailable. Try again.";
      searchNote.classList.remove("portal-sr-only");
    }
  }

  function selectResult(index) {
    results[selected]?.option.setAttribute("aria-selected", "false");
    selected = index;
    const option = results[index]?.option;
    if (option) {
      option.setAttribute("aria-selected", "true");
      search.setAttribute("aria-activedescendant", option.id);
      option.scrollIntoView({ block: "nearest" });
    } else {
      search.removeAttribute("aria-activedescendant");
    }
  }

  function runResult(item) {
    close();
    item.select(search);
  }

  search.addEventListener("focus", openSearch);
  search.addEventListener("input", openSearch);
  search.addEventListener("click", () => {
    if (active?.trigger !== search) openSearch();
  });
  search.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (active?.trigger !== search) openSearch();
      if (!results.length) return;
      const last = results.length - 1;
      selectResult(event.key === "ArrowDown" ? (selected >= last ? 0 : selected + 1) : (selected <= 0 ? last : selected - 1));
    } else if (event.key === "Enter" && active?.trigger === search && results.length) {
      event.preventDefault();
      runResult(results[Math.max(selected, 0)].item);
    }
  });

  function bindDisclosure(trigger) {
    const panel = document.getElementById(trigger.getAttribute("aria-controls"));
    trigger.addEventListener("click", () => active?.trigger === trigger ? close(true) : open(trigger, panel));
    trigger.addEventListener("keydown", event => {
      if (event.key !== "ArrowDown") return;
      event.preventDefault();
      open(trigger, panel);
      panel.querySelector('button:not([hidden]), a[href]')?.focus();
    });
  }
  bindDisclosure(bell);
  bindDisclosure(account);

  header.querySelectorAll("[data-open-profile]").forEach(button => {
    button.addEventListener("click", () => toggleProfileDrawer(account, button.dataset.openProfile));
  });
  header.querySelectorAll("[data-theme-btn]").forEach(button => {
    button.setAttribute("aria-pressed", String(readSaved("pigem_theme", "light") === button.dataset.themeBtn));
    button.addEventListener("click", () => setThemeMode(button.dataset.themeBtn));
  });
  header.querySelector("#portal-logout").addEventListener("click", () => {
    close(true);
    confirmDashboardSignOut();
  });
  header.querySelector("#portal-notification-all").addEventListener("click", () => {
    close();
    toggleNotifModal();
  });
  header.querySelector("#portal-notification-read").addEventListener("click", () => markAllDashNotificationsRead());
  header.querySelector("#portal-notification-list").addEventListener("click", event => {
    const item = event.target.closest("[data-notification-index]");
    if (!item) return;
    const navigate = !item.hasAttribute("data-mark-read");
    if (navigate) close(true);
    onNotificationItemClick(Number(item.dataset.notificationIndex), navigate);
  });

  function dismissOutside(event) {
    if (active && !active.panel.contains(event.target) && !active.trigger.contains(event.target)) close();
  }
  document.addEventListener("pointerdown", dismissOutside);
  document.addEventListener("focusin", dismissOutside);
  document.addEventListener("keydown", event => {
    if (active && event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      close(true);
    }
  });
  return { close, renderSearch };
}

const portalShell = initPortalShell(document.querySelector(".portal-shell"));

// F-01: any tab change (header calendar, search, notifications, inline handlers)
// must close the account workspace so only one sidebar item stays active.
window.addEventListener("DOMContentLoaded", function () {
  const showTab = window.showTab;
  if (!portalShell || typeof showTab !== "function") return;
  window.showTab = function () {
    if (typeof closeAccountWorkspace === "function") closeAccountWorkspace();
    const result = showTab.apply(this, arguments);
    portalShell.sync();
    return result;
  };
});

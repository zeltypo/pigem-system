const overviewDateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Manila", calendar: "gregory", year: "numeric", month: "2-digit", day: "2-digit"
});
const overviewDayFormat = new Intl.DateTimeFormat("en-PH", { timeZone: "UTC", dateStyle: "full" });
const overviewMonthFormat = new Intl.DateTimeFormat("en-PH", { timeZone: "UTC", month: "long", year: "numeric" });
const overviewTimeFormat = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", timeStyle: "short" });

function overviewDateKey(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return date.toISOString().slice(0, 10) === value ? value : "";
  const parts = Object.fromEntries(overviewDateFormat.formatToParts(date).map(part => [part.type, part.value]));
  return parts.year + "-" + parts.month + "-" + parts.day;
}

function overviewDate(key) {
  return new Date(key + "T00:00:00Z");
}

function shiftOverviewDate(key, days, months = 0) {
  const date = overviewDate(key);
  if (months) {
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + months);
    const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    date.setUTCDate(Math.min(day, end));
  }
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function overviewStatus(message = "") {
  const notice = document.querySelector("[data-overview-state]");
  if (notice && notice.textContent !== message) notice.textContent = message;
}

const overviewListMarkup = new WeakMap();

function overviewList(id, items, empty) {
  const box = document.getElementById(id);
  if (!box) return;
  const html = items.length ? items.map(item => {
    const tag = item.action ? "button" : "div";
    const attrs = item.action ? ' type="button" data-overview-item' : "";
    return "<" + tag + attrs + ' class="overview-record"><span><strong>' + escapeHtml(item.title) +
      '</strong><small>' + escapeHtml(item.detail || "") + "</small></span></" + tag + ">";
  }).join("") : '<p class="muted small">' + escapeHtml(empty) + "</p>";
  if (overviewListMarkup.get(box) !== html) {
    box.innerHTML = html;
    overviewListMarkup.set(box, html);
  }
  const actions = items.filter(item => item.action);
  box.querySelectorAll("[data-overview-item]").forEach((button, i) => { button.onclick = actions[i].action; });
}

function overviewChart(id, rows, empty) {
  if (rows.some(row => row.value > 0)) renderBars(id, rows);
  else overviewList(id, [], empty);
}

function overviewTrend(id, records, empty) {
  const today = overviewDateKey(Date.now());
  const days = new Map(Array.from({length: 7}, (_, i) => [shiftOverviewDate(today, i - 6), 0]));
  records.forEach(record => {
    const day = overviewDateKey(record.created_at);
    if (days.has(day)) days.set(day, days.get(day) + 1);
  });
  overviewChart(id, Array.from(days, ([date, value]) => ({
    label: date.slice(5).replace("-", "/"), value, color: "#087da5"
  })), empty);
}

function initOverviewCalendar() {
  const compact = document.querySelector("[data-calendar-compact]");
  const workspace = document.querySelector("[data-calendar-workspace]");
  if (!compact || !workspace) return null;
  const today = () => overviewDateKey(Date.now());
  let selected = today();
  let compactDate = selected;
  let view = "Month";
  let records = [];
  let state = "loading";
  let preferenceKey = "";
  const widgets = Array.from(document.querySelectorAll("[data-overview-widget]"));
  const restore = document.querySelector("[data-restore-widgets]");
  const restoreList = restore.querySelector("[data-restore-list]");
  let hidden = [];

  function renderPreferences() {
    restoreList.replaceChildren();
    widgets.forEach(widget => {
      const key = widget.dataset.overviewWidget;
      widget.hidden = hidden.includes(key);
      if (!widget.hidden) return;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "link-btn";
      button.textContent = "Restore " + widget.dataset.widgetName;
      button.onclick = () => { save(hidden.filter(item => item !== key)); widget.querySelector("[data-hide-widget]").focus(); };
      restoreList.append(button);
    });
    restore.hidden = !restoreList.childElementCount;
  }

  function save(values) {
    hidden = values;
    if (preferenceKey) {
      try { localStorage.setItem(preferenceKey, JSON.stringify(hidden)); } catch {}
    }
    renderPreferences();
  }

  function identify(user) {
    if (!user) return;
    const key = "pigem_s1b_widgets:" + user.role + ":" + (user.id || user.username || user.email || "role");
    if (key === preferenceKey) return;
    preferenceKey = key;
    hidden = [];
    try {
      const stored = JSON.parse(localStorage.getItem(key));
      if (Array.isArray(stored)) hidden = stored;
    } catch {}
    renderPreferences();
  }

  widgets.forEach(widget => {
    widget.querySelector("[data-hide-widget]").onclick = () => {
      save([...hidden, widget.dataset.overviewWidget]);
      restoreList.lastElementChild?.focus();
    };
  });

  function open(date = selected) {
    selected = date;
    compactDate = date;
    view = "Month";
    window.showTab("calendar");
    render();
    workspace.querySelector("h2").focus();
  }

  function render() {
    const focus = document.activeElement;
    const focusRoot = compact.contains(focus) ? compact : workspace.contains(focus) ? workspace : null;
    const focusIndex = focusRoot ? Array.from(focusRoot.querySelectorAll("button")).indexOf(focus) : -1;
    const byDay = new Map();
    records.forEach(record => {
      if (!byDay.has(record.day)) byDay.set(record.day, []);
      byDay.get(record.day).push(record);
    });
    function header(key, isCompact) {
      const week = !isCompact && view === "Week";
      const date = overviewDate(key);
      const first = shiftOverviewDate(key, -date.getUTCDay());
      const title = week ? overviewDayFormat.format(overviewDate(first)) + " – " +
        overviewDayFormat.format(overviewDate(shiftOverviewDate(first, 6))) : overviewMonthFormat.format(date);
      return '<div class="calendar-controls"><button type="button" data-calendar-move="-1" aria-label="Previous ' +
        (week ? "week" : "month") + '">‹</button><strong>' + title +
        '</strong><button type="button" data-calendar-move="1" aria-label="Next ' + (week ? "week" : "month") + '">›</button></div>';
    }

    function grid(key, isWeek) {
      const first = isWeek ? key : key.slice(0, 7) + "-01";
      const start = overviewDate(first).getUTCDay();
      const current = today();
      const days = Array.from({length: isWeek ? 7 : 42}, (_, i) => shiftOverviewDate(first, i - start));
      return '<div class="calendar-grid">' + ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map(day =>
        '<span class="calendar-weekday">' + day + "</span>").join("") +
        days.map(day => {
          const count = byDay.get(day)?.length || 0;
          return '<button type="button" data-calendar-day="' + day + '" aria-label="' +
            overviewDayFormat.format(overviewDate(day)) + ", " + count + (count === 1 ? " activity" : " activities") +
            '" aria-pressed="' + (day === selected) + '"' + (day === current ? ' aria-current="date"' : "") +
            (!isWeek && day.slice(0, 7) !== first.slice(0, 7) ? ' class="calendar-outside"' : "") + ">" +
            Number(day.slice(-2)) + (count ? '<span class="calendar-dot" aria-hidden="true"></span>' : "") + "</button>";
        }).join("") + "</div>";
    }

    function activities() {
      const days = view === "Agenda" ? Array.from(byDay.keys()).filter(key =>
        key >= selected && key.slice(0, 7) === selected.slice(0, 7)).sort() : [selected];
      if (!days.some(day => byDay.has(day))) {
        return '<p class="muted">' + (state === "loading" ? "Loading activities…" :
          state === "error" ? "Activities could not be loaded. Refresh to retry." :
          view === "Agenda" ? "No activities for the rest of this month." : "No activities for this date.") + "</p>";
      }
      return days.map(day => (view === "Agenda" ? "<h4>" + overviewDayFormat.format(overviewDate(day)) + "</h4>" : "") +
        (byDay.get(day) || []).map(record => {
          const text = '<strong>' + escapeHtml(record.title) + '</strong><small>' + escapeHtml(record.detail) + '</small>';
          if (!record.action) return '<div class="overview-record"><span>' + text + '</span></div>';
          return '<button class="overview-record" type="button" data-calendar-record="' + records.indexOf(record) + '"><span>' + text + '</span></button>';
        }).join("")).join("");
    }

    const compactHtml = header(compactDate, true) + grid(compactDate, false) +
      (state === "loading" ? '<p class="muted small">Loading activities…</p>' : state === "error" ? '<p class="muted small">Activities unavailable.</p>' : "") +
      '<button type="button" class="btn btn-outline btn-sm calendar-open" data-calendar-open>Open full calendar</button>';
    const workspaceHtml = '<section class="card overview-panel"><div class="overview-panel-head"><div><h2 tabindex="-1">Calendar</h2>' +
      '<p class="muted small">Philippine time (Asia/Manila)</p></div><button type="button" class="btn btn-outline btn-sm" data-calendar-today>Today</button></div>' +
      '<div class="calendar-views" role="group" aria-label="Calendar view">' + ["Month", "Week", "Agenda"].map(mode =>
        '<button type="button" class="btn btn-outline btn-sm" data-calendar-view="' + mode + '" aria-pressed="' + (view === mode) + '">' + mode + "</button>").join("") + "</div>" +
      '<div class="calendar-workspace-grid"><div>' + header(selected, false) +
      (view === "Agenda" ? '<label>Start date <input type="date" data-agenda-date value="' + selected + '"></label>' : grid(selected, view === "Week")) +
      '</div><div class="calendar-activities"><h3>' + overviewDayFormat.format(overviewDate(selected)) + '</h3>' +
      (state === "error" && byDay.size ? '<p class="muted small">Could not update activities. Showing last loaded data.</p>' : "") + activities() + '</div></div></section>';
    if (compact.innerHTML !== compactHtml) compact.innerHTML = compactHtml;
    if (workspace.innerHTML !== workspaceHtml) workspace.innerHTML = workspaceHtml;
    if (focusIndex >= 0 && !focus.isConnected) focusRoot.querySelectorAll("button")[focusIndex]?.focus({preventScroll: true});
  }

  function click(event) {
    const button = event.target.closest("button");
    if (!button) return;
    const data = button.dataset;
    const isCompact = event.currentTarget === compact;
    if ("calendarOpen" in data) return open(compactDate);
    if (data.calendarDay && isCompact) return open(data.calendarDay);
    if (data.calendarDay) selected = data.calendarDay;
    if ("calendarToday" in data) selected = today();
    if (data.calendarView) view = data.calendarView;
    if (data.calendarMove) {
      const step = Number(data.calendarMove);
      if (isCompact) compactDate = shiftOverviewDate(compactDate, 0, step);
      else selected = view === "Week" ? shiftOverviewDate(selected, 7 * step) : shiftOverviewDate(selected, 0, step);
    }
    if (data.calendarRecord) return records[Number(data.calendarRecord)]?.action?.();
    render();
    if (data.calendarDay) workspace.querySelector('[data-calendar-day="' + selected + '"]')?.focus({preventScroll:true});
  }

  compact.addEventListener("click", click);
  workspace.addEventListener("click", click);
  workspace.addEventListener("change", event => {
    if (!event.target.matches("[data-agenda-date]")) return;
    const key = overviewDateKey(event.target.value);
    if (key) selected = key;
    render();
    workspace.querySelector("[data-agenda-date]").focus();
  });
  render();
  return {
    open, identify,
    update(apps, selectApp, activity = []) {
      const entries = apps.map(app => ({
        timestamp: app.created_at, title: app.reference_no || app.ref_no || "Application",
        detail: "Application submitted", action: app.id && selectApp ? () => selectApp(app.id) : null
      })).concat(activity);
      records = entries.map(entry => {
        const day = overviewDateKey(entry.timestamp);
        if (!day) return null;
        return {...entry, day, detail: entry.detail + " · " + overviewTimeFormat.format(new Date(entry.timestamp))};
      }).filter(Boolean).sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
      state = "ready";
      render();
    },
    fail() { state = "error"; render(); }
  };
}

const overviewCalendar = initOverviewCalendar();

document.querySelectorAll(".overview-metric").forEach(button => {
  const label = button.firstElementChild;
  const icon = { "st-users": "users", "st-ai": "screening", "st-maint": "tools" }[button.lastElementChild.id] || "applications";
  label.insertAdjacentHTML("afterbegin", portalIcon(icon));
});

function showOverviewLoadError() {
  overviewStatus("Could not refresh the dashboard. Refresh the page to retry. Previously loaded information may still be shown.");
  document.querySelectorAll("[data-overview-loading]").forEach(note => { note.textContent = "Data unavailable."; });
  overviewCalendar?.fail();
}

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
  const reportNotice = document.querySelector("[data-report-load-state]");
  if (reportNotice) {
    reportNotice.textContent = message ? "Could not refresh records. Reload to retry. Previously loaded records may still appear." : "";
    reportNotice.hidden = !message;
  }
}

function overviewActivityTitle(value) {
  const title = String(value || "Operational activity").replace(/\s+/g, " ").trim();
  return title.length > 85 ? title.slice(0, 82).trimEnd() + "..." : title;
}

const overviewListMarkup = new WeakMap();

function overviewList(id, items, empty) {
  const box = document.getElementById(id);
  if (!box) return;
  const html = items.length ? items.map(item => {
    const tag = item.action ? "button" : "div";
    const attrs = item.action ? ' type="button" data-overview-item' : "";
    return "<" + tag + attrs + ' class="overview-record"><span><strong>' + escapeHtml(item.title) +
      '</strong>' + (item.detail ? '<small>' + escapeHtml(item.detail) + '</small>' : '') +
      (item.status ? statusBadge(item.status) : '') +
      (item.metadata || []).map(value => '<small>' + escapeHtml(value) + '</small>').join("") + "</span></" + tag + ">";
  }).join("") : '<p class="muted small">' + escapeHtml(empty) + "</p>";
  if (overviewListMarkup.get(box) !== html) {
    box.innerHTML = html;
    overviewListMarkup.set(box, html);
  }
  const actions = items.filter(item => item.action);
  box.querySelectorAll("[data-overview-item]").forEach((button, i) => { button.onclick = actions[i].action; });
}

function overviewChart(id, rows, empty, chronological = false) {
  const node = document.getElementById(id);
  const max = Math.max(0, ...rows.map(row => row.value));
  if (!max) return overviewList(id, [], empty);
  overviewListMarkup.delete(node);
  const step = Math.max(1, Math.ceil(max / 4));
  const ticks = Array.from({length: Math.max(4, Math.ceil(max / step)) + 1}, (_, i) => i * step);
  const limit = ticks.at(-1);
  const html = '<div class="overview-chart' + (chronological ? ' overview-chart-time' : '') + '"><div class="overview-axis" aria-hidden="true">' +
    ticks.reverse().map(tick => '<span>' + tick + '</span>').join("") + '</div><div class="overview-columns" style="--columns:' +
    rows.length + '">' + rows.map(row => {
      const percent = row.value / limit * 100;
      return '<div class="overview-column"><div class="overview-column-plot" style="--value:' + percent +
        '%;--series:' + row.color + '"><span class="overview-bar" aria-hidden="true"></span><strong class="overview-bar-value' +
        (percent >= 30 ? ' is-inside' : '') + '">' + row.value + '</strong></div>' +
        '<span class="overview-column-label">' + escapeHtml(row.label) + '</span></div>';
    }).join("") + '</div></div>';
  if (node.innerHTML !== html) node.innerHTML = html;
}

function overviewTrend(id, records, empty) {
  const today = overviewDateKey(Date.now());
  const days = new Map(Array.from({length: 7}, (_, i) => [shiftOverviewDate(today, i - 6), 0]));
  records.forEach(record => {
    const day = overviewDateKey(record.created_at);
    if (days.has(day)) days.set(day, days.get(day) + 1);
  });
  overviewLineChart(id, Array.from(days, ([date, value]) => ({
    label: overviewShortDay.format(overviewDate(date)), value
  })), empty, {xLabel: "Date (Philippine time)", yLabel: "Count"});
}

const overviewShortDay = new Intl.DateTimeFormat("en-PH", { timeZone: "UTC", month: "short", day: "numeric" });

// Daily up-and-down line for the past `count` days, counted by submission date (Philippine time).
function overviewDailyLine(target, records, count, empty) {
  const today = overviewDateKey(Date.now());
  const days = new Map(Array.from({length: count}, (_, i) => [shiftOverviewDate(today, i - count + 1), 0]));
  records.forEach(record => {
    const day = overviewDateKey(record.created_at);
    if (days.has(day)) days.set(day, days.get(day) + 1);
  });
  overviewLineChart(target, Array.from(days, ([date, value]) => ({
    label: overviewShortDay.format(overviewDate(date)), value
  })), empty, {xLabel: "Date submitted (Philippine time)", yLabel: "Applications", showEmpty: true});
}

// Overview panels marked data-open-section open that section when clicked or activated by keyboard.
function bindOverviewSectionLinks(open) {
  document.querySelectorAll("[data-open-section]").forEach(panel => {
    if (panel.dataset.openBound) return;
    panel.dataset.openBound = "1";
    const go = event => {
      const control = event.target.closest("button, a, input, select, textarea");
      if (control && control !== panel) return;
      open(panel.dataset.openSection);
    };
    panel.addEventListener("click", go);
    panel.addEventListener("keydown", event => {
      if ((event.key === "Enter" || event.key === " ") && event.target === panel) {
        event.preventDefault();
        open(panel.dataset.openSection);
      }
    });
  });
}

// Up-and-down line chart with a labelled y-axis (counts) and x-axis (dates).
function overviewLineChart(target, points, empty, options = {}) {
  const node = typeof target === "string" ? document.getElementById(target) : target;
  if (!node) return;
  const max = Math.max(0, ...points.map(point => point.value));
  if (!points.length || (!max && !options.showEmpty)) {
    overviewListMarkup.delete(node);
    node.innerHTML = '<p class="muted small">' + escapeHtml(empty) + "</p>";
    return;
  }
  overviewListMarkup.delete(node);
  // right leaves room for the last centered date; inset keeps the first point off the y-axis numbers.
  const width = 600, height = 220, left = 44, right = 28, top = 16, bottom = 46, inset = 14;
  const step = Math.max(1, Math.ceil(max / 4));
  const limit = Math.max(step * 4, 4);
  const plotW = width - left - right, plotH = height - top - bottom;
  const x = i => left + (points.length === 1 ? plotW / 2 : inset + i * (plotW - inset) / (points.length - 1));
  const y = v => top + plotH - v / limit * plotH;
  const ticks = Array.from({length: 5}, (_, i) => i * limit / 4);
  // Dates are labelled counting back from the newest day, so the last two never crowd together.
  const narrow = node.clientWidth > 0 && node.clientWidth < 520;
  const every = Math.max(narrow && points.length > 7 ? 3 : 1, Math.ceil(points.length / (narrow ? 5 : 8)));
  const labelled = i => (points.length - 1 - i) % every === 0;
  const path = points.map((p, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(p.value).toFixed(1)).join(" ");
  const area = path + " L" + x(points.length - 1).toFixed(1) + " " + y(0) + " L" + x(0).toFixed(1) + " " + y(0) + " Z";
  const html = '<figure class="overview-line"><svg viewBox="0 0 ' + width + " " + height + '" role="img" aria-label="' +
    escapeHtml(points.map(p => p.label + ": " + p.value).join(", ")) + '">' +
    ticks.map(t => '<line class="line-grid" x1="' + left + '" x2="' + (width - right) + '" y1="' + y(t) + '" y2="' + y(t) + '"/>' +
      '<text x="' + (left - 6) + '" y="' + (y(t) + 4) + '" text-anchor="end">' + Math.round(t) + "</text>").join("") +
    '<line class="line-axis" x1="' + left + '" x2="' + left + '" y1="' + top + '" y2="' + y(0) + '"/>' +
    '<line class="line-axis" x1="' + left + '" x2="' + (width - right) + '" y1="' + y(0) + '" y2="' + y(0) + '"/>' +
    '<path class="line-area" d="' + area + '"/><path class="line-path" d="' + path + '"/>' +
    points.map((p, i) => '<circle class="line-point" r="4" cx="' + x(i) + '" cy="' + y(p.value) + '"><title>' +
      escapeHtml(p.label + ": " + p.value) + "</title></circle>" +
      (points.length <= 12 && p.value ? '<text class="line-value" x="' + x(i) + '" y="' + (y(p.value) - 9) + '" text-anchor="middle">' + p.value + "</text>" : "") +
      (labelled(i) ? '<text x="' + x(i) + '" y="' + (y(0) + 16) + '" text-anchor="middle">' + escapeHtml(p.label) + "</text>" : "")).join("") +
    (options.xLabel ? '<text class="line-axis-title" x="' + (left + plotW / 2) + '" y="' + (height - 6) + '" text-anchor="middle">' + escapeHtml(options.xLabel) + "</text>" : "") +
    (options.yLabel ? '<text class="line-axis-title" transform="rotate(-90)" x="' + -(top + plotH / 2) + '" y="11" text-anchor="middle">' + escapeHtml(options.yLabel) + "</text>" : "") +
    "</svg></figure>";
  if (node.innerHTML !== html) node.innerHTML = html;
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
  let activityPage = 0;
  const dateOnly = compact.dataset.calendarCompact === "date-only";
  const activityPageSize = 8;
  const widgets = Array.from(document.querySelectorAll("[data-overview-widget]"));
  const customize = document.querySelector("[data-customize-overview]");
  const options = customize?.querySelector("[data-widget-options]");
  let hidden = [];
  widgets.forEach(widget => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = widget.dataset.overviewWidget;
    label.append(input, " " + widget.dataset.widgetName);
    options.append(label);
  });

  function renderPreferences() {
    widgets.forEach(widget => { widget.hidden = hidden.includes(widget.dataset.overviewWidget); });
    options.querySelectorAll("input").forEach(input => { input.checked = !hidden.includes(input.value); });
  }

  function save(values) {
    hidden = values;
    if (preferenceKey) {
      try { localStorage.setItem(preferenceKey, JSON.stringify(hidden)); } catch {}
    }
    renderPreferences();
  }

  options?.addEventListener("change", () => save(Array.from(options.querySelectorAll("input:not(:checked)"), input => input.value)));
  if (customize) {
    customize.querySelector("[data-widget-reset]").onclick = () => save([]);
    customize.querySelector("[data-widget-done]").onclick = () => {
      customize.open = false;
      customize.querySelector("summary").focus();
    };
  }
  customize?.addEventListener("keydown", event => {
    if (event.key === "Escape" && customize.open) {
      customize.open = false;
      customize.querySelector("summary").focus();
      event.preventDefault();
    }
  });

  function identify(user) {
    if (!user || !options) return;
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

  function open(date = selected) {
    if (date !== selected) activityPage = 0;
    selected = date;
    compactDate = date;
    view = "Month";
    if (window.SYSTEM === "customer") portalShell.openCustomerCalendar();
    else window.showTab("calendar");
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
            '" aria-pressed="' + (day === key) + '"' + (day === current ? ' aria-current="date"' : "") +
            (!isWeek && day.slice(0, 7) !== first.slice(0, 7) ? ' class="calendar-outside"' : "") + ">" +
            Number(day.slice(-2)) + (count ? '<span class="calendar-dot" aria-hidden="true"></span>' : "") + "</button>";
        }).join("") + "</div>";
    }

    function activities(day = selected, limit = Infinity, paged = false) {
      const items = byDay.get(day) || [];
      if (!items.length) {
        return '<p class="muted">' + (state === "loading" ? "Loading activities." :
          state === "error" ? "Activities could not be loaded. Refresh to retry." : "No activities for this date.") + "</p>";
      }
      let shown = items.slice(0, limit);
      let pager = "";
      if (paged) {
        const pages = Math.max(1, Math.ceil(items.length / activityPageSize));
        activityPage = Math.min(pages - 1, Math.max(0, activityPage));
        shown = items.slice(activityPage * activityPageSize, (activityPage + 1) * activityPageSize);
        if (pages > 1) pager = '<div class="calendar-activity-pager"><span>' + items.length + " activities · Page " + (activityPage + 1) + " of " + pages +
          '</span><div class="row"><button type="button" class="btn btn-outline btn-sm" data-activity-page="-1"' + (activityPage === 0 ? " disabled" : "") +
          '>Previous</button><button type="button" class="btn btn-outline btn-sm" data-activity-page="1"' + (activityPage === pages - 1 ? " disabled" : "") +
          ">Next</button></div></div>";
      }
      return shown.map(record => {
        const text = '<strong>' + escapeHtml(record.title) + '</strong><small>' + escapeHtml(record.detail) + '</small>' +
          (record.status ? statusBadge(record.status) : '');
        if (!record.action) return '<div class="overview-record"><span>' + text + '</span></div>';
        return '<button class="overview-record" type="button" data-calendar-record="' + records.indexOf(record) + '"><span>' + text + '</span></button>';
      }).join("") + pager;
    }

    const compactHtml = header(compactDate, true) + grid(compactDate, false) + (dateOnly ?
      '<p class="compact-calendar-date">' + overviewDayFormat.format(overviewDate(compactDate)) + '</p>' :
      (state === "loading" ? '<p class="muted small">Loading activities…</p>' : state === "error" ? '<p class="muted small">Activities unavailable.</p>' : "") +
      (state === "ready" ? '<div class="compact-calendar-activities"><h3>' +
        overviewDayFormat.format(overviewDate(compactDate)) + '</h3>' + activities(compactDate, 3) + '</div>' : "") +
      '<button type="button" class="btn btn-outline btn-sm calendar-open" data-calendar-open>Open full calendar</button>');
    const workspaceHtml = '<section class="card overview-panel"><div class="overview-panel-head"><div><h2 tabindex="-1">Calendar</h2>' +
      '<p class="muted small">Philippine time (Asia/Manila)</p></div><button type="button" class="btn btn-outline btn-sm" data-calendar-today>Today</button></div>' +
      '<div class="calendar-views" role="group" aria-label="Calendar view">' + ["Month", "Week"].map(mode =>
        '<button type="button" class="btn btn-outline btn-sm" data-calendar-view="' + mode + '" aria-pressed="' + (view === mode) + '">' + mode + "</button>").join("") + "</div>" +
      '<div class="calendar-workspace-grid"><div>' + header(selected, false) +
      grid(selected, view === "Week") +
      '</div><div class="calendar-activities"><h3>' + overviewDayFormat.format(overviewDate(selected)) + '</h3>' +
      (state === "error" && byDay.size ? '<p class="muted small">Could not update activities. Showing last loaded data.</p>' : "") + activities(selected, Infinity, true) + '</div></div></section>';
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
    if (data.activityPage) {
      activityPage += Number(data.activityPage);
      render();
      workspace.querySelector('[data-activity-page="' + data.activityPage + '"]:not(:disabled)')?.focus({preventScroll: true});
      return;
    }
    if (data.calendarDay && isCompact) {
      if (window.SYSTEM === "customer") return open(data.calendarDay);
      compactDate = data.calendarDay;
      render();
      compact.querySelector('[data-calendar-day="' + compactDate + '"]')?.focus({preventScroll:true});
      return;
    }
    const before = selected;
    if (data.calendarDay) selected = data.calendarDay;
    if ("calendarToday" in data) selected = today();
    if (data.calendarView) view = data.calendarView;
    if (data.calendarMove) {
      const step = Number(data.calendarMove);
      if (isCompact) compactDate = shiftOverviewDate(compactDate, 0, step);
      else selected = view === "Week" ? shiftOverviewDate(selected, 7 * step) : shiftOverviewDate(selected, 0, step);
    }
    if (data.calendarRecord) return records[Number(data.calendarRecord)]?.action?.();
    if (selected !== before) activityPage = 0;
    render();
    if (data.calendarDay) workspace.querySelector('[data-calendar-day="' + selected + '"]')?.focus({preventScroll:true});
  }

  compact.addEventListener("click", click);
  workspace.addEventListener("click", click);
  render();
  return {
    open, identify,
    update(apps, selectApp, activity = []) {
      const entries = apps.map(app => ({
        timestamp: app.created_at, title: app.reference_no || app.ref_no || "Application",
        detail: "Application submitted", status: app.status || "Pending Review", action: app.id && selectApp ? () => selectApp(app.id) : null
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

function showOverviewLoadError(error) {
  // Keep the real cause in the browser console (F12) so it can be fixed.
  if (error) console.error("Dashboard refresh failed:", error);
  overviewStatus("Could not refresh the dashboard. Refresh the page to retry. Previously loaded information may still be shown.");
  showApplicationListError(true);
  document.querySelectorAll("[data-overview-loading]").forEach(note => { note.textContent = "Data unavailable."; });
  overviewCalendar?.fail();
}

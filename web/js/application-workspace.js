function applicationListPage(box, records, render, settings = {}) {
  let state = box.applicationList;
  if (!state) {
    let toolbar = settings.toolbar;
    let pager = settings.pager;
    let input = settings.search;
    let statusSelect = settings.statusFilter;
    let sizeSelect = settings.pageSize;
    let sortSelect = null;
    let dateInput = null;

    if (!toolbar) {
      toolbar = document.createElement("div");
      toolbar.className = "application-toolbar";
      toolbar.innerHTML = (settings.search ? "" : '<label>Search<input type="search" placeholder="Reference or plan"></label>') +
        '<label>Status<select data-app-status><option value="">All statuses</option></select></label>' +
        '<label>Sort<select data-app-sort><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="reference">Reference</option>' + (settings.statusSort ? '<option value="status">Status</option>' : '') + '</select></label>' +
        (settings.dateFilter ? '<label>Submitted on<input type="date" data-app-date></label>' : '') +
        (settings.pageSizes ? '<label>Rows per page<select data-app-size><option>8</option><option>16</option><option>32</option></select></label>' : '');
      box.before(toolbar);
      input = settings.search || toolbar.querySelector("input");
      statusSelect = toolbar.querySelector("[data-app-status]");
      sortSelect = toolbar.querySelector("[data-app-sort]");
      dateInput = toolbar.querySelector("[data-app-date]");
      sizeSelect = toolbar.querySelector("[data-app-size]");
    } else {
      toolbar.classList.add("ui-toolbar");
      input = input || toolbar.querySelector("input[type=search]");
      statusSelect = statusSelect || toolbar.querySelector("select[aria-label*='status' i], select[id*='status' i]");
      sizeSelect = sizeSelect || toolbar.querySelector("select[aria-label*='row' i], select[id*='size' i]");
      sortSelect = toolbar.querySelector("[data-app-sort]");
    }

    if (!pager) {
      pager = document.createElement("div");
      pager.className = "application-pager";
      pager.innerHTML = '<p role="status" data-app-count></p><div class="row"><button type="button" class="btn btn-outline btn-sm" data-app-prev>Previous</button><button type="button" class="btn btn-outline btn-sm" data-app-next>Next</button></div>';
      box.after(pager);
    } else {
      pager.classList.add("ui-pager");
      if (!pager.querySelector("[data-app-prev]")) {
        pager.innerHTML = '<p role="status" data-app-count></p><div class="row"><button type="button" class="btn btn-outline btn-sm" data-app-prev>Previous</button><button type="button" class="btn btn-outline btn-sm" data-app-next>Next</button></div>';
      }
    }

    state = box.applicationList = {toolbar, pager, input, status: statusSelect, sort: sortSelect, date: dateInput, size: sizeSelect, page: 0, key: "", scope: null, searchAttached: false};

    if (input && !state.searchAttached) {
      input.addEventListener("input", render);
      state.searchAttached = true;
    }
    if (toolbar) toolbar.addEventListener("change", render);
    if (pager) {
      pager.querySelector("[data-app-prev]")?.addEventListener("click", () => { state.page--; render(); });
      pager.querySelector("[data-app-next]")?.addEventListener("click", () => { state.page++; render(); });
    }
  }
  const query = state.input?.value?.trim().toLowerCase() || "";
  const statusOf = settings.status || (record => record.status || "Pending Review");
  const statusOptions = settings.statusOptions || [...new Set(records.map(statusOf))].sort();
  if (state.status) {
    const options = '<option value="">All statuses</option>' + statusOptions.map(status =>
      '<option>' + escapeHtml(status) + '</option>').join("");
    if (state.options !== options) {
      const selected = state.status.value;
      state.status.innerHTML = options;
      state.status.value = statusOptions.includes(selected) ? selected : "";
      state.options = options;
    }
  }
  if (state.scope !== settings.scope) {
    if (state.status) state.status.value = "";
    if (state.date) state.date.value = "";
    state.scope = settings.scope;
  }
  const size = Number(state.size?.value || settings.defaultPageSize || 8);
  const key = JSON.stringify([query, state.status?.value || "", state.sort?.value || "", state.date?.value || "", state.scope, size]);
  if (state.key !== key) { state.page = 0; state.key = key; }
  const allowed = state.status?.value || "";
  const fields = settings.fields || (app => [app.reference_no || app.ref_no, app.plan_name]);
  const statusMatch = settings.statusMatch || ((app, value) => statusOf(app) === value);
  const matching = records.filter(app => (!allowed || statusMatch(app, allowed)) &&
    (!state.date?.value || overviewDateKey(app.created_at) === state.date.value) &&
    (!query || fields(app).join(" ").toLowerCase().includes(query)));
  const date = app => Date.parse(app.created_at) || 0;
  matching.sort((a, b) => state.sort?.value === "status" ?
    statusOf(a).localeCompare(statusOf(b)) || date(b) - date(a) : state.sort?.value === "reference" ?
    String(a.reference_no || a.ref_no || "").localeCompare(String(b.reference_no || b.ref_no || ""), undefined, {numeric: true}) :
    (state.sort?.value === "oldest" ? date(a) - date(b) : date(b) - date(a)));
  const pages = Math.max(1, Math.ceil(matching.length / size));
  state.page = Math.max(0, Math.min(pages - 1, state.page));
  const count = records.length;
  const caption = matching.length + " matching of " + count + " loaded" + (pages > 1 ? " · Page " + (state.page + 1) + " of " + pages : "");
  const summary = state.pager?.querySelector("[data-app-count]") || state.pager?.querySelector("p[role=status]");
  if (summary && summary.textContent !== caption) summary.textContent = caption;
  const prev = state.pager?.querySelector("[data-app-prev]");
  const next = state.pager?.querySelector("[data-app-next]");
  if (prev) prev.disabled = state.page === 0;
  if (next) next.disabled = state.page === pages - 1;
  const rowEl = state.pager?.querySelector(".row");
  if (rowEl) rowEl.hidden = pages === 1;
  return matching.slice(state.page * size, (state.page + 1) * size);
}

function resetApplicationList(boxId) {
  const state = document.getElementById(boxId)?.applicationList;
  if (!state) return;
  state.input.value = "";
  state.status.value = "";
  if (state.date) state.date.value = "";
  state.page = 0;
}

function showApplicationListError(failed) {
  document.querySelectorAll(".application-record-list").forEach(box => {
    let note = box.parentElement.querySelector("[data-application-error]");
    if (!note && failed) {
      note = document.createElement("p");
      note.dataset.applicationError = "";
      note.className = "muted small";
      note.setAttribute("role", "status");
      note.textContent = "Applications could not be refreshed. Reload to retry.";
      box.before(note);
    }
    if (note) note.hidden = !failed;
  });
}

const applicationDialogFocus = new WeakMap();

function openApplicationDialog(id, close, opener = document.activeElement) {
  const dialog = document.getElementById(id);
  const panel = dialog.querySelector(".modal-box");
  if (dialog.classList.contains("hidden")) applicationDialogFocus.set(dialog, opener);
  panel.tabIndex = -1;
  panel.onkeydown = event => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else keepFocusInDialog(event, panel);
  };
  dialog.classList.remove("hidden");
  panel.focus({preventScroll: true});
}

function closeApplicationDialog(id) {
  const dialog = document.getElementById(id);
  dialog.classList.add("hidden");
  const opener = applicationDialogFocus.get(dialog);
  if (opener?.isConnected) opener.focus({preventScroll: true});
  else document.getElementById("main-content")?.focus({preventScroll: true});
  applicationDialogFocus.delete(dialog);
}

function applicationLocation(app) {
  const lat = app.latitude ?? app.lat;
  const lng = app.longitude ?? app.lng;
  if (lat == null || lng == null || String(lat).trim() === "" || String(lng).trim() === "" ||
      !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng)) || Math.abs(Number(lat)) > 90 || Math.abs(Number(lng)) > 180) {
    return '<p class="muted small">No map pin is on file. Use the recorded service address.</p>';
  }
  return '<a class="link-btn" href="https://www.openstreetmap.org/?mlat=' + Number(lat) + '&amp;mlon=' + Number(lng) +
    '#map=16/' + Number(lat) + '/' + Number(lng) + '" target="_blank" rel="noopener noreferrer">Open recorded map pin</a>';
}

function applicationRecordHistory(app) {
  return '<ol class="customer-timeline"><li><strong>Application submitted</strong><small>' + escapeHtml(formatDate(app.created_at)) +
    '</small></li>' + (app.updated_at && app.updated_at !== app.created_at ? '<li><strong>Last recorded update</strong><small>' +
    escapeHtml(formatDate(app.updated_at)) + '</small></li>' : '') + '</ol>';
}

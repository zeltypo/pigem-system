const supportedFormTypes = ["text", "email", "tel", "date", "select", "radio", "checkbox", "textarea", "document"];
let publishedApplicationForm = {id: null, definition: {fields: []}};

async function securedContent(path, payload) {
  const token = await dbGetToken();
  if (!token) throw new Error("Sign in to continue.");
  return pigemRequest(path, {
    method: payload === undefined ? "GET" : "POST",
    headers: {Authorization: "Bearer " + token, "Content-Type": "application/json"},
    ...(payload === undefined ? {} : {body: JSON.stringify(payload)})
  });
}

function contentTime(value) {
  return new Intl.DateTimeFormat("en-PH", {timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short"}).format(new Date(value));
}

function contentDateInput(value) {
  return value ? new Date(Date.parse(value) + 28800000).toISOString().slice(0, 16) : "";
}

function renderExtraField(field) {
  const id = "application-extra-" + field.key;
  const label = escapeHtml(field.label) + (field.required ? " (required)" : "");
  const required = field.required ? " required" : "";
  const help = field.help ? '<p class="small muted">' + escapeHtml(field.help) + '</p>' : "";
  const attrs = ' id="' + id + '" name="' + id + '"' + required;
  if (field.type === "radio") {
    return '<fieldset><legend>' + label + '</legend>' + field.options.map(option =>
      '<label class="check"><input type="radio" name="' + id + '" value="' + escapeHtml(option) + '"' + required + '> ' + escapeHtml(option) + '</label>'
    ).join("") + help + '</fieldset>';
  }
  let input = "";
  if (field.type === "select") input = '<select' + attrs + '><option value="">Choose an option</option>' +
    field.options.map(option => '<option>' + escapeHtml(option) + '</option>').join("") + '</select>';
  else if (field.type === "textarea") input = '<textarea' + attrs + ' maxlength="1000"></textarea>';
  else if (field.type === "document") input = '<input type="file"' + attrs + ' accept="image/jpeg,image/png,image/webp">';
  else input = '<input type="' + (supportedFormTypes.includes(field.type) ? field.type : "text") + '"' + attrs + '>';
  return '<div class="field"><label for="' + id + '">' + label + '</label>' + input + help + '</div>';
}

function renderPublishedForm(form) {
  const extras = document.getElementById("published-extra-fields");
  if (!extras || extras.dataset.loaded !== undefined) return;
  publishedApplicationForm = form;
  const definition = form.definition;
  const intro = document.getElementById("published-form-info");
  // No big form title on the Apply page; only the manager's short description, if any.
  intro.innerHTML = definition.description ? '<p class="muted">' + escapeHtml(definition.description) + '</p>' : '';
  for (const [name, label] of Object.entries(definition.labels || {})) {
    const element = document.querySelector('label[for="' + name + '"]');
    if (element) {
      const required = element.querySelector(".req-mark");
      element.textContent = label;
      if (required) element.append(" ", required);
    }
  }
  for (const [index, label] of Object.entries(definition.sections || {})) {
    SECTION_TITLES[Number(index)] = label;
    const heading = document.querySelector("#panel-" + index + " h3");
    if (heading) heading.textContent = label;
  }
  document.getElementById("published-document-help").textContent = definition.document_help || "";
  extras.dataset.loaded = String(form.id);
  extras.hidden = !definition.fields.length;
  extras.innerHTML = definition.fields.length ? '<h3>Additional requirements</h3>' + definition.fields.map(renderExtraField).join("") : "";
}

async function applicationExtras(upload = file => uploadPrivatePhoto("original", file)) {
  const answers = {};
  const files = {};
  for (const field of publishedApplicationForm.definition.fields) {
    const name = "application-extra-" + field.key;
    const input = field.type === "radio" ? document.querySelector('input[name="' + name + '"]:checked') : document.getElementById(name);
    if ((input && !input.checkValidity()) || (field.required && !input)) {
      if (input) input.reportValidity();
      throw new Error("Complete the field: " + field.label);
    }
    if (!input) continue;
    if (field.type === "document") {
      if (input.files[0]) {
        const issue = documentPhotoError(input.files[0]);
        if (issue) throw new Error(field.label + ": " + issue);
        files[field.key] = input.files[0];
      }
    } else {
      answers[field.key] = field.type === "checkbox" ? input.checked : input.value;
    }
  }
  const documents = {};
  for (const [key, file] of Object.entries(files)) documents[key] = await upload(file);
  return {form_version: publishedApplicationForm.id, custom_answers: answers, additional_documents: documents};
}

function applicationFormSummary(app) {
  const fields = app.form_snapshot?.fields || [];
  if (!app.form_version_id) return "";
  if (!fields.length) return '<p class="small muted">Application form version ' + escapeHtml(app.form_version_id) + '</p>';
  return '<section class="section-card"><h3>Submitted additional requirements</h3><p class="small muted">Form version ' +
    escapeHtml(app.form_version_id) + '</p><dl>' + fields.map(field => {
      const value = app.custom_answers?.[field.key];
      const path = app.additional_documents?.[field.key];
      return '<dt>' + escapeHtml(field.label) + '</dt><dd>' + (path ?
        '<button type="button" class="btn btn-outline btn-sm" data-private-document="' + escapeHtml(path) + '">View document</button>' :
        escapeHtml(value === true ? "Yes" : value ?? "No answer")) + '</dd>';
    }).join("") + '</dl></section>';
}

document.addEventListener("click", async event => {
  const button = event.target.closest("[data-private-document]");
  if (!button) return;
  try {
    const token = await dbGetToken();
    const result = await pigemRequest("documents/link", {method: "POST",
      headers: {Authorization: "Bearer " + token, "Content-Type": "application/json"},
      body: JSON.stringify({path: button.dataset.privateDocument})});
    const link = document.createElement("a");
    link.href = result.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open private document";
    button.replaceWith(link);
    link.focus();
    setTimeout(() => {
      if (link.isConnected) link.replaceWith(button);
    }, 90000);
  } catch (error) {
    showAlert("Document unavailable", escapeHtml(error.message));
  }
});

const NOTICE_TYPES = {
  scheduled_maintenance: ["Scheduled maintenance", "is-maintenance"],
  emergency_maintenance: ["Emergency maintenance", "is-maintenance"],
  service_advisory: ["Service advisory", "is-advisory"],
  general: ["Announcement", "is-general"]
};

// "Dec 20, 2026, 3:06 PM - 3:10 PM" (the date is shown once when start and end are on the same day).
function noticeTimeRange(start, end) {
  const day = value => new Intl.DateTimeFormat("en-PH", {timeZone: "Asia/Manila", dateStyle: "medium"}).format(new Date(value));
  const time = value => new Intl.DateTimeFormat("en-PH", {timeZone: "Asia/Manila", timeStyle: "short"}).format(new Date(value));
  return day(start) === day(end) ? day(start) + ", " + time(start) + " - " + time(end)
    : contentTime(start) + " - " + contentTime(end);
}

function noticeHidden(id) {
  try { return localStorage.getItem("pigem_hidden_notice_" + id) === "1"; } catch (error) { return false; }
}

function hideNotice(button) {
  try { localStorage.setItem("pigem_hidden_notice_" + button.dataset.noticeId, "1"); } catch (error) {}
  button.closest(".site-notice").remove();
  const notices = document.getElementById("site-announcements");
  if (notices && !notices.querySelector(".site-notice")) notices.hidden = true;
}

// Public announcements: one card per announcement, colored by type, with a Hide button.
// Pages without #site-announcements (the Apply form) show only the "submissions paused" note.
function renderAnnouncements(data) {
  const paused = document.getElementById("apply-maintenance-note");
  if (paused) paused.hidden = !data.maintenance;
  const notices = document.getElementById("site-announcements");
  if (!notices) return;
  const list = (data.announcements || []).filter(item => item.content && item.content.title && !noticeHidden(item.id));
  notices.hidden = !list.length && !data.maintenance;
  notices.innerHTML = (data.maintenance
    ? '<p class="site-notice is-maintenance"><strong>New applications are paused during maintenance.</strong> You can still sign in and check your applications.</p>' : "") +
    list.map(({id, content, starts_at, ends_at}) => {
      const type = NOTICE_TYPES[content.type] || NOTICE_TYPES.general;
      const upcoming = Date.parse(starts_at) > Date.now();
      return '<article class="site-notice ' + type[1] + '"><div class="site-notice-body">' +
        '<div class="site-notice-head"><span class="site-notice-type">' + type[0] + '</span>' +
        '<span class="site-notice-status ' + (upcoming ? 'is-upcoming">Upcoming' : 'is-live">Happening now') + '</span>' +
        '<span class="site-notice-when">' + noticeTimeRange(starts_at, ends_at) + ' (Philippine time)</span></div>' +
        '<h2>' + escapeHtml(content.title) + '</h2>' +
        (content.description ? '<p>' + escapeHtml(content.description) + '</p>' : '') +
        (content.services ? '<p><b>Affected:</b> ' + escapeHtml(content.services) + '</p>' : '') +
        (content.instructions ? '<p>' + escapeHtml(content.instructions) + '</p>' : '') +
        '<p class="site-notice-meta">Questions? Call <a href="tel:+63464580908">(046) 458-0908</a></p></div>' +
        '<button type="button" class="site-notice-close" data-notice-id="' + Number(id) + '" onclick="hideNotice(this)" aria-label="Hide this announcement">' +
        '<span class="icon icon-close" aria-hidden="true"></span></button></article>';
    }).join("");
}

function renderSiteContent(data) {
  renderAnnouncements(data);
  const promotions = document.getElementById("published-promotions");
  const promotionItems = (data.promotions || []).filter(item => item.content && item.content.title);
  if (promotions) {
    // No promotion: the slot shows nothing at all.
    promotions.hidden = !promotionItems.length;
    promotions.innerHTML = promotions.hidden ? "" : '<h2>Promotions</h2>' + promotionItems.map(({content, plan_id}) =>
      '<article class="card"><h3>' + escapeHtml(content.title) + '</h3>' +
      (content.image ? '<img alt="" loading="lazy" src="' + escapeHtml(getImageUrl(content.image)) + '">' : '') +
      '<p>' + escapeHtml(content.description) + '</p>' +
      (plan_id ? '<a href="apply.html?plan=' + encodeURIComponent(plan_id) + '">' + escapeHtml(content.cta || "View plan") + '</a>' : '') +
      '</article>').join("");
  }
  renderPublishedForm(data.form);
}

async function checkApplicationAvailability() {
  const data = await pigemRequest("content/public");
  renderSiteContent(data);
  if (data.form.id !== publishedApplicationForm.id) {
    throw new Error("The application form changed. Reload the page to review the latest form.");
  }
  if (data.maintenance) throw new Error("New submissions are temporarily paused. Keep this page open to preserve your draft and selected photos.");
}

document.addEventListener("DOMContentLoaded", () => {
  if (document.getElementById("site-announcements") || document.getElementById("published-extra-fields")) {
    const refresh = () => pigemRequest("content/public").then(renderSiteContent).catch(() => {});
    window.addEventListener("pageshow", event => { if (event.persisted) refresh(); });
    refresh();
    if (!document.getElementById("published-extra-fields")) {
      setInterval(() => { if (!document.hidden) refresh(); }, 60000);
    }
  }
});

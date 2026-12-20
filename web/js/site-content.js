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

function renderSiteContent(data) {
  const notices = document.getElementById("site-announcements");
  const announcements = (data.announcements || []).filter(item => item.content && item.content.title);
  if (notices) {
    notices.hidden = !announcements.length && !data.maintenance;
    notices.innerHTML = notices.hidden ? "" : (data.maintenance ? '<p><strong>New application submissions are paused.</strong> You can still sign in and check existing applications.</p>' : '') +
      announcements.map(({content, starts_at, ends_at}) =>
        '<article><h2>' + escapeHtml(content.title) + '</h2><p>' + escapeHtml(content.description) + '</p>' +
        '<p class="small">' + contentTime(starts_at) + ' to ' + contentTime(ends_at) + ' (Philippine time)</p>' +
        (content.services ? '<p>Affected services: ' + escapeHtml(content.services) + '</p>' : '') +
        (content.instructions ? '<p>' + escapeHtml(content.instructions) + '</p>' : '') + '</article>'
      ).join("") + '<p class="small">PIGEM support: <a href="tel:+63464580908">(046) 458-0908</a></p>';
  }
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

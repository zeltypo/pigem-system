const editor = document.getElementById("site-content-editor");
const allContentKinds = {announcements: "Announcements", promotions: "Promotions", forms: "Application Forms"};
// A page can limit the editor to some sections, e.g. Manager: data-content-kinds="forms".
const editorKindList = (editor?.dataset.contentKinds || "").split(",").map(kind => kind.trim()).filter(kind => allContentKinds[kind]);
const contentKinds = editorKindList.length ? Object.fromEntries(editorKindList.map(kind => [kind, allContentKinds[kind]])) : allContentKinds;
const CONTENT_LOCK_TEXT = "Publish an announcement first to unlock website editing.";
const contentFields = {
  announcements: [["title","Title"],["description","Description","textarea"],["type","Announcement type","select",["general","scheduled_maintenance","emergency_maintenance","service_advisory"]],["services","Affected services"],["instructions","Customer instructions","textarea"]],
  promotions: [["title","Title"],["description","Description","textarea"],["image","Website Assets image path"],["plan_id","Related plan"],["display_order","Display order","number"],["cta","Call to action"]],
  forms: [["title","Form title"],["description","Form description","textarea"],["document_help","Document upload instructions","textarea"]]
};
let contentRecords = {};
let contentKind = Object.keys(contentKinds)[0];
let selectedContent = null;

function editorInput([key, label, type, options], value = "") {
  const name = ' name="' + key + '"';
  if (key === "plan_id") {
    return '<label>Related internet plan<select' + name + '><option value="">No related plan</option>' +
      (contentRecords.plans || []).map(plan => '<option value="' + escapeHtml(plan.id) + '"' +
        (plan.id === value ? ' selected' : '') + '>' + escapeHtml(plan.name) + '</option>').join("") + '</select></label>';
  }
  return '<label>' + escapeHtml(label) + (type === "textarea" ? '<textarea' + name + '>' + escapeHtml(value) + '</textarea>' :
    type === "select" ? '<select' + name + '>' + options.map(option => '<option value="' + escapeHtml(option) + '"' +
      (option === value ? " selected" : "") + '>' + escapeHtml(option.replaceAll("_", " ")) + '</option>').join("") + '</select>' :
    '<input' + name + ' type="' + (type || "text") + '" value="' + escapeHtml(value) + '">') + '</label>';
}

function extraFieldEditor(field = {}) {
  return '<fieldset data-extra-editor><legend>Additional field</legend>' +
    editorInput(["key","Field key (lowercase letters, numbers and underscores)"], field.key) +
    editorInput(["label","Label"], field.label) +
    editorInput(["type","Field type","select",supportedFormTypes], field.type) +
    editorInput(["help","Help text"], field.help) +
    editorInput(["options","Choices (comma separated for select or radio)"], (field.options || []).join(", ")) +
    '<label class="check"><input type="checkbox" name="required"' + (field.required ? ' checked' : '') + '> Required</label>' +
    '<div class="row"><button type="button" class="btn btn-outline btn-sm" data-field-action="up">Move up</button>' +
    '<button type="button" class="btn btn-outline btn-sm" data-field-action="remove">Remove</button></div></fieldset>';
}

const contentStateTones = {draft: "amber", scheduled: "gray", published: "green", ended: "red", archived: "red"};

function contentStateBadge(state) {
  return workflowBadge(String(state || "new draft").replace(/^./, c => c.toUpperCase()), contentStateTones[state] || "amber");
}

function renderContentEditor() {
  const records = contentRecords[contentKind] || [];
  const row = records.find(item => item.id === selectedContent);
  const values = row ? {...(row.content || row.definition), ...row} : {};
  const staff = document.body.querySelector('[data-workspace="Admin"]');
  const editable = !row || row.state === "draft" || row.state === "scheduled";
  const action = (key, name, extra = "") => '<button type="button" class="btn btn-outline btn-sm" data-content-action="' + key + '"' + extra + '>' + name + '</button>';
  let actions = "";
  if (row && ["draft", "scheduled"].includes(row.state)) actions += action("publish", "Publish");
  if (contentKind === "announcements" && row?.state === "draft") actions += action("schedule", "Schedule");
  if (contentKind === "announcements" && ["scheduled","published"].includes(row?.state)) actions += action("end", "End announcement");
  if (["draft","ended"].includes(row?.state) || contentKind === "promotions" && row?.state === "published") actions += action("archive", "Archive");
  if (contentKind === "announcements" && staff) {
    if (row?.state === "published" && row.content.type.endsWith("maintenance") && !contentRecords.maintenance) actions += action("start_maintenance", "Pause new applications");
    if (contentRecords.maintenance) actions += action("end_maintenance", "Reopen new applications");
  }
  const kindButtons = Object.keys(contentKinds).length > 1;
  editor.innerHTML = '<div class="content-section-bar" role="group" aria-label="Website content sections">' +
    (kindButtons ? '' : '<span class="content-section-single">' + escapeHtml(contentKinds[contentKind]) + '</span>') +
    Object.entries(kindButtons ? contentKinds : {}).map(([key, label]) => '<button type="button" class="btn btn-outline btn-sm" data-content-kind="' + key +
      '" aria-pressed="' + (key === contentKind) + '">' + label + '</button>').join("") +
    '<button type="button" class="btn btn-primary btn-sm content-save-draft" data-content-action="save"' + (editable ? '' : ' disabled title="Only drafts and scheduled items can be edited."') + '>Save draft</button></div>' +
    (contentKinds.announcements ? '<p class="small content-intake">New applications: ' + (contentRecords.maintenance ?
      '<span class="state-pill is-off">Paused</span>' : '<span class="state-pill is-on">Open</span>') + '</p>' : '') +
    '<div class="content-editor-grid"><label>Record<select data-content-record><option value="">New draft</option>' + records.map(record =>
      '<option value="' + record.id + '"' + (record.id === row?.id ? ' selected' : '') + '>#' + record.id +
      ' ' + escapeHtml((record.content || record.definition).title) + ' (' + escapeHtml(record.state) + ')</option>').join("") +
    '</select></label><p class="content-record-state">Status: ' + contentStateBadge(row?.state || "draft") + '</p></div>' +
    '<form data-content-form><fieldset' + (editable ? '' : ' disabled') + '><legend>' + contentKinds[contentKind] + '</legend><div class="content-editor-grid">' +
    contentFields[contentKind].map(field => editorInput(field, values[field[0]] ?? "")).join("") +
    (contentKind === "forms" ? '' : editorInput(["starts_at","Starts (Philippine time)","datetime-local"],contentDateInput(values.starts_at)) +
      editorInput(["ends_at","Ends (Philippine time)","datetime-local"],contentDateInput(values.ends_at))) + '</div>' +
    (contentKind === "forms" ? '<details><summary>Section headings and core field labels</summary><div class="content-editor-grid">' +
      ["Plan","Personal information","Contact information","Installation location","Documents","Consent"].map((label, i) =>
        editorInput(["section-" + i,label + " heading"],values.sections?.[i])).join("") +
      [["first_name","First name"],["middle_name","Middle name"],["last_name","Last name"],["birth_date","Birth date"],["email","Email"],["phone","Telephone"],["phone_alt","Other telephone"],["street","Street"],["barangay","Barangay"],["city","City"],["province","Province"],["id_type","ID type"],["id_number","ID number"]].map(([key,label]) =>
        editorInput(["label-" + key,label + " label"],values.labels?.[key])).join("") +
      '</div></details><p class="small muted">Core fields and ID photos keep their established validation. Additional documents are private and reviewed by staff.</p><div data-extra-editors>' +
      (values.fields || []).map(extraFieldEditor).join("") + '</div>' + action("add_field", "Add field") : '') +
    '</fieldset></form>' + (actions ? '<div class="row content-editor-actions">' + actions + '</div>' : '') +
    '<p class="small muted" role="status" data-content-message></p>' +
    '<section class="content-preview" aria-labelledby="content-preview-title"><h3 id="content-preview-title">Preview</h3>' +
    '<p class="small muted">How this looks to customers. It updates as you type.</p><div data-content-preview></div></section>';
  renderContentPreview();
}

function renderContentPreview() {
  const box = editor?.querySelector("[data-content-preview]");
  if (!box) return;
  let data;
  try { data = editorValues(); } catch { return; }
  const safeFields = (data.fields || []).map((field, i) => ({...field, key: "preview_" + i}));
  const times = [data.starts_at,data.ends_at].filter(value => value && Number.isFinite(Date.parse(value)));
  box.innerHTML = '<h4>' + escapeHtml(data.title || "Untitled") + '</h4>' + (data.description ? '<p>' + escapeHtml(data.description) + '</p>' : '') +
    (times.length ? '<p class="small muted">' + times.map(contentTime).join(" to ") + '</p>' : '') +
    [data.services,data.instructions,data.document_help].filter(Boolean).map(value => '<p>' + escapeHtml(value) + '</p>').join("") +
    (data.image && /^[A-Za-z0-9_/-]+\.(png|jpg|jpeg|webp)$/i.test(data.image) ? '<img alt="" src="' + escapeHtml(getImageUrl(data.image)) + '">' : '') +
    (data.cta ? '<p><span class="btn btn-primary btn-sm" aria-hidden="true">' + escapeHtml(data.cta) + '</span></p>' : '') +
    '<div inert>' + safeFields.map(renderExtraField).join("") + '</div>';
}

function editorValues() {
  const form = editor.querySelector("form");
  if (form.querySelector("fieldset").disabled) {
    const row = contentRecords[contentKind].find(item => item.id === selectedContent);
    return {...(row.definition || row.content), ...row};
  }
  const value = name => form.elements.namedItem(name).value;
  const values = Object.fromEntries(contentFields[contentKind].map(([key]) => [key, value(key)]));
  if (contentKind !== "forms") {
    values.starts_at = value("starts_at") ? value("starts_at") + ":00+08:00" : "";
    values.ends_at = value("ends_at") ? value("ends_at") + ":00+08:00" : "";
    if (contentKind === "promotions") values.display_order = Number(values.display_order);
    return values;
  }
  values.fields = Array.from(form.querySelectorAll("[data-extra-editor]"), box => {
    const get = name => box.querySelector('[name="' + name + '"]');
    return {key: get("key").value.trim(), label: get("label").value, type: get("type").value,
      help: get("help").value, options: get("options").value.split(",").map(option => option.trim()).filter(Boolean),
      required: get("required").checked};
  });
  values.sections = {};
  values.labels = {};
  for (const input of form.querySelectorAll('input[name^="section-"],input[name^="label-"]')) {
    if (!input.value.trim()) continue;
    const [kind, key] = input.name.split("-");
    (kind === "section" ? values.sections : values.labels)[key] = input.value;
  }
  return values;
}

async function loadContentEditor() {
  if (!editor) return;
  editor.textContent = "Loading website content…";
  try {
    contentRecords = await securedContent("content/manage");
    renderContentEditor();
  } catch (error) {
    editor.textContent = error.message;
  }
}

editor?.addEventListener("change", event => {
  if (event.target.matches("[data-content-record]")) {
    selectedContent = Number(event.target.value) || null;
    renderContentEditor();
  }
});
editor?.addEventListener("input", event => {
  if (event.target.closest("[data-content-form]")) renderContentPreview();
});

editor?.addEventListener("submit", event => event.preventDefault());

const contentConfirmations = {
  save: ["Save this draft?", "Your changes are saved as a draft. Customers do not see drafts.", "Save draft"],
  publish: ["Publish this?", "It will appear on the public website.", "Publish"],
  schedule: ["Schedule this announcement?", "It will appear at the start time you set.", "Schedule"],
  end: ["End this announcement?", "It will be removed from the public website.", "End announcement"],
  archive: ["Archive this?", "It will be moved out of the active list.", "Archive"],
  start_maintenance: ["Pause new applications?", "Customers can still sign in and check their existing applications.", "Pause"],
  end_maintenance: ["Reopen new applications?", "Customers can send new applications again.", "Reopen"]
};

async function runContentAction(action, target) {
  const data = action === "save" ? editorValues() : {};
  const isNew = action === "save" && !selectedContent;
  target.disabled = true;
  try {
    await securedContent("content/manage", {kind:contentKind, action, id:selectedContent, data:action === "save" ? data : {}});
    contentRecords = await securedContent("content/manage");
    // A new draft gets selected so its Publish button shows straight away (records come newest first).
    if (isNew) selectedContent = (contentRecords[contentKind] || [])[0]?.id || null;
    renderContentEditor();
    const message = editor.querySelector("[data-content-message]");
    if (message) message.textContent = action === "save" ? "Draft saved. Press Publish when you are ready." :
      action === "publish" ? "Published." : "Change saved.";
  } catch (error) {
    const message = editor.querySelector("[data-content-message]");
    if (message) message.textContent = error.status === 423 ? CONTENT_LOCK_TEXT : error.message;
    if (error.status === 423 && typeof loadCmsState === "function") loadCmsState();
  } finally {
    if (target.isConnected) target.disabled = false;
  }
}

editor?.addEventListener("click", event => {
  const target = event.target.closest("button");
  if (!target) return;
  if (target.dataset.contentKind) {
    contentKind = target.dataset.contentKind;
    selectedContent = null;
    renderContentEditor();
    editor.querySelector('[data-content-kind="' + contentKind + '"]')?.focus();
    return;
  }
  if (target.dataset.fieldAction) {
    const field = target.closest("[data-extra-editor]");
    if (target.dataset.fieldAction === "remove") field.remove();
    else if (field.previousElementSibling) field.before(field.previousElementSibling);
    renderContentPreview();
    return;
  }
  const action = target.dataset.contentAction;
  if (action === "add_field") {
    const fields = editor.querySelector("[data-extra-editors]");
    if (fields.children.length < 12) fields.insertAdjacentHTML("beforeend", extraFieldEditor());
    renderContentPreview();
    return;
  }
  if (!action || !contentConfirmations[action]) return;
  const [title, message, label] = contentConfirmations[action];
  openConfirmPopup(title, escapeHtml(message), label, () => runContentAction(action, target),
    ["end", "archive", "start_maintenance"].includes(action));
});

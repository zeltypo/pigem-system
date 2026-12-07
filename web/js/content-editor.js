const editor = document.getElementById("site-content-editor");
const contentKinds = {announcements: "Announcements", promotions: "Promotions", forms: "Application Forms"};
const contentFields = {
  announcements: [["title","Title"],["description","Description","textarea"],["type","Announcement type","select",["general","scheduled_maintenance","emergency_maintenance","service_advisory"]],["services","Affected services"],["instructions","Customer instructions","textarea"]],
  promotions: [["title","Title"],["description","Description","textarea"],["image","Website Assets image path"],["plan_id","Related plan"],["display_order","Display order","number"],["cta","Call to action"]],
  forms: [["title","Form title"],["description","Form description","textarea"],["document_help","Document upload instructions","textarea"]]
};
let contentRecords = {};
let contentKind = "announcements";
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

function renderContentEditor() {
  const records = contentRecords[contentKind] || [];
  const row = records.find(item => item.id === selectedContent);
  const values = row ? {...(row.content || row.definition), ...row} : {};
  const staff = document.body.querySelector('[data-workspace="Admin"]');
  const editable = !row || row.state === "draft" || row.state === "scheduled";
  const action = (key, name) => '<button type="button" class="btn btn-outline btn-sm" data-content-action="' + key + '">' + name + '</button>';
  let actions = editable ? action("save", "Save draft") : "";
  if (row && ["draft", "scheduled"].includes(row.state)) actions += action("publish", "Publish");
  if (contentKind === "announcements" && row?.state === "draft") actions += action("schedule", "Schedule");
  if (contentKind === "announcements" && ["scheduled","published"].includes(row?.state)) actions += action("end", "End announcement");
  if (["draft","ended"].includes(row?.state) || contentKind === "promotions" && row?.state === "published") actions += action("archive", "Archive");
  if (contentKind === "announcements" && staff) {
    if (row?.state === "published" && row.content.type.endsWith("maintenance")) actions += action("start_maintenance", "Pause new applications");
    actions += action("end_maintenance", "Resume new applications");
  }
  editor.innerHTML = '<h2>Website Content Management</h2><p class="small muted">' +
    (contentRecords.maintenance ? "New application submissions are paused." : "New application submissions are open.") +
    '</p><div class="content-editor-grid"><label>Section<select data-content-kind>' +
    Object.entries(contentKinds).map(([key, label]) => '<option value="' + key + '"' + (key === contentKind ? ' selected' : '') + '>' + label + '</option>').join("") +
    '</select></label><label>Record<select data-content-record><option value="">New draft</option>' + records.map(record =>
      '<option value="' + record.id + '"' + (record.id === row?.id ? ' selected' : '') + '>#' + record.id +
      ' ' + escapeHtml((record.content || record.definition).title) + ' (' + escapeHtml(record.state) + ')</option>').join("") +
    '</select></label></div><form data-content-form><fieldset' + (editable ? '' : ' disabled') + '><legend>' + contentKinds[contentKind] + '</legend><div class="content-editor-grid">' +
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
    '</fieldset></form><div class="row content-editor-actions">' + action("preview", "Preview") + actions + '</div><p class="small muted" role="status" data-content-message></p>';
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
  if (event.target.matches("[data-content-kind]")) {
    contentKind = event.target.value;
    selectedContent = null;
  } else if (event.target.matches("[data-content-record]")) selectedContent = Number(event.target.value) || null;
  else return;
  renderContentEditor();
});

editor?.addEventListener("submit", event => event.preventDefault());
editor?.addEventListener("click", async event => {
  const target = event.target.closest("button");
  if (!target) return;
  if (target.dataset.fieldAction) {
    const field = target.closest("[data-extra-editor]");
    if (target.dataset.fieldAction === "remove") field.remove();
    else if (field.previousElementSibling) field.before(field.previousElementSibling);
    return;
  }
  const action = target.dataset.contentAction;
  if (action === "add_field") {
    const fields = editor.querySelector("[data-extra-editors]");
    if (fields.children.length < 12) fields.insertAdjacentHTML("beforeend", extraFieldEditor());
    return;
  }
  if (!action) return;
  const data = ["save", "preview"].includes(action) ? editorValues() : {};
  if (action === "preview") {
    const safeFields = (data.fields || []).map((field, i) => ({...field, key: "preview_" + i}));
    const times = [data.starts_at,data.ends_at].filter(value => value && Number.isFinite(Date.parse(value)));
    openPopup('<h2>' + escapeHtml(data.title || "Preview") + '</h2><p>' + escapeHtml(data.description || "") + '</p>' +
      times.map(time => '<p class="small">' + contentTime(time) + '</p>').join("") +
      [data.services,data.instructions,data.document_help].filter(Boolean).map(value => '<p>' + escapeHtml(value) + '</p>').join("") +
      (data.image && /^[A-Za-z0-9_/-]+\.(png|jpg|jpeg|webp)$/i.test(data.image) ? '<img alt="" src="' + escapeHtml(getImageUrl(data.image)) + '">' : '') +
      safeFields.map(renderExtraField).join("") + '<button type="button" class="btn btn-primary mt" onclick="closePopup()">Close Preview</button>', {wide:true,closeOnEscape:true});
    return;
  }
  if (["start_maintenance","end_maintenance","publish","archive"].includes(action) &&
      !window.confirm(action === "start_maintenance" ? "Pause new application submissions? Customers can still sign in and check existing applications." : "Confirm this content change?")) return;
  target.disabled = true;
  try {
    await securedContent("content/manage", {kind:contentKind, action, id:selectedContent, data:action === "save" ? data : {}});
    await loadContentEditor();
    const message = editor.querySelector("[data-content-message]");
    if (message) message.textContent = "Change saved.";
  } catch (error) {
    editor.querySelector("[data-content-message]").textContent = error.message;
  } finally {
    if (target.isConnected) target.disabled = false;
  }
});

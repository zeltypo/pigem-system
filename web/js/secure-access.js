function isValidEmailOtp(code) {
  return /^[0-9]{6}$/.test(code);
}

function emailOtpErrorMessage(error) {
  if (error?.status === 429 || error?.code === "over_request_rate_limit") {
    return "Too many attempts. Wait a few minutes before trying again.";
  }
  if (error?.code === "otp_expired" || error?.code === "invalid_credentials") {
    return "This code is invalid, expired, or already used. Request a new code.";
  }
  return "Could not verify the email code. Try again.";
}

async function pigemRequest(path, options) {
  var reading = !options || !options.method || options.method === "GET";
  var response;
  try {
    response = await fetch("/api/" + path, { cache: "no-store", ...options });
  } catch (error) {
    if (!reading) throw error;
    response = null;
  }
  // A read that hits a brief network or server hiccup is tried once more after 1.5 seconds.
  if (reading && (!response || [502, 503, 504].includes(response.status))) {
    await new Promise(function (done) { setTimeout(done, 1500); });
    response = await fetch("/api/" + path, { cache: "no-store", ...options });
  }
  if (!response.ok) {
    var data = await response.json().catch(() => ({}));
    var error = new Error(typeof data.detail === "string" ? data.detail : "The account service is unavailable.");
    error.status = response.status;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}

async function secureCurrentUser() {
  var token = await dbGetToken();
  if (!token) return null;
  try {
    var profile = await secureAccountRequest("session", { headers: { Authorization: "Bearer " + token } });
    return SYSTEM_ROLES[SYSTEM]?.includes(profile.role) ? profile : null;
  } catch (error) {
    if (error.status === 401 || error.status === 403) return null;
    throw error;
  }
}

function passwordRecoveryLink() {
  const fragment = new URLSearchParams(location.hash.slice(1));
  const query = new URLSearchParams(location.search);
  const hash = fragment.get("pigem_recovery") ||
    (query.get("type") === "recovery" ? query.get("token_hash") : null);
  const implicit = fragment.get("type") === "recovery";
  if (!hash && !implicit && !fragment.has("error_code") && !query.has("error_code") &&
      !query.has("pigem_recovery") && query.get("type") !== "recovery") return null;
  return { hash };
}

const documentUploadLimit = window.PIGEM_CONFIG.DOCUMENT_LIMIT;
const phoneTransferLimit = window.PIGEM_CONFIG.PHONE_TRANSFER_LIMIT;
const documentFormats = window.PIGEM_CONFIG.IMAGE_MIME;

window.PIGEM_DOCUMENT_LIMIT = documentUploadLimit;
window.PIGEM_PHONE_TRANSFER_LIMIT = phoneTransferLimit;
window.PIGEM_IMAGE_MIME = documentFormats;

function documentPhotoError(file) {
  if (!file?.size) return "Choose a photo that opens on your device.";
  if (!Object.values(documentFormats).includes(file.type)) return "Choose a JPG, PNG or WebP photo.";
  if (file.size > documentUploadLimit) return "This photo is too large. Choose a photo up to " + documentUploadLimit / 1000000 + " MB.";
  return "";
}

function phonePhotoLimitMessage() {
  return "Phone transfer converts photos to JPG and allows " + phoneTransferLimit / 1000000 +
    " MB total for the encoded transfer. To keep the original quality, upload the files directly.";
}

function documentPhotoLimitMessage() {
  return "JPG, PNG or WebP. Up to " + documentUploadLimit / 1000000 + " MB per photo.";
}

document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll("[data-document-upload-limit]").forEach(node => { node.textContent = documentPhotoLimitMessage(); });
  document.querySelectorAll("[data-phone-upload-limit]").forEach(node => { node.textContent = phonePhotoLimitMessage(); });
});

async function uploadPrivatePhoto(kind, file) {
  const problem = documentPhotoError(file);
  if (problem) throw new Error(problem);
  const {data, error} = await supabaseClient.auth.getUser();
  if (error || !data.user) throw new Error("Sign in again before uploading a photo.");
  const extension = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}[file.type];
  const path = kind + "/" + data.user.id + "/" + crypto.randomUUID() + "." + extension;
  const uploaded = await supabaseClient.storage.from("documents").upload(path, file, {upsert: false});
  if (uploaded.error) {
    const status = Number(uploaded.error.statusCode || uploaded.error.status);
    if (status === 413) throw new Error("This photo is too large. " + documentPhotoLimitMessage());
    if (status === 415) throw new Error("Choose a JPG, PNG or WebP photo.");
    throw new Error("Could not upload the photo. Please try again.");
  }
  return path;
}

async function secureDocumentUpload(kind, file, applicationId) {
  const path = await uploadPrivatePhoto(kind, file);
  const token = await dbGetToken();
  const result = await pigemRequest("documents/" + kind, {
    method: "POST", headers: {Authorization: "Bearer " + token, "Content-Type": "application/json"},
    body: JSON.stringify({application_id: applicationId, path})
  });
  return result.path;
}

function secureAccountRequest(path, options) {
  return pigemRequest("account/" + path, options);
}

// Shows a reference number masked, with Show and Copy buttons.
function referenceControls(reference, mask = "PIGEM-••••-••••", name = "Reference") {
  const group = document.createElement("div");
  const value = document.createElement("strong");
  const toggle = document.createElement("button");
  const copy = document.createElement("button");
  const status = document.createElement("span");
  status.setAttribute("role", "status");
  value.textContent = mask;
  toggle.type = copy.type = "button";
  toggle.className = copy.className = "btn btn-outline btn-sm";
  toggle.textContent = "Show " + name;
  toggle.setAttribute("aria-expanded", "false");
  copy.textContent = "Copy " + name;
  toggle.onclick = () => {
    const show = toggle.getAttribute("aria-expanded") === "false";
    value.textContent = show ? reference : mask;
    toggle.textContent = (show ? "Hide " : "Show ") + name;
    toggle.setAttribute("aria-expanded", String(show));
  };
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(reference); status.textContent = name + " copied."; }
    catch { status.textContent = "Copy unavailable. Show and select the value to copy it."; }
  };
  group.append(value, " ", toggle, " ", copy, " ", status);
  return group;
}

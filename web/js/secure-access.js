async function secureAccountRequest(path, options) {
  var response = await fetch("/api/account/" + path, { cache: "no-store", ...options });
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

async function secureDocumentUpload(kind, file, applicationId) {
  var token = await dbGetToken();
  if (!token || !applicationId) throw new Error("Sign in again before uploading a document.");
  var payload = new FormData();
  payload.set("application_id", applicationId);
  payload.set("file", file);
  var response = await fetch("/api/documents/" + kind, {
    method: "POST", headers: { Authorization: "Bearer " + token }, body: payload
  });
  var result = await response.json();
  if (!response.ok || !result.path) {
    throw new Error(typeof result.detail === "string" ? result.detail : "Could not save the document.");
  }
  return result.path;
}

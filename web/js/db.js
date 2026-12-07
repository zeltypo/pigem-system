var SYSTEM = window.SYSTEM || "customer";

var SYSTEM_ROLES = {
  customer: ["customer"],
  staff: ["agent", "manager"],
  admin: ["admin"]
};

var SESSION_KEY = "pigem_session_" + SYSTEM;
var SESSION_TOKEN_KEY = SESSION_KEY + "_tok";

var sessionStore = SYSTEM === "staff" ? sessionStorage : localStorage;

var IS_DEMO_MODE = false;
var supabaseClient = null;
var secureAccountSessions = true;

if (CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY && window.supabase) {
  const recovery = SYSTEM === "customer" && typeof passwordRecoveryLink === "function" && passwordRecoveryLink();
  supabaseClient = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
    auth: recovery
      ? { storageKey: "pigem-password-recovery", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
      : { storageKey: "pigem-" + SYSTEM, storage: sessionStore }
  });
} else {
  document.addEventListener("DOMContentLoaded", function () {
    var main = document.querySelector("main") || document.body;
    main.replaceChildren();
    var notice = document.createElement("p");
    notice.className = "notice";
    notice.setAttribute("role", "alert");
    notice.textContent = "PIGEM cannot connect. Check the project environment settings and reload.";
    main.appendChild(notice);
  });
  throw new Error("Missing Supabase configuration");
}

function generateSessionToken() {
  return "sess-" + Date.now() + "-" + Math.random().toString(36).slice(2, 12);
}

function parsePasswordHistory(raw) {
  if (Array.isArray(raw)) return raw.slice();
  if (typeof raw === "string" && raw.trim()) {
    try {
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {}
  }
  return [];
}

function checkPasswordHistoryReuse(userRow, newHash) {
  if (!userRow || !newHash) return { reused: false };
  var currentHash = String(userRow.password_hash || "");
  if (currentHash && currentHash === newHash) {
    var curAt = userRow.password_changed_at || userRow.created_at || "";
    var timeLabel = typeof formatElapsedTimeAgo === "function" ? formatElapsedTimeAgo(curAt) : "recently";
    return {
      reused: true,
      isCurrent: true,
      timeAgo: timeLabel,
      message: "You cannot reuse your current password (last changed " + timeLabel + "). Please choose a new password."
    };
  }
  var hist = parsePasswordHistory(userRow.password_history);
  for (var i = 0; i < hist.length; i++) {
    var entry = hist[i];
    if (entry && entry.hash && String(entry.hash) === newHash) {
      var oldLabel = typeof formatElapsedTimeAgo === "function" ? formatElapsedTimeAgo(entry.changed_at) : "previously";
      return {
        reused: true,
        isCurrent: false,
        timeAgo: oldLabel,
        message: "You cannot reuse a previous password that was changed " + oldLabel + ". Please choose a new password."
      };
    }
  }
  return { reused: false };
}

function buildNextPasswordHistory(userRow) {
  var hist = parsePasswordHistory(userRow && userRow.password_history);
  if (userRow && userRow.password_hash) {
    hist.unshift({
      hash: String(userRow.password_hash),
      changed_at: userRow.password_changed_at || userRow.created_at || new Date().toISOString()
    });
  }
  return hist.slice(0, 10);
}

function getRoleSessionKey(role) {
  var r = String(role || "").trim().toLowerCase();
  return r ? ("pigem_session_role_" + r) : SESSION_KEY;
}

function getActiveSessionPair(allowedRoles) {
  var roles = Array.isArray(allowedRoles) ? allowedRoles : (allowedRoles ? [allowedRoles] : (window.PORTAL_ALLOWED_ROLES || null));
  var tabId = sessionStorage.getItem(SESSION_KEY);
  var tabTok = sessionStorage.getItem(SESSION_TOKEN_KEY);
  var tabRole = sessionStorage.getItem(SESSION_KEY + "_role");

  if (SYSTEM === "staff") {
    if (tabId && tabTok && SYSTEM_ROLES.staff.includes(tabRole) && (!roles || roles.includes(tabRole))) {
      return { id: tabId, tok: tabTok };
    }

    if (!roles || roles.length !== 1 || !SYSTEM_ROLES.staff.includes(roles[0])) return { id: "", tok: "" };
    var staffKey = getRoleSessionKey(roles[0]);
    var savedId = localStorage.getItem(staffKey);
    var savedToken = localStorage.getItem(staffKey + "_tok");
    if (savedId && savedToken) {
      sessionStorage.setItem(SESSION_KEY, savedId);
      sessionStorage.setItem(SESSION_TOKEN_KEY, savedToken);
      sessionStorage.setItem(SESSION_KEY + "_role", roles[0]);
      return { id: savedId, tok: savedToken };
    }
    return { id: "", tok: "" };
  }

  if (tabId && (!roles || !roles.length || !tabRole || roles.indexOf(tabRole) !== -1)) {
    return { id: tabId, tok: tabTok || "" };
  }

  if (roles && roles.length === 1) {
    var rKey = getRoleSessionKey(roles[0]);
    var rId = localStorage.getItem(rKey);
    var rTok = localStorage.getItem(rKey + "_tok");
    if (rId) {
      sessionStorage.setItem(SESSION_KEY, rId);
      sessionStorage.setItem(SESSION_TOKEN_KEY, rTok || "");
      sessionStorage.setItem(SESSION_KEY + "_role", String(roles[0]).toLowerCase());
      return { id: rId, tok: rTok || "" };
    }
    return { id: "", tok: "" };
  }

  if (roles && roles.length > 1) {
    for (var i = 0; i < roles.length; i++) {
      var rk = getRoleSessionKey(roles[i]);
      var rid = localStorage.getItem(rk);
      var rtok = localStorage.getItem(rk + "_tok");
      if (rid) {
        return { id: rid, tok: rtok || "" };
      }
    }
    return { id: "", tok: "" };
  }

  var fallbackId = localStorage.getItem(SESSION_KEY);
  var fallbackTok = localStorage.getItem(SESSION_TOKEN_KEY);
  return { id: fallbackId || "", tok: fallbackTok || "" };
}

async function dbBindSingleDeviceSession(userObj) {
  if (!userObj || !userObj.id) return "";
  var tok = generateSessionToken();
  var uRole = String(userObj.role || "").trim().toLowerCase();
  sessionStorage.setItem(SESSION_KEY, userObj.id);
  sessionStorage.setItem(SESSION_TOKEN_KEY, tok);
  if (uRole) sessionStorage.setItem(SESSION_KEY + "_role", uRole);

  var cachePayload = JSON.stringify({
    id: userObj.id,
    email: userObj.email || "",
    username: userObj.username || "",
    full_name: userObj.full_name || "",
    role: uRole
  });
  try {
    sessionStorage.setItem("pigem_user_cache", cachePayload);
    if (uRole && SYSTEM !== "staff") {
      localStorage.setItem("pigem_user_cache_" + uRole, cachePayload);
    }
  } catch (e) {}

  if (uRole) {
    var rKey = getRoleSessionKey(uRole);
    localStorage.setItem(rKey, userObj.id);
    localStorage.setItem(rKey + "_tok", tok);
  }
  sessionStore.setItem(SESSION_KEY, userObj.id);
  sessionStore.setItem(SESSION_TOKEN_KEY, tok);
  userObj.session_token = tok;
  if (IS_DEMO_MODE) {
    var users = getDemoUsers();
    for (var i = 0; i < users.length; i++) {
      if (users[i].id === userObj.id) {
        users[i].session_token = tok;
        break;
      }
    }
    writeSaved("pigem_users", users);
  }
  if (!IS_DEMO_MODE && supabaseClient) {
    try {
      var upRes = await supabaseClient.from("users").update({ session_token: tok }).eq("id", userObj.id);
      if (upRes.error) {
        console.warn("Session token update error:", upRes.error.message);
      }
    } catch (e) {}
  }
  return tok;
}

async function dbHasPublicCustomerSession() {
  return Boolean(await secureCurrentUser());
}

async function dbVerifyActiveSession(expectedUserId, allowedRoles, verifiedPair) {
  var actor = await secureCurrentUser();
  return { valid: Boolean(actor && (!expectedUserId || actor.id === expectedUserId) &&
    (!allowedRoles || allowedRoles.includes(actor.role))), reason: actor ? "" : "disabled" };
}

async function hashPassword(plainText) {
  if (!plainText) return "";
  try {
    var msgBuffer = new TextEncoder().encode(plainText);
    var hashBuffer = await crypto.subtle.digest("SHA-256", msgBuffer);
    var hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(function(b) { return b.toString(16).padStart(2, "0"); }).join("");
  } catch (e) {
    return plainText;
  }
}

var DEFAULT_DEMO_USERS = [];

function getDemoUsers() {
  var users = readSaved("pigem_users", []);
  if (!Array.isArray(users)) users = [];

  var clean = users.filter(function (u) {
    return u && u.id && u.id.indexOf("demo-") !== 0 && (u.email || "").indexOf("@demo.test") === -1;
  });
  if (clean.length !== users.length) {
    writeSaved("pigem_users", clean);
  }
  return clean;
}

function findDemoUserByEmail(email) {
  var target = String(email || "").trim().toLowerCase();
  var users = getDemoUsers();
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].email || "").toLowerCase() === target) return users[i];
  }
  return null;
}

function findDemoUserByUsername(username) {
  var target = String(username || "").trim();
  if (!target) return null;
  var targetLower = target.toLowerCase();
  var users = getDemoUsers();
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].username || "").toLowerCase() === targetLower) return users[i];
  }
  return null;
}

async function dbIsUsernameTaken(username, excludeUserId) {
  var clean = String(username || "").trim();
  if (!clean) return false;

  if (!IS_DEMO_MODE && supabaseClient) {
    var res = await supabaseClient.from("users").select("id, username").ilike("username", clean).limit(5);
    if (res.data && res.data.length > 0) {
      for (var i = 0; i < res.data.length; i++) {
        if (res.data[i].id !== excludeUserId) return true;
      }
    }
    return false;
  }

  var localMatch = findDemoUserByUsername(clean);
  if (localMatch && localMatch.id !== excludeUserId) {
    return true;
  }
  return false;
}

async function dbGenerateUniqueUsername(fullName, email, preferredUsername) {
  var seed = String(preferredUsername || "").trim().replace(/^@/, "");
  if (!seed || (typeof isValidUsername === "function" && !isValidUsername(seed))) {
    seed = (typeof sanitizeUsernameSeed === "function")
      ? sanitizeUsernameSeed(fullName, email)
      : (String(email || "user").split("@")[0].toLowerCase().replace(/[^a-z0-9._]/g, "").slice(0, 24) || "user_account");
  }
  if (seed.length < 3) seed = (seed + "_user").slice(0, 24);

  var candidate = seed.slice(0, 30);
  if (!(await dbIsUsernameTaken(candidate, null))) {
    return candidate;
  }

  for (var attempt = 1; attempt <= 25; attempt++) {
    var suffix = attempt <= 9 ? String(attempt) : String(Math.floor(100 + Math.random() * 900));
    var trimmedBase = seed.slice(0, Math.max(3, 30 - suffix.length - 1));
    var nextCandidate = trimmedBase + "_" + suffix;
    if (!(await dbIsUsernameTaken(nextCandidate, null))) {
      return nextCandidate;
    }
  }
  return (seed.slice(0, 22) + "_" + String(Date.now()).slice(-6));
}

async function dbGetSuggestedUsername(email) {
  var cleanEmail = String(email || "").trim().toLowerCase();
  var local = findDemoUserByEmail(cleanEmail);
  if (local && local.username) return local.username;
  if (!IS_DEMO_MODE && supabaseClient && cleanEmail) {
    try {
      var res = await supabaseClient.from("users").select("username, full_name").eq("email", cleanEmail).maybeSingle();
      if (res.data && res.data.username) return res.data.username;
      if (res.data && res.data.full_name) return await dbGenerateUniqueUsername(res.data.full_name, cleanEmail);
    } catch (e) {}
  }
  return await dbGenerateUniqueUsername("", cleanEmail);
}

function getLoginPage() {
  if (SYSTEM === "staff") return ROOT + "staff-login.html";
  if (SYSTEM === "admin") return ROOT + "admin-login.html";
  return ROOT + "login.html";
}

async function dbGetCurrentUser(allowCustomerAuth, signingOut) {
  return secureCurrentUser();
}

async function dbSignIn(identifier, password, captcha) {
  var tokens = await secureAccountRequest("sign-in", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier, password, captcha, portal: SYSTEM })
  });
  var session = await supabaseClient.auth.setSession(tokens);
  if (session.error) throw new Error("Unable to start a verified session.");
  try {
    var actor = await secureCurrentUser();
    if (actor) return actor;
    throw new Error("Account access is unavailable.");
  } catch (error) {
    await supabaseClient.auth.signOut({ scope: "local" });
    throw error;
  }
}

async function dbSignOut(clearServerToken) {
  var result = await supabaseClient.auth.signOut({ scope: "local" });
  if (result.error) throw new Error("Unable to sign out. Please try again.");
  return;
}

async function dbResetPassword(email) {
  if (IS_DEMO_MODE) return;
  var res = await supabaseClient.auth.resetPasswordForEmail(email.trim().toLowerCase());
  if (res.error) throw new Error(res.error.message);
}

async function dbGetScreeningToken() {
  return dbGetToken();
}

async function dbGetToken() {
  const { data } = await supabaseClient.auth.getSession();
  return data.session?.access_token || "";
}

async function checkPageAccess(allowedRoles) {
  if (typeof allowedRoles === "string") allowedRoles = [allowedRoles];
  window.PORTAL_ALLOWED_ROLES = allowedRoles;
  var actor = await secureCurrentUser();
  if (actor && allowedRoles.includes(actor.role)) return actor;
  window.location.replace(getLoginPage());
  return null;
}

async function dbIsAccountActivated(email) {
  var cleanEmail = String(email || "").trim().toLowerCase();
  if (IS_DEMO_MODE) {
    var u = findDemoUserByEmail(cleanEmail);
    return Boolean(u && u.activated && (u.password || u.password_hash));
  }
  var res = await supabaseClient.from("users").select("activated,password_hash").eq("email", cleanEmail).maybeSingle();
  return Boolean(res.data && res.data.activated && res.data.password_hash);
}

async function dbResendCustomerActivationCode(email) {
  var cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail || (typeof isCustomerGmail === "function" && !isCustomerGmail(cleanEmail))) {
    throw new Error("Please enter a valid @gmail.com email address.");
  }
  var newCode = String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000);
  var fullName = "Valued Subscriber";
  var username = "";
  var refNo = "PENDING";
  var planName = "Plan 1400";

  if (IS_DEMO_MODE) {
    var users = getDemoUsers();
    var target = null;
    for (var i = 0; i < users.length; i++) {
      if (users[i].email === cleanEmail) {
        target = users[i];
        break;
      }
    }
    if (!target) throw new Error("No customer account found for " + cleanEmail + ".");
    if (target.activated && (target.password || target.password_hash)) {
      throw new Error("This account is already activated. Please sign in on the Customer Login page.");
    }
    target.activated = false;
    target.activation_code = newCode;
    if (!target.username) target.username = await dbGenerateUniqueUsername(target.full_name, cleanEmail);
    writeSaved("pigem_users", users);
    fullName = target.full_name || fullName;
    username = target.username || "";
  } else if (supabaseClient) {
    var existing = await supabaseClient.from("users").select("*").eq("email", cleanEmail).maybeSingle();
    var appRes = await supabaseClient.from("applications").select("*").eq("email", cleanEmail).order("created_at", { ascending: false }).limit(1);
    var latestApp = (appRes.data && appRes.data[0]) || null;
    if (!existing.data && !latestApp) {
      throw new Error("No customer application was found for " + cleanEmail + ".");
    }
    if (existing.data && existing.data.activated && existing.data.password_hash) {
      throw new Error("This account is already activated. Please sign in on the Customer Login page.");
    }
    fullName = (existing.data && existing.data.full_name) || (latestApp && latestApp.full_name) || fullName;
    username = (existing.data && existing.data.username) || (await dbGenerateUniqueUsername(fullName, cleanEmail));
    if (latestApp) {
      refNo = latestApp.reference_no || latestApp.ref_no || refNo;
      planName = latestApp.plan_name || latestApp.plan || planName;
    }
    if (!existing.data || existing.data.role !== "customer" || existing.data.active === false) {
      throw new Error("No pending customer account is available.");
    }
    if (newCode === existing.data.activation_code) newCode = newCode === "999999" ? "100000" : String(Number(newCode) + 1);
    var updated = await supabaseClient.from("users").update({ activation_code: newCode })
      .eq("id", existing.data.id).eq("role", "customer").eq("active", true)
      .eq("activated", false).select("id").maybeSingle();
    if (updated.error) throw new Error(updated.error.message);
    if (!updated.data) throw new Error("This account has already been activated.");
  }

  return {
    email: cleanEmail,
    full_name: fullName,
    username: username,
    code: newCode,
    ref_no: refNo,
    plan_name: planName
  };
}

async function dbCreateAgentAccount(fullName, email, password, username) {
  return await dbCreateUserAccount(fullName, email, password, "agent", username);
}

async function dbUpdateMyProfile(userId, changes) {
  return await dbUpdateProfile(userId, changes);
}

async function dbAddLoginHistory(user, action) {
  var row = {
    user_id: user.id,
    username: user.username || null,
    email: user.email || (user.username ? "@" + user.username : ""),
    role: user.role,
    action: action,
    created_at: new Date().toISOString()
  };
  if (IS_DEMO_MODE) {
    var list = readSaved("pigem_login_history", []);
    list.unshift(row);
    writeSaved("pigem_login_history", list.slice(0, 300));
    return;
  }
  await supabaseClient.from("login_history").insert(row);
}

async function dbListLoginHistory() {
  if (IS_DEMO_MODE) return readSaved("pigem_login_history", []);
  var res = await supabaseClient.from("login_history").select("*").order("created_at", { ascending: false }).limit(200);
  return res.data || [];
}

async function dbListApplications(user) {
  if (IS_DEMO_MODE) {
    var all = readSaved("pigem_applications", []);
    if (user && user.role === "customer") {
      return all.filter(function (a) { return a.email === user.email; });
    }
    return all;
  }
  var query = supabaseClient.from("applications").select("*").order("created_at", { ascending: false });
  if (user && user.role === "customer") query = query.ilike("email", String(user.email || "").trim().toLowerCase());
  var res = await query;
  if (res.error) throw new Error(res.error.message);
  return res.data || [];
}

async function dbGetApplication(appId) {
  if (IS_DEMO_MODE) {
    var all = readSaved("pigem_applications", []);
    for (var i = 0; i < all.length; i++) {
      if (all[i].id === appId) return all[i];
    }
    return null;
  }
  var res = await supabaseClient.from("applications").select("*").eq("id", appId).maybeSingle();
  return res.data;
}

async function dbCheckExistingContactInSystem(email, phone) {
  var cleanEmail = String(email || "").trim().toLowerCase();
  var cleanPhone = String(phone || "").replace(/\D/g, "");
  var result = {
    emailTaken: false,
    phoneTaken: false,
    existingEmailRef: "",
    existingPhoneRef: ""
  };
  if (!cleanEmail && !cleanPhone) return result;

  try {
    var existingApps = await dbListAllApplications();
    if (Array.isArray(existingApps)) {
      for (var i = 0; i < existingApps.length; i++) {
        var a = existingApps[i];
        if (!a || String(a.status || "") === "Rejected") continue;
        var aEmail = String((a.corrected_copy && a.corrected_copy.contact_email) || a.email || "").trim().toLowerCase();
        var aOrigEmail = String(a.email || "").trim().toLowerCase();
        var aPhone = String((a.corrected_copy && a.corrected_copy.phone) || a.phone || "").replace(/\D/g, "");
        var aOrigPhone = String(a.phone || "").replace(/\D/g, "");
        var refLabel = a.reference_no || a.ref_no || "EXISTING";

        if (cleanEmail && (cleanEmail === aEmail || cleanEmail === aOrigEmail)) {
          result.emailTaken = true;
          result.existingEmailRef = refLabel;
        }
        if (cleanPhone && cleanPhone.length >= 10 && (cleanPhone === aPhone || cleanPhone === aOrigPhone)) {
          result.phoneTaken = true;
          result.existingPhoneRef = refLabel;
        }
      }
    }
  } catch (e) {}

  if (!IS_DEMO_MODE && supabaseClient && (!result.emailTaken || !result.phoneTaken)) {
    try {
      if (cleanEmail && !result.emailTaken) {
        var uEmailRes = await supabaseClient.from("users").select("id,email").ilike("email", cleanEmail).limit(1);
        if (!uEmailRes.error && Array.isArray(uEmailRes.data) && uEmailRes.data.length > 0) {
          result.emailTaken = true;
        }
      }
      if (cleanPhone && cleanPhone.length >= 10 && !result.phoneTaken) {
        var uPhoneRes = await supabaseClient.from("users").select("id,phone").eq("phone", cleanPhone).limit(1);
        if (!uPhoneRes.error && Array.isArray(uPhoneRes.data) && uPhoneRes.data.length > 0) {
          result.phoneTaken = true;
        }
      }
    } catch (e) {}
  }

  return result;
}

async function dbFindDuplicateCustomerApplication(email, appData) {
  var cleanEmail = String(email || (appData && appData.email) || "").trim().toLowerCase();
  var payload = appData || (typeof email === "object" ? email : {}) || {};
  if (!cleanEmail && payload.email) cleanEmail = String(payload.email || "").trim().toLowerCase();
  var newPhoneKey = String(payload.phone || "").replace(/\D/g, "");

  var existingApps = await dbListAllApplications();
  if (!existingApps || existingApps.length === 0) return { isDuplicate: false };

  for (var i = 0; i < existingApps.length; i++) {
    var a = existingApps[i];
    if (!a || String(a.status || "") === "Rejected") continue;
    var oldEmail = String(a.email || "").trim().toLowerCase();
    var oldCorrEmail = String((a.corrected_copy && a.corrected_copy.contact_email) || "").trim().toLowerCase();
    var oldPhoneKey = String(a.phone || "").replace(/\D/g, "");
    var oldCorrPhoneKey = String((a.corrected_copy && a.corrected_copy.phone) || "").replace(/\D/g, "");

    var sameEmail = Boolean(cleanEmail && (cleanEmail === oldEmail || cleanEmail === oldCorrEmail));
    var samePhone = Boolean(newPhoneKey && newPhoneKey.length >= 10 && (newPhoneKey === oldPhoneKey || newPhoneKey === oldCorrPhoneKey));

    if (sameEmail || samePhone) {
      var refLabel = a.reference_no || a.ref_no || "EXISTING";
      var reasonDetail = (sameEmail && samePhone)
        ? "This Gmail address and mobile number are already registered in application " + refLabel + " (Status: " + a.status + "). Please use a different Gmail address and mobile number."
        : (sameEmail
          ? "This Gmail address (" + cleanEmail + ") is already registered in application " + refLabel + " (Status: " + a.status + "). Please use a different @gmail.com address."
          : "This mobile number (" + (payload.phone || a.phone) + ") is already registered in application " + refLabel + " (Status: " + a.status + "). Please use a different mobile number.");
      return {
        isDuplicate: true,
        sameEmail: sameEmail,
        samePhone: samePhone,
        existingApp: a,
        existingRef: refLabel,
        existingStatus: a.status || "Pending Review",
        reason: reasonDetail
      };
    }
  }
  return { isDuplicate: false };
}

async function dbDeclineApplicationCorrection(appId, reasonText) {
  var reason = String(reasonText || "").trim() || "Customer chose not to submit the requested correction.";
  var nowIso = new Date().toISOString();
  var app = await dbGetApplication(appId);
  if (!app) throw new Error("Application not found.");
  var updated = await dbUpdateApplication(appId, {
    correction_declined: true,
    correction_declined_reason: reason,
    correction_declined_at: nowIso,
    status: "Rejected",
    customer_instruction: "Application closed because customer chose not to submit the requested correction: " + reason
  });
  await dbAddAiLog(appId, "Customer", "Customer chose not to submit correction (" + reason + "). Application closed.");
  await dbAddNotification({
    role: "agent",
    title: "Customer Declined Correction (" + (app.ref_no || appId) + ")",
    message: (app.full_name || "Customer") + " chose not to proceed with the requested correction on " + (app.ref_no || appId) + ". Reason: " + reason,
    target_tab: "tab-queue",
    target_id: appId
  });
  await dbAddActivity("correction_declined_by_customer", (app.ref_no || appId) + ": " + reason);
  return updated;
}

function _stripOptionalAppColumns(payload) {
  var copy = Object.assign({}, payload);
  var optionalCols = [
    "id_cropped_url",
    "id_back_cropped_url",
    "cropped_id_url",
    "cropped_back_url",
    "correction_declined",
    "correction_declined_reason",
    "correction_declined_at",
    "last_correction_reminder_at",
    "id_back_image_url",
    "customer_name"
  ];
  if (copy.id_cropped_url || copy.cropped_id_url || copy.id_back_cropped_url || copy.cropped_back_url) {
    copy.screening = Object.assign({}, copy.screening || {});
    if (copy.id_cropped_url || copy.cropped_id_url) {
      copy.screening.cropped_front_url = copy.id_cropped_url || copy.cropped_id_url;
    }
    if (copy.id_back_cropped_url || copy.cropped_back_url) {
      copy.screening.cropped_back_url = copy.id_back_cropped_url || copy.cropped_back_url;
    }
  }
  for (var i = 0; i < optionalCols.length; i++) {
    delete copy[optionalCols[i]];
  }
  return copy;
}

function _saveLocalAppMirror(appRow) {
  if (!IS_DEMO_MODE) return;
  if (!appRow || !appRow.id) return;
  try {
    var all = readSaved("pigem_applications", []);
    if (!Array.isArray(all)) all = [];
    var found = false;
    for (var i = 0; i < all.length; i++) {
      if (all[i] && (all[i].id === appRow.id || (appRow.ref_no && all[i].ref_no === appRow.ref_no))) {
        all[i] = Object.assign({}, all[i], appRow);
        found = true;
        break;
      }
    }
    if (!found) all.unshift(appRow);
    writeSaved("pigem_applications", all.slice(0, 50));
  } catch (e) {}
}

async function dbClaimApplication(appId) {
  const result = await supabaseClient.rpc("pigem_claim_application", {application_key: appId});
  if (result.error) throw result.error;
  return result.data === true;
}

async function dbReleaseReferralApplication(app, agent) {
  if (!app?.agent_link_code || String(app.agent_id) !== String(agent.id) ||
      !isAssignedToStaff(app.assigned_agent, agent) || app.status !== "Pending Review") return false;
  return dbReleaseClaim(app.id);
}

async function dbReleaseClaim(appId) {
  const result = await supabaseClient.rpc("pigem_release_claim", {app_id: appId});
  if (result.error) throw result.error;
  return result.data === true;
}

async function dbUpdateApplication(appId, changes, expectedUpdatedAt) {
  changes.updated_at = new Date().toISOString();
  if (IS_DEMO_MODE) {
    var all = readSaved("pigem_applications", []);
    for (var i = 0; i < all.length; i++) {
      if (all[i].id === appId) {
        if (expectedUpdatedAt && all[i].updated_at !== expectedUpdatedAt) {
          throw new Error("This application changed while you were editing. Reopen it and try again.");
        }
        all[i] = Object.assign({}, all[i], changes);
        writeSaved("pigem_applications", all);
        return all[i];
      }
    }
    throw new Error("Application not found.");
  }
  function updateMatchingRow(payload, useExpectedTimestamp) {
    var query = supabaseClient.from("applications").update(payload).eq("id", appId);
    if (useExpectedTimestamp && expectedUpdatedAt) query = query.eq("updated_at", expectedUpdatedAt);
    return query.select("*").maybeSingle();
  }
  var res = await updateMatchingRow(changes, true);
  if (!res.error && !res.data && expectedUpdatedAt) throw new Error("This application changed. Reopen it and try again.");
  if (res.error) throw new Error(res.error.message);
  if (!res.data) {
    throw new Error("Application not found.");
  }
  if (res.data) {
    _saveLocalAppMirror(res.data);
  }
  return res.data;
}

async function dbAddAiLog(appId, who, text, message) {
  if (message !== undefined) { who = text; text = message; }
  var app = await dbGetApplication(appId);
  if (!app) return;
  var log = app.ai_log || [];
  log.push({ at: new Date().toISOString(), who: who, text: text });
  await dbUpdateApplication(appId, { ai_log: log }, app.updated_at);
}

async function dbGetDocumentLink(path) {
  if (!path) return null;
  var token = await dbGetToken();
  if (!token) return null;
  var response = await fetch("/api/documents/link", {
    method: "POST",
    cache: "no-store",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ path })
  });
  return response.ok ? (await response.json()).url : null;
}

async function dbAddNotification(note, roleArg, titleArg, messageArg) {
  var payload = (note && typeof note === "object") ? note : {
    email: typeof note === "string" ? note : null,
    role: roleArg || null,
    title: titleArg || "Notification",
    message: messageArg || ""
  };
  var row = {
    user_id: payload.user_id || null,
    email: payload.email ? String(payload.email).trim().toLowerCase() : null,
    role: payload.role || null,
    title: payload.title || payload.subject || "Notification",
    message: payload.message || payload.body || "",
    target_tab: payload.target_tab || null,
    target_id: payload.target_id || null,
    is_read: false,
    created_at: new Date().toISOString()
  };
  if (IS_DEMO_MODE) {
    row.id = Date.now() + Math.floor(Math.random() * 1000);
    var all = readSaved("pigem_notifications", []);
    all.unshift(row);
    writeSaved("pigem_notifications", all.slice(0, 300));
    return row;
  }
  var insRes = await supabaseClient.from("notifications").insert(row).select("*").maybeSingle();
  return (insRes && insRes.data) || row;
}

function getNotifReadStorageKey(user) {
  var uid = (user && (user.id || user.username || user.email || user.role)) || "guest";
  return "pigem_notif_read_" + String(uid).toLowerCase().replace(/[^a-z0-9@._-]/g, "_");
}

function getLocalReadNotifMap(user) {
  return readSaved(getNotifReadStorageKey(user), {});
}

function saveLocalReadNotifMap(user, map) {
  writeSaved(getNotifReadStorageKey(user), map || {});
}

async function dbMarkNotificationRead(notifId, user) {
  if (notifId == null || notifId === "") return;
  var activeUser = user || (await dbGetCurrentUser());
  var readMap = getLocalReadNotifMap(activeUser);
  readMap[String(notifId)] = 1;
  saveLocalReadNotifMap(activeUser, readMap);
  if (/^(sys-api-|referral-)/.test(String(notifId))) return;

  var localList = readSaved("pigem_notifications", []);
  var changedLocal = false;
  for (var i = 0; i < localList.length; i++) {
    if (String(localList[i].id) === String(notifId)) {
      localList[i].is_read = true;
      changedLocal = true;
    }
  }
  if (changedLocal) writeSaved("pigem_notifications", localList);

  if (!IS_DEMO_MODE && supabaseClient) {
    try {
      await supabaseClient.from("notifications").update({ is_read: true }).eq("id", notifId);
    } catch (e) {}
  }
}

async function dbMarkAllNotificationsRead(user) {
  var activeUser = user || (await dbGetCurrentUser());
  var list = await dbListMyNotifications(activeUser);
  var readMap = getLocalReadNotifMap(activeUser);
  var ids = [];
  for (var i = 0; i < list.length; i++) {
    if (list[i] && list[i].id != null) {
      readMap[String(list[i].id)] = 1;
      if (!list[i].is_read) ids.push(list[i].id);
    }
  }
  saveLocalReadNotifMap(activeUser, readMap);

  var localList = readSaved("pigem_notifications", []);
  var changedLocal = false;
  for (var j = 0; j < localList.length; j++) {
    if (readMap[String(localList[j].id)]) {
      localList[j].is_read = true;
      changedLocal = true;
    }
  }
  if (changedLocal) writeSaved("pigem_notifications", localList);

  if (!IS_DEMO_MODE && supabaseClient && ids.length > 0) {
    try {
      await supabaseClient.from("notifications").update({ is_read: true }).in("id", ids);
    } catch (e) {}
  }
}

async function dbListMyNotifications(user) {
  if (!user) return [];
  var isCustomer = String(user.role || "") === "customer";
  var userEmail = String(user.email || "").trim().toLowerCase();
  var userUname = String(user.username || "").replace(/^@/, "").trim().toLowerCase();
  var readMap = getLocalReadNotifMap(user);

  var matchesUserId = function (nUserId) {
    if (!nUserId) return false;
    var cleanN = String(nUserId).trim().toLowerCase();
    var cleanNoAt = cleanN.replace(/^@/, "");
    if (user.id && String(user.id).toLowerCase() === cleanN) return true;
    if (userUname && (cleanNoAt === userUname || cleanN === "@" + userUname)) return true;
    if (userEmail && cleanN === userEmail) return true;
    return false;
  };

  if (IS_DEMO_MODE) {
    return readSaved("pigem_notifications", []).filter(function (n) {
      if (isCustomer) {
        return matchesUserId(n.user_id) ||
          (userEmail && n.email && String(n.email).trim().toLowerCase() === userEmail);
      }
      return matchesUserId(n.user_id) ||
        (userEmail && n.email && String(n.email).trim().toLowerCase() === userEmail) ||
        (n.role && n.role === user.role);
    }).map(function (n) {
      return Object.assign({}, n, {
        is_read: Boolean(n.is_read || (n.id != null && readMap[String(n.id)]))
      });
    });
  }
  var orParts = [];
  if (user.id) orParts.push("user_id.eq." + user.id);
  if (userUname) {
    orParts.push("user_id.eq." + userUname);
    orParts.push("user_id.eq.@" + userUname);
  }
  if (userEmail) orParts.push("email.eq." + userEmail);
  if (!isCustomer && user.role) orParts.push("role.eq." + user.role);
  if (orParts.length === 0) return [];
  var res = await supabaseClient.from("notifications").select("*")
    .or(orParts.join(","))
    .order("created_at", { ascending: false }).limit(50);
  var rows = res.data || [];
  if (isCustomer) {
    rows = rows.filter(function (n) {
      var nEmail = String(n.email || "").trim().toLowerCase();
      return matchesUserId(n.user_id) || (userEmail && nEmail === userEmail);
    });
  }
  return rows.map(function (n) {
    return Object.assign({}, n, {
      is_read: Boolean(n.is_read || (n.id != null && readMap[String(n.id)]))
    });
  });
}

async function dbAddActivity(action, detail) {
  await supabaseClient.rpc("pigem_record_activity", {activity: action, description: String(detail || "")});
}

async function dbListActivity() {
  if (IS_DEMO_MODE) return readSaved("pigem_activity", []);
  var res = await supabaseClient.from("system_logs").select("*").order("created_at", { ascending: false }).limit(200);
  return res.data || [];
}

async function dbListProfiles() {
  if (IS_DEMO_MODE) return getDemoUsers();
  var res = await supabaseClient.from("users").select("*").order("created_at", { ascending: false });
  return res.data || [];
}

async function dbUpdateProfile(userId, changes) {
  const result = await supabaseClient.rpc("pigem_change_profile", {profile_key: userId, changes});
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

function dbResetDemoData() {
  var keys = ["pigem_users", "pigem_applications", "pigem_notifications", "pigem_activity", "pigem_login_history",
    "pigem_provider_updates", "pigem_plans", "pigem_website_content", "pigem_system_settings",
    "pigem_session_customer", "pigem_session_customer_tok",
    "pigem_session_staff", "pigem_session_staff_tok",
    "pigem_session_admin", "pigem_session_admin_tok"];
  for (var i = 0; i < keys.length; i++) localStorage.removeItem(keys[i]);
  sessionStorage.clear();
}

var DEFAULT_DEMO_APPS = [
  {
    id: "app-demo-1",
    ref_no: "PIGEM-842190-A1B2",
    reference_no: "PIGEM-842190-A1B2",
    plan_id: "1400",
    plan_name: "Plan 1400 (300 Mbps - â‚±1,400/mo)",
    first_name: "Juan",
    middle_name: "Santos",
    last_name: "Dela Cruz",
    full_name: "Juan Santos Dela Cruz",
    email: "customer@demo.test",
    birth_date: "1995-04-12",
    phone: "09171234567",
    id_type: "Philippine Driver's License",
    id_number: "N01-23-456789",
    id_image_url: "/api/assets/black-logo-white-mode.png",
    building_name: "Greenwoods Subd.",
    street: "Blk 4 Lot 12 Sampaguita St.",
    subdivision: "Greenwoods Executive",
    barangay: "Salitran II",
    city: "DasmariÃ±as City",
    province: "Cavite",
    landmark: "Near Salitran Elementary School",
    latitude: 14.3294,
    longitude: 120.9367,
    status: "Pending Review",
    assigned_agent: "",
    encoded: false,
    has_correction: false,
    ai_result: {
      overall_status: "Verified",
      blur_score: 142.5,
      name_match: true,
      id_number_match: true,
      issues: []
    },
    ai_log: [
      { at: new Date(Date.now() - 7200000).toISOString(), who: "Application Screening", text: "Document screening passed: ID image is clear and entered details match." }
    ],
    created_at: new Date(Date.now() - 7200000).toISOString(),
    updated_at: new Date(Date.now() - 7200000).toISOString()
  },
  {
    id: "app-demo-2",
    ref_no: "PIGEM-739104-C3D4",
    reference_no: "PIGEM-739104-C3D4",
    plan_id: "1000",
    plan_name: "Plan 1000 (100 Mbps - â‚±1,000/mo)",
    first_name: "Maria",
    middle_name: "L.",
    last_name: "Reyes",
    full_name: "Maria L. Reyes",
    email: "customer@demo.test",
    birth_date: "1998-09-21",
    phone: "09189876543",
    id_type: "National ID",
    id_number: "1234-5678-9012-3456",
    id_image_url: "/api/assets/black-logo-white-mode.png",
    building_name: "Villa Luisa",
    street: "24 Mabini St.",
    subdivision: "Villa Luisa Homes",
    barangay: "Zone IV",
    city: "DasmariÃ±as City",
    province: "Cavite",
    landmark: "Beside Barangay Hall",
    latitude: 14.3270,
    longitude: 120.9380,
    status: "Needs Correction",
    assigned_agent: "agent@demo.test",
    agent_remarks: "Please upload a clearer photo of your National ID (glare on the ID number).",
    encoded: false,
    has_correction: false,
    ai_result: {
      overall_status: "Needs Review",
      blur_score: 48.2,
      name_match: true,
      id_number_match: false,
      issues: ["Slight glare detected on ID number area"]
    },
    ai_log: [
      { at: new Date(Date.now() - 18000000).toISOString(), who: "Application Screening", text: "Flagged slight glare on the ID number area." },
      { at: new Date(Date.now() - 14400000).toISOString(), who: "Agent (Alex Rivera)", text: "Requested clearer ID photo from customer." }
    ],
    created_at: new Date(Date.now() - 18000000).toISOString(),
    updated_at: new Date(Date.now() - 14400000).toISOString()
  },
  {
    id: "app-demo-3",
    ref_no: "PIGEM-615022-E5F6",
    reference_no: "PIGEM-615022-E5F6",
    plan_id: "1900",
    plan_name: "Plan 1900 (500 Mbps - â‚±1,900/mo)",
    first_name: "Carlo",
    middle_name: "M.",
    last_name: "Bautista",
    full_name: "Carlo M. Bautista",
    email: "carlo@demo.test",
    birth_date: "1990-01-15",
    phone: "09223334455",
    id_type: "Philippine Passport",
    id_number: "P1234567A",
    id_image_url: "/api/assets/black-logo-white-mode.png",
    building_name: "St. Charbel",
    street: "88 Aguinaldo Hwy",
    subdivision: "St. Charbel South",
    barangay: "Sampaloc I",
    city: "DasmariÃ±as City",
    province: "Cavite",
    landmark: "Across Robinsons Place DasmariÃ±as",
    latitude: 14.3035,
    longitude: 120.9560,
    status: "Approved",
    assigned_agent: "agent@demo.test",
    agent_remarks: "Application verified and encoded. Please wait 3-5 business days for installation dispatch.",
    encoded: true,
    has_correction: true,
    original_submission: {
      full_name: "Carlo Bautista",
      phone: "09220001111",
      id_type: "Philippine Passport",
      id_number: "P1234567",
      street: "Aguinaldo Hwy",
      id_image_url: "/api/assets/black-logo-white-mode.png"
    },
    ai_result: {
      overall_status: "Verified",
      blur_score: 165.0,
      name_match: true,
      id_number_match: true,
      issues: []
    },
    ai_log: [
      { at: new Date(Date.now() - 86400000).toISOString(), who: "Customer (Carlo M. Bautista)", text: "Resubmitted corrected passport number P1234567A." },
      { at: new Date(Date.now() - 82800000).toISOString(), who: "Agent (Alex Rivera)", text: "Verified corrected copy and encoded to Red Fiber provider." }
    ],
    created_at: new Date(Date.now() - 90000000).toISOString(),
    updated_at: new Date(Date.now() - 82800000).toISOString()
  }
];

function normalizeAppRecord(a) {
  if (!a) return a;
  if (!a.reference_no && a.ref_no) a.reference_no = a.ref_no;
  if (!a.ref_no && a.reference_no) a.ref_no = a.reference_no;
  if (!a.plan_id && a.plan) a.plan_id = a.plan;
  if (!a.plan_name && a.plan_id) {
    var p = getPlanById(a.plan_id);
    a.plan_name = p.name + " (" + p.speed + " Mbps - â‚±" + p.price + "/mo)";
  }
  if (!a.full_name) {
    a.full_name = ((a.first_name || "") + " " + (a.middle_name ? a.middle_name + " " : "") + (a.last_name || "")).trim() || a.email || "Applicant";
  }
  if (!a.phone && a.mobile_primary) a.phone = a.mobile_primary;
  if (!a.id_image_url) a.id_image_url = a.id_front_path || a.id_front_url || "";
  if (a.latitude == null && a.lat != null) a.latitude = a.lat;
  if (a.longitude == null && a.lng != null) a.longitude = a.lng;
  a.cropped_id_url = a.cropped_id_url || a.id_cropped_url || a.cropped_id_path || (a.screening && (a.screening.cropped_front_url || a.screening.cropped_id_url)) || (a.ai_result && (a.ai_result.cropped_front_url || a.ai_result.cropped_id_url)) || "";
  a.cropped_back_url = a.cropped_back_url || a.id_back_cropped_url || (a.screening && a.screening.cropped_back_url) || (a.ai_result && a.ai_result.cropped_back_url) || "";
  if (a.screening && typeof a.screening === "object") {
    var q = a.screening.quality || {};
    var ai = a.screening.ai || {};
    var comps = Array.isArray(a.screening.comparisons) ? a.screening.comparisons : (Array.isArray(a.screening.ocr_comparisons) ? a.screening.ocr_comparisons : []);
    var ocrAvail = Boolean(a.screening.ocr && a.screening.ocr.available !== false && comps.length > 0);
    var nMatch = null;
    var bMatch = null;
    var idMatch = null;
    var idTypeMatch = (a.screening.ocr && a.screening.ocr.id_type_matches_declared === false) ? false : (ocrAvail ? true : null);
    var nFound = "", bFound = "", idFound = "", idTypeFound = (a.screening.ocr && a.screening.ocr.detected_document_type) ? String(a.screening.ocr.detected_document_type) : "";
    for (var ci = 0; ci < comps.length; ci++) {
      var cItem = comps[ci] || {};
      var ck = String(cItem.key || cItem.field || "").toLowerCase();
      var st = String(cItem.status || cItem.result || "").toLowerCase();
      var foundTxt = String(cItem.found_on_id || "");
      var isNotPrinted = (st === "not_found" || foundTxt.toLowerCase().indexOf("not printed") !== -1 || foundTxt.toLowerCase().indexOf("not clearly visible") !== -1);
      var isUnv = (st === "unverified" || st === "partial");
      var resolvedVal = (st === "match") ? true : (isNotPrinted ? "not_found" : (isUnv ? null : false));
      if (ck.indexOf("name") !== -1) {
        nMatch = resolvedVal;
        nFound = foundTxt;
      } else if (ck.indexOf("birth") !== -1) {
        bMatch = resolvedVal;
        bFound = foundTxt;
      } else if (ck === "id_type" || ck === "document_type" || (ck.indexOf("id") !== -1 && ck.indexOf("type") !== -1)) {
        idTypeMatch = resolvedVal;
        idTypeFound = foundTxt || idTypeFound;
      } else if (ck === "id_number" || ck === "id number" || (ck.indexOf("id") !== -1 && ck.indexOf("type") === -1)) {
        idMatch = resolvedVal;
        idFound = foundTxt;
      }
    }
    if (a.screening) {
      var findingsList = a.screening.findings || (ai.findings && ai.findings.length ? ai.findings : (q.issues || []));
      var anyFieldIssue = (nMatch !== true || bMatch !== true || idMatch !== true || idTypeMatch === false);
      a.ai_result = Object.assign({}, a.ai_result || {}, {
        overall_status: (anyFieldIssue || (q.issues && q.issues.length > 0) || findingsList.length > 0) ? "Needs Review" : "Verified",
        blur_score: q.blur_score != null ? q.blur_score : ((a.ai_result && a.ai_result.blur_score) || "OK"),
        name_match: comps.length > 0 ? nMatch : ((a.ai_result && a.ai_result.name_match != null && ocrAvail) ? a.ai_result.name_match : nMatch),
        birth_date_match: comps.length > 0 ? bMatch : ((a.ai_result && a.ai_result.birth_date_match != null && ocrAvail) ? a.ai_result.birth_date_match : bMatch),
        id_number_match: comps.length > 0 ? idMatch : ((a.ai_result && a.ai_result.id_number_match != null && ocrAvail) ? a.ai_result.id_number_match : idMatch),
        id_type_match: idTypeMatch,
        detected_id_type: idTypeFound,
        name_found_on_id: nFound,
        birth_date_found_on_id: bFound,
        id_number_found_on_id: idFound,
        cropped_id_url: a.cropped_id_url,
        cropped_back_url: a.cropped_back_url,
        issues: findingsList
      });
    }
  }
  if (!a.original_submission && a.original_copy) a.original_submission = a.original_copy;
  if ((!a.correction_fields || !a.correction_fields.length) && a.screening && a.screening.correction_fields) {
    a.correction_fields = a.screening.correction_fields;
  }
  if (!a.validator_raw_remark && a.screening && a.screening.validator_raw_remark) {
    a.validator_raw_remark = a.screening.validator_raw_remark;
  }
  if (!a.agent_remarks && (a.correction_note || a.customer_instruction)) {
    a.agent_remarks = a.correction_note || a.customer_instruction;
  }
  if (a.status === "Processing") a.status = "Pending Review";
  return a;
}

function ensureDemoSeedApps() {
  var apps = readSaved("pigem_applications", null);
  if (!apps || apps.length === 0) {
    writeSaved("pigem_applications", DEFAULT_DEMO_APPS);
    return DEFAULT_DEMO_APPS.slice();
  }
  for (var i = 0; i < apps.length; i++) normalizeAppRecord(apps[i]);
  return apps;
}

function escapeHtml(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function showMsg(id, type, text) {
  var el = document.getElementById(id);
  if (!el) return;
  el.className = "msg show " + (type || "info");
  el.textContent = text;
}

function hideMsg(id) {
  var el = document.getElementById(id);
  if (!el) return;
  el.className = "msg";
  el.textContent = "";
}

function statusBadge(status) {
  var st = status || "Pending Review";
  var cls = "badge-gray";
  if (st === "Approved" || st === "Submitted to Provider") cls = "badge-green";
  else if (st === "Encoding") cls = "badge-blue";
  else if (st === "Needs Correction") cls = "badge-yellow";
  else if (st === "Rejected") cls = "badge-red";
  else if (st === "Under Agent Review" || st === "Pending Review" || st === "Processing") cls = "badge-blue";
  return '<span class="badge ' + cls + '">' + escapeHtml(st) + '</span>';
}

function getCustomerStatus(rawStatus) {
  if (rawStatus === "Approved") return "Approved";
  if (rawStatus === "Rejected") return "Rejected";
  return "Processing";
}

function customerStatusBadge(rawStatus) {
  var vis = getCustomerStatus(rawStatus);
  var cls = vis === "Approved" ? "badge-green" : (vis === "Rejected" ? "badge-red" : "badge-blue");
  var html = '<span class="badge ' + cls + '">' + escapeHtml(vis) + '</span>';
  if (rawStatus === "Needs Correction") {
    html += ' <span class="badge badge-yellow">Needs Correction</span>';
  }
  return html;
}

function isAiEnabled() {
  return Boolean(getSystemSettings().ai_enabled);
}

function setAiEnabled(val) {
  var s = getSystemSettings();
  s.ai_enabled = Boolean(val);
  return saveSystemSettings(s);
}

function isMaintenanceOn() {
  return Boolean(getSystemSettings().maintenance_mode);
}

function setMaintenanceOn(val) {
  var s = getSystemSettings();
  s.maintenance_mode = Boolean(val);
  return saveSystemSettings(s);
}

function getSiteContent() {
  var wc = getWebsiteContent();
  var plans = getActivePlans();
  return {
    logo_image: wc.logo_image || DEFAULT_CONTENT.logo_image || "black-logo-white-mode.png",
    dark_logo_image: wc.dark_logo_image || DEFAULT_CONTENT.dark_logo_image || "white-logo-dark-mode.png",
    hero_slide_count: Number(wc.hero_slide_count || DEFAULT_CONTENT.hero_slide_count || 3),
    home_slides: wc.hero_slides || DEFAULT_CONTENT.hero_slides,
    about_slides: wc.about_slides || DEFAULT_CONTENT.about_slides,
    client_images: wc.client_images || DEFAULT_CONTENT.client_images,
    vehicle_images: wc.vehicle_images || DEFAULT_CONTENT.vehicle_images,
    permit_images: wc.permit_images || DEFAULT_CONTENT.permit_images,
    asset_library: wc.asset_library || DEFAULT_CONTENT.asset_library,
    about_lead: (wc.about && wc.about.mission) || DEFAULT_CONTENT.about.mission,
    about_story_1: (wc.about && wc.about.story) || DEFAULT_CONTENT.about.story,
    about_story_2: (wc.about && wc.about.story2) || DEFAULT_CONTENT.about.story2,
    contact_email: wc.contact_email || "",
    contact_phone: wc.contact_phone || "101-733 (RED) / (02) 8899-9733",
    contact_address: wc.contact_address || "DasmariÃ±as City, Cavite",
    announcement: wc.announcement || { active: false, headline: "", body: "" },
    plans: plans.map(function (p) {
      return {
        id: p.id,
        name: p.name,
        speed: String(p.speed).indexOf("Mbps") !== -1 ? p.speed : (p.speed + " Mbps"),
        price: p.price,
        features: p.features || CONFIG.PLAN_INCLUSIONS
      };
    }),
    faqs: wc.faqs || DEFAULT_CONTENT.faqs
  };
}

function saveSiteContent(c) {
  var wc = getWebsiteContent();
  if (c.logo_image) wc.logo_image = c.logo_image;
  if (c.dark_logo_image) wc.dark_logo_image = c.dark_logo_image;
  if (c.hero_slide_count != null) wc.hero_slide_count = Number(c.hero_slide_count) || 3;
  if (c.home_slides) wc.hero_slides = c.home_slides;
  if (c.about_slides) wc.about_slides = c.about_slides;
  if (c.client_images) wc.client_images = c.client_images;
  if (c.vehicle_images) wc.vehicle_images = c.vehicle_images;
  if (c.permit_images) wc.permit_images = c.permit_images;
  if (c.asset_library) wc.asset_library = c.asset_library;
  wc.about = wc.about || {};
  if (c.about_lead != null) wc.about.mission = c.about_lead;
  if (c.about_story_1 != null) wc.about.story = c.about_story_1;
  if (c.about_story_2 != null) wc.about.story2 = c.about_story_2;
  if (c.contact_email != null) wc.contact_email = c.contact_email;
  if (c.contact_phone != null) wc.contact_phone = c.contact_phone;
  if (c.contact_address != null) wc.contact_address = c.contact_address;
  if (c.announcement != null) wc.announcement = c.announcement;
  if (c.faqs) wc.faqs = c.faqs;
  saveWebsiteContent(wc);

  if (c.plans) {
    var mapped = c.plans.map(function (p, idx) {
      var numSpeed = parseInt(String(p.speed).replace(/[^0-9]/g, ""), 10) || 100;
      return {
        id: p.id || String(p.price || (idx === 0 ? "1000" : idx === 1 ? "1400" : "1900")),
        name: p.name,
        speed: numSpeed,
        price: p.price,
        tag: idx === 1 ? "Most chosen" : "Fiber for your home",
        featured: idx === 1,
        features: p.features
      };
    });
    saveActivePlans(mapped);
  }
}

async function requireLogin(roles) {
  return await checkPageAccess(roles);
}

async function signOutAndGoLogin(reasonCode, clearServerToken) {
  var page = getLoginPage();
  await dbSignOut(clearServerToken);
  if (reasonCode) {
    page += (page.indexOf("?") === -1 ? "?" : "&") + "reason=" + encodeURIComponent(reasonCode);
  }
  window.location.replace(page);
}

function maskEmailAddress(email) {
  var clean = String(email || "").trim().toLowerCase();
  if (clean.indexOf("@") === -1) return "******@gmail.com";
  var parts = clean.split("@");
  var local = parts[0];
  var domain = parts[1];
  var tail = local.length >= 2 ? local.slice(-2) : local;
  return "******" + tail + "@" + domain;
}

function maskPhoneNumber(phone) {
  var digits = String(phone || "").replace(/\D/g, "");
  if (digits.length < 4) return "09********00";
  var prefix = digits.slice(0, 2) || "09";
  var suffix = digits.slice(-2);
  return prefix + "********" + suffix;
}

function generateSecuredOtp(targetKey) {
  var key = "pigem_otp_" + String(targetKey || "default").toLowerCase().replace(/[^a-z0-9@._-]/g, "_");
  var randArr = new Uint32Array(1);
  if (typeof window !== "undefined" && window.crypto && window.crypto.getRandomValues) {
    window.crypto.getRandomValues(randArr);
  } else {
    randArr[0] = Math.floor(Math.random() * 900000) + 100000;
  }
  var code = String(100000 + (randArr[0] % 900000));
  try {
    var previous = JSON.parse(sessionStorage.getItem(key));
    if (previous?.code === code) code = String(100000 + ((Number(code) - 99999) % 900000));
  } catch (error) {}
  var chars = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  var refTag = "";
  for (var i = 0; i < 4; i++) {
    refTag += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  var record = {
    code: code,
    refTag: refTag,
    createdAt: Date.now(),
    expiresAt: Date.now() + 5 * 60 * 1000,
    used: false
  };
  sessionStorage.setItem(key, JSON.stringify(record));
  return record;
}

function verifySecuredOtp(targetKey, enteredCode) {
  var key = "pigem_otp_" + String(targetKey || "default").toLowerCase().replace(/[^a-z0-9@._-]/g, "_");
  var raw = sessionStorage.getItem(key);
  if (!raw) {
    return { valid: false, reason: "No active OTP found. Please request a new OTP code." };
  }
  try {
    var rec = JSON.parse(raw);
    if (rec.used) {
      return { valid: false, reason: "This OTP has already been used. Please request a new code." };
    }
    if (Date.now() >= Number(rec.expiresAt || 0)) {
      sessionStorage.removeItem(key);
      return { valid: false, reason: "This OTP code has expired (valid for 5 minutes). Please click Resend OTP." };
    }
    if (String(rec.code) !== String(enteredCode || "").trim()) {
      return { valid: false, reason: "The 6-digit verification code is incorrect." };
    }
    rec.used = true;
    sessionStorage.setItem(key, JSON.stringify(rec));
    return { valid: true, refTag: rec.refTag };
  } catch (e) {
    return { valid: false, reason: "Could not verify OTP code." };
  }
}

async function dbFindAccountForRecovery(queryValue, recoveryMode) {
  var q = String(queryValue || "").trim();
  if (!q) throw new Error("Please enter the required account detail.");
  var qLower = q.toLowerCase();

  var matchedUser = null;
  var matchedApp = null;

  var localUsers = getDemoUsers();
  for (var i = 0; i < localUsers.length; i++) {
    var u = localUsers[i];
    if (
      String(u.email || "").toLowerCase() === qLower ||
      String(u.username || "").toLowerCase() === qLower ||
      String(u.full_name || "").toLowerCase() === qLower
    ) {
      matchedUser = u;
      break;
    }
  }

  if (!IS_DEMO_MODE && supabaseClient) {
    if (qLower.indexOf("@") !== -1) {
      var uRes = await supabaseClient.from("users").select("*").eq("email", qLower).maybeSingle();
      if (uRes.data) matchedUser = uRes.data;
      var aRes = await supabaseClient.from("applications").select("*").eq("email", qLower).order("created_at", { ascending: false }).limit(1);
      if (aRes.data && aRes.data.length > 0) matchedApp = aRes.data[0];
    } else {
      var unRes = await supabaseClient.from("users").select("*").ilike("username", qLower).maybeSingle();
      if (unRes.data) matchedUser = unRes.data;
      if (!matchedUser) {
        var refRes = await supabaseClient.from("applications").select("*").ilike("ref_no", qLower).limit(1);
        if (refRes.data && refRes.data.length > 0) {
          matchedApp = refRes.data[0];
          var ueRes = await supabaseClient.from("users").select("*").eq("email", String(matchedApp.email || "").toLowerCase()).maybeSingle();
          if (ueRes.data) matchedUser = ueRes.data;
        }
      }
      if (!matchedUser) {
        var fnRes = await supabaseClient.from("users").select("*").ilike("full_name", qLower).limit(1);
        if (fnRes.data && fnRes.data.length > 0) matchedUser = fnRes.data[0];
      }
      if (matchedUser && matchedUser.email && !matchedApp) {
        var appByE = await supabaseClient.from("applications").select("*").eq("email", matchedUser.email).order("created_at", { ascending: false }).limit(1);
        if (appByE.data && appByE.data.length > 0) matchedApp = appByE.data[0];
      }
    }
  }

  if (!matchedUser && !matchedApp) {
    var allApps = await dbListAllApplications();
    for (var j = 0; j < allApps.length; j++) {
      var a = allApps[j];
      if (
        String(a.email || "").toLowerCase() === qLower ||
        String(a.full_name || "").toLowerCase() === qLower ||
        String(a.ref_no || "").toLowerCase() === qLower
      ) {
        matchedApp = a;
        break;
      }
    }
  }

  if (!matchedUser && !matchedApp) {
    throw new Error("No account was found matching that information.");
  }

  var email = String((matchedUser && matchedUser.email) || (matchedApp && matchedApp.email) || "").toLowerCase();
  if (matchedUser && matchedUser.role && matchedUser.role !== "customer") {
    throw new Error("Internal staff credentials are managed by the System Administrator.");
  }

  var fullName = (matchedUser && matchedUser.full_name) || (matchedApp && matchedApp.full_name) || "Valued Subscriber";
  var username = (matchedUser && matchedUser.username) || (await dbGetSuggestedUsername(email));
  var phone = (matchedApp && matchedApp.phone) || "09170000021";

  var otpRec = generateSecuredOtp("recovery_" + email);
  if (!IS_DEMO_MODE && supabaseClient && email) {
    if (matchedUser) {
      await supabaseClient.from("users").update({ activation_code: otpRec.code }).eq("email", email);
    } else {
      await supabaseClient.from("users").upsert({
        id: "cust-" + Date.now(),
        username: username,
        email: email,
        full_name: fullName,
        role: "customer",
        active: true,
        activated: false,
        activation_code: otpRec.code
      }, { onConflict: "email" });
    }
  }

  var users = getDemoUsers();
  for (var k = 0; k < users.length; k++) {
    if (users[k].email === email) {
      users[k].reset_code = otpRec.code;
      writeSaved("pigem_users", users);
      break;
    }
  }

  return {
    email: email,
    username: username,
    fullName: fullName,
    phone: phone,
    maskedEmail: maskEmailAddress(email),
    maskedPhone: maskPhoneNumber(phone),
    code: otpRec.code,
    refTag: otpRec.refTag,
    expiresAt: otpRec.expiresAt,
    mode: recoveryMode || "password"
  };
}

async function dbStartPasswordReset(email) {
  var info = await dbFindAccountForRecovery(email, "password");
  return info.code;
}

async function dbFinishPasswordReset(email, code, newPw) {
  if (!newPw || newPw.length < 8) throw new Error("Password must be at least 8 characters.");
  var clean = String(email || "").trim().toLowerCase();
  var cleanCode = String(code || "").trim();
  var pwHash = await hashPassword(newPw);
  var nowIso = new Date().toISOString();
  var users = getDemoUsers();
  var updatedLocal = false;

  for (var i = 0; i < users.length; i++) {
    if (users[i].email === clean) {
      if (users[i].reset_code && users[i].reset_code !== cleanCode) {
        throw new Error("Invalid 6-digit verification code.");
      }
      var localReuse = checkPasswordHistoryReuse(users[i], pwHash);
      if (localReuse.reused) throw new Error(localReuse.message);
      users[i].password_history = buildNextPasswordHistory(users[i]);
      users[i].password_hash = pwHash;
      users[i].password_changed_at = nowIso;
      delete users[i].password;
      users[i].activated = true;
      users[i].activation_code = "";
      users[i].reset_code = "";
      writeSaved("pigem_users", users);
      updatedLocal = true;
      break;
    }
  }

  if (!IS_DEMO_MODE) {
    var existing = await supabaseClient.from("users").select("*").eq("email", clean).maybeSingle();
    if (existing.data) {
      if (!updatedLocal && String(existing.data.activation_code || "").trim() !== cleanCode) {
        throw new Error("Invalid 6-digit verification code.");
      }
      var dbReuse = checkPasswordHistoryReuse(existing.data, pwHash);
      if (dbReuse.reused) throw new Error(dbReuse.message);
      var nextHist = buildNextPasswordHistory(existing.data);
      await supabaseClient.from("users").update({
        activated: true,
        password_hash: pwHash,
        password_changed_at: nowIso,
        password_history: nextHist,
        activation_code: null
      }).eq("email", clean);

      if (!updatedLocal) {
        users.push({
          id: existing.data.id,
          username: existing.data.username || (await dbGenerateUniqueUsername(existing.data.full_name || clean, clean)),
          email: clean,
          password_hash: pwHash,
          password_changed_at: nowIso,
          password_history: nextHist,
          full_name: existing.data.full_name || clean,
          role: existing.data.role || "customer",
          active: existing.data.active !== false,
          activated: true
        });
        writeSaved("pigem_users", users);
      }
      return true;
    }
  }

  if (updatedLocal) return true;
  throw new Error("Account not found.");
}

async function dbListAllApplications() {
  if (IS_DEMO_MODE) {
    return ensureDemoSeedApps();
  }
  var list = await dbListApplications(null);
  return list.map(function (item) {
    try { return normalizeAppRecord(item); } catch (e) { return item; }
  });
}

async function dbListApplicationsForCustomer(customerOrEmail) {
  var cleanEmail = "";
  var customerId = "";
  if (customerOrEmail && typeof customerOrEmail === "object") {
    cleanEmail = String(customerOrEmail.email || "").trim().toLowerCase();
    customerId = String(customerOrEmail.id || "").trim();
  } else {
    cleanEmail = String(customerOrEmail || "").trim().toLowerCase();
    try {
      var curId = localStorage.getItem("pigem_current_user_id_customer") || localStorage.getItem("pigem_current_user_id") || "";
      if (curId) customerId = String(curId).trim();
    } catch (e) {}
  }

  var mergedMap = {};
  function addRow(row) {
    if (!row) return;
    var key = String(row.id || row.reference_no || row.ref_no || "");
    if (!key) return;
    try {
      mergedMap[key] = normalizeAppRecord(row);
    } catch (e) {
      mergedMap[key] = row;
    }
  }


  var localApps = IS_DEMO_MODE ? (readSaved("pigem_applications", []) || []) : [];
  for (var li = 0; li < localApps.length; li++) {
    var la = localApps[li];
    if (!la) continue;
    var laEmail = String(la.email || (la.corrected_copy && la.corrected_copy.contact_email) || "").trim().toLowerCase();
    var laCustId = String(la.customer_id || "").trim();
    if ((cleanEmail && laEmail === cleanEmail) || (customerId && laCustId === customerId)) {
      addRow(la);
    }
  }

  if (IS_DEMO_MODE) {
    var demoAll = ensureDemoSeedApps();
    for (var di = 0; di < demoAll.length; di++) {
      var da = demoAll[di];
      if (!da) continue;
      if (cleanEmail && String(da.email || "").trim().toLowerCase() === cleanEmail) {
        addRow(da);
      }
    }
  } else if (supabaseClient) {

    if (cleanEmail) {
      try {
        var byEmail = await supabaseClient
          .from("applications")
          .select("*")
          .ilike("email", cleanEmail)
          .order("created_at", { ascending: false });
        if (byEmail.data && byEmail.data.length) {
          for (var ei = 0; ei < byEmail.data.length; ei++) addRow(byEmail.data[ei]);
        }
      } catch (e) {}
    }
    if (customerId) {
      try {
        var byId = await supabaseClient
          .from("applications")
          .select("*")
          .eq("customer_id", customerId)
          .order("created_at", { ascending: false });
        if (byId.data && byId.data.length) {
          for (var ii = 0; ii < byId.data.length; ii++) addRow(byId.data[ii]);
        }
      } catch (e) {}
    }
  }

  var results = Object.keys(mergedMap).map(function (k) { return mergedMap[k]; });
  results.sort(function (a, b) {
    return String(b.created_at || "").localeCompare(String(a.created_at || ""));
  });
  return results;
}

async function dbUploadIdPhoto(file, label, customerId, applicationId) {
  return secureDocumentUpload("correction", file, applicationId);
}

async function dbListNotifications(emailOrUser, role) {
  var u = (emailOrUser && typeof emailOrUser === "object")
    ? emailOrUser
    : ((await dbGetCurrentUser()) || { id: "", email: emailOrUser, role: role });
  var list = await dbListMyNotifications(u);
  return list.map(function (n) {
    return {
      id: n.id,
      title: n.title || n.subject || "Notification",
      message: n.message || n.body || "",
      target_tab: n.target_tab || null,
      target_id: n.target_id || null,
      is_read: Boolean(n.is_read),
      created_at: n.created_at
    };
  });
}

var _origDbAddNotification = dbAddNotification;
dbAddNotification = async function (arg1, arg2, arg3, arg4) {
  if (typeof arg1 === "object" && arg1 !== null) {
    return await _origDbAddNotification(arg1);
  }
  return await _origDbAddNotification({
    email: arg1,
    role: arg2,
    subject: arg3,
    body: arg4
  });
};

var _origDbAddAiLog = dbAddAiLog;
dbAddAiLog = async function (appId, arg2, arg3, arg4) {
  var who = arg4 !== undefined ? arg3 : arg2;
  var text = arg4 !== undefined ? arg4 : arg3;
  var refNo = arg4 !== undefined ? arg2 : "";
  await _origDbAddAiLog(appId, who, text);
  var globalAi = readSaved("pigem_ai_logs", []);
  globalAi.unshift({
    app_id: appId,
    reference_no: refNo,
    actor: who,
    message: text,
    created_at: new Date().toISOString()
  });
  writeSaved("pigem_ai_logs", globalAi.slice(0, 200));
};

async function dbListAiLogs(appId) {
  if (appId) {
    var app = await dbGetApplication(appId);
    if (!app || !app.ai_log) return [];
    return app.ai_log.map(function (item) {
      return {
        actor: item.who || item.actor || "System",
        message: item.text || item.message || "",
        created_at: item.at || item.created_at
      };
    });
  }
  var all = await dbListAllApplications();
  var merged = [];
  for (var i = 0; i < all.length; i++) {
    var logs = all[i].ai_log || [];
    for (var j = 0; j < logs.length; j++) {
      merged.push({
        reference_no: all[i].reference_no || all[i].ref_no,
        actor: logs[j].who || "Application Screening",
        message: logs[j].text || "",
        created_at: logs[j].at || all[i].created_at
      });
    }
  }
  return merged;
}

async function dbAddLog(actorEmail, actionText) {
  await dbAddActivity(actionText, actorEmail);
}

async function dbListLogs() {
  var list = await dbListActivity();
  return list.map(function (r) {
    return {
      created_at: r.created_at,
      actor_username: r.actor_username || "",
      actor_email: r.actor_email || "system",
      action: r.action + (r.detail ? " (" + r.detail + ")" : "")
    };
  });
}

async function dbRecordProviderUpdate(appId, providerRef, providerStatus, providerRemark, customerInstruction) {
  if (!appId || !providerStatus) return null;
  var currentUser = await dbGetCurrentUser();
  var row = {
    application_id: appId,
    recorded_by: currentUser && currentUser.id ? currentUser.id : null,
    provider_ref: providerRef || null,
    provider_status: providerStatus,
    provider_remark: providerRemark || null,
    customer_instruction: customerInstruction || null,
    created_at: new Date().toISOString()
  };

  if (IS_DEMO_MODE) {
    var list = readSaved("pigem_provider_updates", []);
    list.unshift(row);
    writeSaved("pigem_provider_updates", list.slice(0, 300));
    return row;
  }

  if (supabaseClient) {
    try {
      await supabaseClient.from("provider_updates").insert(row);
    } catch (e) {}
  }
  return row;
}

async function dbListProviderUpdates(appId) {
  if (IS_DEMO_MODE) {
    var all = readSaved("pigem_provider_updates", []);
    return appId ? all.filter(function (r) { return r.application_id === appId; }) : all;
  }
  if (!supabaseClient) return [];
  var query = supabaseClient.from("provider_updates").select("*").order("created_at", { ascending: false });
  if (appId) query = query.eq("application_id", appId);
  var res = await query.limit(100);
  return res.data || [];
}

async function dbCreateAgentLink(agentEmail, note) {
  var code = "REF-" + Math.random().toString(36).slice(2, 7).toUpperCase();
  var item = {
    code: code,
    agent_email: agentEmail,
    note: note || "",
    active: true,
    created_at: new Date().toISOString()
  };
  var list = readSaved("pigem_agent_links", []);
  list.unshift(item);
  writeSaved("pigem_agent_links", list);
  if (!IS_DEMO_MODE && supabaseClient) {
    await supabaseClient.from("agent_links").upsert(item, { onConflict: "code" });
  }
  return item;
}

async function dbCreateAgentInviteLink(creatorRef, note) {
  var randPart = Math.random().toString(36).slice(2, 8).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase();
  var code = "INV-" + randPart;
  var item = {
    code: code,
    agent_email: creatorRef || "@manager",
    note: note || "Private One-Time Agent Registration Link",
    active: true,
    created_at: new Date().toISOString()
  };
  var list = readSaved("pigem_agent_links", []);
  list.unshift(item);
  writeSaved("pigem_agent_links", list);
  if (!IS_DEMO_MODE && supabaseClient) {
    await supabaseClient.from("agent_links").upsert(item, { onConflict: "code" });
  }
  await dbAddActivity("agent_invite_link_created", code + " (" + (note || "Private Agent Invite") + ")");
  return item;
}

async function dbVerifyAgentInviteLink(code) {
  var clean = String(code || "").trim().toUpperCase();
  if (!clean || clean.indexOf("INV-") !== 0) return null;

  if (!IS_DEMO_MODE && supabaseClient) {
    try {
      var res = await supabaseClient.from("agent_links").select("*").eq("code", clean).maybeSingle();
      if (res.data && res.data.active !== false) return res.data;
      if (res.data && res.data.active === false) return null;
    } catch (e) {}
  }

  var list = readSaved("pigem_agent_links", []);
  for (var i = 0; i < list.length; i++) {
    if (String(list[i].code || "").toUpperCase() === clean && list[i].active !== false) {
      return list[i];
    }
  }
  return null;
}

async function dbConsumeAgentInviteLink(code, registeredAgentEmail) {
  var clean = String(code || "").trim().toUpperCase();
  if (!clean) return;
  var list = readSaved("pigem_agent_links", []);
  for (var i = 0; i < list.length; i++) {
    if (String(list[i].code || "").toUpperCase() === clean) {
      list[i].active = false;
      list[i].note = (list[i].note || "Invite") + " [Used by " + registeredAgentEmail + "]";
    }
  }
  writeSaved("pigem_agent_links", list);
  if (!IS_DEMO_MODE && supabaseClient) {
    try {
      await supabaseClient.from("agent_links").update({
        active: false,
        note: "Registered by " + registeredAgentEmail
      }).eq("code", clean);
    } catch (e) {}
  }
}

async function dbListAgentLinks() {
  if (!IS_DEMO_MODE && supabaseClient) {
    var res = await supabaseClient.from("agent_links").select("*").order("created_at", { ascending: false });
    if (res.error) throw res.error;
    return (res.data || []).filter(function (l) { return l.code !== "REF-CAV01" || l.agent_email !== "agent@demo.test"; });
  }
  return readSaved("pigem_agent_links", []).filter(function (l) { return l.code !== "REF-CAV01" || l.agent_email !== "agent@demo.test"; });
}

function agentOwnsLink(link, agent) {
  return String(link.code || "").startsWith("REF-") &&
    (String(link.agent_id || "") === String(agent.id || "") && Boolean(agent.id) || isAssignedToStaff(link.agent_email, agent));
}

async function dbRequestAgentLink(agent) {
  var res = await supabaseClient.rpc("pigem_request_referral");
  if (res.error) throw res.error;
  return res.data;
}

async function dbActivateAgentLink(code) {
  if (!String(code).startsWith("REF-")) throw new Error("Invalid application link.");
  var res = await supabaseClient.rpc("pigem_approve_referral", {
    referral_code: code
  });
  if (res.error) throw res.error;
  return res.data;
}

async function dbResolveAgentLink(code) {
  code = String(code || "").trim().toUpperCase();
  if (!/^REF-[A-Z0-9]+$/.test(code)) return null;
  var result = await supabaseClient.rpc("pigem_resolve_referral", {referral_code: code});
  if (result.error) throw result.error;
  return result.data || null;
}

async function dbListUsers() {
  return await dbListProfiles();
}

async function dbGetUsers() {
  return await dbListProfiles();
}

async function dbCreateUserAccount(fullName, email, password, role, username) {
  const token = await dbGetToken();
  return secureAccountRequest("staff", {
    method: "POST", headers: {Authorization: "Bearer " + token, "Content-Type": "application/json"},
    body: JSON.stringify({name: fullName, username: String(username || "").trim().replace(/^@/, ""), password, role})
  });
}

async function dbAdminResetUserPassword(userId, newPassword) {
  const token = await dbGetToken();
  await secureAccountRequest("staff-password", {
    method: "POST", headers: {Authorization: "Bearer " + token, "Content-Type": "application/json"},
    body: JSON.stringify({profile_id: userId, password: newPassword})
  });
  return true;
}

async function dbUpdateUser(userId, changes) {
  return await dbUpdateProfile(userId, changes);
}

async function dbAdminUpdateStaffAccount(userId, changes) {
  var updates = {};
  if (changes.full_name != null) updates.full_name = String(changes.full_name).trim();
  if (changes.username != null) {
    var cleanU = String(changes.username).trim().replace(/^@/, "");
    if (typeof isValidUsername === "function" && !isValidUsername(cleanU)) {
      throw new Error("Username must be 3 to 30 characters using letters, numbers, dots (.), or underscores (_).");
    }
    if (await dbIsUsernameTaken(cleanU, userId)) {
      throw new Error("Username '@" + cleanU + "' is already taken.");
    }
    updates.username = cleanU;
  }
  if (changes.role != null) {
    if (changes.role === "admin") {
      throw new Error("Cannot promote an additional account to System Administrator.");
    }
    updates.role = changes.role;
  }
  if (changes.new_password) {
    if (typeof validatePasswordStrength === "function") {
      var pwCheck = validatePasswordStrength(changes.new_password);
      if (!pwCheck.valid) throw new Error(pwCheck.message);
    }
    var curUser = null;
    if (!IS_DEMO_MODE && supabaseClient) {
      var cuRes = await supabaseClient.from("users").select("*").eq("id", userId).maybeSingle();
      curUser = cuRes.data || null;
    } else {
      var dl = getDemoUsers();
      for (var k = 0; k < dl.length; k++) if (dl[k].id === userId) { curUser = dl[k]; break; }
    }
    var nextHash = await hashPassword(changes.new_password);
    if (curUser) {
      var reuse = checkPasswordHistoryReuse(curUser, nextHash);
      if (reuse.reused) throw new Error(reuse.message);
      updates.password_history = buildNextPasswordHistory(curUser);
    }
    updates.password_hash = nextHash;
    updates.password_changed_at = new Date().toISOString();
    updates.activation_code = null;
  }
  var updated = await dbUpdateProfile(userId, updates);
  await dbAddActivity("staff_account_updated", (updates.username ? "@" + updates.username : userId) + " updated");
  return updated;
}

async function dbDeleteUserAccount(userId) {
  const result = await supabaseClient.rpc("pigem_remove_staff_access", {profile_key: userId});
  if (result.error || !result.data) throw new Error("Only Agent and Manager access can be removed.");
  return true;
}

async function dbChangeStaffPasswordDirect(userId, currentPassword, newPassword) {
  const actor = await secureCurrentUser();
  if (!actor || actor.id !== userId) throw new Error("Sign in again.");
  if (!isStrongPassword(newPassword)) throw new Error("Choose a strong new password.");
  const result = await supabaseClient.auth.updateUser({password: newPassword, currentPassword});
  if (result.error) throw new Error(result.error.message);
  return true;
}

async function dbRequestStaffPasswordReset(identifier, note, captcha) {
  return secureAccountRequest("staff-recovery", {
    method: "POST", headers: {"Content-Type": "application/json"},
    body: JSON.stringify({identifier, note, captcha})
  });
}

async function dbSaveLiveWebsiteContent(content) {
  if (IS_DEMO_MODE || !supabaseClient) return { saved: true, localOnly: true };
  var res = await supabaseClient.from("website_content").upsert({
    id: "main",
    data: content,
    updated_at: new Date().toISOString()
  });
  if (res.error) {
    throw new Error(res.error.message);
  }
  return { saved: true };
}

async function dbSaveLivePlans(plans) {
  if (IS_DEMO_MODE || !supabaseClient || !Array.isArray(plans)) return;
  try {
    for (var i = 0; i < plans.length; i++) {
      var p = plans[i];
      await supabaseClient.from("plans").upsert({
        id: String(p.id),
        name: p.name,
        speed: Number(String(p.speed).replace(/[^0-9]/g, "")) || 100,
        price: Number(p.price) || 1000,
        tag: p.tag || "Fiber for your home",
        featured: Boolean(p.featured),
        active: p.active !== false
      });
    }
  } catch (e) {}
}

async function dbSaveLiveSystemSettings(settings) {
  if (IS_DEMO_MODE || !supabaseClient) return;
  try {
    await supabaseClient.from("system_settings").upsert({
      id: "main",
      ai_enabled: Boolean(settings.ai_enabled),
      maintenance_mode: Boolean(settings.maintenance_mode),
      maintenance_message: settings.maintenance_message || "",
      updated_at: new Date().toISOString()
    });
  } catch (e) {}
}

function normalizeWebsiteAssetFolder(category) {
  var c = String(category || "").trim().toLowerCase();
  if (c === "logos" || c === "logo") return "Logos";
  if (c === "clients" || c === "client") return "Clients";
  if (c === "vehicles" || c === "vehicle") return "Vehicles";
  if (c === "permits" || c === "permit") return "Permits";
  return "Banners";
}

function mergeAssetPathLists(existingList, discoveredList) {
  var out = [];
  var seen = {};
  var sources = [existingList || [], discoveredList || []];
  for (var s = 0; s < sources.length; s++) {
    for (var i = 0; i < sources[s].length; i++) {
      var val = String(sources[s][i] || "").trim();
      if (!val || seen[val]) continue;
      seen[val] = true;
      out.push(val);
    }
  }
  return out;
}

async function dbListWebsiteAssetBucketFiles() {
  if (IS_DEMO_MODE || !supabaseClient || !supabaseClient.storage) return null;
  var folders = ["Banners", "Logos", "Clients", "Vehicles", "Permits"];
  var discovered = { Banners: [], Logos: [], Clients: [], Vehicles: [], Permits: [] };
  var isImgFile = function (name) {
    return /\.(png|jpe?g|webp|gif|svg)$/i.test(String(name || ""));
  };

  try {
    var rootRes = await supabaseClient.storage.from("website-assets").list("", { limit: 100 });
    if (!rootRes.error && Array.isArray(rootRes.data)) {
      for (var r = 0; r < rootRes.data.length; r++) {
        var item = rootRes.data[r];
        if (item && item.id && isImgFile(item.name)) {
          discovered.Logos.push(item.name);
        }
      }
    }
  } catch (e) {}

  for (var f = 0; f < folders.length; f++) {
    var folderName = folders[f];
    try {
      var res = await supabaseClient.storage.from("website-assets").list(folderName, {
        limit: 100,
        sortBy: { column: "created_at", order: "desc" }
      });
      if (!res.error && Array.isArray(res.data)) {
        for (var i = 0; i < res.data.length; i++) {
          var obj = res.data[i];
          if (!obj || !obj.name || obj.name === ".emptyFolderPlaceholder" || !isImgFile(obj.name)) continue;
          discovered[folderName].push(folderName + "/" + obj.name);
        }
      }
    } catch (e) {}
  }
  return discovered;
}

async function dbUploadWebsiteAsset(file, category) {
  if (!file) throw new Error("Please select an image file first.");
  var isImage = String(file.type || "").indexOf("image/") === 0 || /\.(png|jpe?g|webp|gif|svg)$/i.test(file.name || "");
  if (!isImage) throw new Error("Please upload a valid image file (PNG, JPG, WEBP, or SVG).");
  if (file.size && file.size > 10 * 1024 * 1024) {
    throw new Error("Image file size must not exceed 10 MB.");
  }

  var folder = normalizeWebsiteAssetFolder(category);
  var savedPath = "";

  if (IS_DEMO_MODE || !supabaseClient) {
    savedPath = await new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  } else {
    var cleanName = String(file.name || "asset.png").replace(/[^a-zA-Z0-9._-]/g, "-").replace(/-+/g, "-");
    var path = folder + "/" + Date.now() + "-" + cleanName;
    var res = await supabaseClient.storage.from("website-assets").upload(path, file, {
      cacheControl: "3600",
      upsert: true,
      contentType: file.type || "image/png"
    });
    if (res.error) throw new Error(res.error.message);
    savedPath = path;
  }

  var wc = getWebsiteContent();
  wc.asset_library = wc.asset_library || {};
  wc.asset_library[folder] = mergeAssetPathLists([savedPath], wc.asset_library[folder] || []);
  writeSaved("pigem_website_content", wc);
  await dbSaveLiveWebsiteContent(wc);
  await dbAddActivity("website_asset_uploaded", folder + ": " + file.name);
  return savedPath;
}

async function dbSyncLiveSettingsAndContent(includeBucketScan) {
  if (IS_DEMO_MODE || !supabaseClient) return;
  try {
    var results = await Promise.all([
      supabaseClient.from("system_settings").select("*").eq("id", "main").maybeSingle(),
      supabaseClient.from("website_content").select("*").eq("id", "main").maybeSingle(),
      supabaseClient.from("plans").select("*").eq("active", true).order("price", { ascending: true })
    ]);
    var setRes = results[0] || {};
    var wcRes = results[1] || {};
    var plansRes = results[2] || {};

    if (setRes.data) {
      writeSaved("pigem_system_settings", {
        ai_enabled: setRes.data.ai_enabled !== false,
        maintenance_mode: Boolean(setRes.data.maintenance_mode),
        maintenance_message: setRes.data.maintenance_message || ""
      });
    }

    var wcData = (wcRes.data && wcRes.data.data && Object.keys(wcRes.data.data).length > 0)
      ? Object.assign({}, DEFAULT_CONTENT, wcRes.data.data)
      : getWebsiteContent();
    writeSaved("pigem_website_content", wcData);

    if (plansRes.data && plansRes.data.length > 0) {
      writeSaved("pigem_plans", plansRes.data);
    }

    if (typeof checkPublicMaintenance === "function") checkPublicMaintenance();

    var pathLower = (window.location && window.location.pathname ? window.location.pathname : "").toLowerCase();
    var shouldScanBucket = includeBucketScan === true || (includeBucketScan !== false && (pathLower.indexOf("manager.html") !== -1 || (!wcData.hero_slides || wcData.hero_slides.length === 0)));
    if (shouldScanBucket) {
      var bucketFiles = await dbListWebsiteAssetBucketFiles();
      if (bucketFiles) {
        var baseLib = Object.assign({}, DEFAULT_CONTENT.asset_library, wcData.asset_library || {});
        baseLib.Banners = mergeAssetPathLists(baseLib.Banners, bucketFiles.Banners);
        baseLib.Logos = mergeAssetPathLists(baseLib.Logos, bucketFiles.Logos);
        baseLib.Clients = mergeAssetPathLists(baseLib.Clients, bucketFiles.Clients);
        baseLib.Vehicles = mergeAssetPathLists(baseLib.Vehicles, bucketFiles.Vehicles);
        baseLib.Permits = mergeAssetPathLists(baseLib.Permits, bucketFiles.Permits);
        wcData.asset_library = baseLib;
        if ((!wcData.hero_slides || wcData.hero_slides.length === 0) && baseLib.Banners.length > 0) {
          wcData.hero_slides = baseLib.Banners.slice(0, 4).map(function (bPath) { return { image: bPath }; });
        }
        writeSaved("pigem_website_content", wcData);
      }
    }

    if (typeof loadPageImages === "function") loadPageImages();
    if (typeof window.onLiveContentSynced === "function") window.onLiveContentSynced();
  } catch (e) {
    if (typeof showSystemMaintenanceNotice === "function") {
      showSystemMaintenanceNotice("Cloud Database and asset storage is temporarily unreachable. Public services are operating in maintenance mode.");
    }
  }
}

async function dbSyncPopupGuides() {
  return [];
}

async function dbListPopupGuides() {
  return [];
}

async function dbSavePopupGuide(guideRow) {
  return true;
}

async function dbNotifyScreeningUnavailable(refNo, customerName, detailText) {
  var dedupKey = "pigem_unavail_alert_" + (refNo || "session");
  if (sessionStorage.getItem(dedupKey) === "1") return;
  sessionStorage.setItem(dedupKey, "1");

  var title = refNo
    ? "Auto-Screening Unavailable (" + refNo + ")"
    : "Auto-Screening Currently Unavailable";
  var body =
    (refNo ? ("Application " + refNo + (customerName ? " (" + customerName + ")" : "") + " was submitted while auto-screening is unavailable. ") : "Auto-screening is currently not active. ") +
    (detailText || "The customer's original uploaded ID copies are ready for manual verification.");

  try {
    await dbAddNotification(null, "agent", title, body);
    await dbAddNotification(null, "manager", title, body);
  } catch (e) {}
}

document.addEventListener("DOMContentLoaded", function () {
  dbSyncLiveSettingsAndContent();
});



if (typeof apiSendOtpEmail === "undefined") {
  window.apiSendOtpEmail = async function (toEmail, code, title, recipientName) {
    var subject = "PIGEM Account Security - " + (title || "Verification Code");
    var body =
      "Dear Valued Client,\n\n" +
      "We received a verification request for your PIGEM Combined Facilities Support Services account (" + toEmail + ").\n\n" +
      "Your 6-Digit Verification Code is: " + code + "\n\n" +
      "Please enter this code on the verification screen to complete your request. For your security, do not share this code with anyone.\n\n" +
      "Sincerely,\n" +
      "Customer Security & Verification Team\n" +
      "PIGEM Combined Facilities Support Services";
    return await apiSendEmail(toEmail, subject, body, {
      template_type: "otp",
      payload: {
        otp_code: String(code),
        code: String(code),
        purpose_label: title || "Account Verification",
        purpose: title || "Account Verification",
        customer_name: recipientName || "Valued Client"
      }
    });
  };
}

if (typeof apiSendStatusEmail === "undefined") {
  window.apiSendStatusEmail = async function (toEmail, fullName, refNo, status, remarks, targetSummary) {
    var st = (status || "").toLowerCase();
    var isCorrection = st.indexOf("correction") !== -1 || st.indexOf("need") !== -1;
    var custSt = (st.indexOf("approv") !== -1) ? "Approved" : ((st.indexOf("reject") !== -1) ? "Rejected" : "Processing");
    var subject = isCorrection
      ? "PIGEM Action Required - Update Needed for Reference No. " + refNo
      : "PIGEM Application Update - Reference No. " + refNo + " [" + custSt + "]";
    var body =
      "Dear " + (fullName || "Valued Subscriber") + ",\n\n" +
      "Please be advised that there is an official status update regarding your Red Fiber Internet Service Application with PIGEM Combined Facilities Support Services.\n\n" +
      "APPLICATION STATUS UPDATE\n" +
      "- Reference Number: " + refNo + "\n" +
      "- Current Status: " + custSt + "\n" +
      (remarks ? "- Verification Remarks / Instructions:\n" + remarks + "\n\n" : "\n") +
      "You may sign in to your PIGEM Customer Portal account at any time to view the full details of your application or submit any requested updates.\n\n" +
      "Thank you for choosing PIGEM Combined Facilities Support Services.\n\n" +
      "Sincerely,\n" +
      "Customer Verification & Provisioning Team\n" +
      "PIGEM Combined Facilities Support Services\n" +
      "Tel: (046) 458-0908 | Hotline: 101-733 (RED)";

    return await apiSendEmail(toEmail, subject, body, {
      template_type: isCorrection ? "correction_notice" : "status_update",
      payload: {
        ref_no: refNo,
        customer_name: fullName,
        status: custSt,
        remarks: remarks || "",
        target_summary: targetSummary || "Information / Document Clarification Required",
        portal_link: (typeof window !== "undefined" && window.location && window.location.origin && window.location.origin.indexOf("http") === 0 ? window.location.origin : (CONFIG.PUBLIC_URL || "")) + "/customer.html"
      }
    });
  };
}

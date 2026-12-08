function guestPost(path, data) {
  return pigemRequest("guest/" + path, {
    method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(data)
  });
}

async function uploadGuestPhoto(file) {
  const issue = documentPhotoError(file);
  if (issue) throw new Error(issue);
  const extension = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}[file.type];
  const {path, token} = await guestPost("upload", {extension});
  const {error} = await supabaseClient.storage.from("documents").uploadToSignedUrl(path, token, file);
  if (error) throw new Error("Could not upload the private document.");
  return path;
}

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

function lockGuestPopup() {
  const close = document.getElementById("popup-close-x-btn");
  close.disabled = true;
  close.setAttribute("aria-label", "Close after linking");
}

function showGuestReceipt(application) {
  openPopup('<h2>Application Submitted Successfully</h2><p id="saved-guest-reference"></p>' +
    '<p>A Customer account is needed to monitor and manage this application.</p>' +
    '<button class="btn btn-primary" id="guest-register" type="button">Register a Customer Account</button> ' +
    '<button type="button" class="btn btn-outline" id="guest-login">Login to an Existing Account</button> ' +
    '<p>To finish later, save your reference and private recovery code somewhere safe.</p>' +
    '<button type="button" class="btn btn-outline" id="guest-recovery">Get Private Recovery Code</button>' +
    '<div id="guest-recovery-result" role="status"></div><p><a href="index.html">Leave setup for now</a></p>',
    {showCloseX: false, closeOnBackdrop: false, closeOnEscape: false});
  lockGuestPopup();
  document.getElementById("saved-guest-reference").replaceWith(referenceControls(application.reference));
  document.getElementById("guest-register").onclick = () => confirmGuestAction(application, true);
  document.getElementById("guest-login").onclick = () => confirmGuestAction(application, false);
  const recovery = document.getElementById("guest-recovery");
  const result = document.getElementById("guest-recovery-result");
  const displayCode = () => {
    recovery.disabled = true;
    result.replaceChildren("Keep this code private. It expires after seven days. ",
      referenceControls(application.recoveryCode, "••••••••", "Recovery Code"));
  };
  if (application.recoveryCode) displayCode();
  recovery.onclick = async () => {
    recovery.disabled = true;
    try {
      application.recoveryCode = (await guestPost("recovery-code", {})).code;
      displayCode();
    } catch (error) {
      result.textContent = error.message;
      recovery.disabled = false;
    }
  };
}

function confirmGuestAction(application, registering) {
  const title = registering ? "Create a Customer Account" : "Link to Existing Account";
  const message = registering
    ? "Your application information will be used to prefill your registration details. Once registered, your application will be added to your new Customer account. You can verify your email address and mobile number later."
    : "Your submitted application will be added to your existing Customer account. You can monitor it together with your previous applications. Your existing account details, credentials and verification status will remain unchanged.";
  openPopup("<h2>" + title + "</h2><p>" + message + "</p>" +
    '<button type="button" class="btn btn-primary" id="guest-continue">Continue to ' +
    (registering ? "Registration" : "Login") + '</button> <button type="button" id="guest-back" class="btn btn-outline">Go Back</button>',
    {showCloseX: false, closeOnBackdrop: false, closeOnEscape: false});
  lockGuestPopup();
  document.getElementById("guest-back").onclick = () => showGuestReceipt(application);
  document.getElementById("guest-continue").onclick = () => {
    if (registering) showGuestRegistration(application);
    else location.assign("login.html?claim=1");
  };
}

function showGuestRegistration(application) {
  const fields = [
    ["full_name", "Full name", "text", "name", 120],
    ["username", "Username", "text", "username", 30],
    ["email", "Gmail address", "email", "email", 254],
    ["phone", "Mobile number", "tel", "tel", 40],
    ["password", "Password", "password", "new-password", 72],
    ["confirmation", "Confirm password", "password", "new-password", 72]
  ];
  openPopup('<h2>Register a Customer Account</h2><form id="guest-register-form">' +
    fields.map(([name, label, type, autocomplete, limit]) =>
      '<div class="field"><label for="guest-' + name + '">' + label + '</label><input required id="guest-' + name +
      '" name="' + name + '" type="' + type + '" autocomplete="' + autocomplete + '" maxlength="' + limit + '">' +
      (type === "password" ? '<button type="button" data-password="' + name + '">Show password</button>' : '') + '</div>'
    ).join("") +
    '<p>Use at least eight characters, with uppercase and lowercase letters, a number, and a symbol.</p>' +
    '<div id="guest-register-captcha"></div><p id="guest-register-status" role="status"></p>' +
    '<button class="btn btn-primary" type="submit">Register</button> ' +
    '<button class="btn btn-outline" type="button" id="guest-register-back">Back</button></form>',
    {showCloseX: false, closeOnBackdrop: false, closeOnEscape: false});
  lockGuestPopup();
  const form = document.getElementById("guest-register-form");
  const status = document.getElementById("guest-register-status");
  for (const key of ["full_name", "email", "phone"]) form.elements[key].value = application[key] || "";
  const validate = () => {
    form.elements.confirmation.setCustomValidity(form.elements.confirmation.value &&
      form.elements.confirmation.value !== form.elements.password.value ? "Passwords must match." : "");
    status.textContent = form.elements.confirmation.validationMessage;
  };
  form.elements.password.oninput = validate;
  form.elements.confirmation.oninput = validate;
  for (const button of form.querySelectorAll("[data-password]")) {
    button.onclick = () => {
      const input = form.elements[button.dataset.password];
      input.type = input.type === "password" ? "text" : "password";
      button.textContent = input.type === "password" ? "Show password" : "Hide password";
    };
  }
  document.getElementById("guest-register-back").onclick = () => showGuestReceipt(application);
  if (!window.grecaptcha?.render || !CONFIG.RECAPTCHA_SITE_KEY) {
    status.textContent = "The security check is unavailable. Reload this page and try again.";
    return;
  }
  const widget = grecaptcha.render("guest-register-captcha", {sitekey: CONFIG.RECAPTCHA_SITE_KEY});
  form.onsubmit = async event => {
    event.preventDefault();
    const captcha = grecaptcha.getResponse(widget);
    if (!captcha) { status.textContent = "Complete the security check."; return; }
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const data = Object.fromEntries(new FormData(form));
      const tokens = await guestPost("register", {...data, captcha});
      const {error} = await supabaseClient.auth.setSession(tokens);
      if (error) throw new Error("Your account was created. Sign in with your username.");
      openPopup('<h2>Account Successfully Registered</h2><p>Your application is linked to your new account.</p>' +
        '<a class="btn btn-primary" href="customer.html">Open Customer Dashboard</a>',
        {showCloseX: true, closeOnBackdrop: false, onClose: () => location.assign("customer.html")});
    } catch (error) {
      status.textContent = error.message;
      grecaptcha.reset(widget);
    } finally {
      button.disabled = false;
    }
  };
}

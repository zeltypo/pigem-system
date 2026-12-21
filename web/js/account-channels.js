function customerChannelSettings() {
  return '<section class="card account-panel" data-account-panel="communication"><h3 class="preference-heading">Contact verification</h3>' +
    '<p id="customer-account-contact-status" role="status"></p>' +
    '<form id="customer-email-verification" hidden><label for="customer-verify-email">Account Gmail address</label>' +
    '<input id="customer-verify-email" type="email" autocomplete="email" required>' +
    '<label for="customer-email-password">Current password</label><input id="customer-email-password" type="password" autocomplete="current-password" required>' +
    '<button class="btn btn-outline mt" type="submit">Send email verification code</button></form>' +
    '<form id="customer-email-confirm" hidden><label for="customer-email-code">6-digit email code</label>' +
    '<input id="customer-email-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required>' +
    '<button class="btn btn-outline mt" type="submit">Verify Email</button></form>' +
    '<p id="customer-email-feedback" role="status"></p>' +
    '<p class="small muted">Your verified mobile receives SMS and can recover your account. It is separate from the contact number on an application.</p><p id="customer-phone-state" role="status"></p>' +
    '<div id="customer-phone-controls" hidden><label for="customer-recovery-phone">Verified mobile number</label><input id="customer-recovery-phone" type="tel" autocomplete="tel">' +
    '<label for="customer-phone-password">Current password</label><input id="customer-phone-password" type="password" autocomplete="current-password">' +
    '<button type="button" class="btn btn-outline mt" id="customer-phone-send" onclick="requestCustomerPhone()">Send verification code</button>' +
    '<div id="customer-phone-verification" class="mt" hidden><label for="customer-phone-code">SMS verification code</label>' +
    '<input id="customer-phone-code" inputmode="numeric" maxlength="10" autocomplete="one-time-code">' +
    '<button type="button" class="btn btn-outline mt" id="customer-phone-confirm" onclick="confirmCustomerPhone()">Verify phone</button></div></div>' +
    '<h3 class="preference-heading">Notifications</h3>' +
    '<p class="small">Gmail: every notice about your account and applications, and PIGEM announcements.</p>' +
    '<p class="small">SMS to your verified mobile: verification codes, correction requests, and the final result of an application.</p>' +
    '<label class="check"><input type="checkbox" id="customer-offers"> Send me PIGEM offers and promos</label>' +
    '<button type="button" class="btn btn-primary" onclick="saveCustomerChannels()">Save preferences</button></section>';
}

function normalizedCustomerMobile(value) {
  let number = value.replace(/[ ()-]/g, "");
  if (/^09[0-9]{9}$/.test(number)) number = "+63" + number.slice(1);
  if (/^639[0-9]{9}$/.test(number)) number = "+" + number;
  if (!/^\+639[0-9]{9}$/.test(number)) throw new Error("Enter a Philippine mobile number.");
  return number;
}

async function loadCustomerChannels() {
  const state = document.getElementById("customer-phone-state");
  if (!state) return;
  const phoneEnabled = Boolean(window.PIGEM_CONFIG.PHONE_AUTH_ENABLED);
  document.getElementById("customer-phone-controls").hidden = !phoneEnabled;
  try {
    const options = await securedContent("communication/preferences");
    document.getElementById("customer-offers").checked = Boolean(options.offers);
    state.textContent = options.phone ? "Verified mobile ending in " + options.phone.slice(-4) + "." :
      "No verified mobile yet. Verify one below to receive SMS.";
  } catch (error) {
    state.textContent = error.message;
  }
  const contact = document.getElementById("customer-account-contact-status");
  try {
    const account = await securedContent("communication/contact-status");
    contact.textContent = account.overall + ". Account email: " + account.email + ". Recovery mobile: " + account.phone + ".";
    setupCustomerEmailVerification(account.independent_email);
  } catch {
    contact.textContent = "Account contact status is currently unavailable.";
  }
}

function setupCustomerEmailVerification(available) {
  const start = document.getElementById("customer-email-verification");
  const confirm = document.getElementById("customer-email-confirm");
  const feedback = document.getElementById("customer-email-feedback");
  const email = document.getElementById("customer-verify-email");
  const password = document.getElementById("customer-email-password");
  const code = document.getElementById("customer-email-code");
  start.hidden = !available;
  if (!available) return;
  email.oninput = () => { confirm.hidden = true; code.value = ""; };
  start.onsubmit = async event => {
    event.preventDefault();
    const button = start.querySelector("button");
    const address = email.value;
    button.disabled = true;
    confirm.hidden = true;
    code.value = "";
    try {
      await securedContent("communication/email/start", {email: address, password: password.value});
      if (email.value === address) {
        confirm.hidden = false;
        code.focus();
      }
      await loadCustomerChannels();
      feedback.textContent = "If this address is eligible, check your inbox for a verification code.";
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      password.value = "";
      button.disabled = false;
    }
  };
  confirm.onsubmit = async event => {
    event.preventDefault();
    const button = confirm.querySelector("button");
    button.disabled = true;
    try {
      await securedContent("communication/email/confirm", {email: email.value, code: code.value});
      code.value = "";
      confirm.hidden = true;
      await loadCustomerChannels();
      feedback.textContent = "Email verified. You can now use it for password recovery.";
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };
}

let pendingCustomerPhone = "";

function customerPhoneFieldsWatch() {
  for (const id of ["customer-recovery-phone", "customer-phone-password", "customer-phone-code"]) {
    const input = document.getElementById(id);
    if (input && !input.dataset.watch) {
      input.dataset.watch = "1";
      input.addEventListener("input", () => clearFieldError(input));
    }
  }
}

async function requestCustomerPhone() {
  const state = document.getElementById("customer-phone-state");
  const phoneInput = document.getElementById("customer-recovery-phone");
  const password = document.getElementById("customer-phone-password");
  const verification = document.getElementById("customer-phone-verification");
  const button = document.getElementById("customer-phone-send");
  customerPhoneFieldsWatch();
  clearFieldError(phoneInput);
  clearFieldError(password);
  pendingCustomerPhone = "";
  verification.hidden = true;
  document.getElementById("customer-phone-code").value = "";
  let phone;
  try {
    phone = normalizedCustomerMobile(phoneInput.value);
  } catch {
    setFieldError(phoneInput, "Enter a Philippine mobile number, for example 09171234567.");
    phoneInput.focus();
    return;
  }
  if (!password.value) {
    setFieldError(password, "Enter your current password.");
    password.focus();
    return;
  }
  button.disabled = true;
  button.textContent = "Sending...";
  try {
    await securedContent("communication/phone/change", {phone, password: password.value});
    pendingCustomerPhone = phone;
    verification.hidden = false;
    state.textContent = "We sent an SMS code to the mobile ending in " + phone.slice(-4) +
      ". It arrives within about a minute and expires in 5 minutes.";
    document.getElementById("customer-phone-code").focus();
  } catch (error) {
    if (error.status === 403) {
      setFieldError(password, error.message || "Wrong password.");
      password.focus();
    } else if (error.status === 409 || (error.status === 422 && /number/i.test(error.message || ""))) {
      setFieldError(phoneInput, error.message);
      phoneInput.focus();
    } else {
      state.textContent = error.message;
    }
  } finally {
    password.value = "";
    button.disabled = false;
    button.textContent = "Send verification code";
  }
}

async function confirmCustomerPhone() {
  const state = document.getElementById("customer-phone-state");
  const input = document.getElementById("customer-phone-code");
  const button = document.getElementById("customer-phone-confirm");
  customerPhoneFieldsWatch();
  clearFieldError(input);
  if (!pendingCustomerPhone) {
    state.textContent = "Press Send verification code first.";
    return;
  }
  if (!/^[0-9]{6,10}$/.test(input.value.trim())) {
    setFieldError(input, "Enter the 6-digit code from the SMS.");
    input.focus();
    return;
  }
  button.disabled = true;
  try {
    const before = await supabaseClient.auth.getUser();
    if (!before.data.user) throw Object.assign(new Error("session"), {session: true});
    const result = await supabaseClient.auth.verifyOtp({phone: pendingCustomerPhone, token: input.value.trim(), type: "phone_change"});
    if (result.error) throw result.error;
    const after = await supabaseClient.auth.getUser();
    if (after.data.user?.id !== before.data.user.id) {
      await supabaseClient.auth.signOut({scope:"local"});
      throw Object.assign(new Error("session"), {session: true});
    }
    pendingCustomerPhone = "";
    input.value = "";
    document.getElementById("customer-phone-verification").hidden = true;
    await loadCustomerChannels();
    state.textContent = "Mobile verified. " + state.textContent;
  } catch (error) {
    if (error.session) {
      state.textContent = "Your session ended. Sign in again, then verify your mobile.";
    } else {
      setFieldError(input, "Wrong or expired code. Check the SMS, or press Send verification code for a new one.");
      input.focus();
    }
  } finally {
    button.disabled = false;
  }
}

async function saveCustomerChannels() {
  const state = document.getElementById("customer-phone-state");
  try {
    // Gmail and SMS are always on; only the offers choice is saved.
    await securedContent("communication/preferences", {email: true, sms: true,
      offers: document.getElementById("customer-offers").checked});
    await loadCustomerChannels();
    state.append(" Preferences saved.");
  } catch (error) {
    state.textContent = error.message;
  }
}

function openMobileRecovery(phone = "", secondStep = false) {
  let captcha = "";
  openPopup('<h2>Recover with a verified mobile number</h2><p>Use the recovery number registered in Customer Account Settings.</p>' +
    (secondStep ? '<p>If eligible, the number received a code.</p><label for="mobile-recovery-code">SMS code</label><input id="mobile-recovery-code" inputmode="numeric" autocomplete="one-time-code" maxlength="10">' +
      '<label for="mobile-recovery-password">New password</label><input id="mobile-recovery-password" type="password" autocomplete="new-password">' +
      '<label for="mobile-recovery-confirm">Confirm password</label><input id="mobile-recovery-confirm" type="password" autocomplete="new-password">' :
      '<label for="mobile-recovery-phone">Mobile number</label><input id="mobile-recovery-phone" type="tel" autocomplete="tel">') +
    '<div id="mobile-recovery-captcha" class="mt"></div><p id="mobile-recovery-message" role="status"></p>' +
    '<button type="button" id="mobile-recovery-submit" class="btn btn-primary">' + (secondStep ? "Set new password" : "Send code") + '</button>',
    {closeOnEscape:true});
  const message = document.getElementById("mobile-recovery-message");
  let widget;
  try {
    widget = grecaptcha.render("mobile-recovery-captcha", {sitekey: CONFIG.RECAPTCHA_SITE_KEY,
      callback: token => {captcha = token;}, "expired-callback": () => {captcha = "";}});
  } catch (error) {
    message.textContent = "The security check could not load.";
  }
  const password = document.getElementById("mobile-recovery-password");
  const confirmation = document.getElementById("mobile-recovery-confirm");
  if (secondStep) for (const input of [password, confirmation]) input.addEventListener("input", () => validatePasswordConfirmation(password, confirmation));
  const button = document.getElementById("mobile-recovery-submit");
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      if (!captcha) throw new Error("Complete the security check.");
      const mobile = secondStep ? phone : normalizedCustomerMobile(document.getElementById("mobile-recovery-phone").value);
      const values = {phone:mobile, captcha};
      if (secondStep) {
        values.code = document.getElementById("mobile-recovery-code").value.trim();
        if (!/^[0-9]{6,10}$/.test(values.code)) throw new Error("Enter the full SMS code.");
        if (!isStrongPassword(password.value) || password.value !== confirmation.value) throw new Error("Enter and confirm a strong password.");
        values.password = password.value;
      }
      const result = await pigemRequest("communication/phone/recovery", {method:"POST",
        headers:{"Content-Type":"application/json"}, body:JSON.stringify(values)});
      if (secondStep) showAlert("Password updated", escapeHtml(result.message));
      else openMobileRecovery(mobile,true);
    } catch (error) {
      message.textContent = error.message;
      captcha = "";
      if (widget !== undefined) grecaptcha.reset(widget);
    } finally {
      button.disabled = false;
    }
  });
}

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
    '<p class="small muted">Your recovery phone is separate from the contact number on an application.</p><p id="customer-phone-state" role="status"></p>' +
    '<div id="customer-phone-controls" hidden><label for="customer-recovery-phone">Recovery phone</label><input id="customer-recovery-phone" type="tel" autocomplete="tel">' +
    '<label for="customer-phone-password">Current password</label><input id="customer-phone-password" type="password" autocomplete="current-password">' +
    '<button type="button" class="btn btn-outline mt" onclick="requestCustomerPhone()">Send verification code</button>' +
    '<div id="customer-phone-verification" class="mt" hidden><label for="customer-phone-code">SMS verification code</label>' +
    '<input id="customer-phone-code" inputmode="numeric" maxlength="10" autocomplete="one-time-code">' +
    '<button type="button" class="btn btn-outline mt" onclick="confirmCustomerPhone()">Verify phone</button></div></div>' +
    '<h3 class="preference-heading">Notification choices</h3>' +
    '<label class="check"><input type="checkbox" id="customer-email-updates"> Optional email updates</label>' +
    '<label class="check"><input type="checkbox" id="customer-sms-updates" disabled> Optional SMS updates</label>' +
    '<label class="check"><input type="checkbox" id="customer-offers"> Send me PIGEM offers and promos</label>' +
    '<p class="small muted">Account security messages remain enabled.</p>' +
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
    document.getElementById("customer-email-updates").checked = options.email;
    document.getElementById("customer-offers").checked = Boolean(options.offers);
    const sms = document.getElementById("customer-sms-updates");
    sms.checked = options.sms;
    sms.disabled = !options.phone || !window.PIGEM_CONFIG.SMS_UPDATES_ENABLED;
    state.textContent = options.phone ? "Verified mobile ending in " + options.phone.slice(-4) + "." :
      phoneEnabled ? "No verified recovery phone." : "Mobile recovery is currently unavailable.";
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
async function requestCustomerPhone() {
  const state = document.getElementById("customer-phone-state");
  const password = document.getElementById("customer-phone-password");
  const verification = document.getElementById("customer-phone-verification");
  pendingCustomerPhone = "";
  verification.hidden = true;
  document.getElementById("customer-phone-code").value = "";
  try {
    const phone = normalizedCustomerMobile(document.getElementById("customer-recovery-phone").value);
    await securedContent("communication/phone/change", {phone, password: password.value});
    pendingCustomerPhone = phone;
    verification.hidden = false;
    state.textContent = "Enter the code sent to your mobile number.";
  } catch (error) {
    state.textContent = error.message;
  } finally {
    password.value = "";
  }
}

async function confirmCustomerPhone() {
  const state = document.getElementById("customer-phone-state");
  const input = document.getElementById("customer-phone-code");
  if (!pendingCustomerPhone || !/^[0-9]{6,10}$/.test(input.value.trim())) {
    state.textContent = "Enter the full SMS code.";
    return;
  }
  try {
    const before = await supabaseClient.auth.getUser();
    const result = await supabaseClient.auth.verifyOtp({phone: pendingCustomerPhone, token: input.value.trim(), type: "phone_change"});
    if (result.error) throw result.error;
    const after = await supabaseClient.auth.getUser();
    if (!before.data.user || after.data.user?.id !== before.data.user.id) {
      await supabaseClient.auth.signOut({scope:"local"});
      throw new Error("Sign in again to check your recovery phone.");
    }
    pendingCustomerPhone = "";
    input.value = "";
    document.getElementById("customer-phone-verification").hidden = true;
    await loadCustomerChannels();
  } catch (error) {
    state.textContent = "The code could not be verified. Sign in again if your session expired.";
  }
}

async function saveCustomerChannels() {
  const state = document.getElementById("customer-phone-state");
  try {
    await securedContent("communication/preferences", {email: document.getElementById("customer-email-updates").checked,
      sms: document.getElementById("customer-sms-updates").checked,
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

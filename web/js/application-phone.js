const intakePhone = {challenge: null, number: "", verified: false, resendAt: 0, timer: null, revision: 0};

function applicationPhoneProof() {
  if (!window.PIGEM_CONFIG.APPLICATION_PHONE_REQUIRED) return null;
  return intakePhone.verified && intakePhone.number === document.getElementById("phone").value.trim()
    ? intakePhone.challenge : null;
}

function resetApplicationPhone() {
  if (intakePhone.challenge) {
    void securedContent("applications/phone/cancel", {challenge: intakePhone.challenge}).catch(() => {});
  }
  Object.assign(intakePhone, {challenge: null, number: "", verified: false, revision: intakePhone.revision + 1});
  const phone = document.getElementById("phone");
  if (phone) phone.readOnly = false;
  const entry = document.getElementById("application-phone-entry");
  if (entry) entry.hidden = true;
  const edit = document.getElementById("application-phone-edit");
  if (edit) edit.hidden = true;
  const code = document.getElementById("application-phone-code");
  if (code) code.value = "";
}

document.addEventListener("DOMContentLoaded", () => {
  const box = document.getElementById("application-phone-check");
  if (!box) return;
  const config = window.PIGEM_CONFIG;
  const status = document.getElementById("application-phone-status");
  const send = document.getElementById("application-phone-send");
  const confirm = document.getElementById("application-phone-confirm");
  const edit = document.getElementById("application-phone-edit");
  const phone = document.getElementById("phone");
  const email = document.getElementById("email");
  const code = document.getElementById("application-phone-code");
  const entry = document.getElementById("application-phone-entry");
  box.hidden = false;
  if (!config.APPLICATION_PHONE_AVAILABLE) {
    status.textContent = config.APPLICATION_PHONE_REQUIRED
      ? "Mobile verification is temporarily unavailable. Keep your draft and try again later."
      : "Mobile verification is currently disabled.";
    send.hidden = true;
    return;
  }
  status.textContent = "Verify your Gmail address first, then request a code for your mobile number.";
  code.maxLength = config.APPLICATION_PHONE_CODE_LENGTH;
  const update = () => {
    const remaining = Math.max(0, Math.ceil((intakePhone.resendAt - Date.now()) / 1000));
    send.disabled = remaining > 0;
    send.textContent = remaining ? "Resend in " + remaining + "s" : intakePhone.challenge ? "Resend code" : "Send mobile code";
    if (!remaining) clearInterval(intakePhone.timer);
  };
  const invalidate = () => {
    resetApplicationPhone();
    send.hidden = false;
    status.textContent = "Verify the current mobile number.";
    update();
  };
  phone.addEventListener("input", invalidate);
  email.addEventListener("input", invalidate);
  edit.onclick = () => { invalidate(); phone.focus(); };
  send.onclick = async () => {
    const number = phone.value.trim();
    const revision = intakePhone.revision;
    if (!isContactOtpVerified || verifiedEmailAddress !== normalizeApplyGmail()) {
      status.textContent = "Verify your Gmail address first.";
      return;
    }
    send.disabled = true;
    try {
      const data = await securedContent("applications/phone/send", {phone:number, ticket:applicationScreeningTicket});
      intakePhone.resendAt = Date.now() + data.resend_seconds * 1000;
      clearInterval(intakePhone.timer);
      intakePhone.timer = setInterval(update, 1000);
      if (revision !== intakePhone.revision) {
        await securedContent("applications/phone/cancel", {challenge: data.challenge});
        return;
      }
      Object.assign(intakePhone, {challenge:data.challenge, number, verified:false});
      entry.hidden = false;
      status.textContent = "Enter the code sent to your mobile number.";
      code.focus();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      update();
    }
  };
  confirm.onclick = async () => {
    const value = code.value.trim();
    if (value.length !== config.APPLICATION_PHONE_CODE_LENGTH || !/^[0-9]+$/.test(value)) {
      status.textContent = "Enter the full mobile verification code.";
      return;
    }
    const revision = intakePhone.revision;
    confirm.disabled = true;
    try {
      await securedContent("applications/phone/verify", {phone:intakePhone.number, challenge:intakePhone.challenge, code:value});
      if (revision !== intakePhone.revision) return;
      intakePhone.verified = true;
      phone.readOnly = true;
      edit.hidden = false;
      send.hidden = true;
      entry.hidden = true;
      code.value = "";
      status.textContent = "Mobile number verified.";
      edit.focus();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      confirm.disabled = false;
    }
  };
});

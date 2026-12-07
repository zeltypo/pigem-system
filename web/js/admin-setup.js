document.getElementById("admin-setup").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button");
  if (button.disabled) return;
  const status = document.getElementById("setup-result");
  const value = id => document.getElementById(id).value;
  const owner = { email: value("owner-email").trim().toLowerCase(), password: value("owner-password") };
  const activation = {
    setup_code: value("setup-code").trim(), admin_username: value("setup-username").trim(),
    admin_name: value("setup-name").trim()
  };
  let signedIn = false;
  button.disabled = true;
  status.textContent = "Signing in to Supabase…";
  try {
    const login = await supabaseClient.auth.signInWithPassword(owner);
    if (login.error || !login.data.session) {
      status.textContent = login.error?.code === "invalid_credentials"
        ? "Supabase rejected this email and password pair (invalid_credentials). Check the owner email and enter the new password manually."
        : "Could not sign in to Supabase. Check that the owner email is verified and try again.";
      return;
    }
    signedIn = true;
    status.textContent = "Owner sign-in succeeded. Checking the setup code…";
    const result = await supabaseClient.rpc("pigem_activate_admin", activation);
    if (result.error || result.data !== true) {
      status.textContent = /code has expired|code, username and name/i.test(result.error?.message || "")
        ? "The setup code is invalid, expired, already used, or issued for another owner. Check the code in SQL Editor."
        : "Owner sign-in succeeded, but Admin activation failed. Check the username and that first Admin setup is available.";
      return;
    }
    form.reset();
    status.textContent = "Admin activated. Sign in above with your Admin username.";
  } catch {
    status.textContent = signedIn ? "Admin activation could not finish. Try again." : "Could not reach Supabase to sign in. Try again.";
  } finally {
    if (signedIn) await supabaseClient.auth.signOut({ scope: "local" }).catch(() => {});
    button.disabled = false;
  }
});

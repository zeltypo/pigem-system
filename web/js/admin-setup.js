document.getElementById("admin-setup").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button");
  const status = document.getElementById("setup-result");
  const value = id => document.getElementById(id).value;
  let signedIn = false;
  button.disabled = true;
  try {
    const login = await supabaseClient.auth.signInWithPassword({
      email: value("owner-email").trim().toLowerCase(), password: value("owner-password")
    });
    if (login.error || !login.data.session) {
      status.textContent = login.error?.code === "invalid_credentials"
        ? "Supabase rejected the email or password. Use a fresh password reset link, then try again."
        : "Could not sign in to Supabase. Check that the owner email is verified and try again.";
      return;
    }
    signedIn = true;
    const result = await supabaseClient.rpc("pigem_activate_admin", {
      setup_code: value("setup-code").trim(), admin_username: value("setup-username").trim(),
      admin_name: value("setup-name").trim()
    });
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

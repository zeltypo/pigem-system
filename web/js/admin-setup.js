document.getElementById("admin-setup").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button");
  const status = document.getElementById("setup-result");
  const value = id => document.getElementById(id).value;
  const client = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
  button.disabled = true;
  try {
    const login = await client.auth.signInWithPassword({
      email: value("owner-email").trim(), password: value("owner-password")
    });
    if (login.error) throw login.error;
    const result = await client.rpc("pigem_activate_admin", {
      setup_code: value("setup-code").trim(), admin_username: value("setup-username").trim(),
      admin_name: value("setup-name").trim()
    });
    if (result.error || result.data !== true) throw result.error || new Error();
    form.reset();
    status.textContent = "Admin activated. Sign in above with your Admin username.";
  } catch {
    status.textContent = "Setup failed. Check the verified owner account and the current setup code.";
  } finally {
    await client.auth.signOut({ scope: "local" }).catch(() => {});
    button.disabled = false;
  }
});

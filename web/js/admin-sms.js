document.addEventListener("DOMContentLoaded", () => {
  const panel = document.getElementById("sms-monitor");
  const summary = panel.querySelector("[data-sms-summary]");
  const activity = panel.querySelector("tbody");
  const result = panel.querySelector("[data-sms-result]");
  const refresh = panel.querySelector("[data-sms-refresh]");
  const showTime = value => value ? contentTime(value) : "Unavailable";
  const statusLabel = value => value === "completed" ? "Completed by provider" : value || "Unknown";

  async function run(button, action, value = "") {
    button.disabled = true;
    result.textContent = "Checking…";
    try {
      return await securedContent("admin/sms", {action, value});
    } catch (error) {
      result.textContent = error.message || "SMS service check unavailable.";
      return null;
    } finally {
      button.disabled = false;
    }
  }

  function render(data) {
    const config = data.configuration || {};
    const connection = !config.configured ? "Unconfigured" : data.warning ? "Provider check failed"
      : data.last_success ? "Credits retrieved successfully" : "Awaiting provider response";
    const values = [
      ["Provider", connection], ["SMS mode", config.mode || "Off"],
      ["Credit balance", data.credits ?? "Unavailable"],
      ["Last successful credit retrieval", showTime(data.last_success)],
      ["Submitted", data.submitted ?? 0], ["Failed", data.failed ?? 0],
      ["Application OTP", config.application_otp_configured ? "Configured; delivery verification required"
        : config.application_otp_enabled ? "Enabled by flag; service unavailable" : "Disabled"],
      ["Auth recovery", config.recovery_enabled && config.hook_secret_configured && config.mode === "iprog" && config.configured
        ? "Configured in PIGEM; verify the Supabase hook separately" : "Disabled or unconfigured"],
      ["Notifications", config.notifications_paused ? "Paused" : "Available"]
    ];
    summary.replaceChildren(...values.map(([label, value]) => {
      const line = document.createElement("p");
      line.textContent = label + ": " + value;
      return line;
    }));

    activity.replaceChildren(...(data.activity || []).map(item => {
      const row = document.createElement("tr");
      for (const value of [item.type, item.recipient, showTime(item.timestamp), statusLabel(item.status), item.credits ?? "—"]) {
        row.insertCell().textContent = value || "—";
      }
      if (item.message_id) {
        const track = document.createElement("button");
        track.type = "button";
        track.className = "btn btn-outline btn-sm";
        track.textContent = "Check status";
        track.onclick = async () => {
          const checked = await run(track, "status", item.message_id);
          if (checked) {
            row.cells[3].textContent = statusLabel(checked.status);
            result.textContent = "Provider status updated.";
          }
        };
        row.insertCell().append(track);
      } else {
        row.insertCell().textContent = "—";
      }
      return row;
    }));
    const warnings = [];
    if (data.warning) warnings.push("Provider warning: " + data.warning.replaceAll("_", " ") + ".");
    if (data.credits == null) warnings.push("Credit balance unavailable.");
    else if (data.credits <= 10) warnings.push("Low SMS credits.");
    result.textContent = warnings.join(" ") || "SMS monitoring updated.";
  }

  refresh.onclick = async () => {
    const data = await run(refresh, "refresh");
    if (data) render(data);
  };
  const cached = async () => {
    try { render(await securedContent("admin/sms")); }
    catch { result.textContent = "SMS monitoring is unavailable."; }
  };
  const tab = document.getElementById("tab-apis");
  const showCached = new MutationObserver(() => {
    if (!tab.classList.contains("hidden")) {
      showCached.disconnect();
      void cached();
    }
  });
  if (tab.classList.contains("hidden")) showCached.observe(tab, {attributes: true, attributeFilter: ["class"]});
  else void cached();
  for (const form of panel.querySelectorAll("form")) {
    form.onsubmit = async event => {
      event.preventDefault();
      const input = form.elements.value;
      const action = form.dataset.action;
      const value = input.value;
      if (action === "network") input.value = "";
      const data = await run(form.querySelector("button"), action, value);
      if (data) result.textContent = action === "network"
        ? (data.unsupported ? "Smart/TNT is unsupported. Use email instead." : "Network check passed. Delivery still depends on the sender and provider.")
        : (data.passed ? "Provider accepted the sample content." : "Provider rejected this template.");
    };
  }
});

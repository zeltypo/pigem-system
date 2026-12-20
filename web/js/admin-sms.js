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

  function showLowBanner(used, limit) {
    // Same rule as the database alert: warn at 80% of the daily limit (40 of 50).
    const banner = document.getElementById("sms-low-banner");
    if (!banner) return;
    banner.hidden = !(limit && used >= Math.floor(limit * 4 / 5));
    banner.textContent = "SMS is running low: " + used + " of " + limit + " used today. Follow docs/TROUBLESHOOTING.md section 1." +
      (used >= limit ? " SMS is paused until tomorrow; emails still go out." : "");
  }

  function render(data) {
    const config = data.configuration || {};
    const device = data.device || {};
    showLowBanner(data.day ?? 0, config.daily_limit || 50);
    const values = [
      ["Provider", "Textbee"], ["Plan", "Free"],
      ["Provider connection", !config.configured ? "Unconfigured" : data.checked_at ? "Checked" : "Unknown"],
      ["SMS mode", config.mode || "Off"], ["Mobile recovery", config.recovery_enabled ? "Configured" : "Disabled"],
      ["Last provider check", data.checked_at ? showTime(data.checked_at * 1000) : "Unknown"],
      ["Gateway heartbeat", showTime(device.heartbeat)],
      ["Heartbeat age", device.heartbeat ? Math.max(0, Math.floor((Date.now() - Date.parse(device.heartbeat)) / 60000)) + " min" : "Unknown"],
      ["Gateway warning", device.reason?.replaceAll("_", " ") ||
        (device.heartbeat && Date.now() - Date.parse(device.heartbeat) > 900000 ? "Heartbeat is stale" : "None reported")],
      ["Connection reported", device.connection || "Unknown"], ["Battery", device.battery == null ? "Unknown" : device.battery + "%"],
      ["Charging", device.charging == null ? "Unknown" : device.charging ? "Yes" : "No"],
      ["SIM slot", device.sim_slot == null ? "Unknown" : device.sim_slot + 1],
      ["Local attempts today", (data.day ?? 0) + " / " + config.daily_limit],
      ["Local attempts this month", (data.month ?? 0) + " / " + config.monthly_limit],
      ["Carrier SIM load", "Check on the registered phone"]
    ];
    summary.replaceChildren(...values.map(([label, value]) => {
      const line = document.createElement("p");
      line.textContent = label + ": " + value;
      return line;
    }));

    activity.replaceChildren(...(data.activity || []).map(item => {
      const row = document.createElement("tr");
      for (const value of [item.kind, item.masked_recipient, showTime(item.timestamp), statusLabel(item.status), item.credits ?? "—"]) {
        row.insertCell().textContent = value || "—";
      }
      if (item.batch_id) {
        const track = document.createElement("button");
        track.type = "button";
        track.className = "btn btn-outline btn-sm";
        track.textContent = "Check status";
        track.onclick = async () => {
          const checked = await run(track, "status", item.batch_id);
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
    const history = panel.querySelector("[data-sms-history]");
    history.replaceChildren();
    for (const [label, days] of [["7-day", 7], ["30-day", 30]]) {
      const heading = document.createElement("h4");
      heading.textContent = label + " local activity";
      const list = document.createElement("ul");
      const first = new Date(Date.now() + 8 * 3600000 - (days - 1) * 86400000).toISOString().slice(0, 10);
      const rows = (data.history || []).filter(row => row.day >= first);
      for (const day of new Set(rows.map(row => row.day))) {
        const entries = rows.filter(row => row.day === day);
        const count = entries.reduce((sum, row) => sum + row.count, 0);
        const line = document.createElement("li");
        const meter = document.createElement("meter");
        meter.max = Math.max(count, config.daily_limit || 50);
        meter.value = count;
        line.append(day + " · " + entries.map(row => row.kind + " " + row.state + ": " + row.count).join(", ") + " ", meter);
        list.append(line);
      }
      if (!rows.length) list.textContent = "No local attempts recorded for this period.";
      history.append(heading, list);
    }
    result.textContent = "Local activity excludes messages sent outside PIGEM. Provider quota estimates are unavailable.";
    const provider = data.provider_history;
    if (provider) {
      const heading = document.createElement("h4");
      heading.textContent = "Provider outbound activity (last 30 days)";
      const list = document.createElement("ul");
      for (const [day, states] of Object.entries(provider.days || {})) {
        const item = document.createElement("li");
        item.textContent = day + " · " + Object.entries(states).map(([state, count]) => state + ": " + count).join(", ");
        list.append(item);
      }
      if (!list.childElementCount) list.textContent = "No outbound activity returned.";
      history.append(heading, list);
      if (provider.partial) result.textContent += " Provider history is partial.";
    }
    if (data.history_warning) result.textContent += " Provider history check: " + data.history_warning.replaceAll("_", " ") + ".";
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
});

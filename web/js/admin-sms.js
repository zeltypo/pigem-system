// Admin → APIs → Notifications → SMS (Textbee): summary cards, paged history, details.
(function () {
  const panel = document.getElementById("sms-monitor");
  if (!panel) return;
  const summary = panel.querySelector("[data-sms-summary]");
  const details = panel.querySelector("[data-sms-details]");
  const history = panel.querySelector("[data-sms-history]");
  const body = document.getElementById("sms-history-body");
  const pager = document.getElementById("sms-history-pager");
  const result = panel.querySelector("[data-sms-result]");
  const pageSize = 10;
  let page = 0;
  let rows = [];
  const showTime = value => value ? contentTime(value) : "Unavailable";
  const statusLabel = value => value === "completed" ? "Completed by provider" : value || "Unknown";

  async function request(action, value = "") {
    try {
      return action ? await securedContent("admin/sms", {action, value}) : await securedContent("admin/sms");
    } catch (error) {
      result.textContent = error.message || "SMS monitoring is unavailable.";
      return null;
    }
  }

  function card(label, value, tone, note) {
    return '<div class="api-stat-card"><span>' + escapeHtml(label) + '</span><strong' + (tone ? ' class="tone-' + tone + '"' : '') + '>' +
      escapeHtml(value) + '</strong>' + (note ? '<small>' + escapeHtml(note) + '</small>' : '') + '</div>';
  }

  function showLowBanner(used, limit) {
    // Same rule as the database alert: warn at 80% of the daily limit (40 of 50).
    const banner = document.getElementById("sms-low-banner");
    if (!banner) return;
    banner.hidden = !(limit && used >= Math.floor(limit * 4 / 5));
    banner.textContent = "SMS is running low: " + used + " of " + limit + " used today. Follow docs/TROUBLESHOOTING.md section 1." +
      (used >= limit ? " SMS is paused until tomorrow; emails still go out." : "");
  }

  function renderHistory() {
    const pages = Math.max(1, Math.ceil(rows.length / pageSize));
    page = Math.max(0, Math.min(pages - 1, page));
    body.replaceChildren(...rows.slice(page * pageSize, (page + 1) * pageSize).map(item => {
      const row = document.createElement("tr");
      for (const value of [item.kind, item.masked_recipient, showTime(item.timestamp), statusLabel(item.status), item.credits ?? "—"]) {
        row.insertCell().textContent = value || "—";
      }
      const cell = row.insertCell();
      if (item.batch_id) {
        const track = document.createElement("button");
        track.type = "button";
        track.className = "btn btn-outline btn-sm";
        track.textContent = "Check status";
        track.onclick = async () => {
          track.disabled = true;
          const checked = await request("status", item.batch_id);
          track.disabled = false;
          if (checked) {
            item.status = checked.status;
            row.cells[3].textContent = statusLabel(checked.status);
            result.textContent = "Provider status updated.";
          }
        };
        cell.append(track);
      } else {
        cell.textContent = "—";
      }
      return row;
    }));
    if (!rows.length) body.innerHTML = '<tr><td colspan="6" class="muted">No SMS sent yet.</td></tr>';
    pager.querySelector("p").textContent = rows.length + " messages · Page " + (page + 1) + " of " + pages;
    pager.querySelectorAll("[data-page-step]").forEach(button => {
      const step = Number(button.dataset.pageStep);
      button.disabled = step < 0 ? page === 0 : page === pages - 1;
      button.onclick = () => { page += step; renderHistory(); };
    });
  }

  function render(data) {
    const config = data.configuration || {};
    const device = data.device || {};
    const daily = config.daily_limit || 50;
    const monthly = config.monthly_limit || 300;
    const day = data.day ?? 0;
    const month = data.month ?? 0;
    showLowBanner(day, daily);
    const ageMin = device.heartbeat ? Math.max(0, Math.floor((Date.now() - Date.parse(device.heartbeat)) / 60000)) : null;
    const fresh = ageMin != null && ageMin <= 15;
    summary.innerHTML =
      card("Today used", day + " / " + daily, day >= daily ? "red" : day >= Math.floor(daily * 4 / 5) ? "amber" : "green") +
      card("Month used", month + " / " + monthly, month >= monthly ? "red" : month >= Math.floor(monthly * 4 / 5) ? "amber" : "green") +
      card("Heartbeat", ageMin == null ? "Unknown" : fresh ? "Online" : "Offline", ageMin == null ? "" : fresh ? "green" : "red",
        ageMin == null ? "No signal from the phone yet" : ageMin + " min ago") +
      card("Battery", device.battery == null ? "Unknown" : device.battery + "%",
        device.battery == null ? "" : device.battery < 20 ? "red" : device.battery < 40 ? "amber" : "green",
        device.charging == null ? "" : device.charging ? "Charging" : "Not charging");

    const values = [
      ["Provider", "Textbee (free plan)"],
      ["Provider connection", !config.configured ? "Not set up" : data.checked_at ? "Checked" : "Unknown"],
      ["SMS mode", config.mode || "Off"], ["Mobile recovery", config.recovery_enabled ? "On" : "Off"],
      ["Last provider check", data.checked_at ? showTime(data.checked_at * 1000) : "Unknown"],
      ["Gateway warning", device.reason?.replaceAll("_", " ") || (device.heartbeat && !fresh ? "Heartbeat is stale" : "None reported")],
      ["Connection reported", device.connection || "Unknown"],
      ["SIM slot", device.sim_slot == null ? "Unknown" : device.sim_slot + 1],
      ["Carrier SIM load", "Check on the registered phone"]
    ];
    details.innerHTML = '<dl class="api-details">' + values.map(([label, value]) =>
      '<dt>' + escapeHtml(label) + '</dt><dd>' + escapeHtml(String(value)) + '</dd>').join("") + '</dl>';

    rows = data.activity || [];
    renderHistory();

    history.replaceChildren();
    for (const [label, days] of [["7-day", 7], ["30-day", 30]]) {
      const heading = document.createElement("h5");
      heading.textContent = label + " local activity";
      const list = document.createElement("ul");
      const first = new Date(Date.now() + 8 * 3600000 - (days - 1) * 86400000).toISOString().slice(0, 10);
      const recent = (data.history || []).filter(row => row.day >= first);
      for (const date of new Set(recent.map(row => row.day))) {
        const entries = recent.filter(row => row.day === date);
        const line = document.createElement("li");
        line.textContent = date + " · " + entries.map(row => row.kind + " " + row.state + ": " + row.count).join(", ");
        list.append(line);
      }
      if (!recent.length) list.textContent = "No local attempts recorded for this period.";
      history.append(heading, list);
    }
    result.textContent = "Counts include only messages sent by PIGEM.";
    const provider = data.provider_history;
    if (provider) {
      const heading = document.createElement("h5");
      heading.textContent = "Provider outbound activity (last 30 days)";
      const list = document.createElement("ul");
      for (const [date, states] of Object.entries(provider.days || {})) {
        const item = document.createElement("li");
        item.textContent = date + " · " + Object.entries(states).map(([state, count]) => state + ": " + count).join(", ");
        list.append(item);
      }
      if (!list.childElementCount) list.textContent = "No outbound activity returned.";
      history.append(heading, list);
      if (provider.partial) result.textContent += " Provider history is partial.";
    }
    if (data.history_warning) result.textContent += " Provider history check: " + data.history_warning.replaceAll("_", " ") + ".";
  }

  // live = true asks Textbee directly; otherwise the saved status is shown.
  window.refreshSmsMonitor = async function (live) {
    const data = await request(live ? "refresh" : "");
    if (data) render(data);
    return data;
  };
})();

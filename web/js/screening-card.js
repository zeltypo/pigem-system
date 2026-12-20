// Screening result card for Agents and Admin.
// Input: the saved findings object made by api/screening_queue.py (or the same shape built in agent.js):
//   triage, queueSummary, finalRecommendation, aiFindings, fields[{label, status, note}],
//   nlpValidation{age_eligible, age_note, is_expired, expiry_note, id_format_valid, id_format_note},
//   stages.decision (auto_correction, read_original, enhance, new_photo_needed), stages.photoPreparation{front, back}.
// The field statuses are the same words as in api/comparison.py ("difference" = mismatch).

const SCREENING_VERDICTS = {
  green: ["is-good", "No issues found"],
  yellow: ["is-review", "Needs your review"],
  red: ["is-bad", "Clear problem with the upload"]
};

const SCREENING_FIELD_RESULTS = {
  match: ["is-good", "Matches"],
  difference: ["is-bad", "Different"],
  partial: ["is-review", "Partly matches"],
  missing: ["is-review", "Not read"],
  low_confidence: ["is-review", "Unsure reading"],
  not_on_id: ["is-neutral", "Not on this ID type"],
  unreadable: ["is-neutral", "Not checked"]
};

const PHOTO_CLEANUP_WORDS = {
  deskew_crop: "straightened and cropped",
  brightness: "brightened",
  contrast: "contrast raised",
  rotate_90: "turned upright (90°)",
  rotate_180: "turned upright (180°)",
  rotate_270: "turned upright (270°)",
  sharpen: "sharpened"
};

// The decision after the full application check (step 2 of the screening).
const SCREENING_DECISIONS = {
  auto_correction: "Returned to the customer: a photo is not an ID",
  read_original: "Photos are clear: read as they are, no cleanup needed",
  enhance: "Photos enhanced before reading",
  new_photo_needed: "New photo needed: ask the customer for a clear photo (minor rejection)"
};

function screeningPill(tone, text, title) {
  return '<span class="screen-pill ' + tone + '"' + (title ? ' title="' + escapeHtml(title) + '"' : "") + ">" +
    escapeHtml(text) + "</span>";
}

// "Front: straightened and cropped, brightened" or "Front: no cleanup needed".
function describePhotoCleanup(preparation) {
  if (!preparation) return [];
  return ["front", "back"].filter(side => preparation[side]).map(side => {
    const ops = (preparation[side].applied_ops || []).map(op => PHOTO_CLEANUP_WORDS[op] || op);
    const label = side === "front" ? "Front" : "Back";
    if (preparation[side].crop_status === "normalizer_unavailable") return label + ": photo cleanup was not available";
    return label + ": " + (ops.length ? ops.join(", ") : "no cleanup needed");
  });
}

function renderScreeningCard(result, fallbackAdvice) {
  const verdict = SCREENING_VERDICTS[result.triage] || SCREENING_VERDICTS.yellow;
  const advice = result.finalRecommendation || fallbackAdvice || "";
  const findings = (result.aiFindings && result.aiFindings.length ? result.aiFindings : result.photoIssues) || [];
  const fields = (result.fields || []);
  const nlp = result.nlpValidation || {};
  const decision = SCREENING_DECISIONS[(result.stages || {}).decision];
  const cleanup = (decision ? ["Decision: " + decision] : [])
    .concat((result.stages || {}).decision === "enhance" || !decision ? describePhotoCleanup(result.stages && result.stages.photoPreparation) : []);

  const checks = [];
  if (nlp.age_eligible != null) {
    checks.push(screeningPill(nlp.age_eligible ? "is-good" : "is-bad", nlp.age_eligible ? "Age 18+" : "Under 18", nlp.age_note));
  }
  if (nlp.is_expired != null) {
    const noExpiry = /no expiry date/i.test(nlp.expiry_note || "");
    checks.push(screeningPill(nlp.is_expired ? "is-bad" : noExpiry ? "is-neutral" : "is-good",
      nlp.is_expired ? "Expired" : noExpiry ? "No expiry date" : "Not expired", nlp.expiry_note));
  }
  if (nlp.id_format_valid != null) {
    checks.push(screeningPill(nlp.id_format_valid ? "is-good" : "is-review",
      nlp.id_format_valid ? "ID number format OK" : "Check ID number format", nlp.id_format_note));
  }

  return '<div class="screen-card">' +
    '<div class="screen-verdict ' + verdict[0] + '"><strong>' + verdict[1] + "</strong>" +
      (result.queueSummary ? "<span>" + escapeHtml(result.queueSummary) + "</span>" : "") + "</div>" +
    (advice ? '<div class="screen-section"><h4>What to do</h4><p>' + escapeHtml(advice) + "</p></div>" : "") +
    (findings.length ? '<div class="screen-section"><h4>Findings</h4><ul>' +
      findings.map(item => "<li>" + escapeHtml(item) + "</li>").join("") + "</ul></div>" : "") +
    (fields.length ? '<div class="screen-section"><h4>Form compared with the ID</h4><table class="screen-table"><tbody>' +
      fields.map(field => {
        const outcome = SCREENING_FIELD_RESULTS[field.status] || SCREENING_FIELD_RESULTS.unreadable;
        return "<tr><th scope=\"row\">" + escapeHtml(field.label) + "</th><td>" + screeningPill(outcome[0], outcome[1]) + "</td>" +
          '<td class="screen-note">' + escapeHtml(field.note || (field.found ? "ID reads: " + field.found : "")) + "</td></tr>";
      }).join("") + "</tbody></table></div>" : "") +
    (checks.length ? '<div class="screen-section"><h4>Checks</h4><div class="screen-pills">' + checks.join("") + "</div></div>" : "") +
    (cleanup.length ? '<div class="screen-section"><h4>Photo decision and cleanup</h4><p>' + cleanup.map(escapeHtml).join("<br>") + "</p></div>" : "") +
    '<p class="screen-foot">Preliminary result. You make the decision after looking at the original ID photos.</p>' +
  "</div>";
}

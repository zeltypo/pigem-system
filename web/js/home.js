var pendingApplyPlanId = null;

function openApplyFromHome(planId) {
  pendingApplyPlanId = String(planId || "1000");
  try {
    sessionStorage.setItem("pigem_selected_plan", pendingApplyPlanId);
  } catch (e) {}
  window.location.href = "apply.html?plan=" + encodeURIComponent(pendingApplyPlanId);
}

function buildPlanCard(plan) {
  var borderClass = plan.featured ? "card plan red-border" : "card plan";
  var buttonClass = plan.featured ? "btn btn-primary btn-full" : "btn btn-full";
  var planId = escapeHtml(String(plan.id));
  var planName = escapeHtml(String(plan.name));

  var listHtml = "";
  for (var i = 0; i < CONFIG.PLAN_INCLUSIONS.length; i++) {
    listHtml += "<li>" + CONFIG.PLAN_INCLUSIONS[i] + "</li>";
  }

  return (
    '<div class="' + borderClass + '" data-plan-id="' + planId + '">' +
      '<span class="tag">' + escapeHtml(plan.tag || "Fiber for your home") + '</span>' +
      '<h3 class="mt">' + planName + '</h3>' +
      '<div class="speed">' + escapeHtml(String(plan.speed)) + ' <span>Mbps</span></div>' +
      '<p class="price">' + formatPeso(plan.price) + ' <span>per month</span></p>' +
      '<ul>' + listHtml + '</ul>' +
      '<button type="button" class="' + buttonClass + '">Apply for ' + planName + '</button>' +
    '</div>'
  );
}

function initHomePage() {
  var content = getWebsiteContent();

  var annBar = document.getElementById("site-announcement-bar");
  if (annBar) {
    if (content.announcement && content.announcement.active && content.announcement.headline) {
      annBar.style.display = "block";
      annBar.innerHTML =
        "<b>" + String(content.announcement.headline).replace(/</g, "&lt;") + ":</b> " +
        String(content.announcement.body || "").replace(/</g, "&lt;");
    } else {
      annBar.style.display = "none";
      annBar.innerHTML = "";
    }
  }

  var rawHeroSlides = (Array.isArray(content.hero_slides) && content.hero_slides.length > 0)
    ? content.hero_slides
    : (DEFAULT_CONTENT.hero_slides || []);
  var slideCountLimit = Math.max(1, Math.min(4, Number(content.hero_slide_count || DEFAULT_CONTENT.hero_slide_count || 3)));
  startSlider("home-slider", rawHeroSlides.slice(0, slideCountLimit));

  var areaBar = document.getElementById("area-bar");
  if (areaBar && content.area_text) {
    areaBar.textContent = content.area_text;
  }

  var plans = getActivePlans();
  var planBox = document.getElementById("plan-cards");
  if (planBox) {
    var html = "";
    for (var i = 0; i < plans.length; i++) {
      html += buildPlanCard(plans[i]);
    }
    planBox.innerHTML = html;
  }

  var faqBox = document.getElementById("faq-list");
  if (faqBox && content.faqs) {
    var previousAnswers = {
      "What do I need to apply?": "One valid government ID (clear front and back photos), your contact details, and your complete installation address.",
      "How will I know the status of my application?": "After you submit, you will receive a reference number and an email link to activate your customer account. Log in anytime to check your status.",
      "What if there is a problem with my application?": "We will email you and show what needs to be updated in your account. You can update your details or upload a clearer ID there."
    };
    faqBox.replaceChildren();
    content.faqs.forEach(function (faq) {
      var details = document.createElement("details");
      var question = document.createElement("summary");
      var answer = document.createElement("p");
      var updated = faq.a === previousAnswers[faq.q] &&
        DEFAULT_CONTENT.faqs.find(function (item) { return item.q === faq.q; });
      question.textContent = faq.q;
      answer.textContent = updated ? updated.a : faq.a;
      details.append(question, answer);
      faqBox.append(details);
    });
  }

  var logosBox = document.querySelector(".logos");
  var clientImgs = content.client_images || DEFAULT_CONTENT.client_images;
  if (logosBox && clientImgs && clientImgs.length) {
    logosBox.innerHTML = clientImgs.map(function (imgPath) {
      return '<img data-img="' + imgPath + '" src="' + getImageUrl(imgPath) + '" alt="Client Partner" onerror="imageFallback(this, \'' + imgPath + '\')" onclick="previewImage(\'' + imgPath + '\', \'\')">';
    }).join("");
  }
}

const faqTopics = {
  plans: ["See the plans section for current speeds and prices.", "#plans", "Compare plans"],
  apply: ["Choose a plan and prepare clear photos of both sides of a valid ID, your contact details, and your installation address.", "#plans", "Choose a plan"],
  track: ["Sign in to your Customer account to see the status and instructions for your own application.", "login.html", "Open Customer sign-in"],
  decisions: ["If corrections are requested, open your application and update the requested items. For an approval or rejection, open the application to see the recorded instructions or reason.", "login.html", "Open Customer sign-in"],
  support: ["Call, message or email PIGEM. Choose the option that works for you.", "", "Show contact options"]
};
document.querySelector(".faq-topics")?.addEventListener("click", event => {
  const topic = event.target.closest("[data-faq-topic]");
  if (!topic) return;
  const [answer, href, label] = faqTopics[topic.dataset.faqTopic];
  const message = document.createElement("p");
  const link = document.createElement(href ? "a" : "button");
  message.textContent = answer;
  if (href) link.href = href;
  else {
    link.type = "button";
    link.className = "link-btn";
    link.onclick = openSupportPopup;
  }
  link.textContent = label;
  document.querySelector(".faq-answer").replaceChildren(message, link);
});

window.onLiveContentSynced = initHomePage;
initHomePage();

var homePlanCards = document.getElementById("plan-cards");
if (homePlanCards) {
  homePlanCards.addEventListener("click", function (event) {
    var button = event.target.closest("button");
    if (!button) return;
    var card = button.closest("[data-plan-id]");
    if (card) openApplyFromHome(card.dataset.planId);
  });
}

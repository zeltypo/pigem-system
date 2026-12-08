async function validatedPublicCustomer() {
  try {
    const token = await dbGetToken();
    if (!token) return null;
    const profile = await secureAccountRequest("session", {headers: {Authorization: "Bearer " + token}});
    return profile.role === "customer" ? profile : null;
  } catch {
    return null;
  }
}

function refreshPublicCustomerNavigation() {
  void validatedPublicCustomer().then(profile => {
    for (const link of document.querySelectorAll("[data-public-customer]")) {
      link.textContent = profile ? "My Account" : "Customer Login";
      link.href = profile ? "customer.html" : "login.html";
    }
  });
}

if (document.querySelector("[data-public-customer]")) {
  refreshPublicCustomerNavigation();
  window.addEventListener("pageshow", event => {
    if (event.persisted) refreshPublicCustomerNavigation();
  });
}

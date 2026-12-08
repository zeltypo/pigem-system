if (new URLSearchParams(location.search).get("claim") === "1") {
  const target = document.getElementById("btn-login");
  const back = document.createElement("a");
  back.href = "apply.html";
  back.textContent = "Return to submitted application";
  target?.after(back);
}

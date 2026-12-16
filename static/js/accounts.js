window.appReady.then(() => {
  if (!$("#view-auth")) return;

  let mode = new URLSearchParams(location.search).get("mode") === "register" ? "register" : "login";
  const nextUrl = safeNextUrl(new URLSearchParams(location.search).get("next"), "/");

  function syncAuthMode() {
    $("#auth-title").textContent = mode === "login" ? "Log in" : "Create an account";
    $("#auth-sub").textContent = mode === "login"
      ? "Sign in to book appointments or manage your visits."
      : "Create a patient account to book appointments across the network.";
    $("#auth-submit").textContent = mode === "login" ? "Log in" : "Create account";
    $("#auth-switch").textContent = mode === "login" ? "Create an account" : "I already have an account";
    $("#reg-fields").hidden = mode === "login";
    $("#a-pass").autocomplete = mode === "login" ? "current-password" : "new-password";
    $("#auth-err").textContent = "";
  }

  syncAuthMode();
  $("#auth-switch").onclick = () => {
    mode = mode === "login" ? "register" : "login";
    syncAuthMode();
  };

  $("#auth-form").onsubmit = async e => {
    e.preventDefault();
    const username = $("#a-user").value.trim(), password = $("#a-pass").value;
    $("#auth-err").textContent = "";
    const submitBtn = $("#auth-submit");
    submitBtn.disabled = true;

    if (mode === "register") {
      const r = await api("/auth/register/", {
        method: "POST",
        auth: false,
        body: {
          username,
          password,
          first_name: $("#a-first").value.trim(),
          last_name: $("#a-last").value.trim(),
          email: $("#a-email").value.trim(),
          phone: $("#a-phone").value.trim(),
        },
      });
      if (!r.ok) { submitBtn.disabled = false; $("#auth-err").textContent = errText(r.data); return; }
    }

    const t = await api("/auth/token/", { method: "POST", auth: false, body: { username, password } });
    submitBtn.disabled = false;
    if (!t.ok) { $("#auth-err").textContent = errText(t.data); return; }

    saveSession(t.data.access, t.data.refresh, username);
    await loadProfile();
    redirectWithToast(nextUrl, "Welcome, " + (state.profile?.first_name || username) + ".");
  };
});
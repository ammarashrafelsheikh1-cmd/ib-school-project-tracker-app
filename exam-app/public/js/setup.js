/* First run: choosing the teacher password. The server only serves this page to a browser on its own computer. */
(function () {
  "use strict";
  var el = window.Exam.util.el;
  var key = (/^#key=([\w-]+)$/.exec(location.hash) || [])[1] || "";
  var error = el("p", { class: "te-error", role: "alert", id: "su-error" });
  function field(id, label, hint) {
    var input = el("input", { type: "password", id: id, autocomplete: "new-password", "aria-describedby": "su-error" });
    return { input: input, el: el("div", { class: "field" }, el("label", { for: id, text: label }), input, hint ? el("span", { class: "hint", text: hint }) : null) };
  }
  var first = field("su-password", "Teacher password", "At least 10 characters. Three unrelated words are easy to remember. Do not use the school name.");
  var again = field("su-again", "The same password again");
  var look = el("input", { type: "checkbox", id: "su-show", onchange: function () {
    first.input.type = again.input.type = look.checked ? "text" : "password";
  } });
  var go = el("button", { type: "submit", class: "btn primary", text: "Save and continue" });
  var form = el("form", { class: "te-login-form", novalidate: true, onsubmit: function (e) {
    e.preventDefault();
    if (go.disabled) return;
    error.textContent = "";
    if (first.input.value !== again.input.value) { error.textContent = "The two passwords are not the same."; again.input.focus(); return; }
    go.disabled = true;
    fetch("/api/setup", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-Requested-With": "exam-room" },
      body: JSON.stringify({ key: key, password: first.input.value })
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.ok || d.code === "already_set") { location.replace("/teacher"); return; }
        throw new Error(d.error || "The password could not be saved. Try again.");
      });
    }).catch(function (err) {
      go.disabled = false;
      error.textContent = err instanceof TypeError ? "Exam Room does not answer. Check that its window is still open." : err.message;
      first.input.focus();
    });
  } },
  el("h1", { text: "Welcome to Exam Room" }),
  el("p", { text: "Choose the password that teachers will sign in with. Students never need it." }),
  first.el, el("p"), again.el, el("p", { class: "te-check" }, look, el("label", { for: "su-show", text: "Show the password" })), error, go,
  el("p", { class: "te-muted te-small", text: "On school wifi, sign in to the teacher pages on this computer where you can. A password typed on another device could be read by others on the network." }));
  document.getElementById("setup").appendChild(form);
  if (!key) error.textContent = "This address is not complete. Use the one shown in the Exam Room window.";
  first.input.focus();
})();

/* Teacher: the Security button in the top bar. Who can open the teacher pages, and signing out every browser. */
(function () {
  "use strict";
  var Exam = (window.Exam = window.Exam || {});
  var U = Exam.util;

  async function open() {
    var el = U.el, api = Exam.teacher.api, state;
    try { state = await api("GET", "access"); } catch (e) { U.toast(e.message, { kind: "error" }); return; }

    var box = el("input", { type: "checkbox", id: "te-local", checked: state.teacherLocalOnly, disabled: state.fixed || !state.here });
    var why = state.fixed ? "This is set with TEACHER_LOCAL_ONLY on the server computer. Change it there."
      : !state.here ? "This can only be changed on the computer that runs Exam Room." : "";
    var body = el("div", {},
      el("div", { class: "te-check" }, box, el("label", { for: "te-local" },
        el("span", { text: "Teacher pages only on this computer" }),
        el("span", { class: "te-hint", text: "Students still join from their own devices. Turn this on when the school wifi is shared: other people on it could otherwise read the teacher password." }),
        why && el("span", { class: "te-hint", text: why }))),
      el("p", { class: "te-hint", text: "Sign out everywhere ends every teacher sign-in, on this device too. Exams carry on." }));

    var answer = await U.dialog({
      title: "Security",
      body: body,
      actions: [{ label: "Change password", value: "password" }, { label: "Sign out everywhere", value: "out" }, { label: "Cancel", value: null }, { label: "Save", value: "save", primary: true }]
    });
    try {
      if (answer === "password") changePassword();
      else if (answer === "out") {
        await api("POST", "logout-all");
        location.replace("/teacher");
      } else if (answer === "save" && !box.disabled && box.checked !== state.teacherLocalOnly) {
        await api("PUT", "access", { teacherLocalOnly: box.checked });
        U.toast(box.checked ? "The teacher pages now open only on this computer." : "The teacher pages can be opened from other devices again.");
      }
    } catch (e) { U.toast(e.message, { kind: "error" }); }
  }

  function changePassword() {
    var el = U.el;
    function field(name, label, auto) {
      var input = el("input", { type: "password", id: name, autocomplete: auto });
      return { input: input, el: el("div", { class: "field" }, el("label", { for: name, text: label }), input) };
    }
    var now = field("te-pw-now", "Password you use now", "current-password");
    var next = field("te-pw-new", "New password, at least 10 characters", "new-password");
    var again = field("te-pw-again", "New password again", "new-password");
    var error = el("p", { class: "te-error", role: "alert" });
    var save = el("button", { type: "submit", class: "btn primary", text: "Change password" });
    var form = el("form", { novalidate: true, onsubmit: async function (ev) {
      ev.preventDefault();
      if (save.disabled) return;
      error.textContent = "";
      if (next.input.value !== again.input.value) { error.textContent = "The two new passwords are not the same."; again.input.focus(); return; }
      save.disabled = true;
      try {
        await Exam.teacher.api("POST", "password", { current: now.input.value, password: next.input.value });
        box.close(null);
        U.toast("Password changed. Everyone else has been signed out.");
      } catch (e) {
        error.textContent = e.message;
        save.disabled = false;
      }
    } }, now.el, el("p"), next.el, el("p"), again.el, error, el("p"), save);
    var box = U.dialog({ title: "Change the teacher password", body: form, actions: [{ label: "Cancel", value: null }] });
  }

  document.addEventListener("DOMContentLoaded", function () {
    document.getElementById("te-security").addEventListener("click", open);
  });
})();

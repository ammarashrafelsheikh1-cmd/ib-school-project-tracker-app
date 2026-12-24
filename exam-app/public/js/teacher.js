/* Teacher shell: login, tabs, hash routing and the API helper.
 *
 *   Exam.teacher.view(name, { render(root, arg), leave(), canLeave(), title })
 *     render may be async. root is a new empty element on every visit, so a slow
 *     render that finishes after the teacher has moved on cannot touch the next view.
 *     leave() is for clean-up (timers). canLeave() is optional: return (a promise of)
 *     false to keep the teacher on this view.
 *   Exam.teacher.api(method, url, body) -> parsed JSON
 *     url may be "/api/teacher/exams" or just "exams". body: object (sent as JSON) or Blob (sent raw).
 *     Throws Error with .status, .code, .fields. On 401 it shows the login form over the
 *     current view, then retries, so typed work is not lost.
 *   Exam.teacher.go(hash), .reload(), .joinUrls, .pendingExam
 *   Exam.teacher.renamed(hash): the current view now lives at another address (no re-render).
 */
(function () {
  "use strict";
  var Exam = (window.Exam = window.Exam || {});
  var views = {};
  var current = null; // { name, arg, hash, view }
  var loginWait = null;
  var booted = false;
  var routeRun = 0;

  function id(x) { return document.getElementById(x); }

  function fail(status, data) {
    var e = new Error((data && data.error) || "The server could not do that (error " + status + ").");
    e.status = status;
    e.code = (data && data.code) || "http_" + status;
    e.fields = (data && data.fields) || [];
    e.data = data;
    return e;
  }

  async function send(method, url, body) {
    if (url.charAt(0) !== "/") url = "/api/teacher/" + url;
    var opts = { method: method, headers: { "X-Requested-With": "exam-room" }, credentials: "same-origin", cache: "no-store" };
    if (body !== undefined && body !== null) {
      if (body instanceof Blob) {
        opts.body = body;
        opts.headers["Content-Type"] = body.type || "application/octet-stream";
      } else {
        opts.body = JSON.stringify(body);
        opts.headers["Content-Type"] = "application/json";
      }
    }
    var res;
    try {
      res = await fetch(url, opts);
    } catch (err) {
      var off = new Error("The server cannot be reached. Check the network and that Exam Room is still running.");
      off.code = "offline";
      off.status = 0;
      off.fields = [];
      throw off;
    }
    var text = await res.text();
    var data = null;
    if (text) {
      try { data = JSON.parse(text); } catch (err) { data = res.ok ? text : null; }
    }
    if (!res.ok) throw fail(res.status, data);
    return data;
  }

  async function api(method, url, body) {
    try {
      return await send(method, url, body);
    } catch (e) {
      if (e.code === "setup_needed") return notSetUp(e);
      if (e.status !== 401) throw e;
      await showLogin(booted ? "Your sign-in has expired. Sign in again to carry on where you were." : "");
      return send(method, url, body);
    }
  }

  // No password has been chosen yet. That happens on the server computer only, so there is nothing to sign in to here.
  function notSetUp(e) {
    var el = Exam.util.el, box = id("te-login");
    id("te-app").hidden = true;
    box.hidden = false;
    box.replaceChildren(el("div", { class: "te-login-form" },
      el("h1", { text: "Exam Room is not set up yet" }),
      el("p", { text: e.message }),
      el("p", { text: "Go to that computer and open the address shown in the Exam Room window. It is a different address from this one." }),
      el("button", { type: "button", class: "btn primary", text: "Try again", onclick: function () { location.reload(); } }),
      el("p", { class: "te-small" }, el("a", { href: "/", text: "I am a student" }))));
    return new Promise(function () {}); // the page is reloaded once there is a password
  }

  function showLogin(message) {
    if (loginWait) return loginWait;
    loginWait = new Promise(function (resolve) {
      var el = Exam.util.el;
      var box = id("te-login");
      var app = id("te-app");
      app.hidden = true;
      box.hidden = false;
      box.textContent = "";
      var input = el("input", { type: "password", id: "te-password", autocomplete: "current-password", required: "" });
      var error = el("p", { class: "te-error", role: "alert", id: "te-login-error" });
      input.setAttribute("aria-describedby", "te-login-error");
      var button = el("button", { type: "submit", class: "btn primary", text: "Sign in" });
      var form = el("form", { class: "te-login-form" },
        el("h1", { text: "Exam Room" }),
        el("p", { class: "te-muted", text: message || "Sign in to manage papers and exam sessions." }),
        el("div", { class: "field" }, el("label", { for: "te-password", text: "Teacher password" }), input),
        error, button,
        el("p", { class: "te-muted te-small", text: "Forgotten it? On the computer that runs Exam Room, close its window, delete auth.json in the data folder and start it again. Papers and exams are kept." }),
        el("p", { class: "te-small" }, el("a", { href: "/", text: "I am a student" })));
      form.addEventListener("submit", async function (ev) {
        ev.preventDefault();
        if (button.disabled) return;
        button.disabled = true;
        error.textContent = "";
        try {
          await send("POST", "login", { password: input.value });
          box.hidden = true;
          box.textContent = "";
          app.hidden = false;
          loginWait = null;
          resolve();
        } catch (e) {
          error.textContent = e.status === 401 ? "That password is not right." : e.message;
          button.disabled = false;
          input.select();
        }
      });
      box.appendChild(form);
      input.focus();
    });
    return loginWait;
  }

  function parse(hash) {
    var m = /^#([a-z]+)(?:\/(.+))?$/.exec(hash || "");
    if (!m) return null;
    var arg = null;
    if (m[2]) { try { arg = decodeURIComponent(m[2]); } catch (e) { arg = m[2]; } }
    return { name: m[1], arg: arg };
  }

  async function route() {
    var hash = location.hash || "#exams";
    if (hash === "#te-main") { // skip link: not a view
      history.replaceState(null, "", current ? current.hash : "#exams");
      id("te-main").focus();
      return;
    }
    if (current && current.hash === hash) return;
    var run = ++routeRun;
    if (current && current.view && current.view.canLeave) {
      var ok = await current.view.canLeave();
      if (run !== routeRun) return;
      if (ok === false) {
        history.pushState(null, "", current.hash);
        return;
      }
    }
    show(hash);
  }

  function show(hash) {
    var target = parse(hash) || { name: "exams", arg: null };
    if (current && current.view && current.view.leave) {
      try { current.view.leave(); } catch (e) { console.error(e); }
    }
    var view = views[target.name];
    current = { name: target.name, arg: target.arg, hash: hash, view: view };
    var main = id("te-main");
    var root = Exam.util.el("div", { class: "te-view" });
    main.textContent = "";
    main.appendChild(root);
    window.scrollTo(0, 0);
    var tab = target.name.indexOf("session") === 0 ? "sessions" : "exams";
    document.querySelectorAll(".te-tabs a").forEach(function (a) {
      if (a.dataset.tab === tab) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    document.title = (tab === "sessions" ? "Sessions" : "Papers") + " | Exam Room";
    if (booted) main.focus({ preventScroll: true });
    if (!view) {
      problem(root, new Error("There is no page at this address."));
      return;
    }
    Promise.resolve()
      .then(function () { return view.render(root, target.arg); })
      .catch(function (e) {
        console.error(e);
        if (root.isConnected) { root.textContent = ""; problem(root, e); }
      });
  }

  function problem(root, e) {
    var el = Exam.util.el;
    root.appendChild(el("div", { class: "te-problem", role: "alert" },
      el("h1", { text: e.status === 404 ? "Not found" : "This page could not be shown" }),
      el("p", { text: e.message }),
      el("p", {},
        el("button", { type: "button", class: "btn", text: "Try again", onclick: reload }), " ",
        el("a", { href: "#exams", text: "Go to papers" }))));
  }

  function reload() {
    if (current) show(current.hash);
  }

  function go(hash) {
    if (location.hash === hash) reload();
    else location.hash = hash;
  }

  function renamed(hash) {
    if (current) current.hash = hash;
    history.replaceState(null, "", hash);
  }

  async function logout() {
    if (current && current.view && current.view.canLeave && (await current.view.canLeave()) === false) return;
    try {
      await send("POST", "logout");
    } catch (e) {
      if (e.status !== 401) { Exam.util.toast(e.message, { kind: "error" }); return; }
    }
    if (current && current.view && current.view.leave) current.view.leave();
    current = null;
    location.replace("/teacher");
  }

  async function boot() {
    var me = await api("GET", "me");
    Exam.teacher.joinUrls = (me && me.joinUrls) || [];
    var join = id("te-join");
    join.textContent = "";
    if (Exam.teacher.joinUrls[0]) {
      join.appendChild(document.createTextNode("Students go to "));
      join.appendChild(Exam.util.el("strong", { text: Exam.teacher.joinUrls[0].replace(/^http:\/\//, "") }));
    }
    id("te-app").hidden = false;
    id("te-logout").addEventListener("click", logout);
    window.addEventListener("hashchange", route);
    if (!parse(location.hash)) history.replaceState(null, "", "#exams");
    show(location.hash);
    booted = true;
  }

  Exam.teacher = {
    view: function (name, def) { views[name] = def; },
    api: api,
    go: go,
    reload: reload,
    renamed: renamed,
    joinUrls: [],
    pendingExam: null
  };

  document.addEventListener("DOMContentLoaded", function () {
    boot().catch(function (e) {
      console.error(e);
      id("te-app").hidden = false;
      problem(id("te-main"), e);
      var again = id("te-main").querySelector("button");
      if (again) again.onclick = function () { location.reload(); };
    });
  });
})();

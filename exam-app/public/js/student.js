/* Exam.student: join, lobby, exam screen, review and done pages. Boots from <body data-mode="exam|practice">.
   Panes are built once per question and kept, so typing, undo history and scroll positions are never disturbed. */
(function () {
  "use strict";
  var Exam = (window.Exam = window.Exam || {});
  var U = Exam.util, el = U.el, D = Exam.device;

  var FIVE = 5 * 60000;
  var LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  var practice = false;
  var app = null;          // #app
  var T = null;            // transport
  var guard = null;
  var bundled = null;      // exams inlined in the standalone practice file
  var view = null;         // last view from the transport
  var work = null;         // the student's work; this page owns it, the transport reads it
  var net = {};            // last onState payload
  var ui = null;           // the built exam screen
  var screen = "";         // which screen is showing
  var finishing = "";      // "" | "submit" | "time" | "done" | "moved": no more editing
  var ticker = 0;
  var backHold = null, awake = null; // see device.js
  var prefs = {};

  /* ---------- small helpers ---------- */

  var ICONS = {
    highlight: "M5 20h14M8 16l-1.500-1.500L15 6l3.500 3.500L10 18z",
    reader: "M4 5.500h16M4 18.500h16M3.500 9h17v6h-17z",
    notes: "M6 4h12v16H6zM9 8.500h6M9 12h6M9 15.500h3",
    display: "M3.500 18 8 6h1l4.500 12M5.100 14h6.800M15 18l2.700-7h.6L21 18M16 15.500h4",
    full: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5",
    help: "M9.300 9.500a2.800 2.800 0 1 1 4 2.500c-.9.400-1.300 1-1.300 2M12 17v.1M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
    pause: "M9 6v12M15 6v12",
    tools: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4",
    flag: "M6 21V4h11l-2.500 4L17 12H6",
    cross: "M4 12h16",
    up: "m6 15 6-6 6 6"
  };
  function icon(name) {
    var ns = "http://www.w3.org/2000/svg", s = document.createElementNS(ns, "svg"), p = document.createElementNS(ns, "path");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("aria-hidden", "true");
    s.setAttribute("class", "st-icon");
    p.setAttribute("d", ICONS[name]);
    s.appendChild(p);
    return s;
  }
  function btn(label, cls, fn, attrs) {
    return el("button", Object.assign({ type: "button", class: "btn " + (cls || ""), text: label, onclick: fn }, attrs || {}));
  }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many || one + "s"); }
  function hhmm(t) {
    var d = new Date(t);
    return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
  }
  function show(name, node, focusSel) {
    var old = U.$(".toasts");
    if (old && name !== screen && name !== "exam") old.replaceChildren(); // messages about the last screen
    screen = name;
    app.textContent = "";
    app.appendChild(node);
    document.body.dataset.screen = name;
    window.scrollTo(0, 0);
    var f = focusSel && U.$(focusSel, node);
    if (f) f.focus({ preventScroll: true });
  }
  var live = null;
  function say(msg) {
    if (!live) document.body.appendChild(live = el("div", { class: "sr-only", role: "status", "aria-live": "polite" }));
    live.textContent = msg;
  }
  function clock() {
    return (T && T.clock()) || net.clock || (view && view.clock) || { phase: "lobby", paused: false, remainingMs: 0 };
  }
  function exam() { return view && view.exam; }
  function canType() { var c = clock(); return !finishing && !c.paused && c.phase === "writing"; }
  function freshWork(w) {
    w = w && typeof w === "object" ? w : {};
    ["answers", "flags", "eliminated", "highlights"].forEach(function (k) { if (!w[k] || typeof w[k] !== "object") w[k] = {}; });
    if (!Array.isArray(w.chosen)) w.chosen = [];
    if (typeof w.notes !== "string") w.notes = "";
    return w;
  }
  function edited() { if (T && !finishing) T.touch(); }
  function questions(ex) {
    var out = [];
    (ex.parts || []).forEach(function (p) {
      (p.questions || []).forEach(function (q) { out.push({ part: p, q: q, n: out.length + 1, label: "Question " + (out.length + 1) }); });
    });
    return out;
  }
  function langOf(ex, p) { return p.lang || ex.lang || "en"; }
  function dirOf(ex, p) { return p.dir || (p.lang ? (/^(ar|he|fa|ur)\b/.test(p.lang) ? "rtl" : "ltr") : ex.dir) || "ltr"; }
  function answered(q) {
    var a = work.answers[q.id];
    return q.type === "mc" ? typeof a === "number" : typeof a === "string" && a.trim() !== "";
  }
  function isChosen(partId) { return !exam().choose || work.chosen.indexOf(partId) >= 0; }
  function shortPrompt(q, n) {
    var s = Exam.markup.plain(q.prompt).replace(/\s+/g, " ");
    return s.length > n ? s.slice(0, n).replace(/\s\S*$/, "") + "…" : s;
  }
  function closeDialogs() {
    // Escape is how a dialog is dismissed everywhere, so it also gives back focus and page scrolling.
    for (var i = 0; i < 5 && U.$(".dialog-backdrop"); i++) {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    }
  }

  /* ---------- full screen ---------- */

  var ALT = D.apple ? "Option" : "Alt";
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  // Safari on an iPad warns students about "typing in full screen" and drops out of it, so full screen
  // is not offered on iPads and iPhones; Guided Access or the home-screen icon do that job.
  var IOS = D.ios, INSTALLED = D.installed, COARSE = D.coarse;
  function fsPossible() { return !IOS && !INSTALLED && !!(document.fullscreenEnabled || document.webkitFullscreenEnabled); }
  function enterFull() {
    guard.requestFullscreen().then(function (ok) {
      if (!ok) U.toast("Full screen is not available here. You can carry on without it.");
    });
  }
  function onFullChange() {
    if (ui) ui.drawNotice();
    var b = U.$("#st-lobby-full");
    if (b) b.replaceWith(fullStep());
  }

  /* ---------- page frame for everything except the exam itself ---------- */

  var LEGAL_PRACTICE = "This is practice, not a real exam. Exam Room is not affiliated with or endorsed by the International Baccalaureate.";
  function page(cls) {
    var main = el("main", { class: "st-page " + (cls || "") });
    for (var i = 1; i < arguments.length; i++) if (arguments[i]) main.appendChild(arguments[i]);
    return el("div", { class: "st-frame" },
      el("header", { class: "st-brand" }, el("span", { class: "st-brand-name", text: "Exam Room" }),
        practice ? el("span", { class: "st-tag", text: "Practice" }) : null),
      main,
      el("footer", { class: "st-legal", text: practice
        ? LEGAL_PRACTICE
        : "Exam Room is for school mocks and class tests. It is not affiliated with or endorsed by the International Baccalaureate." }));
  }
  function heading(text) { return el("h1", { tabindex: "-1", dir: "auto", text: text }); }

  /* ---------- join ---------- */

  function field(id, label, attrs, hint) {
    var input = el("input", Object.assign({ id: id, name: id, autocomplete: "off", autocorrect: "off", spellcheck: "false" }, attrs));
    var err = el("span", { class: "error", id: id + "-e", hidden: true });
    input.setAttribute("aria-describedby", (hint ? id + "-h " : "") + id + "-e");
    return {
      input: input,
      el: el("div", { class: "field" }, el("label", { for: id, text: label }), input, hint ? el("span", { class: "hint", id: id + "-h", text: hint }) : null, err),
      error: function (msg) {
        err.textContent = msg || "";
        err.hidden = !msg;
        if (msg) { input.setAttribute("aria-invalid", "true"); input.focus(); } else input.removeAttribute("aria-invalid");
      }
    };
  }

  function showJoin() {
    var code = field("code", "Exam code", { class: "st-code-in", maxlength: 9, autocapitalize: "characters", dir: "ltr" }, "Six letters and numbers, shown by your teacher.");
    var name = field("name", "Full name", { maxlength: 80, dir: "auto", autocapitalize: "words" });
    var number = field("number", "Candidate number", { maxlength: 40, dir: "ltr", autocapitalize: "off" }, "If you do not have one, use the number your teacher gives you.");
    var problem = el("p", { class: "st-problem", role: "alert", hidden: true });
    var go = el("button", { type: "submit", class: "btn primary st-wide", text: "Join" });
    var given = /[?&]code=([A-Za-z0-9]{6})\b/.exec(location.search);
    if (given) code.input.value = given[1].toUpperCase();
    var form = el("form", { class: "st-form", novalidate: true, onsubmit: function (e) {
      e.preventDefault();
      if (go.disabled) return;
      [code, name, number].forEach(function (f) { f.error(""); });
      problem.hidden = true;
      var c = code.input.value.toUpperCase().replace(/[^A-Z0-9]/g, ""), n = name.input.value.trim(), num = number.input.value.trim();
      // Last field first, so that focus ends on the first one that needs attention.
      var bad = false;
      if (!num) { number.error("Enter your candidate number."); bad = true; }
      if (!n) { name.error("Enter your name."); bad = true; }
      if (c.length !== 6) { code.error("The code has six letters and numbers."); bad = true; }
      if (bad) return;
      go.disabled = true;
      go.textContent = "Joining";
      T.join({ code: c, name: n, number: num }).then(function (v) { Exam.editor.forgetClips(); begin(v); }).catch(function (err) {
        go.disabled = false;
        go.textContent = "Join";
        if (err.code === "bad_code") code.error("No open exam has this code. Check it and try again.");
        else if (err.code === "already_joined") number.error("This number has already joined. If it is yours, ask your teacher to choose \"Let back in\" next to your name, then try again.");
        else {
          problem.textContent = err.code === "session_ended" ? "This exam has ended." : err.code ? err.message : "Something went wrong. Reload the page and try again.";
          problem.hidden = false;
          if (!err.code && window.console) console.error(err);
        }
      });
    } }, code.el, name.el, number.el, problem, go);
    var kept = T.kept ? T.kept() : [], who = kept.map(function (k) { return k.number; }).filter(Boolean).join(", ");
    show("join", page("st-narrow", heading("Join your exam"),
      kept.length ? el("p", { class: "st-problem" }, "This device still holds work from an earlier student" + (who ? " (candidate number " : ""), who ? el("bdi", { text: who }) : null, who ? ")" : "",
        kept.every(function (k) { return k.refused; }) ? " that the exam server did not accept. Tell your teacher, and do not clear this browser."
          : " that has not reached the exam server. It is sent by itself when the server can be reached. Tell your teacher, and do not clear this browser.") : null,
      form,
      // The home-screen app and Safari keep separate storage, so a student who joins in one is a stranger to the other.
      IOS && !INSTALLED ? el("p", { class: "st-aside", text: "If you use the Exam Room icon on the home screen, join from there and stay there. Safari and the icon do not share your exam." }) : null,
      el("p", { class: "st-aside" }, "Want to try the screen first? ", el("a", { href: "/practice", text: "Open the practice papers" }), ".")), "input");
  }

  function showUnreachable(message) {
    show("offline", page("st-narrow", heading("The exam server cannot be reached"), el("p", { class: "st-lead", text: message }),
      el("div", { class: "st-actions" }, btn("Try again", "primary", function () { location.reload(); }))), "h1");
  }

  /* ---------- practice: choose a paper ---------- */

  // A small drawing of the exam screen for the practice front page.
  function preview() {
    function bars(l) { return l.map(function (w) { return el("i", { style: { width: w + "%" } }); }); }
    return el("div", { class: "st-shot", "aria-hidden": "true" },
      el("div", { class: "st-shot-top" }, el("b", { text: "Paper 1" }), el("strong", { text: "1:14:05" }), el("span", {}, el("i"), el("i"), el("i"))),
      el("div", { class: "st-shot-mid" },
        el("div", { class: "st-shot-text" }, el("b", { text: "Closing time on Station Road" }),
          el("p", {}, "On Saturday it will close. A notice in the window, ", el("mark", { text: "handwritten in green ink" }), ", thanks three generations of readers."),
          el("p", {}, "A bookshop is ", el("mark", { class: "b", text: "not a warehouse with a till" }), "."), bars([96, 88, 60])),
        el("div", { class: "st-shot-write" }, el("b", { text: "Question 1" }),
          el("p", { class: "ask", text: "How does the writer convey her attitude towards the closure?" }),
          el("p", { class: "ans" }, "The green ink makes the notice personal, as if the shop itself were saying goodbye", el("u"))))
      );
  }
  function langName(code) {
    if (code === "en") return "English A";
    if (code === "ar") return "Arabic A";
    try { return new Intl.DisplayNames(["en"], { type: "language" }).of(code); } catch (e) { return "Other papers"; }
  }
  function openPaper(x, b, extra) {
    b.disabled = true;
    T.join({ examId: x.id, extraPercent: Number(extra) || 0, name: "" }).then(function (v) {
      Exam.editor.forgetClips();
      begin(v);
    }).catch(function (err) {
      if (window.console) console.error(err);
      b.disabled = false;
      U.toast("This paper could not be opened. Try again.", { kind: "error" });
    });
  }
  function showPapers() {
    var holder = el("div", { class: "st-papers" }, el("p", { class: "st-muted", text: "Loading papers" }));
    var tour = el("div", { class: "st-hero-go" });
    var extra = el("select", { id: "extra", onchange: function () { prefs.extra = Number(extra.value); savePrefs(); } },
      [["0", "No extra time"], ["10", "10% extra time"], ["25", "25% extra time"], ["50", "50% extra time"], ["100", "100% extra time"]].map(function (o) { return el("option", { value: o[0], text: o[1] }); }));
    extra.value = String(prefs.extra || 0);
    var main = el("main", { class: "st-home" },
      el("section", { class: "st-hero" }, el("div", { class: "st-hero-in" },
        el("div", {}, el("h1", { tabindex: "-1", text: "Practise your language papers on screen" }),
          el("p", { text: "The same screen you will use in a school exam: read, highlight and write against the clock." }), tour),
        preview())),
      el("section", { class: "st-home-in" },
        el("div", { class: "st-home-head" }, el("h2", { text: "Full papers" }), el("div", { class: "field" }, el("label", { class: "sr-only", for: "extra", text: "Extra time" }), extra)),
        holder,
        el("p", { class: "st-aside" }, "Your answers save on this device as you write, and nothing is sent to a teacher.",
          bundled ? null : [" Have an exam code? ", el("a", { href: "/", text: "Join an exam" }), "."])));
    show("papers", el("div", { class: "st-frame" },
      el("header", { class: "st-brand" }, el("span", { class: "st-brand-name", text: "Exam Room" }), el("span", { class: "st-tag", text: "Practice" })), main,
      el("footer", { class: "st-legal", text: LEGAL_PRACTICE })));

    T.list().then(function (list) {
      holder.textContent = "";
      if (!list.length) { holder.appendChild(el("p", { class: "st-muted", text: "There are no practice papers yet." })); return; }
      var groups = {};
      list.forEach(function (x) {
        if (x.id === "quick-tour") {
          tour.append(btn("Start the quick tour", "primary", function (e) { openPaper(x, e.currentTarget, extra.value); }, { "aria-label": "Start " + x.title }),
            el("span", { text: plural(x.minutes, "minute") + ", short text, four questions" }));
          return;
        }
        (groups[x.lang] = groups[x.lang] || []).push(x);
      });
      Object.keys(groups).sort(function (a, b) { return (b === "en") - (a === "en") || a.localeCompare(b); }).forEach(function (g) {
        holder.appendChild(el("section", { class: "st-group" }, el("h3", { text: langName(g) }),
          el("ul", { class: "st-paper-list" }, groups[g].map(function (x) {
            var h = Math.floor(x.minutes / 60), m = x.minutes % 60;
            var facts = [(h ? h + " h" : "") + (h && m ? " " : "") + (m ? m + " min" : "")];
            if (x.choose) facts.push("answer " + x.choose + " of " + x.partCount); else if (x.partCount > 1) facts.push(x.partCount === 2 ? "answer both texts" : "answer all " + x.partCount);
            return el("li", {}, el("button", { type: "button", class: "st-paper", "aria-label": "Start " + x.title, onclick: function (e) { openPaper(x, e.currentTarget, extra.value); } },
              el("span", { class: "st-paper-text" }, el("bdi", { class: "st-paper-name", lang: x.lang, text: x.title }), el("span", { class: "st-muted", text: facts.join(", ") })),
              el("span", { class: "st-paper-go", "aria-hidden": "true", text: "Start" })));
          }))));
      });
    }).catch(function () {
      holder.replaceChildren(el("p", { class: "st-problem", role: "alert", text: "The papers could not be loaded." }), btn("Try again", "", showPapers));
    });
  }

  /* ---------- lobby ---------- */

  function storageWorks() {
    try { localStorage.setItem("exam-room:test", "1"); localStorage.removeItem("exam-room:test"); return true; } catch (e) { return false; }
  }
  function check(ok, label, detail) {
    return el("li", { class: ok ? "ok" : "warn" }, el("span", { class: "st-check-mark", text: ok ? "Ready" : "Check" }),
      el("span", {}, el("strong", { text: label }), " ", detail));
  }
  function fullStep() {
    var box = el("div", { id: "st-lobby-full", class: "st-full-step" });
    if (!fsPossible()) box.appendChild(el("p", { class: "st-muted", text: INSTALLED ? "The exam fills the screen. Stay in it until you have submitted."
      : IOS ? "Keep this page open and do not switch apps. Your teacher may turn on Guided Access, which holds the iPad on this page."
      : "This device has no full-screen option. Keep this page open during the exam." }));
    else if (fsElement()) box.appendChild(el("p", { text: "You are in full screen. Stay there until you have submitted." }));
    else {
      box.appendChild(btn("Enter full screen", "primary", enterFull));
      box.appendChild(el("p", { class: "st-muted", text: "Do this now, before the exam starts." }));
    }
    return box;
  }
  var checksKey = "";
  function drawLobbyChecks() {
    var ul = U.$("#st-checks");
    if (!ul) return;
    var wide = window.innerWidth >= 680, online = net.connection !== "offline", store = storageWorks(), key = [wide, online, store].join();
    if (ul.firstChild && key === checksKey) return;
    checksKey = key;
    ul.replaceChildren(
      check(online, "Connection.", online ? "You are connected to the exam server." : "Not connected. Trying again."),
      check(store, "Safe copy.", store ? "Your work is also kept on this device." : "This browser cannot keep a copy on the device. Tell your teacher, and do not close this page."),
      check(wide, "Screen.", wide ? "The text and your answer fit side by side." : "This screen is small. You will switch between the text and your answer."));
  }
  function showLobby() {
    if (screen === "lobby") { drawLobbyChecks(); return; }
    var s = view.session || {}, st = view.student || {};
    show("lobby", page("st-narrow",
      heading(s.title || "Your exam"),
      el("p", { class: "st-who" }, el("bdi", { text: st.name || "" }), st.number ? el("span", { class: "st-muted" }, "Candidate ", el("bdi", { text: st.number })) : null),
      el("p", { class: "st-wait", role: "status", text: "Waiting for your teacher to start. The paper opens here by itself." }),
      fullStep(),
      el("h2", { text: "This device" }),
      el("ul", { id: "st-checks", class: "st-checks" }),
      el("h2", { text: "During the exam" }),
      el("ul", { class: "st-rules" },
        el("li", { text: "Your work saves by itself. If the connection drops, keep writing. It is sent when the connection returns." }),
        el("li", { text: "Stay on this page. Your teacher can see when you leave it or leave full screen." }),
        el("li", { text: "You can copy and paste inside the exam, but not from outside it." }),
        el("li", { text: "If there is reading time, you can read and highlight but not type until it ends." }),
        st.extraPercent ? el("li", { text: "Your extra time (" + st.extraPercent + "%) will be in your timer." }) : null)), "h1");
    drawLobbyChecks();
  }

  /* ---------- exam screen ---------- */

  function buildExam() {
    var ex = exam(), qs = questions(ex);
    var at = 0;
    var reviewing = false;
    var srcPanes = {}, qPanes = {}, annotations = [];
    var narrow = window.matchMedia("(max-width: 679.98px)");
    var tab = "text";
    var timerHidden = !!prefs.timerHidden;
    var lastPhase = "", warned = false, lastTime = "";
    var openMenu = null, skipped = false;

    var known = qs.map(function (x) { return x.part.id; }).indexOf(work.current);
    if (known > 0) at = known;
    qs.forEach(function (x, i) { if (prefs.at === ex.id + "/" + x.q.id && x.part.id === work.current) at = i; });

    /* top bar */
    var time = el("span", { class: "st-time", dir: "ltr" });
    var timeLabel = el("span", { class: "st-time-label" });
    var timeBtn = el("button", { type: "button", class: "st-link", onclick: function () {
      timerHidden = !timerHidden;
      prefs.timerHidden = timerHidden;
      savePrefs();
      lastTime = "";
      tick();
    } });
    var timer = el("div", { class: "st-timer" }, el("div", { class: "st-timer-in", role: "timer", "aria-live": "off" }, timeLabel, time), timeBtn);

    var dirBtn = el("button", { type: "button", class: "st-link", text: "Directions", onclick: directions });
    var toolsBox = el("div", { class: "st-tools", id: "st-tools", role: "group", "aria-label": "Tools" });
    var toolsBtn = el("button", { type: "button", class: "st-tool st-tools-toggle", "aria-expanded": "false", "aria-controls": "st-tools",
      onclick: function () { menu(toolsBox, toolsBtn); } }, icon("tools"), el("span", { text: "Tools" }));
    function tool(name, label, fn, attrs) {
      var b = el("button", Object.assign({ type: "button", class: "st-tool", title: label, onclick: function () {
        if (openMenu && openMenu.box === toolsBox && b !== displayBtn && b !== penBtn) closeMenu(true);
        fn();
      } }, attrs || {}), icon(name), el("span", { text: label }));
      toolsBox.appendChild(b);
      return b;
    }
    var pen = "";
    var penBtn = tool("highlight", "Highlight", function () { if (pen) { closeMenu(); setPen(""); } else { drawPens(); menu(penBox, penBtn); } }, { "aria-pressed": "false", "aria-expanded": "false" });
    var readerBtn = tool("reader", "Line reader", function () { if (narrow.matches) setTab("text"); reader.toggle(); }, { "aria-pressed": "false" });
    var notesBtn = tool("notes", "Notes", function () { planner.toggle(); }, { "aria-pressed": "false" });
    var displayBtn = tool("display", "Display", function () { menu(displayBox, displayBtn); }, { "aria-expanded": "false" });
    var fullBtn = fsPossible() ? tool("full", "Full screen", function () { if (fsElement()) guard.exitFullscreen(); else enterFull(); }) : null;
    if (practice) tool("pause", "Pause", function () { T.pause(); route(); });
    tool("help", "Help", function () {
      Exam.tools.help([
        [ALT + " + Page Down", "Next question"], [ALT + " + Page Up", "Previous question"], [(D.apple ? "Control + Option" : "Alt") + " + 1", "Go to the text"], [(D.apple ? "Control + Option" : "Alt") + " + 2", "Go to your answer"],
        ["Arrow keys in the text", "Pick a word. Hold Shift to pick more"], ["Enter or " + ALT + " + H", "Open the highlighter for the picked words"],
        ["1 to 4, or N", "In the highlighter: choose a style, or add a note"]
      ]);
    });

    var size = Exam.tools.textSize({ get: function () { return prefs.size || 1; }, set: function (v) { prefs.size = v; savePrefs(); } });
    var look = Exam.tools.theme({ get: function () { return prefs.look || "light"; }, set: function (v) { prefs.look = v; savePrefs(); } });
    var displayBox = el("div", { class: "st-pop st-display", hidden: true, role: "group", "aria-label": "Display" },
      el("h2", { text: "Text size" }), size.el, el("h2", { text: "Colours" }), look.el);

    var penBox = el("div", { class: "st-pop st-display st-pens", hidden: true, role: "group", "aria-label": "Highlighter" });

    var top = el("header", { class: "st-top" },
      el("div", { class: "st-top-l" },
        el("h1", { class: "st-title", title: ex.title, dir: ex.dir }, el("bdi", { lang: ex.lang, text: ex.title })),
        el("div", { class: "st-sub" }, practice ? el("span", { class: "st-tag", text: "Practice" }) : null, dirBtn)),
      timer,
      el("div", { class: "st-top-r" }, toolsBtn, toolsBox, displayBox, penBox));

    /* notices under the bar */
    var banner = el("div", { class: "st-banner", hidden: true }, el("p", { text: "You can read, highlight and add notes to the text. Typing opens when reading time ends." }),
      practice ? btn("Start writing now", "", function () { skipped = true; T.finishReading(); tick(); setTab("write"); var ed = qPanes[qs[at].q.id].editor; if (ed && !COARSE) ed.focus(); }) : null);
    var fsNotice = el("div", { class: "st-banner st-warn", hidden: true },
      el("p", { text: "You are not in full screen. Your teacher can see this." }), btn("Return to full screen", "", enterFull));
    var sharing = false, shareNotice = el("div", { class: "st-banner st-warn", hidden: true },
      el("p", { text: "Another app is beside your exam. Close it so that the exam fills the screen. Your teacher can see this." }));

    /* work area */
    function makeTab(name, label) {
      return el("button", { type: "button", class: "st-tab", role: "tab", id: "st-tab-" + name, "aria-controls": name === "text" ? "st-src" : "st-write", text: label, onclick: function () { setTab(name); } });
    }
    var tabText = makeTab("text", "Text"), tabWrite = makeTab("write", "Answer");
    var tabs = el("div", { class: "st-tabs", role: "tablist", "aria-label": "Show", onkeydown: function (e) {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      setTab(tab === "text" ? "write" : "text");
      (tab === "text" ? tabText : tabWrite).focus();
    } }, tabText, tabWrite);
    var src = el("section", { class: "st-src", id: "st-src", "aria-label": "Text" });
    var handle = el("div", { class: "st-handle" });
    var write = el("section", { class: "st-write", id: "st-write", "aria-label": "Question and answer" });
    var workRow = el("div", { class: "st-work", dir: ex.dir === "rtl" ? "rtl" : "ltr" }, src, handle, write);
    var review = el("div", { class: "st-review", hidden: true });

    /* bottom bar */
    var st = view.student || {};
    var save = el("span", { class: "st-save" });
    var navBtn = el("button", { type: "button", class: "btn st-nav-btn", "aria-expanded": "false", onclick: function () { drawNav(); menu(navBox, navBtn); } });
    var navBox = el("div", { class: "st-pop st-nav", hidden: true, role: "group", "aria-label": "Questions" });
    var back = btn("Back", "", function () { go(reviewing ? at : at - 1); });
    var next = btn("Next", "primary", function () { if (at >= qs.length - 1) openReview(); else go(at + 1); });
    var bottom = el("footer", { class: "st-bottom" },
      el("div", { class: "st-me" }, el("bdi", { class: "st-me-name", text: st.name || "" }), save),
      el("div", { class: "st-mid" }, navBtn, navBox),
      el("div", { class: "st-move" }, back, next));

    var paper = el("main", { class: "st-area" }, tabs, workRow, review);
    var pauseBox = el("div", { class: "st-cover", hidden: true, role: "region", "aria-label": "Paused", tabindex: "-1" });
    var root = el("div", { class: "st-exam" }, top, banner, fsNotice, shareNotice, paper, bottom, pauseBox);

    /* tools */
    var splitter = Exam.tools.splitter({ handle: handle, container: workRow, start: src, end: write, onChange: function (mode, ratio) {
      if (!narrow.matches && prefs.split !== ratio) { prefs.split = ratio; savePrefs(); }
    } });
    var reader = Exam.tools.lineReader(src, { onChange: drawToggles });
    var planner = Exam.tools.notes({
      get: function () { return work.notes; },
      set: function (v) { work.notes = v; edited(); },
      readOnly: !canType(), onChange: drawToggles
    });
    function drawToggles() {
      readerBtn.setAttribute("aria-pressed", String(!!reader.on()));
      notesBtn.setAttribute("aria-pressed", String(!!planner.on()));
    }
    function toolsOff() {
      if (reader.on()) reader.toggle(false);
      if (planner.on()) planner.toggle(false);
    }

    /* menus: one open at a time */
    function menu(box, button) {
      if (openMenu && openMenu.box === box) { closeMenu(); return; }
      if (openMenu && openMenu.box === toolsBox) button = toolsBtn; // on a phone the tool button itself is about to disappear
      closeMenu();
      box.hidden = false;
      box.classList.add("open");
      button.setAttribute("aria-expanded", "true");
      openMenu = { box: box, button: button };
      var f = box === navBox && (U.$('[aria-current="true"]', box) || U.$("button", box));
      if (f) f.focus();
    }
    function closeMenu(refocus) {
      if (!openMenu) return;
      var m = openMenu;
      openMenu = null;
      m.box.classList.remove("open");
      if (m.box !== toolsBox) m.box.hidden = true;
      m.button.setAttribute("aria-expanded", "false");
      if (refocus) m.button.focus();
    }
    function onDown(e) {
      if (openMenu && !openMenu.box.contains(e.target) && !openMenu.button.contains(e.target)) closeMenu();
    }

    function directions() {
      var body = el("div", { class: "st-directions" });
      if (ex.instructions) body.appendChild(Exam.markup.render(ex.instructions, { lang: ex.lang, dir: ex.dir }));
      else body.appendChild(el("p", { text: ex.choose ? "Answer " + ex.choose + " of the " + ex.parts.length + " choices." : "Answer all the questions." }));
      U.dialog({ title: "Directions", body: body, actions: [{ label: "Close", value: null, primary: true }] });
    }
    /* the highlighter pen: with a colour on, dragging over words marks them at once */
    var PENS = [["yellow", "Yellow"], ["blue", "Blue"], ["pink", "Pink"], ["underline", "Underline"]];
    function setPen(p) {
      pen = p;
      penBtn.setAttribute("aria-pressed", String(!!p));
      penBtn.lastChild.textContent = penBtn.title = p ? "Stop" : "Highlight";
      if (p) root.dataset.pen = p; else delete root.dataset.pen;
      say(p ? "Highlighter on." : "Highlighter off.");
    }
    function drawPens() {
      var x = qs[at], n = (work.highlights[x.part.id + ":source"] || []).length + (work.highlights[x.q.id + ":prompt"] || []).length;
      penBox.replaceChildren(el("h2", { text: "Highlighter" }),
        el("div", { class: "st-pen-row" }, PENS.map(function (p) {
          return el("button", { type: "button", class: "st-pen " + p[0], onclick: function () { closeMenu(); if (narrow.matches && hasSource(x.part)) setTab("text"); setPen(p[0]); } }, el("span", { "aria-hidden": "true", text: "Aa" }), p[1]);
        })),
        el("p", { class: "st-muted", text: "Pick one, then drag across words. You can also select words at any time to highlight them or add a note." }));
      if (n && !reviewing) penBox.appendChild(btn("Clear highlights here", "st-wide", function () { closeMenu(); clearHighlights(x, n); }));
    }
    function clearHighlights(x, n) {
      U.dialog({ title: "Clear the highlights here?", body: "This removes " + plural(n, "highlight") + ", with any notes, from this text and question.",
        actions: [{ label: "Keep them", value: false }, { label: "Clear", value: true, danger: true }] }).then(function (ok) {
        if (!ok || finishing) return;
        if (srcPanes[x.part.id]) srcPanes[x.part.id].notes.clear();
        qPanes[x.q.id].notes.clear();
      });
    }

    /* source and question panes, built on first visit and then kept */
    function annotate(node, key) {
      var a = Exam.annotate.attach(node, {
        get: function () { return work.highlights[key] || []; },
        set: function (l) { if (l.length) work.highlights[key] = l; else delete work.highlights[key]; edited(); },
        enabled: function () { return !finishing && !clock().paused; },
        pen: function () { return pen; }
      });
      annotations.push(a);
      return a;
    }
    function hasSource(p) { return !!(p.source && String(p.source).trim()); }

    function sourcePane(p) {
      if (srcPanes[p.id]) return srcPanes[p.id];
      var text = el("div", { class: "st-text" });
      text.appendChild(Exam.markup.render(p.source, { lang: langOf(ex, p), dir: dirOf(ex, p) }));
      var box = el("div", { class: "st-scroll", dir: dirOf(ex, p), lang: langOf(ex, p), hidden: true },
        el("div", { class: "st-measure" }, p.title ? el("p", { class: "st-part-title", text: p.title }) : null, text));
      src.appendChild(box);
      return (srcPanes[p.id] = { el: box, notes: annotate(text, p.id + ":source"), top: 0 });
    }

    function questionPane(x) {
      var q = x.q, p = x.part;
      if (qPanes[q.id]) return qPanes[q.id];
      var dir = dirOf(ex, p), lang = langOf(ex, p);
      var flag = el("button", { type: "button", class: "st-flag", onclick: function () {
        if (work.flags[q.id]) delete work.flags[q.id]; else work.flags[q.id] = true;
        edited();
        drawFlag();
      } }, icon("flag"), el("span", {}));
      function drawFlag() {
        var on = !!work.flags[q.id];
        flag.setAttribute("aria-pressed", String(on));
        flag.lastChild.textContent = on ? "Flagged" : "Flag";
        flag.title = on ? "Remove the flag" : "Flag this question to come back to it";
      }
      drawFlag();
      var prompt = el("div", { class: "st-prompt" });
      prompt.appendChild(Exam.markup.render(q.prompt, { lang: lang, dir: dir }));
      var pane = { top: 0, editor: null, drawChoose: function () {} };
      var choose = null;
      if (ex.choose) {
        var chooseText = el("p", { class: "st-choose", dir: "ltr" }), chooseBtn = btn("", "st-choose-btn", function () { toggleChoice(p); });
        choose = chooseText;
        pane.chooseBtn = chooseBtn;
        pane.drawChoose = function () {
          var on = isChosen(p.id), full = work.chosen.length >= ex.choose;
          chooseBtn.replaceChildren(on ? "Chosen" : "Choose", el("span", { text: on ? "" : " this question" }));
          chooseBtn.setAttribute("aria-pressed", String(on));
          chooseBtn.title = on ? "This question will be marked" : "Answer " + ex.choose + " of " + ex.parts.length;
          chooseText.textContent = "Not chosen. Writing here is kept but not marked.";
          chooseText.hidden = on || !full;
        };
        pane.drawChoose();
      }
      var answer;
      if (q.type === "mc") answer = mcAnswer(x, pane, lang, dir);
      else {
        pane.editor = Exam.editor.create({
          lang: lang, dir: dir, type: q.type === "short" ? "short" : "essay", value: work.answers[q.id] || "",
          label: "Your answer to question " + x.n, wordGuide: q.wordGuide || "", readOnly: !canType(),
          onInput: function (v) { work.answers[q.id] = v; if (v.trim()) wrote(p); edited(); }
        });
        pane.setOpen = function (b) { pane.editor.setReadOnly(!b); };
        answer = pane.editor.el;
      }
      pane.el = el("div", { class: "st-q" + (q.type === "mc" || q.type === "short" ? "" : " st-q-essay"), dir: dir, hidden: true },
        el("div", { class: "st-q-head", dir: "ltr" },
          el("h2", { tabindex: "-1", text: x.label }), q.marks ? el("span", { class: "st-marks", text: plural(q.marks, "mark") }) : null, el("span", { class: "st-q-acts" }, pane.chooseBtn, flag)),
        el("div", { class: "st-q-ask" }, ex.parts.length > 1 && !hasSource(p) && p.title && p.title !== x.label ? el("p", { class: "st-part-title", lang: lang, text: p.title }) : null, prompt, choose),
        el("div", { class: "st-answer" }, answer));
      write.appendChild(pane.el);
      pane.notes = annotate(prompt, q.id + ":prompt");
      return (qPanes[q.id] = pane);
    }

    function mcAnswer(x, pane, lang, dir) {
      var q = x.q, group = "mc-" + q.id, rows = [];
      var clear = el("button", { type: "button", class: "st-link", text: "Clear my answer", onclick: function () { pick(null); } });
      function out() { return work.eliminated[q.id] || []; }
      function setOut(i, on) {
        var l = out().filter(function (n) { return n !== i; });
        if (on) l.push(i);
        if (l.length) work.eliminated[q.id] = l; else delete work.eliminated[q.id];
      }
      function pick(i) {
        if (!canType()) { draw(); return; }
        if (i === null) delete work.answers[q.id];
        else { work.answers[q.id] = i; setOut(i, false); wrote(x.part); }
        edited();
        draw();
      }
      function draw() {
        var a = work.answers[q.id];
        rows.forEach(function (r, i) {
          var gone = out().indexOf(i) >= 0;
          r.input.checked = a === i;
          r.row.classList.toggle("on", a === i);
          r.row.classList.toggle("out", gone);
          r.cross.setAttribute("aria-label", (gone ? "Restore option " : "Cross out option ") + LETTERS.charAt(i));
          r.cross.lastChild.textContent = gone ? "Restore" : "Cross out";
        });
        clear.hidden = typeof a !== "number";
      }
      var set = el("fieldset", { class: "st-mc" }, el("legend", { class: "sr-only", text: "Choose one answer to question " + x.n }));
      (q.options || []).forEach(function (o, i) {
        var input = el("input", { type: "radio", name: group, id: group + "-" + i, onchange: function () { pick(i); } });
        var cross = el("button", { type: "button", class: "st-cross", onclick: function () {
          if (finishing) return;
          var on = out().indexOf(i) < 0;
          if (on && work.answers[q.id] === i) { if (!canType()) return; delete work.answers[q.id]; }
          setOut(i, on);
          edited();
          draw();
        } }, icon("cross"), el("span", {}));
        var row = el("div", { class: "st-opt" }, el("label", { for: group + "-" + i }, input, el("span", { class: "st-letter", "aria-hidden": "true", text: LETTERS.charAt(i) }),
          el("span", { class: "st-opt-text", lang: lang, dir: dir, text: o })), cross);
        rows.push({ row: row, input: input, cross: cross });
        set.appendChild(row);
      });
      var shut = el("p", { class: "st-muted st-mc-shut", dir: "ltr", text: "You can cross options out now and choose one when reading time ends." });
      set.appendChild(shut);
      set.appendChild(clear);
      pane.setOpen = function (b) {
        rows.forEach(function (r) { r.input.disabled = !b; });
        clear.disabled = !b;
        shut.hidden = b || clock().phase !== "reading";
        set.classList.toggle("locked", !b);
      };
      pane.setOpen(canType());
      draw();
      return set;
    }

    /* choosing questions */
    function chooseChanged() {
      Object.keys(qPanes).forEach(function (id) { qPanes[id].drawChoose(); });
      edited();
    }
    function wrote(p) {
      if (!ex.choose || isChosen(p.id) || work.chosen.length >= ex.choose) return;
      work.chosen.push(p.id);
      chooseChanged();
      say("You started writing, so this question is now chosen.");
    }
    function toggleChoice(p) {
      if (finishing) return;
      var i = work.chosen.indexOf(p.id);
      if (i >= 0) work.chosen.splice(i, 1);
      else if (work.chosen.length < ex.choose) work.chosen.push(p.id);
      else {
        var one = ex.choose === 1;
        U.dialog({
          title: one ? "Switch to this question?" : "Which one should this replace?",
          body: "You can choose " + ex.choose + ". Anything you wrote for the other question is kept, but it will not be marked.",
          actions: [{ label: "Cancel", value: null }].concat(work.chosen.map(function (id) {
            var other = ex.parts.filter(function (o) { return o.id === id; })[0];
            return { label: one ? "Switch" : "Replace " + (other && other.title || "it"), value: id, primary: one };
          }))
        }).then(function (id) {
          var k = id ? work.chosen.indexOf(id) : -1;
          if (k < 0 || finishing) return;
          work.chosen.splice(k, 1, p.id);
          chooseChanged();
        });
        return;
      }
      chooseChanged();
    }

    /* moving about */
    function keepScroll() {
      [srcPanes[qs[at].part.id], qPanes[qs[at].q.id]].forEach(function (p) { if (p && p.el.clientHeight) p.top = p.el.scrollTop; });
    }
    function putScroll() {
      [srcPanes[qs[at].part.id], qPanes[qs[at].q.id]].forEach(function (p) { if (p && p.el.clientHeight) p.el.scrollTop = p.top; });
    }
    function go(i, first) {
      if (i < 0 || i >= qs.length) return;
      keepScroll();
      closeMenu();
      var samePart = qs[at].part === qs[i].part;
      at = i;
      var x = qs[at], sourced = hasSource(x.part);
      reviewing = false;
      review.hidden = true;
      workRow.hidden = false;
      [srcPanes, qPanes].forEach(function (set) { Object.keys(set).forEach(function (k) { set[k].el.hidden = true; }); });
      root.classList.remove("reviewing");
      root.classList.toggle("solo", !sourced);
      if (sourced) sourcePane(x.part).el.hidden = false;
      questionPane(x).el.hidden = false;
      if (!sourced || splitter.get() === "start") splitter.set("both");
      if (!sourced && reader.on()) reader.toggle(false);
      readerBtn.disabled = !sourced;
      tab = !sourced || (samePart && !first) ? "write" : "text";
      drawTabs();
      putScroll();
      back.disabled = at === 0;
      next.hidden = false;
      next.textContent = at === qs.length - 1 ? "Review" : "Next";
      drawNavLabel();
      if (work.current !== x.part.id) { work.current = x.part.id; edited(); }
      prefs.at = ex.id + "/" + x.q.id;
      savePrefs();
      if (!first) { say(x.label); U.$("h2", qPanes[x.q.id].el).focus({ preventScroll: true }); }
    }
    function setTab(t) {
      if (t === tab) return;
      keepScroll();
      tab = t;
      if (reader.on() && t === "write" && narrow.matches) reader.toggle(false);
      drawTabs();
      putScroll();
    }
    function drawTabs() {
      root.classList.toggle("tab-text", tab === "text");
      root.classList.toggle("tab-write", tab !== "text");
      [[tabText, tab === "text"], [tabWrite, tab !== "text"]].forEach(function (b) {
        b[0].setAttribute("aria-selected", String(b[1]));
        b[0].tabIndex = b[1] ? 0 : -1;
      });
    }
    function onNarrow() { closeMenu(); }

    /* navigator */
    function drawNavLabel() {
      navBtn.replaceChildren(el("span", { text: reviewing ? "Review" : "Question " + (at + 1) + " of " + qs.length }), icon("up"));
    }
    function drawNav() {
      navBox.replaceChildren(el("h2", { text: "Questions" }));
      ex.parts.forEach(function (p) {
        var mine = qs.filter(function (x) { return x.part === p; });
        if (!mine.length) return;
        if (ex.parts.length > 1) navBox.appendChild(el("p", { class: "st-nav-part" }, el("bdi", { lang: langOf(ex, p), text: p.title || "" }),
          ex.choose && isChosen(p.id) ? el("span", { class: "st-tag", text: "Chosen" }) : null));
        navBox.appendChild(el("div", { class: "st-grid" }, mine.map(function (x) {
          var i = qs.indexOf(x), done = answered(x.q), flagged = !!work.flags[x.q.id];
          return el("button", {
            type: "button", class: ["st-cell", done && "done"], "aria-current": i === at && !reviewing ? "true" : null,
            "aria-label": x.label + (done ? ", answered" : ", not answered") + (flagged ? ", flagged" : ""), onclick: function () { go(i); }
          }, String(x.n), flagged ? icon("flag") : null);
        })));
      });
      navBox.appendChild(el("p", { class: "st-key", "aria-hidden": "true" },
        el("span", {}, el("i", { class: "st-cell done" }), "Answered"), el("span", {}, el("i", { class: "st-cell" }), "Not answered"),
        el("span", {}, el("i", { class: "st-cell flagged" }, icon("flag")), "Flagged")));
      navBox.appendChild(btn("Go to review page", "st-wide", openReview));
    }

    /* review */
    function openReview() {
      keepScroll();
      closeMenu();
      reviewing = true;
      if (reader.on()) reader.toggle(false);
      readerBtn.disabled = true;
      workRow.hidden = true;
      review.hidden = false;
      root.classList.add("reviewing");
      drawReview();
      review.scrollTop = 0;
      back.disabled = false;
      next.hidden = true;
      drawNavLabel();
      U.$("h2", review).focus({ preventScroll: true });
    }
    function drawReview() {
      if (!reviewing) return;
      var open = canType(), warn = [];
      var empty = qs.filter(function (x) { return isChosen(x.part.id) && !answered(x.q); });
      var flagged = qs.filter(function (x) { return work.flags[x.q.id]; });
      if (ex.choose && work.chosen.length < ex.choose) {
        warn.push(work.chosen.length ? "You have chosen " + work.chosen.length + " of " + ex.choose + ". Only chosen questions are marked."
          : "You have not chosen a question. Choose " + ex.choose + ", or nothing will be marked.");
      }
      if (empty.length) warn.push(plural(empty.length, "question has", "questions have") + " no answer.");
      if (flagged.length) warn.push(plural(flagged.length, "question is", "questions are") + " flagged.");
      review.replaceChildren(el("div", { class: "st-review-in" },
        el("h2", { tabindex: "-1", text: "Check your work" }),
        el("p", { class: "st-lead", text: "Go back to any question to change it. " + (practice ? "When you are ready, finish the practice." : "When you are ready, submit your exam.") }),
        warn.length ? el("ul", { class: "st-warnings" }, warn.map(function (w) { return el("li", { text: w }); })) : null,
        el("ul", { class: "st-rows" }, qs.map(function (x, i) {
          var done = answered(x.q);
          return el("li", {}, el("button", { type: "button", class: "st-row", onclick: function () { go(i); } },
            el("span", { class: "st-row-n", text: x.label }),
            el("span", { class: "st-row-p", dir: dirOf(ex, x.part), lang: langOf(ex, x.part), text: shortPrompt(x.q, 150) }),
            el("span", { class: "st-row-s" },
              el("span", { class: done || !isChosen(x.part.id) ? "" : "st-none", text: !done ? "No answer" : x.q.type === "mc" ? "Answered" : plural(U.countWords(work.answers[x.q.id]), "word") }),
              ex.choose ? el("span", { class: isChosen(x.part.id) ? "st-tag" : "st-muted", text: isChosen(x.part.id) ? "Chosen" : "Not chosen" }) : null,
              work.flags[x.q.id] ? el("span", { class: "st-flagged" }, icon("flag"), "Flagged") : null)));
        })),
        el("div", { class: "st-review-end" }, btn(practice ? "Finish practice" : "Submit exam", "primary", askSubmit, { disabled: !open }),
          open ? null : el("p", { class: "st-muted", text: "You can submit once writing time has started." }))));
    }
    function askSubmit() {
      var few = !!ex.choose && work.chosen.length < ex.choose;
      U.dialog({
        title: practice ? "Finish this practice?" : "Submit your exam?",
        body: (few ? (work.chosen.length ? "You have chosen fewer questions than the paper asks for. " : "You have not chosen a question, so nothing will be marked. ") : "") +
          "You cannot change your answers after this. You still have " + U.fmtTime(clock().remainingMs) + " left.",
        actions: [{ label: "Keep working", value: false, primary: few }, { label: practice ? "Finish" : "Submit", value: true, primary: !few }]
      }).then(function (ok) { if (ok && canType()) finish("submit"); });
    }

    /* locking, notices, save state */
    function applyLock() {
      var open = canType();
      Object.keys(qPanes).forEach(function (id) { qPanes[id].setOpen(open); });
      planner.setReadOnly(!open);
      drawReview();
    }
    // Split View on an iPad, split screen on Android. Looked at a moment later, because turning the tablet passes through odd sizes.
    var shareTimer = 0;
    function drawShare() {
      clearTimeout(shareTimer);
      shareTimer = setTimeout(function () {
        if (!ui || practice) return;
        var on = D.shared();
        if (on === sharing) return;
        sharing = on;
        shareNotice.hidden = !on;
        if (on) document.dispatchEvent(new CustomEvent("exam:event", { detail: { type: "screen_shared", detail: "" } }));
      }, 800);
    }
    function drawNotice() {
      fsNotice.hidden = practice || !fsPossible() || !!fsElement();
      if (fullBtn) fullBtn.lastChild.textContent = fsElement() ? "Exit full" : "Full screen";
    }
    function drawSave() {
      var off = net.connection === "offline", text;
      if (net.stored === false && (practice || off)) text = "No copy on this device. Keep this page open";
      else if (practice) text = "Saved on this device";
      else if (off) text = "Working offline, saved on this device";
      else if (net.pending) text = "Saving";
      else text = net.savedAt ? "Saved " + hhmm(net.savedAt) : "Connected";
      if (save.textContent !== text) save.textContent = text;
      save.classList.toggle("off", off || net.stored === false);
    }
    var keepFocus = null;
    function drawPause(on) {
      if (on === !pauseBox.hidden) return;
      if (on) {
        keepFocus = document.activeElement;
        closeMenu();
        toolsOff();
      }
      [top, banner, fsNotice, shareNotice, paper, bottom].forEach(function (n) { n.inert = on; }); // .paused does the same in CSS for browsers without inert
      root.classList.toggle("paused", on);
      if (on) {
        pauseBox.replaceChildren(el("h2", { text: "Paused" }),
          el("p", { text: practice ? "The timer has stopped and your work is saved on this device." : "Your teacher has paused the exam. The timer has stopped and your work is saved. Wait here." }));
        if (practice) pauseBox.appendChild(el("div", { class: "st-actions" }, btn("Carry on", "primary", function () { T.resumeClock(); route(); }), btn("Leave this practice", "", leavePractice)));
        pauseBox.hidden = false;
        (U.$("button", pauseBox) || pauseBox).focus();
        say("Paused.");
      } else {
        pauseBox.hidden = true;
        say("The exam has resumed.");
      }
      applyLock();
      if (!on && keepFocus && keepFocus.isConnected) keepFocus.focus({ preventScroll: true });
    }

    /* the clock: from tick to tick only the timer changes */
    function tick() {
      var c = clock();
      if (finishing || c.phase === "lobby") return;
      if (c.phase === "ended") { route(); return; }
      drawPause(!!c.paused);
      var writing = c.phase === "writing", last = writing && c.remainingMs <= FIVE;
      if (c.phase !== lastPhase) {
        var from = lastPhase;
        lastPhase = c.phase;
        lastTime = "";
        warned = last;
        banner.hidden = writing;
        timeLabel.textContent = writing ? "Time left" : "Reading time";
        applyLock();
        if (from === "reading" && writing && !skipped) U.toast("Reading time has ended. You can write now.");
      }
      if (last && !warned) { warned = true; U.toast("Five minutes left."); }
      else if (writing && !last) warned = false; // the teacher can add time
      var hide = timerHidden && !last, text = hide ? "Hidden" : U.fmtTime(c.remainingMs);
      if (text === lastTime) return;
      lastTime = text;
      time.textContent = text;
      timer.classList.toggle("last", last);
      timer.classList.toggle("is-hidden", hide);
      timeBtn.textContent = timerHidden ? "Show" : "Hide";
      timeBtn.setAttribute("aria-label", timerHidden ? "Show the timer" : "Hide the timer");
      timeBtn.hidden = last;
    }

    function onKey(e) {
      if (finishing || e.defaultPrevented || U.$(".dialog-backdrop")) return;
      if (e.key === "Escape" && pen && !openMenu) setPen("");
      if (e.key === "Escape" && openMenu) { e.preventDefault(); closeMenu(true); return; }
      if (!e.altKey || (e.ctrlKey && !D.apple) || e.metaKey || clock().paused) return;
      // On a Mac or an iPad keyboard Option types characters: Option+1 is the Spanish \u00a1 and Option+2 the German closing quote.
      // While writing they stay characters, and Control+Option does the jump.
      if (D.apple && !e.ctrlKey && /^Digit/.test(e.code) && e.target.matches && e.target.matches("textarea,input")) return;
      if (e.key === "PageDown") { e.preventDefault(); if (!reviewing) next.click(); }
      else if (e.key === "PageUp") { e.preventDefault(); if (!back.disabled) back.click(); }
      else if (e.code === "Digit1" || e.code === "Digit2") {
        e.preventDefault();
        if (reviewing) return;
        var x = qs[at];
        if (e.code === "Digit1") {
          if (!hasSource(x.part)) return;
          if (splitter.get() === "end") splitter.set("both");
          setTab("text");
          U.$(".st-text", srcPanes[x.part.id].el).focus({ preventScroll: true });
        } else {
          if (splitter.get() === "start") splitter.set("both");
          setTab("write");
          var pane = qPanes[x.q.id];
          if (pane.editor) pane.editor.focus(); else U.$("input", pane.el).focus();
        }
      }
    }

    /* An on-screen keyboard covers the page instead of shrinking it on an iPad. Keep the exam inside the part that shows. */
    var vv = window.visualViewport, typing = false;
    function fit() {
      if (!vv || vv.scale > 1.05) return; // the student has pinched to zoom
      var f = document.activeElement, field = f && /^(TEXTAREA|INPUT)$/.test(f.tagName) && root.contains(f);
      var covered = document.documentElement.clientHeight - vv.height, was = typing;
      root.style.top = Math.max(0, Math.round(vv.offsetTop)) + "px";
      root.style.height = Math.round(vv.height) + "px";
      typing = !!field && COARSE && (covered > 120 || vv.height < tallest() - 120);
      root.classList.toggle("typing", typing);
      // Messages at the foot of the page would otherwise sit behind the keyboard.
      document.documentElement.style.setProperty("--covered", Math.max(0, Math.round(covered - vv.offsetTop)) + "px");
      if (typing && !was) requestAnimationFrame(showField);
    }
    // Android and Firefox shrink the whole page for the keyboard, so compare with the tallest height seen at this width.
    var heights = {};
    function tallest() {
      var w = Math.round(vv.width);
      return (heights[w] = Math.max(heights[w] || 0, vv.height));
    }
    function showField() {
      var f = document.activeElement, pane = f && f.closest && f.closest(".st-q");
      if (!pane) return;
      var box = (f.closest(".st-answer") || f).getBoundingClientRect();
      pane.scrollTop += box.top - pane.getBoundingClientRect().top;
    }
    function fitSoon() { setTimeout(fit, 60); setTimeout(fit, 350); drawShare(); }
    if (vv) { vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit); tallest(); }
    window.addEventListener("resize", fitSoon); // turning the tablet
    document.addEventListener("focusin", fitSoon);
    document.addEventListener("focusout", fitSoon);

    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    if (narrow.addEventListener) narrow.addEventListener("change", onNarrow);

    ui = {
      tick: tick, drawNotice: drawNotice, drawSave: drawSave,
      destroy: function () {
        applyLock(); // leaving a field commits a half-finished word
        toolsOff();
        document.removeEventListener("pointerdown", onDown, true);
        window.removeEventListener("resize", fitSoon);
        document.removeEventListener("focusin", fitSoon);
        document.removeEventListener("focusout", fitSoon);
        if (vv) { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); }
        document.removeEventListener("keydown", onKey);
        if (narrow.removeEventListener) narrow.removeEventListener("change", onNarrow);
        annotations.forEach(function (n) { n.destroy(); });
        [reader, planner, splitter].forEach(function (t) { t.destroy(); });
        clearTimeout(shareTimer);
        document.documentElement.style.removeProperty("--covered");
        ui = null;
      }
    };
    show("exam", root);
    document.body.dataset.side = ex.dir === "rtl" ? "rtl" : "ltr";
    if (prefs.split) splitter.set(prefs.split);
    go(at, true);
    drawNotice();
    drawShare();
    drawSave();
    tick();
    // First sight of the paper: the directions, once.
    if (ui && !view.rev && !Object.keys(work.answers).length && !clock().paused) directions();
  }

  /* ---------- finishing ---------- */

  function finish(why) {
    if (finishing) return;
    // Take the caret out of the answer first: that hands over a half-typed Arabic or accented word while edits still count.
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    closeDialogs();
    if (why === "time") edited();
    finishing = why;
    if (guard) guard.stop();
    if (ui) ui.destroy();
    if (practice && why === "time") { showDone("timeup"); return; }
    show("holding", page("st-narrow", heading(why === "time" ? "Time is up" : "Submitting"), el("p", { class: "st-lead", role: "status", id: "st-hold", text: "Saving your work." }),
      el("div", { class: "st-actions", id: "st-hold-more" })), "h1");
    if (why === "time") {
      // The transport sends the final version by itself; onState brings us to the done page.
      setTimeout(function () { if (finishing === "time") waiting(); }, 4000);
      return;
    }
    T.submit().then(function (r) {
      if (r.status === "submitted") { net.status = "submitted"; route(); } else waiting();
    }).catch(function (err) {
      if (screen === "moved" || screen === "done" || finishing !== "submit") return;
      finishing = "";
      U.toast(err.message || "The exam could not be submitted. Try again.", { kind: "error" });
      route();
    });
  }
  function waiting() {
    var hold = U.$("#st-hold"), more = U.$("#st-hold-more");
    if (screen !== "holding" || more.firstChild) return;
    U.$("h1", app).textContent = "Not sent yet";
    hold.textContent = "Your work has not reached the exam server yet. Keep this page open. It will be sent as soon as the connection is back. If this message stays, tell your teacher.";
    copyButtons(more);
  }

  function answersText() {
    var ex = exam();
    if (!ex) return "";
    var s = view.student || {}, lines = [ex.title];
    if (s.name) lines.push(s.name + (s.number ? " (" + s.number + ")" : ""));
    questions(ex).forEach(function (x) {
      var a = work.answers[x.q.id];
      lines.push("", x.label + (ex.choose ? isChosen(x.part.id) ? " (chosen)" : " (not chosen)" : ""), Exam.markup.plain(x.q.prompt), "");
      lines.push(!answered(x.q) ? "No answer" : x.q.type === "mc" ? "Answer: " + LETTERS.charAt(a) + ". " + (x.q.options || [])[a] : a);
    });
    if (work.notes.trim()) lines.push("", "Planning notes", work.notes);
    return lines.join("\n");
  }
  function copyText(text) {
    function old() {
      var t = el("textarea", { class: "sr-only", readonly: true }), ok = false, prev = document.activeElement;
      t.value = text;
      (U.$(".dialog") || document.body).appendChild(t);
      t.select();
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      t.remove();
      if (prev && prev.focus) prev.focus();
      return ok;
    }
    var p = navigator.clipboard && window.isSecureContext ? navigator.clipboard.writeText(text).then(function () { return true; }, old) : Promise.resolve(old());
    p.then(function (ok) {
      if (ok) { U.toast("Copied.", { kind: "ok" }); return; }
      var t = el("textarea", { readonly: true, rows: 10, dir: "auto", "aria-label": "Your answers" });
      t.value = text;
      U.dialog({ title: "Copy your answers", body: el("div", { class: "field st-copy" }, el("p", { text: "This browser does not allow the button to copy. Copy the selected text yourself." }), t) });
      t.focus();
      t.select();
    });
  }
  function download(text) {
    var hint = "If no file appears, use Copy answers instead.";
    try {
      var a = el("a", { href: URL.createObjectURL(new Blob(["\ufeff" + text.replace(/\n/g, "\r\n")], { type: "text/plain;charset=utf-8" })), download: "exam-answers.txt" });
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    } catch (e) { hint = "This browser does not allow downloads here. Use Copy answers instead."; }
    U.toast(hint);
  }
  function copyButtons(box) {
    box.appendChild(btn("Copy answers", "", function () { copyText(answersText()); }));
    // An embedded page (a preview frame) cannot save files, so only the copy button is offered there.
    if (window.self === window.top) box.appendChild(btn("Download answers", "", function () { download(answersText()); }));
  }

  function showDone(status) {
    closeDialogs();
    if (guard) guard.stop();
    letGo();
    var timeup = finishing === "time" || status === "timeup";
    // The next student on a shared device must find nothing of this one. The transport removes the stored copy itself.
    var unsent = !practice && net.rev > net.savedRev;
    if (!practice && !unsent) Exam.editor.forgetClips(true);
    finishing = "done";
    if (ui) ui.destroy();
    var ex = exam(), all = ex ? questions(ex) : [];
    var list = all.filter(function (x) { return isChosen(x.part.id); });
    var score = practice && ex ? Exam.transport.mcScore(ex, work) : { count: 0 };
    var rows = el("ul", { class: "st-rows" }, list.map(function (x) {
      var a = work.answers[x.q.id], done = answered(x.q), text = !done ? "No answer" : x.q.type === "mc" ? "Answered" : plural(U.countWords(a), "word");
      var middle = el("span", { class: "st-row-p", dir: dirOf(ex, x.part), lang: langOf(ex, x.part), text: shortPrompt(x.q, 110) });
      if (practice && x.q.type === "mc" && typeof x.q.answer === "number") {
        if (done) text = a === x.q.answer ? "Correct" : "Not correct";
        if (a !== x.q.answer) middle = el("span", { class: "st-row-p" }, "Answer: " + LETTERS.charAt(x.q.answer) + ". ", el("bdi", { text: x.q.options[x.q.answer] }));
      }
      return el("li", {}, el("div", { class: "st-row" }, el("span", { class: "st-row-n", text: x.label }), middle,
        el("span", { class: "st-row-s" }, el("span", { class: done ? "" : "st-none", text: text }))));
    }));
    var when = hhmm(net.submittedAt || view.submittedAt || net.savedAt || Date.now());
    var actions = el("div", { class: "st-actions" });
    if (practice) {
      copyButtons(actions);
      actions.appendChild(btn("Choose another paper", "primary", function () {
        if (!list.some(function (x) { return answered(x.q); })) { restart(); return; }
        U.dialog({ title: "Start another paper?", body: "This clears your answers to this paper from the device. Copy or download them first if you want to keep them.",
          actions: [{ label: "Stay here", value: false }, { label: "Clear and continue", value: true, primary: true }] }).then(function (ok) { if (ok) restart(); });
      }));
    } else {
      if (fsElement()) actions.appendChild(btn("Exit full screen", "primary", function (e) { guard.exitFullscreen(); e.target.remove(); }));
      actions.appendChild(btn("Back to the join page", "", function () { restart(); }));
    }
    var lead = !ex ? "Your teacher has ended this session."
      : practice ? (timeup ? "The time for this paper is over." : "You have finished this paper.") + " Your answers are still on this device."
      : timeup ? "Your work was saved at " + when + " and your teacher has it." : "Your exam was submitted at " + when + ". Your teacher has it.";
    show("done", page("st-narrow",
      heading(!ex ? "The exam has ended" : practice ? "Practice finished" : timeup ? "Time is up" : "Exam submitted"),
      el("p", { class: "st-lead", role: "status", text: lead }),
      unsent ? el("p", { class: "st-problem", text: "Your last changes have not been confirmed by the exam server. They are still on this device and will be sent when possible. Tell your teacher before you leave." }) : null,
      score.count ? el("p", { class: "st-score" }, el("strong", { text: score.correct + " of " + score.count }), " multiple-choice answers correct") : null,
      list.length ? rows : ex ? el("p", { class: "st-problem", text: "No question was chosen." }) : null,
      practice && list.length && Exam.selfmark ? Exam.selfmark.panel({ exam: ex, work: work, usedMs: usedTime(),
        questions: list.map(function (x) { return { q: x.q, label: x.label, lang: langOf(ex, x.part) }; }) }) : null, actions), "h1");
  }

  function usedTime() {
    var c = clock();
    return c.phase === "writing" ? c.totalMs - c.remainingMs : c.phase === "ended" ? c.totalMs : 0;
  }

  // Back to the first page with nothing left of this attempt. Work the server has not confirmed is set aside by the transport.
  function restart() {
    clearInterval(ticker);
    letGo();
    finishing = finishing || "done";
    if (guard) guard.stop();
    if (ui) ui.destroy();
    var online = net.connection !== "offline";
    T.stop();
    T.clearDevice();
    if (Exam.selfmark) Exam.selfmark.clear();
    Exam.editor.forgetClips(!practice);
    view = work = null;
    net = {};
    finishing = "";
    delete prefs.at;
    if (!practice) prefs = {}; // text size, colours and layout were this student's own
    savePrefs();
    if (practice) { showPapers(); return; }
    showJoin();
    // A fresh page also empties the browser's undo list. Not while offline, when it could not load, or while work is waiting.
    if (online && !T.kept().length) location.replace(location.pathname);
  }
  function leavePractice() {
    U.dialog({ title: "Leave this practice?", body: "Your answers to this paper will be cleared from this device.",
      actions: [{ label: "Stay", value: false }, { label: "Copy answers", value: "copy" }, { label: "Leave", value: true, danger: true }] }).then(function (v) {
      if (v === "copy") copyText(answersText()); else if (v) restart();
    });
  }

  function showMoved(e) {
    if (screen === "moved") return;
    closeDialogs();
    if (guard) guard.stop();
    letGo();
    finishing = "moved";
    if (ui) ui.destroy();
    clearInterval(ticker);
    var what = practice ? "practice" : "exam", tab = e.reason === "tab", actions = el("div", { class: "st-actions" });
    if (exam()) copyButtons(actions);
    if (!tab) {
      actions.appendChild(btn("Join again", "primary", function () {
        U.dialog({ title: "Join again?", body: "You need your teacher to let you back in first. This clears the copy shown here, so copy or download your answers if you have been asked to.",
          actions: [{ label: "Stay here", value: false }, { label: "Join again", value: true, primary: true }] }).then(function (ok) { if (ok) restart(); });
      }));
    }
    show("moved", page("st-narrow", heading("Your " + what + " is open somewhere else"),
      el("p", { class: "st-lead", text: tab ? "Your " + what + " is now open in another tab on this device. Carry on there and close this one."
        : "Your exam was opened on another device, so this one has stopped saving to the server. If that is a mistake, tell your teacher." }),
      exam() ? el("p", { text: "The work you did here is still on this device." }) : null, actions), "h1");
  }

  /* ---------- flow ---------- */

  function savePrefs() { U.store.set("exam-room:prefs", prefs); }
  function letGo() { backHold.off(); awake.off(); }
  function onBack() {
    if (practice) U.toast("You are still in your practice. To leave, choose Pause, then Leave this practice.");
    else U.toast(exam() ? "You are still in your exam. Submit it when you have finished." : "You have joined. Stay on this page until the exam starts.");
  }

  function begin(v) {
    view = v;
    work = freshWork(v.work);
    net = { clock: v.clock, status: v.status, connection: v.connection || "online" };
    finishing = "";
    T.start({ getWork: function () { return work; }, getRev: function () { return (view && view.rev) || 0; }, onState: onState, onError: onError });
    if (screen === "moved") return;
    clearInterval(ticker);
    ticker = setInterval(function () { if (ui) ui.tick(); else if (screen === "lobby") route(); }, 250);
    backHold.on();
    awake.on();
    route();
  }

  function onState(s) {
    if (!view) return;
    net = Object.assign({}, net, s);
    if (s.view) {
      // Never swap the work under an open paper. Before it opens there is nothing to protect.
      if (!exam()) work = freshWork(s.view.work || work);
      view = Object.assign({}, view, s.view);
    }
    if (ui) ui.drawSave();
    route();
  }

  function onError(e) {
    if (e.code === "moved") { showMoved(e); return; }
    if (e.code === "stale") { if (guard) guard.stop(); location.reload(); return; }
    if (e.code === "storage") { net.stored = false; if (ui) ui.drawSave(); }
    if (e.code !== "submit") U.toast(e.message, { kind: "error" }); // a refused submit is reported by finish()
  }

  // One place decides which screen belongs to the current state.
  function route() {
    if (!view || screen === "moved") return;
    var c = clock(), status = net.status || view.status;
    if (status === "submitted") { if (screen !== "done") showDone("submitted"); return; }
    if (finishing) {
      if (!practice && finishing !== "submit" && status === "active" && c.phase === "writing" && c.remainingMs > 0) {
        finishing = ""; // the teacher gave more time
        U.toast("Your exam is open again. You can carry on writing.");
      } else {
        if (finishing === "time" && !net.pending && net.connection !== "offline" && (status === "timeup" || net.state === "ended")) showDone("timeup");
        return;
      }
    }
    if (c.phase === "ended" || status === "timeup") {
      if (exam()) finish("time"); else showDone("ended");
      return;
    }
    if (c.phase === "lobby" || !exam()) { if (ui) ui.destroy(); showLobby(); return; }
    if (ui) { ui.tick(); return; }
    if (!practice) guard.start();
    buildExam();
  }

  function boot() {
    app = document.getElementById("app");
    if (Exam.unsupported) return; // support.js has explained why
    backHold = D.holdBack(onBack);
    awake = D.keepAwake();
    practice = document.body.dataset.mode === "practice";
    prefs = U.store.get("exam-room:prefs", {}) || {};
    if (prefs.look && prefs.look !== "light") document.documentElement.dataset.look = prefs.look;
    if (prefs.size) document.documentElement.style.setProperty("--read-scale", prefs.size);
    var data = document.getElementById("exam-data");
    if (data) { try { bundled = JSON.parse(data.textContent); } catch (e) { bundled = null; } }
    T = practice ? Exam.transport.local(bundled || undefined) : Exam.transport.server();
    guard = Exam.guard.create({
      onEvent: function (e) { T.event(e); },
      enabled: function () { var p = clock().phase; return !finishing && (p === "reading" || p === "writing"); }
    });
    ["fullscreenchange", "webkitfullscreenchange"].forEach(function (n) { document.addEventListener(n, onFullChange); });
    window.addEventListener("resize", drawLobbyChecks);
    var first = practice ? showPapers : showJoin;
    T.resume().then(function (v) { if (v) begin(v); else first(); }).catch(function (e) {
      if (!practice && e.code === "offline") showUnreachable(e.message);
      else { if (window.console) console.error(e); first(); }
    });
  }

  Exam.student = { boot: boot };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();

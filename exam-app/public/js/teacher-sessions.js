/* Teacher side: sessions list, live monitor, marking, printing. */
(function () {
  "use strict";
  var Exam = window.Exam = window.Exam || {};
  var U = Exam.util;
  var el = U.el;
  var POLL_MS = 3000;
  var LIST_POLL_MS = 10000;
  var PERCENTS = [0, 10, 25, 50, 100];

  // ---------- small helpers ----------

  function api(method, url, body) { return Exam.teacher.api(method, url, body); }
  function enc(s) { return encodeURIComponent(s); }
  function sessionUrl(id) { return "/api/teacher/sessions/" + enc(id); }
  function studentUrl(id, sid) { return sessionUrl(id) + "/students/" + enc(sid); }

  // Only touch the DOM when something changed, so selections and focus survive polling.
  function setText(node, text) {
    text = text == null ? "" : String(text);
    if (node.textContent !== text) node.textContent = text;
  }
  function show(node, on) { if (node.hidden === !!on) node.hidden = !on; }
  function setClass(node, name, on) { node.classList.toggle(name, !!on); }

  function ms(t) { return t == null ? null : typeof t === "number" ? t : Date.parse(t); }
  function two(n) { return n < 10 ? "0" + n : String(n); }
  function timeOf(t, seconds) {
    if (t == null) return "";
    var d = new Date(ms(t));
    return two(d.getHours()) + ":" + two(d.getMinutes()) + (seconds ? ":" + two(d.getSeconds()) : "");
  }
  function dateOf(t) {
    if (t == null) return "";
    return new Date(ms(t)).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }
  function span(milli) {
    var s = Math.max(0, Math.round(milli / 1000));
    if (s < 60) return s + " s";
    var m = Math.floor(s / 60);
    if (m < 60) return m + " min" + (s % 60 ? " " + (s % 60) + " s" : "");
    return Math.floor(m / 60) + " h" + (m % 60 ? " " + (m % 60) + " min" : "");
  }
  // Rougher than span: used for things that tick, where seconds are noise.
  function ago(milli) {
    var m = Math.floor(milli / 60000);
    if (m < 1) return "under 1 min";
    if (m < 60) return m + " min";
    return m < 1440 ? Math.floor(m / 60) + " h" : Math.floor(m / 1440) + " d";
  }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many || one + "s"); }
  function num(n) { return String(Math.round(n * 100) / 100); }
  function message(err) { return (err && err.message) || "Something went wrong. Try again."; }
  function fail(err) { if (!err || err.status !== 401) U.toast(message(err), { kind: "error" }); }

  function button(label, onclick, cls) {
    return el("button", { type: "button", class: "btn" + (cls ? " " + cls : ""), text: label, onclick: onclick });
  }

  // Keeps `parent`'s children in the order of `items`, reusing nodes. Existing nodes are only moved when
  // the order really changed, because moving a node drops its focus and closes an open select.
  function keyed(parent, cache, items, make, update) {
    var seen = {};
    items.forEach(function (it) { seen[it.id] = true; });
    Object.keys(cache).forEach(function (id) {
      if (!seen[id]) { cache[id].node.remove(); delete cache[id]; }
    });
    var cursor = parent.firstElementChild;
    items.forEach(function (it) {
      var row = cache[it.id] || (cache[it.id] = make(it));
      update(row, it);
      if (row.node === cursor) cursor = cursor.nextElementSibling;
      else parent.insertBefore(row.node, cursor);
    });
  }

  // ---------- exam and sitting facts ----------

  function dirOf(exam, part) { return (part && part.dir) || exam.dir || "ltr"; }
  function langOf(exam, part) { return (part && part.lang) || exam.lang || "en"; }
  function isChosen(exam, part, chosen) { return !exam.choose || (chosen || []).indexOf(part.id) >= 0; }
  function eachQuestion(exam, fn) {
    var n = 0;
    exam.parts.forEach(function (p) { p.questions.forEach(function (q) { fn(q, p, ++n); }); });
  }
  function partName(exam, id) {
    var p = exam.parts.filter(function (x) { return x.id === id; })[0];
    return p ? p.title || "Part " + (exam.parts.indexOf(p) + 1) : "";
  }
  function answerOf(sitting, qid) {
    var a = sitting.work && sitting.work.answers;
    return a ? a[qid] : undefined;
  }
  function hasAnswer(v) { return typeof v === "number" || (typeof v === "string" && v.trim() !== ""); }
  function markOf(sitting, qid) { return (sitting.marks && sitting.marks[qid]) || {}; }
  function hasScore(m) { return typeof m.score === "number"; }
  function resultOf(session, sitting) {
    var r = Exam.grades.paper(session.exam, sitting.work && sitting.work.chosen, sitting.marks);
    r.grade = Exam.grades.grade(session.scale, r);
    return r;
  }
  function numbered(exam) { var n = 0; eachQuestion(exam, function () { n++; }); return n > 1; }
  function lateText(late) {
    return "Work was still arriving " + span(late.byMs) + " after time ended";
  }

  // Minutes that must be added to one student so that they get `extra` minutes from now. When their time ran out
  // a while ago, that stretch has to be covered first.
  function minutesFromNow(session, sitting, extra, serverNow) {
    if (!session.startedAt) return extra;
    var elapsed = (ms(session.pausedAt) || serverNow) - ms(session.startedAt) - (session.pausedMs || 0);
    var exam = session.exam;
    var total = ((exam.readingMinutes || 0) + exam.minutes * (1 + (sitting.extraPercent || 0) / 100) +
      (session.addMinutes || 0) + (sitting.addMinutes || 0)) * 60000;
    return extra + Math.max(0, Math.ceil((elapsed - total) / 60000));
  }

  // ---------- activity log ----------

  function seconds(detail) {
    if (detail == null) return null;
    if (typeof detail === "object") detail = detail.seconds != null ? detail.seconds : detail.ms != null ? detail.ms / 1000 : null;
    var m = /\d+(\.\d+)?/.exec(String(detail == null ? "" : detail));
    return m ? Number(m[0]) : null;
  }
  function detailText(d) {
    if (d == null || d === "") return "";
    return typeof d === "object" ? JSON.stringify(d) : String(d);
  }
  var EVENTS = {
    fullscreen_exit: "Left full screen",
    fullscreen_enter: "Went back to full screen",
    offline: "Lost the connection",
    online: "Connection came back",
    devtools_key: "Pressed a browser tools shortcut, which was blocked where possible",
    print_blocked: "Tried to print",
    screen_shared: "Had another app beside the exam (split screen)",
    long_insert: "A long passage arrived in one step. Dictation, handwriting or a keyboard's own clipboard can do this",
    extra_work_kept: "Other writing was kept, and the main answers were not changed",
    joined: "Joined the session",
    resumed: "Rejoined the session",
    rejoined: "Rejoined the session",
    released: "Teacher let them back in",
    reopened: "Teacher reopened the submission",
    submitted: "Submitted",
    timeup: "Time ran out",
    late: "Work arrived after time ended",
    reload: "Reloaded the page"
  };
  var REASONS = {
    before_late: "before the late work", submitted: "submitted", old_device: "from the previous device", after_submit: "arrived after submitting"
  };
  // Returns [{t, text, extra}], newest first. A "left" followed by a "returned" becomes one line.
  function describeEvents(events) {
    var out = [];
    var away = null;
    (events || []).slice().sort(function (a, b) { return ms(a.t) - ms(b.t); }).forEach(function (e) {
      if (/^(highlight|note)/.test(e.type)) return; // ordinary use of the paper
      var extra = detailText(e.detail);
      if (e.type === "left_window") {
        away = { t: e.t, text: "Left the window, no return recorded" };
        out.push(away);
      } else if (e.type === "returned") {
        var s = seconds(e.detail);
        if (s == null && away) s = (ms(e.t) - ms(away.t)) / 1000;
        var text = s == null ? "Came back to the window" : "Left the window for " + span(s * 1000);
        if (away) away.text = text; else out.push({ t: e.t, text: text });
        away = null;
      } else if (e.type === "paste_blocked") {
        out.push({ t: e.t, text: "Pasting from outside was blocked", extra: extra });
      } else if (e.type === "drop_blocked") {
        out.push({ t: e.t, text: "Dragging in text from outside was blocked", extra: extra });
      } else if (EVENTS[e.type]) {
        out.push({ t: e.t, text: EVENTS[e.type], extra: extra });
      } else {
        var words = String(e.type || "event").replace(/_/g, " ");
        out.push({ t: e.t, text: words.charAt(0).toUpperCase() + words.slice(1), extra: extra });
      }
    });
    return out.reverse();
  }

  // ---------- shared actions ----------

  function confirmDeleteSession(s, count) {
    return U.dialog({
      title: "Delete this session?",
      body: "\u201c" + s.title + "\u201d will be deleted with " +
        (count ? "the answers, marks and history of " + plural(count, "student") : "its code") +
        ". This cannot be undone. Print it or download the CSV first if you need a record.",
      actions: [{ label: "Keep it", value: null }, { label: "Delete session", value: "yes", danger: true }]
    }).then(function (v) {
      if (v !== "yes") return false;
      return api("DELETE", sessionUrl(s.id)).then(function () {
        U.toast("Session deleted");
        return true;
      });
    });
  }

  function stateLabel(state) {
    return { lobby: "Not started", running: "Running", paused: "Paused", ended: "Ended" }[state] || state;
  }

  // ---------- sessions list ----------

  var listView = null;

  function renderList(root) {
    leaveList();
    var V = listView = { alive: true, timer: 0, rows: {} };
    var select = el("select", { id: "mo-new-exam", required: "" }, el("option", { value: "", text: "Loading papers" }));
    var title = el("input", { id: "mo-new-title", type: "text", maxlength: "120", autocomplete: "off", placeholder: "Same as the paper" });
    var create = el("button", { type: "submit", class: "btn primary", text: "Create session" });
    var formError = el("p", { class: "mo-error", role: "alert", hidden: "" });
    var form = el("form", { class: "mo-new", novalidate: true, onsubmit: submit },
      el("div", { class: "field mo-grow" }, el("label", { for: "mo-new-exam", text: "Paper" }), select),
      el("div", { class: "field mo-grow" }, el("label", { for: "mo-new-title", text: "Session name, for example the class" }), title),
      create, formError);
    var tbody = el("tbody");
    var table = el("table", { class: "mo-table mo-list", hidden: "" },
      el("thead", {}, el("tr", {}, ["Session", "Code", "State", "Students", "Created"].map(function (h) {
        return el("th", { scope: "col", text: h });
      }), el("th", { scope: "col" }, el("span", { class: "sr-only", text: "Actions" })))), tbody);
    var note = el("p", { class: "mo-note", text: "Loading sessions" });

    root.replaceChildren(el("div", { class: "mo-page" },
      el("h1", { class: "mo-h1", text: "Exam sessions" }),
      el("section", { class: "mo-section", "aria-label": "New session" },
        el("h2", { class: "mo-h2", text: "New session" }), form,
        el("p", { class: "mo-note", text: "Students join with a code. They do not see the paper until you start the exam. Later edits to the paper do not change a session you have already created." })),
      el("section", { class: "mo-section", "aria-label": "All sessions" },
        el("h2", { class: "mo-h2", text: "All sessions" }), note, table)));

    api("GET", "/api/teacher/exams").then(function (exams) {
      if (!V.alive) return;
      var wanted = Exam.teacher.pendingExam;
      Exam.teacher.pendingExam = null;
      select.replaceChildren(el("option", { value: "", text: exams.length ? "Choose a paper" : "No papers yet" }));
      exams.forEach(function (x) {
        select.append(el("option", { value: x.id, text: x.title + " (" + x.minutes + " min" + (x.readingMinutes ? " + " + x.readingMinutes + " reading" : "") + ")" }));
      });
      if (wanted && exams.some(function (x) { return x.id === wanted; })) {
        select.value = wanted;
        title.focus();
      }
    }).catch(fail);

    function submit(ev) {
      ev.preventDefault();
      if (!select.value) { setText(formError, "Choose a paper first."); show(formError, true); select.focus(); return; }
      show(formError, false);
      create.disabled = true;
      var body = { examId: select.value };
      if (title.value.trim()) body.title = title.value.trim();
      api("POST", "/api/teacher/sessions", body).then(function (s) {
        location.hash = "#session/" + ((s.session && s.session.id) || s.id);
      }).catch(function (err) {
        create.disabled = false;
        setText(formError, message(err));
        show(formError, true);
      });
    }

    function make(s) {
      var r = { refs: {} };
      var x = r.refs;
      x.link = el("a", { href: "#session/" + enc(s.id), class: "mo-namelink" });
      x.exam = el("span", { class: "mo-sub" });
      x.code = el("span", { class: "mo-code-small" });
      x.state = el("span", { class: "mo-state" });
      x.count = el("td");
      r.node = el("tr", {},
        el("th", { scope: "row" }, x.link, x.exam), el("td", {}, x.code), el("td", {}, x.state), x.count,
        el("td", { text: dateOf(s.createdAt) + ", " + timeOf(s.createdAt) }),
        el("td", { class: "mo-end" }, button("Delete", function () {
          confirmDeleteSession(r.data, r.data.count).then(function (done) { if (done) refresh(); }).catch(fail);
        }, "quiet")));
      r.node.querySelector("button").setAttribute("aria-label", "Delete " + s.title);
      return r;
    }
    function update(r, s) {
      r.data = s;
      setText(r.refs.link, s.title);
      setText(r.refs.exam, s.examTitle && s.examTitle !== s.title ? s.examTitle : "");
      setText(r.refs.code, s.state === "ended" ? "" : s.code);
      setText(r.refs.state, s.state === "running" && s.timeOver ? "Time is over" : stateLabel(s.state));
      r.refs.state.dataset.state = s.state;
      setText(r.refs.count, s.count ? s.count + (s.submitted ? ", " + s.submitted + " submitted" : "") : "None yet");
    }
    function refresh() {
      clearTimeout(V.timer);
      return api("GET", "/api/teacher/sessions").then(function (list) {
        if (!V.alive) return;
        list = list.slice().sort(function (a, b) {
          return (a.state === "ended") - (b.state === "ended") || ms(b.createdAt) - ms(a.createdAt);
        });
        keyed(tbody, V.rows, list, make, update);
        show(table, list.length > 0);
        setText(note, list.length ? "" : "No sessions yet. Choose a paper above and create one to get a code.");
        show(note, !list.length);
      }).catch(function (err) {
        if (!V.alive) return;
        setText(note, "Could not load the sessions. " + message(err));
        show(note, true);
      }).then(function () {
        if (V.alive) V.timer = setTimeout(refresh, LIST_POLL_MS);
      });
    }
    refresh();
  }
  function leaveList() {
    if (listView) { listView.alive = false; clearTimeout(listView.timer); listView = null; }
  }

  // ---------- session monitor ----------

  var mon = null;

  function renderSession(root, id) {
    leaveSession();
    var V = mon = {
      id: id, alive: true, timer: 0, ticker: 0, epoch: 0, rows: {}, data: null, at: 0,
      sort: "name", detail: null, joinUrls: [], beam: null, last: 0
    };
    var r = V.refs = {};

    r.title = el("h1", { class: "mo-h1", text: "Loading session" });
    r.paper = el("p", { class: "mo-note" });
    r.problem = el("p", { class: "mo-problem", role: "status", hidden: "" });
    r.code = el("span", { class: "mo-code" });
    r.address = el("span", { class: "mo-address" });
    r.phase = el("span", { class: "mo-phase" });
    r.clock = el("span", { class: "mo-clock" });
    r.clockNote = el("span", { class: "mo-sub" });
    r.start = button("Start exam", askStart, "primary");
    r.pause = button("Pause", function () { act("pause", null, "Paused. The clock has stopped and the papers are covered."); });
    r.resume = button("Resume", function () { act("resume", null, "Resumed"); }, "primary");
    r.add = button("Add 5 minutes", function () { act("add", 5, "Added 5 minutes for everyone"); });
    r.end = button("End exam", askEnd, "danger");
    r.reopen = button("Reopen session", askReopen);
    r.csv = el("a", { class: "btn", href: sessionUrl(id) + "/export.csv", download: "", text: "Download CSV" });
    r.printAll = button("Print all", function () { printAll(r.printAll); });
    r.del = button("Delete session", function () {
      confirmDeleteSession(V.data.session, V.data.students.length).then(function (done) {
        if (done) location.hash = "#sessions";
      }).catch(fail);
    }, "quiet");
    r.summary = el("p", { class: "mo-summary", role: "status" });
    r.sort = el("select", { id: "mo-sort", onchange: function () { V.sort = r.sort.value; paintRows(); } },
      [["name", "Name"], ["number", "Candidate number"], ["activity", "Most activity"], ["marks", "Not marked first"]].map(function (o) {
        return el("option", { value: o[0], text: o[1] });
      }));
    r.tbody = el("tbody");
    r.table = el("table", { class: "mo-table mo-live" },
      el("caption", { class: "sr-only", text: "Students in this session" }),
      el("thead", {}, el("tr", {}, ["Student", "Status", "Working on", "Time left", "Extra time", "Activity", "Marks"].map(function (h) {
        return el("th", { scope: "col", text: h });
      }), el("th", { scope: "col" }, el("span", { class: "sr-only", text: "Actions" })))), r.tbody);
    r.empty = el("p", { class: "mo-empty" });
    r.board = el("section", { class: "mo-section", "aria-label": "Students" },
      el("div", { class: "mo-bar" }, r.summary,
        el("div", { class: "mo-sort" }, el("label", { for: "mo-sort", text: "Sort by" }), r.sort)),
      r.empty, el("div", { class: "mo-scroll" }, r.table));
    r.detail = el("section", { class: "mo-detail", "aria-label": "Student", hidden: "" });
    r.body = el("div", { hidden: "" },
      el("div", { class: "mo-top" },
        el("div", { class: "mo-join" },
          el("span", { class: "mo-label", text: "Code" }), r.code, r.address,
          button("Show code", openBeam, "mo-showcode")),
        el("div", { class: "mo-time" }, r.phase, r.clock, r.clockNote,
          el("div", { class: "mo-controls" }, r.start, r.resume, r.pause, r.add, r.end, r.reopen))),
      r.board, r.detail,
      r.foot = el("div", { class: "mo-foot" }, button("Grade boundaries", function () {
        Exam.gradeBoundaries.open(sessionUrl(id), V.data.session, V.data.students).then(function (done) { if (done) poll(); });
      }), r.printAll, r.csv, r.del));

    root.replaceChildren(el("div", { class: "mo-page" },
      el("a", { class: "mo-back", href: "#sessions", text: "All sessions" }),
      r.title, r.paper, r.problem, r.body));

    // The address the teacher is using is known to work, unless it only works on this machine.
    V.joinUrls = (Exam.teacher.joinUrls || []).slice();
    if (!/^(localhost|127\.|\[::1\])/.test(location.hostname)) {
      V.joinUrls = [location.origin].concat(V.joinUrls.filter(function (u) { return u.replace(/\/$/, "") !== location.origin; }));
    }
    if (!V.joinUrls.length) V.joinUrls = [location.origin];
    paintAddress();

    V.ticker = setInterval(tick, 500);
    poll();

    // ----- data -----

    function poll() {
      clearTimeout(V.timer);
      var epoch = V.epoch;
      var startedAt = performance.now();
      return api("GET", sessionUrl(id)).then(function (data) {
        if (!V.alive) return true;
        if (epoch !== V.epoch) return false; // something changed while this was on its way: it is stale
        V.data = data;
        V.at = (startedAt + performance.now()) / 2;
        V.last = Date.now();
        show(r.problem, false);
        paint();
        return refreshDetail().then(function () { return true; });
      }).catch(function (err) {
        if (!V.alive) return true;
        if (err && err.status === 404) {
          setText(r.title, "Session not found");
          setText(r.problem, "This session does not exist any more. It may have been deleted.");
          show(r.problem, true);
          show(r.body, false);
          V.gone = true;
          return true;
        }
        setText(r.problem, V.last ? "No reply from the server. You are seeing how things were at " + timeOf(V.last, true) +
          ". Students can keep writing. Trying again." : "Could not load the session. " + message(err));
        show(r.problem, true);
        return true;
      }).then(function (ok) {
        if (V.alive && !V.gone) {
          clearTimeout(V.timer);
          V.timer = setTimeout(poll, ok ? POLL_MS : 50);
        }
      });
    }
    // Wraps every write so that a poll already in flight cannot paint the old value back.
    function change(promiseFn) {
      V.epoch++;
      return promiseFn().then(function (res) { V.epoch++; return res; }, function (err) { V.epoch++; throw err; });
    }
    function act(action, minutes, done) {
      var body = { action: action };
      if (minutes) body.minutes = minutes;
      setBusy(true);
      return change(function () { return api("POST", sessionUrl(id) + "/action", body); }).then(function () {
        if (done) U.toast(done);
        return poll();
      }).catch(fail).then(function () { setBusy(false); });
    }
    function setBusy(on) {
      [r.start, r.pause, r.resume, r.add, r.end, r.reopen].forEach(function (b) { b.disabled = on; });
    }
    V.change = change;
    V.poll = poll;

    function askStart() {
      var n = V.data.students.length;
      var reading = V.data.session.exam.readingMinutes;
      U.dialog({
        title: "Start the exam?",
        body: (n ? plural(n, "student is", "students are") + " waiting." : "No students have joined yet.") +
          " The paper opens on every screen at once" + (reading ? ", with " + plural(reading, "minute") + " of reading time first" : "") +
          ". Anyone who joins later gets only the time that is left.",
        actions: [{ label: "Not yet", value: null }, { label: "Start exam", value: "yes", primary: true }]
      }).then(function (v) { if (v) act("start"); });
    }
    function askEnd() {
      var n = V.data.students.filter(function (s) { return s.status === "active" && phaseOf(s) !== "ended"; }).length;
      U.dialog({
        title: "End the exam for everyone?",
        body: (n ? plural(n, "student is", "students are") + " still working, including anyone with extra time. " : "Nobody is still working. ") +
          "Writing locks on every screen and the work so far is kept.",
        actions: [{ label: "Keep going", value: null }, { label: "End exam", value: "yes", danger: true }]
      }).then(function (v) { if (v) act("end", null, "Exam ended"); });
    }
    function askReopen() {
      U.dialog({
        title: "Reopen this session?",
        body: "The clock picks up again and students can write if they have time left. You may need to add minutes, and let submitted students back in one by one.",
        actions: [{ label: "Leave it ended", value: null }, { label: "Reopen session", value: "yes", primary: true }]
      }).then(function (v) { if (v) act("reopen", null, "Session reopened"); });
    }

    // ----- painting -----

    function left(clock) {
      if (!clock || clock.remainingMs == null) return 0;
      var moving = !clock.paused && (clock.phase === "reading" || clock.phase === "writing");
      return Math.max(0, clock.remainingMs - (moving ? performance.now() - V.at : 0));
    }
    function serverNow() { return (V.data.clock.serverNow || Date.now()) + performance.now() - V.at; }
    V.serverNow = serverNow;
    function phaseOf(s) { return s.clock ? s.clock.phase : V.data.clock.phase; }
    function phaseText() {
      var s = V.data.session, c = V.data.clock;
      if (s.state === "ended") return "Exam ended";
      if (s.state === "lobby" || c.phase === "lobby") return "Not started";
      if (c.phase === "ended") return "Standard time is over";
      return (c.phase === "reading" ? "Reading time left" : "Writing time left") + (c.paused ? " (paused)" : "");
    }
    function tick() {
      if (!V.data) return;
      var c = V.data.clock, exam = V.data.session.exam;
      var text = V.data.session.state === "ended" || c.phase === "ended" ? "" :
        c.phase === "lobby" ? U.fmtTime(exam.minutes * 60000) : U.fmtTime(left(c));
      setText(r.clock, text);
      setText(r.phase, phaseText());
      Object.keys(V.rows).forEach(function (k) { tickRow(V.rows[k]); });
      if (V.beam) V.beam.tick(text);
      if (V.detail) V.detail.tick();
    }
    V.left = left;
    V.phaseOf = phaseOf;

    function paint() {
      var s = V.data.session, list = V.data.students, c = V.data.clock;
      show(r.body, true);
      setText(r.title, s.title);
      setText(r.paper, (s.exam.title !== s.title ? "\u2068" + s.exam.title + "\u2069, " : "") + plural(s.exam.minutes, "minute") +
        (s.exam.readingMinutes ? " after " + s.exam.readingMinutes + " min reading" : "") +
        (s.addMinutes ? ", " + s.addMinutes + " min added" : "") + (s.startedAt ? ", started " + timeOf(s.startedAt) : ""));
      setText(r.code, s.code);
      show(r.start, s.state === "lobby");
      show(r.pause, s.state === "running");
      show(r.resume, s.state === "paused");
      show(r.add, s.state === "running" || s.state === "paused");
      show(r.end, s.state === "running" || s.state === "paused");
      show(r.reopen, s.state === "ended");
      setClass(r.body, "mo-ended", s.state === "ended");
      var withTime = list.filter(function (x) { return x.status === "active" && phaseOf(x) === "writing"; }).length;
      setText(r.clockNote, s.state !== "ended" && c.phase === "ended" && withTime ?
        plural(withTime, "student still has", "students still have") + " extra time" : "");

      var online = list.filter(function (x) { return x.online; }).length;
      var done = list.filter(function (x) { return x.status === "submitted"; }).length;
      var bits = [plural(list.length, "student")];
      if (list.length && s.state !== "ended") bits.push(online + " online");
      if (done) bits.push(done + " submitted");
      setText(r.summary, bits.join(", "));
      setText(r.empty, s.state === "ended" ? "Nobody joined this session." : "Nobody has joined yet. Students appear here as soon as they enter the code.");
      show(r.empty, !list.length);
      show(r.table, list.length);
      r.printAll.disabled = !list.length;
      paintRows();
      tick();
      if (V.beam) V.beam.paint();
    }
    function byName(a, b) { return String(a.name).localeCompare(String(b.name)) || String(a.id).localeCompare(String(b.id)); }
    function ordered() {
      return V.data.students.slice().sort(function (a, b) {
        var d = 0;
        if (V.sort === "number") d = String(a.number).localeCompare(String(b.number), undefined, { numeric: true });
        if (V.sort === "activity") d = (b.flagCount || 0) - (a.flagCount || 0);
        if (V.sort === "marks") d = (a.marksTotal != null) - (b.marksTotal != null);
        return d || byName(a, b);
      });
    }
    V.ordered = ordered;
    function paintRows() {
      if (V.data) keyed(r.tbody, V.rows, ordered(), makeRow, updateRow);
    }

    function makeRow(s) {
      var row = { refs: {}, data: s, saving: 0 };
      var x = row.refs;
      x.name = el("button", { type: "button", class: "mo-namelink", onclick: function () { openDetail(s.id); } });
      x.number = el("span", { class: "mo-sub" });
      x.late = el("span", { class: "mo-late" });
      x.status = el("span", { class: "mo-status" });
      x.saved = el("span", { class: "mo-sub" });
      x.on = el("span");
      x.words = el("span", { class: "mo-sub" });
      x.left = el("td", { class: "mo-num" });
      x.extra = percentSelect(function (v) { return setPercent(row, v); });
      x.extraMin = el("span", { class: "mo-sub" });
      x.activity = el("button", { type: "button", class: "mo-count", onclick: function () { openDetail(s.id, "activity"); } });
      x.marks = el("td", { class: "mo-num" });
      x.back = button("Let back in", function () { letBackIn(row.data); }, "quiet mo-small");
      x.waiting = el("span", { class: "mo-sub" });
      row.node = el("tr", {},
        el("th", { scope: "row" }, x.name, x.number, x.late),
        el("td", {}, x.status, x.saved), el("td", {}, x.on, x.words), x.left,
        el("td", {}, x.extra, x.extraMin), el("td", {}, x.activity), x.marks,
        el("td", { class: "mo-end" }, x.back, x.waiting));
      return row;
    }
    function statusText(s) {
      var st = V.data.session.state;
      if (s.status === "submitted") return "Submitted" + (s.submittedAt ? " " + timeOf(s.submittedAt) : "");
      if (s.status === "timeup") return "Time up";
      if (st === "ended") return "Exam ended";
      if (!s.online) return "Offline " + (s.lastSeen ? ago((V.data.clock.serverNow || Date.now()) - ms(s.lastSeen)) : "");
      if (st === "lobby") return "Waiting";
      return st === "paused" ? "Paused" : phaseOf(s) === "reading" ? "Reading" : phaseOf(s) === "ended" ? "Time up" : "Writing";
    }
    function dotOf(s) {
      if (s.status !== "active" || V.data.session.state === "ended") return "done";
      return s.online ? "on" : "off";
    }
    V.statusText = statusText;
    V.dotOf = dotOf;

    function updateRow(row, s) {
      var x = row.refs, exam = V.data.session.exam;
      row.data = s;
      setText(x.name, s.name || "No name");
      setText(x.number, s.number);
      setText(x.late, s.late ? "Late by " + span(s.late.byMs) : "");
      x.late.title = s.late ? lateText(s.late) : "";
      show(x.late, !!s.late);
      setText(x.status, statusText(s));
      x.status.dataset.dot = dotOf(s);
      setText(x.saved, s.lastSaved ? "Saved " + timeOf(s.lastSaved) : "");
      var words = s.words || {}, total = 0, tip = [], many = numbered(exam);
      eachQuestion(exam, function (q, p, n) {
        if (q.type === "mc") return;
        total += words[q.id] || 0;
        if (many) tip.push("Question " + n + ": " + (words[q.id] || 0));
      });
      var chosen = exam.choose ? (s.chosen || []).map(function (pid) { return partName(exam, pid); }).filter(Boolean).join(", ") : "";
      var onPart = V.data.session.state === "lobby" ? "" : exam.choose ? (chosen || "Not chosen yet") : partName(exam, s.current || exam.parts[0].id);
      setText(x.on, onPart);
      setText(x.words, V.data.session.state === "lobby" ? "" : plural(total, "word"));
      x.words.title = tip.join("\n");
      if (!row.saving) setPercentValue(x.extra, s.extraPercent || 0);
      x.extra.setAttribute("aria-label", "Extra time for " + s.name);
      setText(x.extraMin, s.addMinutes ? "and " + s.addMinutes + " min" : "");
      setText(x.activity, s.flagCount ? String(s.flagCount) : "None");
      x.activity.disabled = !s.flagCount;
      x.activity.setAttribute("aria-label", plural(s.flagCount || 0, "activity entry", "activity entries") + " for " + s.name);
      setText(x.marks, Exam.gradeBoundaries.text(s.result));
      x.marks.title = s.marksTotal == null ? "" : Exam.gradeBoundaries.reason(s.result);
      show(x.back, V.data.session.state !== "ended" && !s.released);
      x.back.setAttribute("aria-label", "Let " + s.name + " back in");
      setText(x.waiting, s.released && V.data.session.state !== "ended" ? "Can rejoin now" : "");
      tickRow(row);
    }
    function tickRow(row) {
      var s = row.data;
      var on = s.status === "active" && s.clock && (s.clock.phase === "reading" || s.clock.phase === "writing") && V.data.session.state !== "ended";
      setText(row.refs.left, on ? U.fmtTime(left(s.clock)) : "");
    }
    function setPercent(row, value) {
      row.saving++;
      return change(function () { return api("PATCH", studentUrl(id, row.data.id), { extraPercent: value }); }).then(function (now) {
        row.saving--;
        row.data.extraPercent = value;
        U.toast((value ? row.data.name + " now has " + value + "% extra time" : row.data.name + " has no extra time now") + timeLeftText(now));
        poll();
      }).catch(function (err) {
        row.saving--;
        setPercentValue(row.refs.extra, row.data.extraPercent || 0);
        fail(err);
      });
    }

    function letBackIn(s) {
      var finished = s.status !== "active";
      var overtime = phaseOf(s) === "ended";
      var minutes = el("input", { id: "mo-back-min", type: "number", min: "0", max: "240", step: "1", value: overtime ? "5" : "0", inputmode: "numeric" });
      var body = el("div", { class: "mo-ask" },
        el("p", { text: s.name + " can join again with the same code and candidate number, on this device or another. Their saved work comes back, and any other device they were using is signed out." }),
        finished ? el("p", { text: s.status === "submitted" ? "They have already submitted. This reopens their work, but their device has signed out, so they must join again with the code to continue." : "Their time ran out. They can only write if you give them more minutes." }) : null,
        finished || overtime ? el("div", { class: "field" }, el("label", { for: "mo-back-min", text: "Extra minutes for this student, counted from now if their time is over" }), minutes) : null);
      return U.dialog({
        title: "Let " + s.name + " back in?", body: body,
        actions: [{ label: "Cancel", value: null }, { label: "Let back in", value: "yes", primary: true }]
      }).then(function (v) {
        if (!v) return;
        var patch = { released: true };
        if (finished) patch.status = "active";
        var extra = Math.round(Number(minutes.value));
        if (extra > 0) patch.addMinutes = (s.addMinutes || 0) + minutesFromNow(V.data.session, s, extra, serverNow());
        return change(function () { return api("PATCH", studentUrl(id, s.id), patch); }).then(function (now) {
          U.toast(s.name + " can join again with the code" + timeLeftText(now));
          return poll();
        });
      }).catch(fail);
    }
    V.letBackIn = letBackIn;

    // ----- address and projector view -----

    function address() {
      var saved = U.store.get("exam-room:address");
      return V.joinUrls.indexOf(saved) >= 0 ? saved : V.joinUrls[0] || location.origin;
    }
    function paintAddress() {
      setText(r.address, "at " + address());
      if (V.beam) V.beam.paint();
    }
    function openBeam() {
      var back = document.activeElement;
      var x = {
        where: el("p", { class: "mo-beam-where" }), code: el("p", { class: "mo-beam-code", dir: "ltr" }),
        phase: el("p", { class: "mo-beam-phase" }), clock: el("p", { class: "mo-beam-clock" }),
        count: el("p", { class: "mo-beam-count" }), title: el("p", { class: "mo-beam-title" })
      };
      var pick = el("select", { "aria-label": "Address to show", onchange: function () {
        U.store.set("exam-room:address", pick.value);
        paintAddress();
      } });
      var dlg = el("dialog", { class: "mo-beam", "aria-label": "Join code" },
        el("div", { class: "mo-beam-bar" }, x.title, pick, button("Close", function () { dlg.close(); })),
        el("div", { class: "mo-beam-main" }, x.where, x.code, el("div", { class: "mo-beam-time" }, x.phase, x.clock)), x.count);
      V.beam = {
        close: function () { dlg.close(); },
        tick: function (text) {
          var running = V.data.clock.phase !== "lobby";
          setClass(dlg, "mo-beam-running", running);
          setText(x.phase, running ? phaseText() : "");
          setText(x.clock, running ? text : "");
        },
        paint: function () {
          var s = V.data.session;
          setText(x.title, s.title);
          setText(x.where, "Go to " + address());
          // Read out letter by letter, and split in two so it is easier to copy from the back of a room.
          var code = s.code || "";
          if (x.code.textContent !== code) x.code.replaceChildren(el("span", { text: code.slice(0, 3) }), el("span", { text: code.slice(3) }));
          x.code.setAttribute("aria-label", code.split("").join(" "));
          show(x.code, s.state !== "ended");
          show(x.where, s.state !== "ended");
          setText(x.count, plural(V.data.students.length, "student has", "students have") + " joined");
          if (pick.options.length !== V.joinUrls.length) {
            pick.replaceChildren.apply(pick, V.joinUrls.map(function (u) { return el("option", { value: u, text: u }); }));
          }
          pick.value = address();
          show(pick, V.joinUrls.length > 1);
        }
      };
      dlg.addEventListener("close", function () {
        V.beam = null;
        if (document.fullscreenElement === dlg) document.exitFullscreen().catch(function () {});
        dlg.remove();
        if (back && back.focus) back.focus();
      });
      dlg.addEventListener("fullscreenchange", function () { if (!document.fullscreenElement && dlg.open) dlg.close(); });
      document.body.append(dlg);
      if (dlg.showModal) dlg.showModal();
      else { // Safari before 15.4
        dlg.setAttribute("open", "");
        dlg.close = function () { dlg.removeAttribute("open"); dlg.dispatchEvent(new Event("close")); };
      }
      V.beam.paint();
      tick();
      if (dlg.requestFullscreen) dlg.requestFullscreen().catch(function () {});
    }

    // ----- switching between table and one student -----

    function openDetail(sid, where) {
      var y = window.scrollY;
      closeDetail(true);
      if (V.boardY == null) V.boardY = y;
      show(r.board, false);
      show(r.foot, false);
      show(r.detail, true);
      V.detail = createDetail(V, sid, r.detail, where, leaveFor(closeDetail), leaveFor(openDetail));
    }
    // Unsaved marks go first; if one cannot be saved the teacher decides.
    function leaveFor(fn) {
      return function (arg, force) {
        if (force === "force") { fn(arg); return; }
        V.detail.settle().then(function (ok) { if (ok && V.alive) fn(arg); });
      };
    }
    function closeDetail(keep) {
      if (!V.detail) return;
      var sid = V.detail.sid;
      V.detail.destroy();
      V.detail = null;
      if (keep === true) return;
      r.detail.replaceChildren();
      show(r.detail, false);
      show(r.board, true);
      show(r.foot, true);
      window.scrollTo(0, V.boardY || 0);
      V.boardY = null;
      if (V.rows[sid]) V.rows[sid].refs.name.focus({ preventScroll: true });
    }
    function refreshDetail() { return V.detail ? V.detail.refresh() : Promise.resolve(); }

    function printAll(btn) {
      btn.disabled = true;
      api("GET", sessionUrl(id) + "/all").then(function (all) {
        var list = Array.isArray(all) ? all : all.students || all.sittings || [];
        return printSittings(V.data.session, list.slice().sort(byName));
      }).catch(fail).then(function () { btn.disabled = false; });
    }
  }

  function leaveSession() {
    if (!mon) return;
    var V = mon;
    mon = null;
    if (V.detail) V.detail.destroy();
    if (V.beam) V.beam.close();
    V.alive = false;
    clearTimeout(V.timer);
    clearInterval(V.ticker);
  }

  // The server's answer to a change says how much time the student really has.
  function timeLeftText(sitting) {
    var c = sitting && sitting.clock;
    if (!c || c.phase === "lobby") return "";
    if (c.phase === "ended") return ". Their time is over, so they cannot write until you add minutes";
    return c.phase === "writing" ? ". Time left: " + U.fmtTime(c.remainingMs) : "";
  }

  function percentSelect(onpick) {
    return el("select", { class: "mo-extra", onchange: function () { onpick(Number(this.value)); } },
      PERCENTS.map(function (p) { return el("option", { value: String(p), text: p ? p + "%" : "None" }); }));
  }
  function setPercentValue(sel, p) {
    var v = String(p);
    if (sel.value === v) return;
    if (!Array.prototype.some.call(sel.options, function (o) { return o.value === v; })) sel.append(el("option", { value: v, text: v + "%" }));
    sel.value = v;
  }

  // ---------- one student: answers, marks, log, history ----------

  function createDetail(V, sid, host, where, close, open) {
    var D = { sid: sid };
    var session = V.data.session, exam = session.exam;
    var x = {}, qs = {}, alive = true, sitting = null, built = false;

    x.name = el("h2", { class: "mo-h1", tabindex: "-1" });
    x.number = el("span", { class: "mo-sub" });
    x.status = el("span", { class: "mo-status" });
    x.left = el("span", { class: "mo-num" });
    x.late = el("p", { class: "mo-lateband", hidden: "" });
    x.total = el("span", { class: "mo-total" });
    x.why = el("p", { class: "mo-note" });
    x.extra = percentSelect(function (v) { patch({ extraPercent: v }, v ? "Extra time is now " + v + "%" : "Extra time removed"); });
    x.extra.id = "mo-d-extra";
    x.mins = el("span", { class: "mo-minutes" });
    x.back = button("Let back in", function () { var s = row(); if (s) V.letBackIn(s); });
    x.waiting = el("span", { class: "mo-sub" });
    x.mcAll = button("Mark multiple choice", markChoices);
    x.print = button("Print", function () { flush().then(function () { return printSittings(session, [sitting]); }).catch(fail); });
    x.answers = el("div");
    x.notes = el("div");
    x.logNote = el("p", { class: "mo-note", text: "These entries are things to ask about, not proof of cheating. A notification, a lost connection or a stray key press can cause them." });
    x.log = el("ol", { class: "mo-log", tabindex: "0", "aria-label": "Activity log" });
    x.logEmpty = el("p", { class: "mo-note", text: "Nothing recorded." });
    x.history = el("div", { class: "mo-history" });
    x.logSection = el("section", { class: "mo-section" }, el("h3", { class: "mo-h2", text: "Activity", tabindex: "-1" }), x.logNote, x.logEmpty, x.log);

    host.replaceChildren(
      el("div", { class: "mo-bar" }, button("Back to all students", function () { close(); }), nav()),
      el("div", { class: "mo-who" },
        el("div", {}, x.name, x.number, el("span", { class: "mo-whostatus" }, x.status, x.left)), x.total),
      x.why, x.late,
      el("div", { class: "mo-tools" },
        el("label", { for: "mo-d-extra", text: "Extra time" }), x.extra,
        x.mins, button("Add 5 minutes for this student", function () {
          patch({ addMinutes: (sitting.addMinutes || 0) + minutesFromNow(V.data.session, sitting, 5, V.serverNow()) }, "Added 5 minutes for " + sitting.name);
        }), x.back, x.waiting, x.mcAll, x.print,
        button("Edit name", editName), button("Remove student", remove, "quiet")),
      x.answers, x.notes, x.logSection,
      el("section", { class: "mo-section" }, el("h3", { class: "mo-h2", text: "Earlier versions" }),
        el("p", { class: "mo-note", text: "A copy of the answers is kept about once a minute while the student writes." }), x.history,
        button("Show earlier versions", loadHistory)),
      el("div", { class: "mo-bar mo-bottom" }, el("span"), nav()));
    x.histButton = x.history.nextElementSibling;
    setText(x.name, (row() || {}).name || "");
    window.scrollTo(0, Math.max(0, host.getBoundingClientRect().top + window.scrollY - 16));
    x.name.focus({ preventScroll: true });
    load();

    function row() { return V.data.students.filter(function (s) { return s.id === sid; })[0]; }
    function nav() {
      var list = V.ordered(), i = list.findIndex(function (s) { return s.id === sid; });
      var prev = button("Previous student", function () { open(list[i - 1].id); });
      var next = button("Next student", function () { open(list[i + 1].id); });
      prev.disabled = i <= 0;
      next.disabled = i < 0 || i >= list.length - 1;
      return el("div", { class: "mo-nav" }, el("span", { class: "mo-note", text: i + 1 + " of " + list.length }), prev, next);
    }
    function load() {
      var epoch = V.epoch;
      return api("GET", studentUrl(V.id, sid)).then(function (s) {
        if (!alive || (built && epoch !== V.epoch)) return;
        sitting = s.sitting || s;
        if (!built) build();
        paint();
      }).catch(function (err) {
        if (!alive) return;
        if (err && err.status === 404) { U.toast("That student is no longer in the session"); close(null, "force"); }
        else if (!built) { x.answers.replaceChildren(el("p", { class: "mo-problem", text: "Could not load the answers. " + message(err) + " Trying again." })); }
      });
    }
    function patch(body, done) {
      return V.change(function () { return api("PATCH", studentUrl(V.id, sid), body); }).then(function (now) {
        var timed = body.addMinutes != null || body.extraPercent != null;
        if (done) U.toast(done + (timed ? timeLeftText(now) : ""));
        return V.poll();
      }).catch(function (err) { fail(err); if (alive && built) paint(); });
    }

    // ----- answers and marks -----

    function build() {
      built = true;
      var many = numbered(exam), anyMc = false;
      x.answers.replaceChildren();
      eachQuestion(exam, function (q, p, n) {
        if (q === p.questions[0]) startPart(p);
        var dir = dirOf(exam, p), lang = langOf(exam, p);
        var f = qs[q.id] = { q: q, part: p, dirty: false, seq: 0 };
        f.prompt = el("div", { class: "mo-prompt", dir: dir, lang: lang }, Exam.markup.render(q.prompt || "", { lang: lang, dir: dir }));
        f.answer = q.type === "mc" ? el("ol", { class: "mo-options", dir: dir, lang: lang }) : el("div", { class: "mo-answer", dir: dir, lang: lang });
        f.count = el("p", { class: "mo-sub" });
        var sId = "mo-score-" + n, cId = "mo-comment-" + n;
        f.score = el("input", { id: sId, type: "text", inputmode: "decimal", autocomplete: "off", class: "mo-score", "aria-describedby": sId + "-state" });
        f.comment = el("textarea", { id: cId, rows: "3", dir: "auto", maxlength: "5000" });
        f.state = el("span", { id: sId + "-state", class: "mo-savestate", role: "status" });
        if (q.criteria) {
          f.given = {};
          f.criteria = Exam.criteria.inputs(q.criteria, f.given, function () {
            touched(f);
            f.sum.textContent = sumText(f);
            clearTimeout(f.timer);
            f.timer = setTimeout(function () { save(f); }, 600);
          }, { lang: lang });
          f.sum = el("p", { class: "mo-sum" });
        }
        [f.score, f.comment].forEach(function (input) {
          input.addEventListener("input", function () { touched(f); });
          input.addEventListener("blur", function () { save(f); });
        });
        f.score.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); save(f); } });
        if (q.type === "mc") anyMc = true;
        x.answers.append(f.node = el("article", { class: "mo-question" },
          el("div", { class: "mo-qmain" },
            p.title === "Question " + n ? null : el("h4", { class: "mo-label", text: many ? "Question " + n : "Question" }), f.prompt,
            el("h4", { class: "mo-label", text: "Answer" }), f.answer, f.count),
          el("div", { class: "mo-qmark" },
            f.criteria ? [f.criteria.el, f.sum] : el("div", { class: "field" }, el("label", { for: sId, text: "Mark" }),
              el("div", { class: "mo-scoreline" }, f.score, el("span", { text: "out of " + (q.marks || 0) }))),
            el("div", { class: "field" }, el("label", { for: cId, text: "Comment" }), f.comment), f.state, f.clash = el("div", { class: "mo-clash" }))));
      });
      show(x.mcAll, anyMc);
      if (where === "activity") {
        x.logSection.scrollIntoView();
        x.logSection.querySelector("h3").focus({ preventScroll: true });
      }
    }
    function startPart(p) {
      var label = el("span", { class: "mo-chosen" });
      x.answers.append(el("div", { class: "mo-part" },
        el("h3", { class: "mo-h2", text: p.title || "Part " + (exam.parts.indexOf(p) + 1) }), label,
        p.source ? el("details", {}, el("summary", { text: "Source text" }),
          el("div", { class: "mo-source", dir: dirOf(exam, p), lang: langOf(exam, p) }, Exam.markup.render(p.source, { lang: langOf(exam, p), dir: dirOf(exam, p) }))) : null));
      (x.parts = x.parts || {})[p.id] = label;
    }
    function state(f, text, bad) {
      setText(f.state, text);
      setClass(f.state, "mo-bad", bad);
    }
    function touched(f) {
      if (!f.dirty) f.from = f.shown; // what the teacher was looking at, so that the server can tell if it changed since
      f.dirty = true;
      f.seq++;
      if (!f.clash.firstChild) state(f, "Not saved yet");
    }
    function sumText(f) {
      var n = Exam.grades.criteriaTotal(f.q.criteria, f.given), some = Object.keys(f.given);
      if (n !== null) return num(n) + " out of " + f.q.marks;
      if (some.length) return Exam.grades.add(some.map(function (k) { return f.given[k]; })) + " so far, " + plural(f.q.criteria.length - some.length, "criterion", "criteria") + " to go";
      return hasScore(f.shown || {}) ? num(f.shown.score) + " out of " + f.q.marks + ", given as one mark. Marking by criteria replaces it." : "Not marked, out of " + f.q.marks;
    }
    // The other teacher's version is shown and this teacher decides. Nothing is overwritten unseen.
    function showClash(f, theirs) {
      function pick(label, fn) { return button(label, function () { f.clash.replaceChildren(); fn(); }); }
      var parts = f.criteria && theirs.criteria ? f.q.criteria.map(function (c) { return el("li", {}, el("bdi", { text: c.name }), ": " + (theirs.criteria[c.id] == null ? "not marked" : theirs.criteria[c.id])); }) : null;
      f.clash.replaceChildren(
        el("p", { text: "Theirs: " + (hasScore(theirs) ? num(theirs.score) + " out of " + f.q.marks : "no full mark") }),
        parts ? el("ul", {}, parts) : null,
        theirs.comment ? el("p", { class: "mo-theirs", dir: "auto", text: theirs.comment }) : null,
        pick("Use mine", function () { f.from = theirs; save(f); }),
        pick("Use theirs", function () { f.dirty = false; setMark(f, theirs); sitting.marks[f.q.id] = theirs; state(f, ""); paintTotal(); }));
      state(f, "Another teacher changed this mark. Yours is not saved yet.", true);
    }
    function setMark(f, m) {
      f.shown = m;
      if (f.criteria) {
        f.given = Object.assign({}, m.criteria);
        f.criteria.set(f.given);
        setText(f.sum, sumText(f));
      }
      f.score.value = hasScore(m) ? num(m.score) : "";
      f.comment.value = m.comment || "";
    }
    // Returns {score} or {error}
    function readScore(f) {
      // Arabic-Indic digits are normal on an Arabic keyboard.
      var raw = f.score.value.trim().replace(/[\u0660-\u0669]/g, function (c) { return c.charCodeAt(0) - 0x660; }).replace(/[,\u066b]/, ".");
      if (!raw) return { score: null };
      var n = Exam.criteria.parse(raw);
      if (n !== n || n > (f.q.marks || 0)) return { error: "Enter a mark from 0 to " + (f.q.marks || 0) };
      return { score: n };
    }
    function save(f) {
      clearTimeout(f.timer);
      if (!f.dirty || f.clash.firstChild) return Promise.resolve();
      if (f.saving) return f.saving.then(function () { return save(f); }); // one at a time, in order
      var got = f.criteria ? {} : readScore(f);
      f.score.setAttribute("aria-invalid", got.error ? "true" : "false");
      if (got.error) { state(f, got.error, true); return Promise.resolve(); }
      var seq = f.seq, mark = f.criteria ? { criteria: Object.assign({}, f.given), comment: f.comment.value } : { score: got.score, comment: f.comment.value };
      mark.from = f.from || {};
      var body = { marks: {} };
      body.marks[f.q.id] = mark;
      state(f, "Saving");
      return f.saving = V.change(function () { return api("PATCH", studentUrl(V.id, sid), body); }).then(function (now) {
        f.saving = null;
        sitting.marks = now.marks;
        f.from = markOf(now, f.q.id);
        if (f.seq === seq) { f.shown = f.from; if (f.criteria) setText(f.sum, sumText(f)); }
        if (f.seq === seq) { f.dirty = false; state(f, "Saved " + timeOf(Date.now(), true)); }
        paintTotal();
      }).catch(function (err) {
        f.saving = null;
        if (err.code === "mark_changed" && err.data && err.data.mark) { showClash(f, err.data.mark); return; }
        state(f, "Not saved. " + message(err) + " It will be tried again.", true);
        f.retry = true;
      });
    }
    function flush() { return Promise.all(Object.keys(qs).map(function (k) { return save(qs[k]); })); }
    function markChoices() {
      var body = { marks: {} }, n = 0;
      Object.keys(qs).forEach(function (k) {
        var f = qs[k], m = markOf(sitting, k), a = answerOf(sitting, k);
        if (f.q.type !== "mc" || typeof f.q.answer !== "number" || hasScore(m) || f.dirty) return;
        body.marks[k] = { score: a === f.q.answer ? f.q.marks : 0, comment: m.comment || "", auto: true };
        n++;
      });
      if (!n) { U.toast("Every multiple choice question already has a mark"); return; }
      patch(body, "Marked " + plural(n, "multiple choice question"));
    }
    function paintTotal() {
      var r = resultOf(V.data.session, sitting);
      setText(x.total, Exam.gradeBoundaries.text(r) || "Not marked, out of " + r.max);
      setText(x.why, r.total === null ? "" : Exam.gradeBoundaries.reason(r));
    }

    function paint() {
      var s = row() || sitting, work = sitting.work || {};
      setText(x.name, sitting.name);
      setText(x.number, "Candidate number " + sitting.number);
      setText(x.status, V.statusText(s));
      x.status.dataset.dot = V.dotOf(s);
      show(x.late, !!sitting.late);
      if (sitting.late) setText(x.late, lateText(sitting.late) + ", last at " + timeOf(sitting.late.at, true) + "." +
        (sitting.late.lastEditAt ? " The device reports the last edit at " + timeOf(sitting.late.lastEditAt, true) +
          (sitting.late.lastEditAt <= sitting.late.at - sitting.late.byMs ? ", before time ended" : ", after time ended") + "." : "") +
        " The version from before is kept under earlier versions, so you can decide what counts.");
      setPercentValue(x.extra, sitting.extraPercent || 0);
      setText(x.mins, sitting.addMinutes ? "and " + plural(sitting.addMinutes, "minute") : "");
      var live = V.data.session.state !== "ended";
      show(x.back, live && !sitting.released);
      setText(x.waiting, live && sitting.released ? "Can rejoin now" : "");
      paintTotal();

      exam.parts.forEach(function (p) {
        var label = x.parts && x.parts[p.id];
        if (!label || !exam.choose) return;
        var on = isChosen(exam, p, work.chosen);
        // Unchosen questions with nothing in them fold down to their heading.
        var used = false;
        p.questions.forEach(function (q) {
          var m = markOf(sitting, q.id), f = qs[q.id];
          var keep = on || hasAnswer(answerOf(sitting, q.id)) || hasScore(m) || !!m.comment || f.dirty || f.node.contains(document.activeElement);
          show(f.node, keep);
          used = used || keep;
        });
        setText(label, on ? "Chosen" : used ? "Not chosen" : "Not chosen, nothing written");
        setClass(label, "mo-unchosen", !on && used);
        setClass(label, "mo-unused", !on && !used);
      });
      Object.keys(qs).forEach(function (k) {
        var f = qs[k], a = answerOf(sitting, k), m = markOf(sitting, k);
        if (f.q.type === "mc") paintOptions(f, a);
        else {
          setText(f.answer, hasAnswer(a) ? a : "No answer");
          setClass(f.answer, "mo-blank", !hasAnswer(a));
          f.answer.dir = hasAnswer(a) ? dirOf(exam, f.part) : "ltr";
          setText(f.count, hasAnswer(a) ? plural(U.countWords(a), "word") : "");
        }
        if (f.dirty) {
          if (f.retry && !f.saving && document.activeElement !== f.score && document.activeElement !== f.comment) { f.retry = false; save(f); }
        } else {
          if (document.activeElement !== f.score && document.activeElement !== f.comment && JSON.stringify(f.shown) !== JSON.stringify(m)) setMark(f, m);
        }
      });
      paintNotes(work);
      paintLog();
      D.tick();
    }
    function paintOptions(f, a) {
      var key = String(a);
      if (f.shown === key) return;
      f.shown = key;
      f.answer.replaceChildren.apply(f.answer, (f.q.options || []).map(function (o, i) {
        var tag = (i === a ? "Student's answer" : "") + (i === f.q.answer ? (i === a ? ", correct" : "Correct answer") : i === a && f.q.answer != null ? ", not correct" : "");
        return el("li", { class: i === a ? "mo-picked" : "" }, el("span", { text: o }), tag ? el("span", { class: "mo-tag", dir: "ltr", lang: "en", text: tag }) : null);
      }));
      setText(f.count, typeof a === "number" ? "" : "No answer");
    }
    function paintNotes(work) {
      var key = JSON.stringify([work.highlights, work.notes]);
      if (x.notes.dataset.key === key) return;
      x.notes.dataset.key = key;
      var count = 0, noted = [];
      Object.keys(work.highlights || {}).forEach(function (k) {
        (work.highlights[k] || []).forEach(function (h) {
          count++;
          if (h.note) noted.push({ quote: quote(k, h), note: h.note });
        });
      });
      x.notes.replaceChildren();
      if (!count && !(work.notes || "").trim()) return;
      x.notes.append(el("section", { class: "mo-section" }, el("h3", { class: "mo-h2", text: "Student's notes" }),
        el("p", { class: "mo-note", text: plural(count, "highlight") + (noted.length ? ", " + noted.length + " with a note" : "") + ". Not part of the answer." }),
        noted.length ? el("ul", { class: "mo-noted" }, noted.map(function (n) {
          return el("li", {}, n.quote ? el("q", { dir: "auto", text: n.quote }) : null, el("span", { dir: "auto", text: n.note }));
        })) : null,
        (work.notes || "").trim() ? el("div", { class: "mo-plan", dir: "auto", text: work.notes }) : null));
    }
    function quote(key, h) {
      var text = null, part;
      exam.parts.forEach(function (p) {
        if (key === p.id + ":source") { text = p.source; part = p; }
        p.questions.forEach(function (q) { if (key === q.id + ":prompt") { text = q.prompt; part = p; } });
      });
      if (!text) return "";
      var box = document.createElement("div");
      box.append(Exam.markup.render(text, { lang: langOf(exam, part), dir: dirOf(exam, part) }));
      var s = box.textContent.slice(h.s, h.e).trim();
      return s.length > 90 ? s.slice(0, 90) + "\u2026" : s;
    }
    function paintLog() {
      var list = describeEvents(sitting.events), key = JSON.stringify(list);
      if (x.log.dataset.key === key) return;
      x.log.dataset.key = key;
      var top = x.log.scrollTop, h = x.log.scrollHeight;
      show(x.logEmpty, !list.length);
      show(x.log, list.length);
      x.log.replaceChildren.apply(x.log, list.map(function (e) {
        return el("li", {}, el("time", { text: timeOf(e.t, true) }), el("span", { text: e.text }), e.extra ? el("span", { class: "mo-sub", text: e.extra }) : null);
      }));
      // New entries arrive at the top: keep what the teacher was reading in place.
      if (top > 0) x.log.scrollTop = top + x.log.scrollHeight - h;
    }

    // ----- history -----

    function loadHistory() {
      x.histButton.disabled = true;
      api("GET", studentUrl(V.id, sid) + "/history").then(function (list) {
        if (!alive) return;
        x.histButton.disabled = false;
        setText(x.histButton, "Check for newer versions");
        if (!list.length) { x.history.replaceChildren(el("p", { class: "mo-note", text: "No earlier versions yet." })); return; }
        list = list.slice().sort(function (a, b) { return ms(b.t) - ms(a.t) || b.rev - a.rev; });
        var text = el("div", { class: "mo-version" });
        var pick = el("select", { id: "mo-version", onchange: function () { showVersion(list[Number(pick.value)]); } }, list.map(function (v, i) {
          var w = v.words && typeof v.words === "object" ? Object.keys(v.words).reduce(function (t, k) { return t + (v.words[k] || 0); }, 0) : v.words;
          return el("option", { value: String(i), text: timeOf(v.t, true) + ", " + plural(w || 0, "word") + (REASONS[v.reason] ? " (" + REASONS[v.reason] + ")" : "") });
        }));
        var keep = Number((x.history.querySelector("select") || {}).value) || 0;
        x.history.replaceChildren(el("div", { class: "field" }, el("label", { for: "mo-version", text: "Version from" }), pick), text);
        pick.value = String(Math.min(keep, list.length - 1));
        showVersion(list[Number(pick.value)]);
        function showVersion(v) {
          text.replaceChildren();
          eachQuestion(exam, function (q, p, n) {
            var a = (v.answers || {})[q.id];
            if (!hasAnswer(a)) return;
            text.append(el("h4", { class: "mo-label", text: (numbered(exam) && p.title !== "Question " + n ? "Question " + n + ", " : "") + (p.title || "") }),
              el("div", { class: "mo-answer", dir: dirOf(exam, p), lang: langOf(exam, p), text: q.type === "mc" ? (q.options || [])[a] || String(a) : a }));
          });
          if (!text.firstChild) text.append(el("p", { class: "mo-note", text: "Nothing was written yet at this point." }));
        }
      }).catch(function (err) { if (alive) x.histButton.disabled = false; fail(err); });
    }

    // ----- name, remove -----

    function editName() {
      var name = el("input", { id: "mo-en", type: "text", maxlength: "80", value: sitting.name });
      var number = el("input", { id: "mo-eno", type: "text", maxlength: "40", value: sitting.number });
      U.dialog({
        title: "Edit name and number",
        body: el("div", { class: "mo-ask" }, el("div", { class: "field" }, el("label", { for: "mo-en", text: "Name" }), name),
          el("div", { class: "field" }, el("label", { for: "mo-eno", text: "Candidate number" }), number)),
        actions: [{ label: "Cancel", value: null }, { label: "Save", value: "yes", primary: true }]
      }).then(function (v) {
        if (!v) return;
        if (!name.value.trim() || !number.value.trim()) { U.toast("Name and number cannot be empty", { kind: "error" }); return; }
        patch({ name: name.value.trim(), number: number.value.trim() }, "Changes saved");
      });
    }
    function remove() {
      U.dialog({
        title: "Remove " + sitting.name + "?",
        body: "Their answers, marks and history in this session are deleted. This cannot be undone.",
        actions: [{ label: "Keep", value: null }, { label: "Remove student", value: "yes", danger: true }]
      }).then(function (v) {
        if (!v) return;
        return V.change(function () { return api("DELETE", studentUrl(V.id, sid)); }).then(function () {
          U.toast(sitting.name + " was removed");
          close(null, "force");
          return V.poll();
        });
      }).catch(fail);
    }

    D.tick = function () {
      var s = row();
      if (!s) return;
      var on = s.status === "active" && s.clock && (s.clock.phase === "reading" || s.clock.phase === "writing") && V.data.session.state !== "ended";
      setText(x.left, on ? U.fmtTime(V.left(s.clock)) + " left" : "");
    };
    D.refresh = load;
    D.dirty = function () { return Object.keys(qs).some(function (k) { return qs[k].dirty; }); };
    // Saves what can be saved. Resolves false when the teacher wants to stay.
    D.settle = function () {
      if (!D.dirty()) return Promise.resolve(true);
      return flush().then(function () {
        if (!D.dirty()) return true;
        return U.dialog({
          title: "A mark is not saved",
          body: "A mark or comment for " + sitting.name + " could not be saved. If you leave now, that change is lost.",
          actions: [{ label: "Stay here", value: null, primary: true }, { label: "Leave without saving", value: "yes", danger: true }]
        }).then(function (v) { return v === "yes"; });
      });
    };
    D.destroy = function () { alive = false; };
    return D;
  }

  window.addEventListener("beforeunload", function (e) {
    if (mon && mon.detail && mon.detail.dirty()) { e.preventDefault(); e.returnValue = ""; }
  });

  // ---------- printing ----------

  function printSittings(session, list) {
    var exam = session.exam;
    var old = document.querySelector(".mo-print");
    if (old) old.remove();
    var box = el("div", { class: "mo-print" }, list.map(function (s) { return printOne(session, exam, s); }));
    document.body.append(box);
    document.body.classList.add("mo-printing");
    var images = Array.prototype.map.call(box.querySelectorAll("img"), function (img) {
      img.loading = "eager";
      return img.complete ? null : new Promise(function (done) { img.onload = img.onerror = done; setTimeout(done, 5000); });
    });
    var title = document.title;
    return Promise.all(images).then(function () {
      document.title = session.title + (list.length === 1 ? ", " + list[0].name : "");
      function clean() {
        window.removeEventListener("afterprint", clean);
        document.title = title;
        document.body.classList.remove("mo-printing");
        box.remove();
      }
      window.addEventListener("afterprint", clean);
      window.print();
    });
  }
  function printOne(session, exam, s) {
    var chosen = s.work && s.work.chosen, r = resultOf(session, s);
    var many = numbered(exam), last = null;
    var page = el("section", { class: "mo-sheet" },
      el("header", {},
        el("h1", { dir: "auto", text: s.name }),
        el("p", { text: "Candidate number " + s.number }),
        el("p", { dir: "auto", text: exam.title + (session.title !== exam.title ? ", " + session.title : "") }),
        el("p", { text: dateOf(session.startedAt || session.createdAt) + (s.submittedAt ? ", submitted " + timeOf(s.submittedAt) : "") +
          (s.extraPercent ? ", " + s.extraPercent + "% extra time" : "") }),
        s.late ? el("p", { class: "mo-sheet-late", text: lateText(s.late) }) : null,
        el("p", { class: "mo-sheet-total", text: "Total: " + (Exam.gradeBoundaries.text(r) || "______ / " + r.max) })));
    eachQuestion(exam, function (q, p, n) {
      var a = answerOf(s, q.id), m = markOf(s, q.id), on = isChosen(exam, p, chosen);
      if (!on && !hasAnswer(a)) return;
      var dir = dirOf(exam, p), lang = langOf(exam, p);
      if (last !== p) {
        page.append(el("h2", { dir: dir, lang: lang }, p.title || "Part " + (exam.parts.indexOf(p) + 1), on ? null : el("span", { class: "mo-sheet-not", dir: "ltr", lang: "en", text: "Not chosen" })));
        last = p;
      }
      var answer = !hasAnswer(a) ? "No answer" : q.type === "mc" ? (q.options || [])[a] || String(a) : a;
      page.append(el("article", {},
        many && p.title !== "Question " + n ? el("h3", { text: "Question " + n }) : null,
        el("div", { class: "mo-sheet-prompt", dir: dir, lang: lang }, Exam.markup.render(q.prompt || "", { lang: lang, dir: dir })),
        el("div", { class: "mo-sheet-answer" + (hasAnswer(a) ? "" : " mo-blank"), dir: hasAnswer(a) ? dir : "ltr", lang: hasAnswer(a) ? lang : "en", text: answer }),
        el("p", { class: "mo-sheet-mark", text: (q.type === "mc" || !hasAnswer(a) ? "" : plural(U.countWords(a), "word") + ". ") + "Mark: " + (hasScore(m) ? num(m.score) : "______") + " / " + (q.marks || 0) }),
        q.criteria && m.criteria ? el("p", {}, q.criteria.map(function (c, i) { return [i ? "; " : "", el("bdi", { text: c.name }), ": " + (m.criteria[c.id] == null ? "not marked" : m.criteria[c.id]) + " / " + c.max]; })) : null,
        m.comment ? el("p", { class: "mo-sheet-comment", dir: "auto", text: m.comment }) : null));
    });
    if (exam.choose && !(chosen || []).length) page.append(el("p", { text: "No question was chosen." }));
    return page;
  }

  // ---------- registration ----------

  Exam.teacher.view("sessions", { render: renderList, leave: leaveList });
  Exam.teacher.view("session", {
    render: renderSession,
    leave: leaveSession,
    canLeave: function () { return mon && mon.detail ? mon.detail.settle() : true; }
  });
})();

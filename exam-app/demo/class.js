/* Demo only: fills the console with sessions and plays the students, through the same requests a student's iPad sends. */
(function () {
  "use strict";
  var Demo = window.Demo, call = Demo.call, C = window.DemoClass, MIN = 60000;
  var classes = new Map(); // session id -> { exam, students }
  var STEP = 2000;

  function isArabic(exam) { return exam.lang === "ar"; }

  // What student number i will do in this exam: the answers, in the order they are written.
  function plan(exam, i) {
    var parts = exam.parts, chosen = [];
    if (exam.choose) {
      parts = parts.filter(function (p, k) { return (k - i % exam.parts.length + exam.parts.length) % exam.parts.length < exam.choose; });
      chosen = parts.map(function (p) { return p.id; });
    }
    var todo = [];
    parts.forEach(function (p) {
      var bank = C.texts.find(function (t) { return (p.source || "").indexOf(t.find) >= 0; });
      var turn = exam.choose ? Math.floor(i / exam.parts.length) : i;
      var answer = bank && bank.answers[turn % bank.answers.length], written = 0;
      (p.questions || []).forEach(function (q) {
        if (q.type === "mc") { todo.push({ part: p.id, q: q.id, pick: i % 4 === 3 ? (q.answer + 1) % q.options.length : q.answer }); return; }
        var text = Array.isArray(answer) ? answer[written] : written ? "" : answer;
        written++;
        todo.push({ part: p.id, q: q.id, words: (text || C.other[isArabic(exam) ? "ar" : "en"][0]).match(/\S+\s*/g) });
      });
    });
    return { chosen: chosen, todo: todo };
  }

  // The work after so many minutes of writing.
  function workAt(s, minutes) {
    var words = Math.floor(Math.max(0, minutes - s.slow) * s.pace), answers = {}, current = s.plan.todo[0] && s.plan.todo[0].part, done = true;
    s.plan.todo.forEach(function (x) {
      if (words <= 0) { done = false; return; }
      current = x.part;
      if (x.words) {
        answers[x.q] = x.words.slice(0, words).join("").trimEnd();
        if (words < x.words.length) done = false;
        words -= x.words.length;
      } else { answers[x.q] = x.pick; words -= 4; } // choosing an option takes as long as four words
    });
    return { done: done, work: { answers: answers, chosen: minutes > 0 ? s.plan.chosen : [], flags: {}, eliminated: {}, highlights: {}, notes: "", current: current } };
  }

  function student(exam, i, more) {
    var names = isArabic(exam) ? C.arabicNames : C.names;
    return Object.assign({
      name: names[i % names.length], number: String((isArabic(exam) ? 201 : 101) + i), plan: plan(exam, i),
      slow: 0.4 + (i * 7 % 5) * 0.35, pace: 7 + (i * 5 % 7), rev: 0, from: 0, submits: i % 3 !== 1, events: []
    }, more);
  }

  async function join(session, s) {
    var r = await call("POST", "/api/join", { code: session.code, name: s.name, number: s.number });
    s.token = r.token; s.id = r.sitId; s.rev = r.view.rev; s.over = false; s.last = "";
  }

  // One moment in one student's exam.
  async function act(session, s) {
    if (!s.token || s.over || s.offline) return;
    try {
      var c = s.clock, minutes = c && c.phase === "writing" ? (c.totalMs - c.remainingMs) / MIN : 0;
      var events = s.events.filter(function (e) { return !e.sent && minutes >= e.at; });
      events.forEach(function (e) { e.sent = true; });
      var body = { rev: s.rev, events: events.map(function (e) { return { t: Demo.now(), type: e.type, detail: e.detail || "" }; }) };
      var next = minutes > 0 && !c.paused ? workAt(s, minutes) : null;
      if (next && JSON.stringify(next.work) !== s.last) {
        s.last = JSON.stringify(next.work);
        body.rev = ++s.rev;
        body.work = next.work;
      }
      if (next && next.done) {
        s.doneAt = s.doneAt || minutes;
        if (s.submits && minutes > s.doneAt + 1.5) {
          body.rev = ++s.rev; body.work = next.work;
          await call("POST", "/api/sit/submit", body, s.token);
          s.over = true;
          return;
        }
      }
      s.clock = (await call("POST", "/api/sit/sync", body, s.token)).clock;
    } catch (e) {
      if (e.status === 401 || e.status === 409) s.over = true; // removed, moved to another device, or handed in by the teacher
      else throw e;
    }
  }

  async function turn() {
    for (var x of await call("GET", "/api/teacher/sessions")) {
      var room = classes.get(x.id), now = Demo.now();
      if (!room) { // the visitor made this one: a class arrives by itself
        if (x.state === "ended") continue;
        var made = await call("GET", "/api/teacher/sessions/" + x.id);
        room = { exam: made.session.exam, students: [] };
        for (var i = 0; i < 6; i++) room.students.push(student(room.exam, i, { from: now + 500 + i * 900 }));
        classes.set(x.id, room);
      }
      if (x.state === "ended") continue;
      var rows = null;
      for (var s of room.students) {
        if (!s.token && now >= s.from) await join(x, s);
        if (s.over || s.offline) {
          // "Let back in" and "Reopen" work: the student joins again.
          rows = rows || (await call("GET", "/api/teacher/sessions/" + x.id)).students;
          var row = rows.find(function (r) { return r.id === s.id; });
          if (row && row.released) { s.offline = false; await join(x, s); }
        }
        await act(x, s);
      }
    }
  }

  var teacher = function (method, url, body) { return call(method, "/api/teacher/" + url, body); };

  async function session(examId, title, students) {
    var made = await teacher("POST", "sessions", { examId: examId, title: title });
    var room = { exam: made.exam, students: students.map(function (more, i) { return student(made.exam, i, more); }) };
    classes.set(made.id, room);
    for (var s of room.students) await join(made, s);
    return { id: made.id, code: made.code, room: room, act: function (action) { return teacher("POST", "sessions/" + made.id + "/action", { action: action }); } };
  }
  async function pass(x, minutes, step) {
    for (var t = 0; t < minutes; t += step) {
      Demo.skip(step * MIN);
      for (var s of x.room.students) await act(x, s);
    }
  }

  async function fill() {
    var day = 26 * 60;
    Demo.skip(-day * MIN);
    var spent = 0;
    function took(m) { spent += m; }

    // Yesterday: finished, and partly marked.
    var old = await session("eng-p1-sl", "Year 12 English, Paper 1 mock", [{ pace: 5 }, { pace: 4.4 }, { pace: 4 }, { pace: 5.5 }, { pace: 3.6, submits: false }, { pace: 4.5 }]);
    await old.act("start");
    await pass(old, 82, 2); took(82);
    await old.act("end");
    var given = [
      [[4, 4, 4, 4], "A clear line of argument from start to finish. Say more about the sunrise in the image."],
      [[4, 3, 3, 4], "Good on the comic lists. The second paragraph needs a closer link to the question."],
      [[3, 4, 3, 4], "Strong on sound. Your ending stops suddenly."],
      [[5, 4, 4, 4], "You explain why the brackets are funny, which is hard to do well."]
    ];
    for (var i = 0; i < given.length; i++) {
      var s = old.room.students[i], q = s.plan.todo[0].q, k = given[i][0];
      await teacher("PATCH", "sessions/" + old.id + "/students/" + s.id, { by: "Demo teacher", marks: (function (m) { m[q] = { criteria: { c1: k[0], c2: k[1], c3: k[2], c4: k[3] }, comment: given[i][1] }; return m; })({}) });
    }
    await teacher("POST", "sessions/" + old.id + "/scale", { scale: { name: "Example boundaries, not the IB's", basis: "percent",
      bands: [["7", 85], ["6", 72], ["5", 60], ["4", 48], ["3", 35], ["2", 20], ["1", 0]].map(function (b) { return { label: b[0], from: b[1] }; }) } });

    // Today: a paper the teacher made from a starter paper, and a class writing it.
    var back = day - spent - 17;
    Demo.skip(back * MIN);
    var own = await teacher("POST", "exams/quick-tour/duplicate");
    delete own.id; delete own.builtin;
    own.title = "Short reading task, the bench"; own.subject = "English A: Language and Literature"; own.minutes = 40; own.readingMinutes = 2;
    own.instructions = "Read the text, then answer **all four** questions.";
    own = await teacher("POST", "exams", own);
    for (var e of await teacher("GET", "exams")) if (/\(copy\)$/.test(e.title)) await teacher("DELETE", "exams/" + e.id);
    var live = await session(own.id, "Year 11 English, set B", [
      { pace: 7 }, { pace: 5 }, { pace: 14 }, { pace: 6.5, events: [{ at: 6, type: "left_window", detail: "Another window in front" }, { at: 6.5, type: "returned" }, { at: 11, type: "left_window", detail: "Page hidden" }, { at: 11.5, type: "returned" }] },
      { pace: 4.5 }, { pace: 6 }, { pace: 5.5, events: [{ at: 9, type: "paste_blocked", detail: "42 characters" }] }, { pace: 4 }]);
    await teacher("PATCH", "sessions/" + live.id + "/students/" + live.room.students[4].id, { extraPercent: 25 });
    await live.act("start");
    await pass(live, 14, 0.5);
    live.room.students[7].offline = true; // this iPad lost the wifi
    await pass(live, 2, 0.5);

    // Waiting for the teacher to press Start.
    await session("ara-p1-sl", "الصف الحادي عشر، العربية أ", [{}, {}, {}, {}]);
    Demo.skip(1 * MIN);
    await turn(); // everybody is online when the page appears
  }

  // ----- the strip at the top, and the few things a page here cannot do -----
  function toast(text) { window.Exam.util.toast(text); }
  document.addEventListener("DOMContentLoaded", function () {
    var strip = document.getElementById("demo-strip"), more = document.getElementById("demo-skip"), busy = false;
    more.addEventListener("click", async function () {
      if (busy) return;
      busy = true; more.disabled = true;
      try { for (var i = 0; i < 20; i++) { Demo.skip(MIN / 4); await play(); } } finally { busy = false; more.disabled = false; }
      toast("Five minutes have passed in every exam that is running.");
    });
    document.getElementById("demo-again").addEventListener("click", function () { location.reload(); });
    strip.hidden = false;
    document.getElementById("te-logout").addEventListener("click", function (e) {
      e.stopImmediatePropagation();
      toast("The demo has no sign-in. In the real app this signs you out.");
    }, true);
  });
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[download]");
    if (a) { e.preventDefault(); toast("In the real app this saves a file. The demo cannot."); }
  }, true);
  window.print = function () {
    window.dispatchEvent(new Event("afterprint"));
    toast("In the real app this prints the answers. The demo cannot.");
  };
  window.open = function () { toast("In the real app this opens the practice page."); return null; };
  // Pictures the visitor adds are in the page's memory, so they need another address.
  new MutationObserver(function () {
    document.querySelectorAll('img[src^="/media/"]').forEach(function (img) { var url = Demo.picture(img.getAttribute("src")); if (url) img.src = url; });
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["src"] });

  // Never two rounds at once.
  var round = Promise.resolve();
  function play() { round = round.then(turn).catch(function (e) { console.error(e); }); return round; }
  Demo.ready = fill();
  Demo.ready.then(function () { setInterval(play, STEP); });
})();

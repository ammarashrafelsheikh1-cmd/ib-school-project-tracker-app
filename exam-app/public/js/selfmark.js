/* Exam.selfmark: "Mark your own work" on the practice finish page. Everything stays on the device. */
(function () {
  "use strict";
  var Exam = (window.Exam = window.Exam || {});
  var U = Exam.util, G = Exam.grades, el = U.el;
  var NOW = "exam-room:selfmark", LOG = "exam-room:attempts", BOUNDS = "exam-room:bounds";
  var LABELS = ["7", "6", "5", "4", "3", "2", "1"];

  function obj(v) { return v && typeof v === "object" && !Array.isArray(v) ? v : {}; }
  function attempts() { var l = U.store.get(LOG); return Array.isArray(l) ? l.filter(function (a) { return a && typeof a === "object"; }) : []; }

  /* o: {exam, work, usedMs, questions:[{q, label, dir, lang}]} with only the questions that count. */
  function panel(o) {
    var saved = obj(U.store.get(NOW));
    if (saved.exam !== o.exam.id || !saved.id) saved = { id: U.uid(), exam: o.exam.id, at: Date.now(), usedMs: o.usedMs, marks: {} };
    saved.marks = obj(saved.marks);
    var total = el("p", { class: "sm-total", role: "status" });
    var note = el("p", { class: "st-muted" });
    var log = el("div");
    var bounds = el("p", { class: "st-muted", role: "status" });
    var typed = obj(U.store.get(BOUNDS));

    o.questions.forEach(function (x) {
      if (x.q.type !== "mc" || typeof x.q.answer !== "number") return;
      saved.marks[x.q.id] = { score: o.work.answers[x.q.id] === x.q.answer ? x.q.marks : 0 };
    });
    var blocks = o.questions.filter(function (x) { return x.q.type !== "mc"; }).map(function (x) {
      var m = saved.marks[x.q.id] = obj(saved.marks[x.q.id]), body;
      if (x.q.criteria && x.q.criteria.length) {
        m.criteria = obj(m.criteria);
        body = Exam.criteria.inputs(x.q.criteria, m.criteria, function () { m.score = G.criteriaTotal(x.q.criteria, m.criteria); save(); }, { lang: x.lang }).el;
      } else {
        var id = "sm-" + x.q.id, input = el("input", { id: id, class: "cr-in", type: "text", inputmode: "decimal", autocomplete: "off",
          value: G.cents(m.score) === null ? "" : String(m.score), oninput: function () {
            var n = Exam.criteria.parse(input.value), bad = n !== null && !(n <= x.q.marks);
            input.setAttribute("aria-invalid", String(bad));
            m.score = bad ? null : n;
            save();
          } });
        body = el("p", {}, el("label", { for: id, text: "Your mark out of " + x.q.marks }), " ", input);
      }
      var said = String(o.work.answers[x.q.id] || "").trim();
      return el("section", {}, el("h3", { text: x.label }), said ? el("details", { class: "sm-answer", open: true }, el("summary", { text: "Your answer" }),
        el("div", { class: "sm-text", dir: "auto", lang: x.lang, tabindex: "0", role: "group", "aria-label": "Your answer to " + x.label, text: said })) : el("p", { class: "st-muted", text: "You left this answer blank." }), body);
    });

    function scale() {
      var filled = LABELS.filter(function (l) { return l !== "1" && String(typed[l] || "").trim(); });
      if (!filled.length) return { scale: null, error: "" };
      var got = G.checkScale({ basis: "percent", bands: LABELS.filter(function (l) { return l === "1" || filled.indexOf(l) >= 0; }).map(function (l) {
        return { label: l, from: l === "1" ? 0 : Exam.criteria.parse(String(typed[l])) };
      }) });
      return { scale: got.errors.length ? null : got.scale, error: got.errors[0] || "" };
    }
    function save() {
      var r = G.paper(o.exam, o.work.chosen, saved.marks), s = scale(), g = G.grade(s.scale, r);
      total.textContent = r.total === null ? "Not finished, out of " + r.max
        : r.total + " out of " + r.max + (r.ready ? (r.percent === null ? "" : ", " + r.percent + "%") + (g ? ", grade " + g : "") : " so far");
      note.textContent = r.ready ? (g ? "The grade uses the boundaries you typed. It is not an IB result." : "")
        : r.missingParts ? "You chose fewer questions than the paper asks for, so there is no percentage." : "Give every part a mark to see your total.";
      bounds.textContent = s.error;
      var ok = U.store.set(NOW, saved);
      var list = attempts(), old = list.filter(function (a) { return a.id === saved.id; })[0];
      list = list.filter(function (a) { return a.id !== saved.id; });
      if (r.ready) list.unshift({ id: saved.id, at: old ? old.at : saved.at, paper: o.exam.title, total: r.total, max: r.max, percent: r.percent, usedMs: saved.usedMs });
      if (r.ready || old) ok = U.store.set(LOG, list.slice(0, 50)) !== false && ok !== false;
      if (ok === false) note.textContent += " This browser is not keeping data, so your marks go when you close the page.";
      drawLog(list);
    }
    function drawLog(list) {
      log.replaceChildren();
      if (!list.length) return;
      log.append(el("details", {}, el("summary", { text: "Your attempts on this device (" + list.length + ")" }),
        el("table", { class: "sm-log" }, el("thead", {}, el("tr", {}, ["Date", "Paper", "Marks", "Time used"].map(function (t) { return el("th", { scope: "col", text: t }); }))),
          el("tbody", {}, list.map(function (a) {
            return el("tr", {}, el("td", { text: new Date(a.at).toLocaleDateString() }), el("td", {}, el("bdi", { text: String(a.paper || "") })),
              el("td", { text: a.total + " / " + a.max + (a.percent == null ? "" : ", " + a.percent + "%") }), el("td", { text: U.fmtTime(a.usedMs) }));
          }))),
        el("button", { type: "button", class: "btn", text: "Clear these attempts", onclick: function () {
          U.dialog({ title: "Clear your attempts?", body: "The list of past marks is deleted from this device.",
            actions: [{ label: "Keep them", value: null }, { label: "Clear them", value: "yes", danger: true }] }).then(function (v) {
            if (v) { U.store.del(LOG); drawLog([]); }
          });
        } })));
    }

    var fields = el("div", { class: "sm-bounds" }, LABELS.slice(0, 6).map(function (l) {
      var input = el("input", { class: "cr-in", type: "text", inputmode: "numeric", autocomplete: "off", maxlength: "3", value: typed[l] == null ? "" : String(typed[l]), oninput: function () {
        typed[l] = input.value;
        U.store.set(BOUNDS, typed);
        save();
      } });
      return el("label", {}, "Grade " + l + " from %", input);
    }));
    var box = el("section", { class: "sm", "aria-label": "Mark your own work" }, el("h2", { text: "Mark your own work" }),
      el("p", { text: "Read your answer again and give each part an honest mark. Only you see this." }), blocks, total, note,
      el("details", {}, el("summary", { text: "Grade boundaries (optional)" }),
        el("p", { class: "st-muted", text: "Type the lowest whole percentage for each grade, if your teacher has given you some. They stay on this device." }), fields, bounds), log);
    save();
    return box;
  }

  Exam.selfmark = { panel: panel, clear: function () { U.store.del(NOW); } };
})();

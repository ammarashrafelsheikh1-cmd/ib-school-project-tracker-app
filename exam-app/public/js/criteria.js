/* Exam.criteria: marking criteria. Templates, the mark buttons (teacher marking and practice self-marking) and the list
 * editor for papers. The descriptions are our own short wording. A criterion is {id, name, max, about}. */
(function () {
  "use strict";
  var Exam = (window.Exam = window.Exam || {});
  var U = Exam.util, G = Exam.grades, el = U.el;
  var uses = 0;

  function make(rows, maxima) {
    return rows.map(function (r, i) { return { id: "c" + (i + 1), name: r[0], max: maxima[i], about: r[1] }; });
  }
  var EN1 = [
    ["Understanding the text", "Shows what the text says and suggests, with fitting references to it."],
    ["Analysing the writer's choices", "Explains how language, form and layout create effects on the reader."],
    ["Structure and focus", "Ideas are in a clear order and stay on the question."],
    ["Language", "Writing is clear, accurate and suited to an essay."]
  ];
  var EN2 = [
    ["Knowledge and comparison", "Knows both works well and uses them to answer the question, with real points of comparison."],
    ["Analysing the writers' choices", "Explains and compares how each writer shapes meaning."], EN1[2], EN1[3]
  ];
  var AR1 = [
    ["فهم النص", "يبيّن ما يقوله النص وما يوحي به مع شواهد مناسبة منه."],
    ["تحليل خيارات الكاتب", "يشرح أثر اللغة والشكل والتنظيم في القارئ."],
    ["البناء والتركيز", "الأفكار مرتبة بوضوح ولا تخرج عن السؤال."],
    ["اللغة", "كتابة واضحة وسليمة وملائمة للمقال."]
  ];
  var AR2 = [
    ["المعرفة والمقارنة", "يعرف العملين جيدًا ويوظفهما في الإجابة بمقارنة حقيقية."],
    ["تحليل خيارات الكاتبين", "يشرح كيف يصوغ كل كاتب المعنى ويقارن بينهما."], AR1[2], AR1[3]
  ];
  var TEMPLATES = [
    { id: "p1", name: "Paper 1: four criteria of 5", make: function (ar) { return make(ar ? AR1 : EN1, [5, 5, 5, 5]); } },
    { id: "p2", name: "Paper 2: 10, 10, 5 and 5", make: function (ar) { return make(ar ? AR2 : EN2, [10, 10, 5, 5]); } },
    { id: "one", name: "One criterion to write yourself", make: function () { return make([["", ""]], [10]); } }
  ];
  function template(id, lang) {
    return TEMPLATES.filter(function (t) { return t.id === id; })[0].make(/^ar\b/.test(lang || ""));
  }

  /* Mark buttons for each criterion. given: {id: number}, changed here and reported through onchange.
   * Returns {el, set(given)}. Pressing the chosen mark again takes it away. */
  function inputs(list, given, onchange, opts) {
    var groups = list.map(function (c) {
      var id = "cr-" + ++uses, buttons = [];
      function value() { return G.cents(given[c.id]) === null ? null : given[c.id]; }
      function paint() {
        var v = value(), at = buttons.findIndex(function (b, i) { return i === v; });
        buttons.forEach(function (b, i) {
          b.setAttribute("aria-checked", String(i === at));
          b.tabIndex = i === Math.max(0, at) ? 0 : -1;
        });
      }
      function choose(n) {
        if (value() === n) delete given[c.id]; else given[c.id] = n;
        paint();
        onchange(given);
      }
      var control, box;
      if (c.max <= 10) {
        for (var i = 0; i <= c.max; i++) buttons.push(el("button", { type: "button", role: "radio", class: "cr-n", text: String(i), onclick: choose.bind(null, i) }));
        control = el("div", { class: "cr-row", role: "radiogroup", "aria-labelledby": id, "aria-describedby": c.about ? id + "-a" : null, onkeydown: function (e) {
          var step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
          if (!step) return;
          e.preventDefault();
          var n = Math.max(0, Math.min(c.max, buttons.indexOf(document.activeElement) + step));
          buttons[n].focus();
          if (value() !== n) choose(n);
        } }, buttons);
        box = { paint: paint };
      } else {
        control = el("input", { type: "text", inputmode: "decimal", autocomplete: "off", class: "cr-in", "aria-labelledby": id, oninput: function () {
          var n = parse(control.value), ok = n === null || (n <= c.max);
          control.setAttribute("aria-invalid", String(!ok || n !== n));
          if (!ok || n !== n) return;
          if (n === null) delete given[c.id]; else given[c.id] = n;
          onchange(given);
        } });
        box = { paint: function () { if (document.activeElement !== control) control.value = value() === null ? "" : String(value()); } };
      }
      box.el = el("div", { class: "cr-one" },
        el("p", { class: "cr-name", id: id }, el("bdi", { text: c.name, lang: opts && opts.lang }), " ", el("span", { class: "cr-max", text: "out of " + c.max })),
        c.about ? el("p", { class: "cr-about", id: id + "-a", dir: "auto", lang: opts && opts.lang, text: c.about }) : null, control);
      box.paint();
      return box;
    });
    return {
      el: el("div", { class: "cr-list" }, groups.map(function (g) { return g.el; })),
      set: function (next) { given = next; groups.forEach(function (g) { g.paint(); }); }
    };
  }

  /* A typed mark: a number, null when empty, NaN when it cannot be used. Arabic digits and a decimal comma are fine. */
  function parse(text) {
    var raw = text.trim().replace(/[\u0660-\u0669]/g, function (c) { return c.charCodeAt(0) - 0x660; }).replace(/[,\u066b]/, ".");
    if (!raw) return null;
    var n = /^\d*\.?\d*$/.test(raw) ? Number(raw) : NaN;
    return G.cents(n) !== null && G.cents(n) / 100 === n ? n : NaN;
  }

  /* The criteria part of a question in the paper editor. o: {q, path, lang, changed(), redraw()}. */
  function editor(o) {
    var q = o.q, id = "cr-e" + ++uses;
    function sum() { q.marks = G.add(q.criteria.map(function (c) { return c.max; })); }
    if (!q.criteria || !q.criteria.length) {
      var pick = el("select", { id: id, onchange: function () {
        if (!pick.value) return;
        q.criteria = template(pick.value, o.lang);
        sum();
        o.changed();
        o.redraw();
      } }, el("option", { value: "", text: "No criteria, one mark" }), TEMPLATES.map(function (t) { return el("option", { value: t.id, text: t.name }); }));
      pick.dataset.key = q.id + "-criteria";
      return el("div", { class: "field cr-pick" }, el("label", { for: id, text: "Marking criteria" }), pick,
        el("p", { class: "te-hint", text: "Choosing a set gives the question that many marks. You can change every line. Students do not see criteria during an exam." }));
    }
    var rows = q.criteria.map(function (c, i) {
      function input(key, label, attrs) {
        var n = el("input", Object.assign({ type: "text", dir: "auto", value: c[key] == null ? "" : String(c[key]), "aria-label": label + ", criterion " + (i + 1) }, attrs));
        n.id = id + "-" + key + i;
        n.dataset.path = o.path + ".criteria." + i + "." + key;
        n.addEventListener("input", function () {
          c[key] = key === "max" ? (/^\d+$/.test(n.value.trim()) ? Number(n.value) : null) : n.value;
          if (key === "max") { sum(); o.total(q.marks); }
          o.changed();
        });
        return el("div", { class: "field cr-f-" + key }, el("label", { for: n.id, text: label }), n, el("p", { class: "te-error", id: n.id + "-e" }));
      }
      var del = el("button", { type: "button", class: "btn quiet te-mini te-del", text: "Remove", "aria-label": "Remove criterion " + (i + 1), onclick: function () {
        q.criteria.splice(i, 1);
        if (q.criteria.length) sum(); else delete q.criteria;
        o.changed();
        o.redraw();
      } });
      return el("div", { class: "cr-edit" }, input("name", "Criterion", { maxlength: "80" }), input("max", "Marks", { inputmode: "numeric", maxlength: "3" }),
        input("about", "Short description", { maxlength: "300" }), del);
    });
    var add = el("button", { type: "button", class: "btn", text: "Add a criterion", onclick: function () {
      var n = 1;
      while (q.criteria.some(function (c) { return c.id === "c" + n; })) n++;
      q.criteria.push({ id: "c" + n, name: "", max: 5, about: "" });
      sum();
      o.changed();
      o.redraw();
    } });
    add.disabled = q.criteria.length >= 10;
    add.dataset.key = q.id + "-criteria";
    return el("div", { class: "cr-editor", role: "group", "aria-label": "Marking criteria" },
      el("p", { class: "te-hint", text: "The marks for this question are the criteria added up. Sessions already made keep the criteria they started with." }), rows, add);
  }

  Exam.criteria = { template: template, inputs: inputs, editor: editor, parse: parse };
})();

/* Exam.gradeBoundaries: the boundaries for a session, with a preview of what they do, and scales saved for reuse. */
(function () {
  "use strict";
  var Exam = (window.Exam = window.Exam || {});
  var U = Exam.util, G = Exam.grades, el = U.el;

  function button(text, fn, cls) { return el("button", { type: "button", class: "btn " + (cls || ""), text: text, onclick: fn }); }
  function count(n, one, many) { return n + " " + (n === 1 ? one : many || one + "s"); }

  /* One line about a result: "14 / 20, 70%, grade 5". */
  function text(r) {
    if (!r || r.total === null) return "";
    return r.total + " / " + r.max + (r.ready ? (r.percent === null ? "" : ", " + r.percent + "%") + (r.grade === null ? "" : ", grade " + r.grade) : ", not fully marked");
  }
  /* Why there is no percentage or grade yet, or "". */
  function reason(r) {
    if (!r) return "";
    var out = [];
    if (r.missingParts) out.push(count(r.missingParts, "question") + " still to be chosen by the student");
    if (r.unmarked.length) out.push("no mark yet for question " + r.unmarked.join(", "));
    if (r.noMax.length) out.push("no percentage, because question " + r.noMax.join(", ") + " is worth 0 marks");
    return out.length ? out.join("; ").replace(/^./, function (c) { return c.toUpperCase(); }) + "." : "";
  }

  /* Opens the boundaries for a session. students: rows with .result. Resolves true when something was saved. */
  function open(url, session, students) {
    var start = session.scale;
    var bands = start ? start.bands.map(function (b) { return { label: b.label, from: String(b.from) }; })
      : ["7", "6", "5", "4", "3", "2", "1"].map(function (l, i) { return { label: l, from: i === 6 ? "0" : "" }; });
    var saved = [];
    var ready = students.filter(function (s) { return s.result && s.result.ready; });
    var basis = el("select", { id: "gb-basis", onchange: preview }, el("option", { value: "percent", text: "Whole percentages" }), el("option", { value: "marks", text: "Marks" }));
    basis.value = start ? start.basis : "percent";
    var name = el("input", { id: "gb-name", type: "text", maxlength: "80", value: (start && start.name) || "", autocomplete: "off" });
    var pick = el("select", { id: "gb-saved", onchange: function () {
      var s = chosen();
      remove.hidden = !s;
      if (!s) return;
      basis.value = s.basis;
      name.value = s.name;
      bands = s.bands.map(function (b) { return { label: b.label, from: String(b.from) }; });
      draw();
    } });
    var remove = button("Delete this saved scale", function () {
      var s = chosen();
      if (!s) return;
      Exam.teacher.api("DELETE", "scales/" + s.id).then(function () {
        saved.splice(saved.indexOf(s), 1);
        list();
        U.toast("Saved scale deleted. Sessions that use it keep their boundaries.");
      }).catch(function (e) { error.textContent = e.message; });
    }, "quiet");
    var pickBox = el("div", { class: "field", hidden: true }, el("label", { for: "gb-saved", text: "Start from a saved scale" }), pick, remove);
    var rows = el("div", { class: "gb-rows" });
    var out = el("p", { class: "mo-note", role: "status" });
    var error = el("p", { class: "mo-error", role: "alert" });

    function chosen() { return saved.filter(function (x) { return x.id === pick.value; })[0]; }
    function read() {
      return { name: name.value, basis: basis.value, bands: bands.map(function (b) {
        var raw = b.from.trim().replace(/[\u0660-\u0669]/g, function (c) { return c.charCodeAt(0) - 0x660; }).replace(/[,\u066b]/, ".");
        return { label: b.label, from: raw === "" ? null : Number(raw) };
      }) };
    }
    function draw() {
      rows.replaceChildren.apply(rows, bands.map(function (b, i) {
        var label = el("input", { type: "text", maxlength: "20", value: b.label, "aria-label": "Name of grade " + (i + 1), oninput: function () { b.label = label.value; preview(); } });
        var from = el("input", { type: "text", inputmode: "decimal", autocomplete: "off", value: b.from, "aria-label": "Lowest result for grade " + b.label, oninput: function () { b.from = from.value; preview(); } });
        var del = button("Remove", function () { bands.splice(i, 1); draw(); }, "quiet");
        del.disabled = bands.length <= 2;
        del.setAttribute("aria-label", "Remove grade " + b.label);
        return el("div", { class: "gb-row field" }, label, el("span", { text: "from" }), from, el("span", { class: "gb-n" }), del);
      }));
      preview();
    }
    function preview() {
      error.textContent = "";
      var got = G.checkScale(read());
      var cells = rows.querySelectorAll(".gb-n");
      if (got.errors.length) {
        cells.forEach(function (c) { c.textContent = ""; });
        out.textContent = got.errors[0];
        return got;
      }
      var tally = {}, changed = 0;
      ready.forEach(function (s) {
        var g = G.grade(got.scale, s.result);
        tally[" " + g] = (tally[" " + g] || 0) + 1;
        if (g !== s.result.grade) changed++;
      });
      cells.forEach(function (c, i) { c.textContent = count(tally[" " + got.scale.bands[i].label] || 0, "student"); });
      out.textContent = count(ready.length, "student is", "students are") + " fully marked" + (start ? ". " + count(changed, "grade") + " would change" : "") + ".";
      return got;
    }

    var add = button("Add a grade", function () { bands.splice(bands.length - 1, 0, { label: "", from: "" }); draw(); });
    var keep = button("Save this scale for other sessions", function () {
      var got = preview();
      if (got.errors.length) { error.textContent = got.errors[0]; return; }
      keep.disabled = true;
      Exam.teacher.api("POST", "scales", got.scale).then(function (s) { saved.push(s); list(); U.toast("Scale saved."); })
        .catch(function (e) { error.textContent = e.message; }).then(function () { keep.disabled = false; });
    });
    function list() {
      pickBox.hidden = !saved.length;
      remove.hidden = true;
      pick.replaceChildren.apply(pick, [el("option", { value: "", text: "Choose a scale" })].concat(saved.map(function (s) { return el("option", { value: s.id, text: s.name }); })));
    }
    Exam.teacher.api("GET", "scales").then(function (l) { saved = l; list(); }).catch(function () { /* the form still works */ });

    var body = el("div", { class: "mo-ask" },
      el("p", { text: "Type your school's own boundaries: the lowest result for each grade. Exam Room does not supply any." }),
      pickBox,
      el("div", { class: "field" }, el("label", { for: "gb-basis", text: "Boundaries are" }), basis),
      rows, add, out,
      el("p", { class: "mo-note", text: "Percentages are rounded to the nearest whole number, halves up, and that number is compared. Marks are compared exactly." }),
      el("div", { class: "field" }, el("label", { for: "gb-name", text: "Name of this scale" }), name), keep, error);
    draw();
    var actions = [{ label: "Cancel", value: null }, { label: "Save boundaries", value: "save", primary: true }];
    if (start) actions.splice(1, 0, { label: "Remove boundaries", value: "none", danger: true });
    function ask() {
      return U.dialog({ title: "Grade boundaries", body: body, actions: actions }).then(function (v) {
        if (!v) return false;
        var got = v === "none" ? { scale: null, errors: [] } : preview();
        if (got.errors.length) { error.textContent = got.errors[0]; return ask(); }
        return Exam.teacher.api("POST", url + "/scale", { scale: got.scale }).then(function () {
          U.toast(got.scale ? "Boundaries saved" : "Boundaries removed");
          return true;
        }, function (e) { preview(); error.textContent = e.message; return ask(); });
      });
    }
    return ask();
  }

  Exam.gradeBoundaries = { open: open, text: text, reason: reason };
})();

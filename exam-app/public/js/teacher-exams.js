/* Teacher views "exams" (list of papers) and "exam" (editor). */
(function () {
  "use strict";
  var Exam = (window.Exam = window.Exam || {});
  var T = Exam.teacher;
  var U = Exam.util;
  var el = U.el;

  var LANGS = [
    ["en", "English"], ["ar", "Arabic"], ["fr", "French"], ["es", "Spanish"], ["de", "German"], ["it", "Italian"],
    ["pt", "Portuguese"], ["nl", "Dutch"], ["tr", "Turkish"], ["ru", "Russian"], ["el", "Greek"], ["zh", "Chinese"],
    ["ja", "Japanese"], ["ko", "Korean"], ["hi", "Hindi"], ["id", "Indonesian"], ["ur", "Urdu"], ["fa", "Persian"],
    ["he", "Hebrew"], ["la", "Latin"]
  ];
  var RTL = { ar: 1, ur: 1, fa: 1, he: 1 };
  var TYPES = [["essay", "Long answer"], ["short", "Short answer"], ["mc", "Multiple choice"]];
  var DRAFT = "exam-room:draft:";
  var pendingNew = null; // { exam, errors } for #exam/new

  /* ---------- small helpers ---------- */

  function langName(code) {
    var hit = LANGS.filter(function (l) { return l[0] === code; })[0];
    return hit ? hit[1] : code || "English";
  }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many || one + "s"); }
  function button(text, onclick, cls, label) {
    var b = el("button", { type: "button", class: "btn " + (cls || ""), text: text, onclick: onclick });
    if (label) b.setAttribute("aria-label", label);
    return b;
  }
  function oops(e) { U.toast(e.message, { kind: "error" }); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function select(options, value, onchange) {
    var s = el("select", {});
    options.forEach(function (o) {
      var op = el("option", { value: o[0], text: o[1] });
      s.appendChild(op);
    });
    s.value = value;
    s.addEventListener("change", function () { onchange(s.value); });
    return s;
  }
  function has(id) { return id && id !== "new"; }
  function str(v) { return typeof v === "string" ? v : v == null ? "" : String(v); }
  function num(v) { return typeof v === "number" && isFinite(v) ? v : null; }

  /* ---------- templates ---------- */

  function question(id, type, marks, prompt) {
    var q = { id: id, type: type, prompt: prompt || "", marks: marks };
    if (type === "mc") { q.options = ["", "", "", ""]; q.answer = 0; }
    else q.wordGuide = "";
    return q;
  }
  function paper(title, subject, minutes, choose, instructions, parts) {
    return {
      title: title, subject: subject, lang: "en", dir: "ltr", readingMinutes: 5, minutes: minutes,
      choose: choose, instructions: instructions, practice: false, parts: parts
    };
  }
  function withCriteria(x, id) {
    x.parts.forEach(function (p) { p.questions.forEach(function (q) { q.criteria = Exam.criteria.template(id, x.lang); }); });
    return x;
  }
  function onePerPart(names, marks, prompt) {
    return names.map(function (n, i) {
      return { id: "p" + (i + 1), title: n, source: "", questions: [question("q" + (i + 1), "essay", marks, prompt)] };
    });
  }
  var ANALYSE = "Write an analysis of this text. Focus on: ";
  var TEMPLATES = [
    { name: "English A Paper 1 HL", note: "2 texts, students answer both. 2 h 15 min, 20 marks each.",
      make: function () {
        return withCriteria(paper("English A Paper 1 HL", "English A: Language and Literature", 135, null,
          "Write an analysis of **both** texts. Each analysis is worth 20 marks.",
          onePerPart(["Text 1", "Text 2"], 20, ANALYSE)), "p1");
      } },
    { name: "Language A Paper 1 SL", note: "2 texts, students choose 1. 1 h 15 min, 20 marks.",
      make: function () {
        return withCriteria(paper("Language A Paper 1 SL", "Language A", 75, 1,
          "Write an analysis of **one** text only. The analysis is worth 20 marks.",
          onePerPart(["Text 1", "Text 2"], 20, ANALYSE)), "p1");
      } },
    { name: "Language A Paper 2", note: "4 questions, students choose 1. 1 h 45 min, 30 marks.",
      make: function () {
        return withCriteria(paper("Language A Paper 2", "Language A", 105, 1,
          "Answer **one** question only. Compare and contrast two of the works you have studied. The answer is worth 30 marks.",
          onePerPart(["Question 1", "Question 2", "Question 3", "Question 4"], 30)), "p2");
      } },
    { name: "Language B reading and writing", note: "2 reading texts with questions, then a writing task. Change the timing to suit your paper.",
      make: function () {
        return paper("Language B reading and writing", "Language B", 90, null, "Answer **all** questions.", [
          { id: "p1", title: "Text A", source: "", questions: [question("q1", "mc", 1), question("q2", "short", 2)] },
          { id: "p2", title: "Text B", source: "", questions: [question("q3", "short", 2), question("q4", "short", 2)] },
          { id: "p3", title: "Writing", source: "", questions: [question("q5", "essay", 30)] }
        ]);
      } },
    { name: "Blank paper", note: "Start from nothing.",
      make: function () {
        return paper("New paper", "", 60, null, "", onePerPart(["Part 1"], 10));
      } }
  ];

  /* ---------- shape ---------- */

  // Coerce anything exam-like into something the editor can show.
  function normalise(raw) {
    raw = raw && typeof raw === "object" ? raw : {};
    var usedP = {}, usedQ = {};
    function fresh(wanted, used, prefix) {
      var id = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(str(wanted)) ? wanted : "";
      if (!id || used[id]) { var n = 1; while (used[prefix + n]) n++; id = prefix + n; }
      used[id] = true;
      return id;
    }
    var lang = str(raw.lang) || "en";
    var x = {
      title: str(raw.title), subject: str(raw.subject), lang: lang,
      dir: raw.dir === "rtl" || raw.dir === "ltr" ? raw.dir : RTL[lang] ? "rtl" : "ltr",
      readingMinutes: raw.readingMinutes == null ? 5 : num(raw.readingMinutes), minutes: num(raw.minutes),
      choose: num(raw.choose), instructions: str(raw.instructions), practice: raw.practice === true, parts: []
    };
    (Array.isArray(raw.parts) ? raw.parts : []).forEach(function (p) {
      p = p && typeof p === "object" ? p : {};
      var part = { id: fresh(p.id, usedP, "p"), title: str(p.title), source: str(p.source), questions: [] };
      if (p.lang) part.lang = str(p.lang);
      if (p.dir === "rtl" || p.dir === "ltr") part.dir = p.dir;
      (Array.isArray(p.questions) ? p.questions : []).forEach(function (q) {
        q = q && typeof q === "object" ? q : {};
        var type = q.type === "mc" || q.type === "short" ? q.type : "essay";
        var out = { id: fresh(q.id, usedQ, "q"), type: type, prompt: str(q.prompt), marks: num(q.marks), wordGuide: str(q.wordGuide) };
        if (type !== "mc" && Array.isArray(q.criteria) && q.criteria.length) {
          out.criteria = q.criteria.map(function (c) {
            c = c && typeof c === "object" ? c : {};
            return { id: str(c.id), name: str(c.name), max: num(c.max), about: str(c.about) };
          });
        }
        if (type === "mc") {
          out.options = (Array.isArray(q.options) ? q.options : []).map(str);
          while (out.options.length < 2) out.options.push("");
          out.answer = num(q.answer);
        }
        part.questions.push(out);
      });
      x.parts.push(part);
    });
    return x;
  }

  function payload(x) {
    var out = clone(x);
    out.parts.forEach(function (p) {
      p.questions.forEach(function (q) {
        if (q.type === "mc") { delete q.wordGuide; delete q.criteria; }
        else { delete q.options; delete q.answer; if (!q.wordGuide) delete q.wordGuide; }
      });
    });
    return out;
  }

  function totals(x) {
    var each = x.parts.map(function (p) {
      return p.questions.reduce(function (n, q) { return n + (q.marks || 0); }, 0);
    });
    var sum = each.reduce(function (a, b) { return a + b; }, 0);
    if (!x.choose) return plural(sum, "mark");
    var lo = Math.min.apply(null, each), hi = Math.max.apply(null, each);
    return lo === hi ? plural(lo * x.choose, "mark") : "Marks differ between choices";
  }

  /* ---------- list ---------- */

  function facts(x) {
    var bits = [plural(x.partCount, "part") + (x.choose ? ", choose " + x.choose : "")];
    bits.push(x.minutes + " min" + (x.readingMinutes ? " + " + x.readingMinutes + " min reading" : ""));
    bits.push(langName(x.lang));
    if (x.practice) bits.push("on the practice page");
    return bits.join(" · ");
  }

  async function renderList(root) {
    var file = el("input", { type: "file", accept: ".json,application/json", hidden: "", "aria-hidden": "true", tabindex: "-1" });
    file.addEventListener("change", function () {
      var f = file.files[0];
      file.value = "";
      if (f) importFile(f).catch(oops);
    });
    var body = el("div", {}, el("p", { class: "te-muted", text: "Loading papers" }));
    root.append(
      el("div", { class: "te-head" },
        el("h1", { text: "Papers" }),
        el("div", { class: "te-actions" },
          file,
          button("Import a file", function () { file.click(); }),
          button("New paper", newPaper, "primary"))),
      body);
    var list = await T.api("GET", "exams");
    body.textContent = "";
    if (U.store.get(DRAFT + "new")) {
      body.appendChild(el("div", { class: "te-note" },
        el("p", { text: "You have a new paper that was never saved: " + (str(U.store.get(DRAFT + "new").exam.title) || "Untitled") + "." }),
        el("div", { class: "te-actions" },
          button("Carry on with it", function () { T.go("#exam/new"); }),
          button("Throw it away", function () { U.store.del(DRAFT + "new"); T.reload(); }, "quiet"))));
    }
    var own = list.filter(function (x) { return !x.builtin; });
    var starters = list.filter(function (x) { return x.builtin; });
    body.append(
      group("Your papers", own, "Nothing here yet. Start with New paper, or make a copy of a starter paper below and change it."),
      group("Starter papers", starters, "No starter papers are installed.",
        "These cannot be changed. Make a copy to put in your own texts and questions."));
  }

  function group(title, items, empty, hint) {
    var ul = el("ul", { class: "te-papers" });
    items.forEach(function (x) { ul.appendChild(row(x)); });
    return el("section", { class: "te-group" },
      el("h2", { text: title }),
      hint && items.length ? el("p", { class: "te-muted", text: hint }) : "",
      items.length ? ul : el("p", { class: "te-empty", text: empty }));
  }

  function row(x) {
    var name = x.title || "Untitled";
    var href = "#exam/" + encodeURIComponent(x.id);
    var acts = el("div", { class: "te-row-actions" },
      button("Use in a session", function () { T.pendingExam = x.id; location.hash = "#sessions"; }, "", "Use " + name + " in a session"));
    if (!x.builtin) acts.appendChild(button("Edit", function () { T.go(href); }, "quiet", "Edit " + name));
    else acts.appendChild(button("Look through", function () { T.go(href); }, "quiet", "Look through " + name));
    acts.appendChild(button(x.builtin ? "Make a copy" : "Duplicate", function () { duplicate(x.id); }, "quiet", (x.builtin ? "Make a copy of " : "Duplicate ") + name));
    acts.appendChild(button("Export", function () { exportFile(x.id).catch(oops); }, "quiet", "Export " + name));
    if (!x.builtin) acts.appendChild(button("Delete", function () { remove(x); }, "quiet te-del", "Delete " + name));
    var link = el("a", { href: href, class: "te-paper-title", text: name });
    link.dir = "auto";
    return el("li", {},
      el("div", { class: "te-paper" }, link,
        el("div", { class: "te-muted" }, x.subject ? [el("bdi", { text: x.subject }), " · "] : "", facts(x))),
      acts);
  }

  async function duplicate(id) {
    try {
      var copy = await T.api("POST", "exams/" + encodeURIComponent(id) + "/duplicate");
      U.toast("Copy made. You are editing the copy.");
      T.go("#exam/" + encodeURIComponent((copy.exam || copy).id));
    } catch (e) { oops(e); }
  }

  async function remove(x) {
    var sure = await U.dialog({
      title: "Delete this paper?",
      body: "\u201c" + (x.title || "Untitled") + "\u201d will be deleted for good. Sessions that already use it keep their own copy.",
      actions: [{ label: "Cancel", value: null }, { label: "Delete paper", value: "yes", danger: true }]
    });
    if (sure !== "yes") return;
    try {
      await T.api("DELETE", "exams/" + encodeURIComponent(x.id));
      U.store.del(DRAFT + x.id);
      U.toast("Paper deleted.");
      T.reload();
    } catch (e) { oops(e); }
  }

  async function newPaper() {
    var body = el("div", { class: "te-templates", role: "radiogroup", "aria-label": "Start from" });
    TEMPLATES.forEach(function (t, i) {
      var r = el("input", { type: "radio", name: "te-template", value: String(i), id: "te-template-" + i });
      r.checked = i === 0;
      body.appendChild(el("label", { class: "te-template", for: "te-template-" + i }, r,
        el("span", {}, el("strong", { text: t.name }), el("span", { class: "te-muted", text: t.note }))));
    });
    var go = await U.dialog({
      title: "New paper",
      body: body,
      actions: [{ label: "Cancel", value: null }, { label: "Create", value: "go", primary: true }]
    });
    if (go !== "go") return;
    var picked = body.querySelector("input:checked");
    await startNew(TEMPLATES[picked ? Number(picked.value) : 0].make());
  }

  async function startNew(exam, errors) {
    if (U.store.get(DRAFT + "new")) {
      var sure = await U.dialog({
        title: "Replace the unsaved paper?",
        body: "You have another new paper that was never saved. Starting this one throws it away.",
        actions: [{ label: "Keep the unsaved paper", value: null }, { label: "Replace it", value: "yes", danger: true }]
      });
      if (sure !== "yes") return;
      U.store.del(DRAFT + "new");
    }
    pendingNew = { exam: exam, errors: errors || null };
    T.go("#exam/new");
  }

  /* ---------- import and export ---------- */

  function mapMarkup(x, fn) { // every place an image can appear
    var jobs = [];
    function one(obj, key) { jobs.push(fn(obj[key] || "").then(function (v) { obj[key] = v; })); }
    one(x, "instructions");
    x.parts.forEach(function (p) {
      one(p, "source");
      p.questions.forEach(function (q) { one(q, "prompt"); });
    });
    return Promise.all(jobs);
  }

  async function replaceAsync(text, re, fn) {
    var out = "", last = 0, m;
    re.lastIndex = 0;
    while ((m = re.exec(text))) {
      out += text.slice(last, m.index) + (await fn(m));
      last = m.index + m[0].length;
    }
    return out + text.slice(last);
  }

  function toDataUrl(blob) {
    return new Promise(function (ok, no) {
      var r = new FileReader();
      r.onload = function () { ok(r.result); };
      r.onerror = no;
      r.readAsDataURL(blob);
    });
  }

  // Images travel inside the file, so a paper can be moved to another computer.
  async function exportFile(id) {
    var full = await T.api("GET", "exams/" + encodeURIComponent(id));
    var x = payload(normalise(full.exam || full));
    var missing = 0;
    await mapMarkup(x, function (text) {
      return replaceAsync(text, /\]\((\/media\/[\w.-]+)\)/g, async function (m) {
        try {
          var res = await fetch(m[1]);
          if (!res.ok) throw new Error("missing");
          return "](" + (await toDataUrl(await res.blob())) + ")";
        } catch (e) { missing++; return m[0]; }
      });
    });
    var url = URL.createObjectURL(new Blob([JSON.stringify(x, null, 2)], { type: "application/json" }));
    var a = el("a", { href: url, download: (x.title || "paper").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") + ".json" });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
    if (missing) U.toast(plural(missing, "image") + " could not be put in the file.", { kind: "error" });
  }

  function dataToBlob(url) {
    var m = /^data:(image\/[a-z]+);base64,(.*)$/.exec(url);
    var bin = atob(m[2]);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: m[1] });
  }

  async function importFile(f) {
    var raw;
    try {
      raw = JSON.parse((await f.text()).replace(/^\uFEFF/, ""));
    } catch (e) {
      throw new Error("That file is not a paper exported from Exam Room.");
    }
    var items = Array.isArray(raw) ? raw : [raw && raw.exam ? raw.exam : raw];
    if (!items.length || !items.every(function (x) { return x && typeof x === "object" && Array.isArray(x.parts); })) {
      throw new Error("That file is not a paper exported from Exam Room.");
    }
    var saved = [];
    for (var i = 0; i < items.length; i++) {
      var x = normalise(items[i]);
      await mapMarkup(x, function (text) {
        return replaceAsync(text, /\]\((data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+)\)/g, async function (m) {
          var up = await T.api("POST", "media", dataToBlob(m[1]));
          return "](" + up.url + ")";
        });
      });
      try {
        var done = await T.api("POST", "exams", payload(x));
        saved.push(done.exam || done);
      } catch (e) {
        if (e.status !== 400 || !e.fields.length) throw e;
        if (saved.length) U.toast(plural(saved.length, "paper") + " imported before this one.");
        await startNew(x, e.fields); // let the teacher put it right
        return;
      }
    }
    U.toast(saved.length === 1 ? "Imported \u201c" + saved[0].title + "\u201d." : saved.length + " papers imported.");
    T.reload();
  }

  /* ---------- text fields with formatting ---------- */

  function replaceRange(ta, s, e, text, selS, selE) {
    ta.focus();
    ta.setSelectionRange(s, e);
    var ok = false;
    try { // keeps the browser's own undo working
      ok = text === "" ? document.execCommand("delete") : document.execCommand("insertText", false, text);
    } catch (err) { /* fall through */ }
    if (!ok) {
      ta.setRangeText(text, s, e, "end");
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }
    ta.setSelectionRange(selS, selE);
  }

  function wrap(ta, mark, sample) {
    var v = ta.value, s = ta.selectionStart, e = ta.selectionEnd, n = mark.length;
    while (s < e && /\s/.test(v[s])) s++;
    while (e > s && /\s/.test(v[e - 1])) e--;
    if (s === e) {
      replaceRange(ta, s, e, mark + sample + mark, s + n, s + n + sample.length);
      return;
    }
    // count the asterisks touching the selection: 1 italic, 2 bold, 3 both
    var before = /\**$/.exec(v.slice(0, s))[0].length, after = /^\**/.exec(v.slice(e))[0].length;
    var stars = Math.min(before, after);
    if (stars === 3 || stars === n) {
      var inner = v.slice(s, e);
      replaceRange(ta, s - n, e + n, inner, s - n, e - n);
      return;
    }
    var text = v.slice(s, e).split("\n").map(function (line) {
      var m = /^(\s*(?:##\s+|-\s+|>\s+)?)(.*?)(\s*)$/.exec(line);
      return m[2] ? m[1] + mark + m[2] + mark + m[3] : line;
    }).join("\n");
    var single = text.indexOf("\n") < 0;
    replaceRange(ta, s, e, text, single ? s + n : s, single ? s + text.length - n : s + text.length);
  }

  function lines(ta, fn, sample) {
    var v = ta.value;
    var s = v.lastIndexOf("\n", ta.selectionStart - 1) + 1;
    var e = ta.selectionEnd;
    if (e > ta.selectionStart && v[e - 1] === "\n") e--;
    var end = v.indexOf("\n", e);
    if (end < 0) end = v.length;
    var block = v.slice(s, end);
    if (!block.trim()) {
      var r = fn(sample, false), at = r.indexOf(sample);
      replaceRange(ta, s, end, r, s + at, s + at + sample.length);
      return;
    }
    var rows = block.split("\n").filter(function (l) { return l.trim(); });
    var on = rows.every(function (l) { return fn(l, null); });
    var text = block.split("\n").map(function (l) { return l.trim() ? fn(l, on) : l; }).join("\n");
    replaceRange(ta, s, end, text, text.indexOf("\n") < 0 ? s + text.length : s, s + text.length);
  }

  function prefix(p) {
    return function (line, on) {
      if (on === null) return line.indexOf(p) === 0;
      if (on) return line.slice(p.length);
      return p + line.replace(/^\s*(?:##|-|>)\s+/, "").trim();
    };
  }
  function bracket(line, on) {
    if (on === null) return /^\[.*\]$/.test(line.trim());
    return on ? line.trim().slice(1, -1) : "[" + line.trim() + "]";
  }

  async function insertImage(ta) {
    var at = ta.selectionStart;
    var file = el("input", { type: "file", accept: "image/png,image/jpeg,image/webp,image/gif", id: "te-img-file" });
    var alt = el("input", { type: "text", id: "te-img-alt", maxlength: "300" });
    var err = el("p", { class: "te-error", role: "alert" });
    var body = el("div", {},
      el("div", { class: "field" }, el("label", { for: "te-img-file", text: "Image file (PNG, JPEG, WebP or GIF, up to 5 MB)" }), file),
      el("div", { class: "field" }, el("label", { for: "te-img-alt", text: "What the image shows" }), alt,
        el("p", { class: "te-hint", text: "Read out to students who cannot see the image. Describe it without giving answers away." })),
      err);
    for (;;) {
      var v = await U.dialog({
        title: "Insert an image", body: body,
        actions: [{ label: "Cancel", value: null }, { label: "Insert image", value: "go", primary: true }]
      });
      if (v !== "go") { ta.focus(); return; }
      var f = file.files[0];
      var words = alt.value.replace(/[\[\]\n]/g, " ").trim();
      if (!f) { err.textContent = "Choose an image file first."; continue; }
      if (f.size > 5 * 1024 * 1024) { err.textContent = "That image is larger than 5 MB. Choose a smaller one."; continue; }
      if (!words) { err.textContent = "Say in a few words what the image shows."; continue; }
      try {
        var up = await T.api("POST", "media", f);
        if (!ta.isConnected) return;
        var text = ta.value, end = text.indexOf("\n", at);
        if (end < 0) end = text.length;
        var add = (text.slice(0, end).trim() && text[end - 1] !== "\n" ? "\n" : "") + "![" + words + "](" + up.url + ")" + (text[end] === "\n" ? "" : "\n");
        replaceRange(ta, end, end, add, end + add.length, end + add.length);
        return;
      } catch (e) { err.textContent = e.message; }
    }
  }

  function toolbar(ta, full, label) {
    var bar = el("div", { class: "te-format", role: "toolbar", "aria-label": "Formatting for " + label });
    function add(text, title, fn, cls) {
      var b = el("button", { type: "button", class: "te-fmt " + (cls || ""), text: text, title: title });
      b.addEventListener("mousedown", function (ev) { ev.preventDefault(); }); // keep the selection
      b.addEventListener("click", fn);
      bar.appendChild(b);
    }
    add("Bold", "Bold (Ctrl+B)", function () { wrap(ta, "**", "bold text"); }, "te-fmt-b");
    add("Italic", "Italic (Ctrl+I)", function () { wrap(ta, "*", "italic text"); }, "te-fmt-i");
    if (full) add("Heading", "Make this line a heading", function () { lines(ta, prefix("## "), "Heading"); });
    add("Bullets", "Make these lines a bulleted list", function () { lines(ta, prefix("- "), "First point"); });
    if (full) {
      add("Verse", "Keep line breaks, for poems and lyrics", function () { lines(ta, prefix("> "), "First line of the poem"); });
      add("Image description", "A boxed note that describes a picture or layout", function () { lines(ta, bracket, "Describe what the picture shows"); });
      add("Insert image", "Upload a picture", function () { insertImage(ta).catch(oops); });
    }
    ta.addEventListener("keydown", function (ev) {
      if (!(ev.ctrlKey || ev.metaKey) || ev.altKey || ev.shiftKey) return;
      var k = ev.key.toLowerCase();
      if (k === "b") { ev.preventDefault(); wrap(ta, "**", "bold text"); }
      if (k === "i") { ev.preventDefault(); wrap(ta, "*", "italic text"); }
    });
    return bar;
  }

  function show(box, text, lang, dir) {
    box.textContent = "";
    box.lang = lang;
    box.dir = dir;
    box.appendChild(Exam.markup.render(text, { lang: lang, dir: dir }));
  }

  /* ---------- paper as students see it (in-page preview) ---------- */

  function paperView(x) {
    var root = el("div", { class: "te-pv" });
    var tabs = el("div", { class: "te-pv-tabs", role: "group", "aria-label": "Parts of the paper" });
    var body = el("div", { class: "te-pv-body" });
    var intro = el("div", { class: "te-pv-intro" });
    show(intro, x.instructions, x.lang, x.dir);
    var n = 0;
    var starts = x.parts.map(function (p) { var s = n; n += p.questions.length; return s; });
    function open(i) {
      Array.prototype.forEach.call(tabs.children, function (b, k) { b.setAttribute("aria-pressed", String(k === i)); });
      var p = x.parts[i];
      body.textContent = "";
      body.dir = p.dir || x.dir;
      body.classList.toggle("te-pv-single", !p.source.trim());
      if (p.source.trim()) {
        var src = el("div", { class: "te-pv-source", tabindex: "0", role: "region", "aria-label": "Source text" });
        show(src, p.source, p.lang || x.lang, p.dir || x.dir);
        body.appendChild(src);
      }
      var right = el("div", { class: "te-pv-questions" });
      if (x.choose) right.appendChild(el("p", { class: "te-muted te-pv-choose", dir: "ltr", text: "Students choose " + x.choose + " of " + x.parts.length + ". A \u201cChoose this question\u201d button appears here." }));
      p.questions.forEach(function (q, k) {
        var prompt = el("div", { class: "te-pv-prompt" });
        show(prompt, q.prompt, x.lang, x.dir);
        var box = el("div", { class: "te-pv-q" },
          el("div", { class: "te-pv-qhead", dir: "ltr" }, el("strong", { text: "Question " + (starts[i] + k + 1) }), el("span", { class: "te-muted", text: plural(q.marks || 0, "mark") })),
          prompt);
        if (q.type === "mc") {
          (q.options || []).forEach(function (o, j) {
            var opt = el("div", { class: "te-pv-option", dir: x.dir }, el("span", { text: String.fromCharCode(65 + j) }), el("span", { text: o }));
            box.appendChild(opt);
          });
        } else {
          box.appendChild(el("div", { class: "te-pv-answer " + q.type, dir: "ltr", text: "Students type their answer here." + (q.wordGuide ? " Length: " + q.wordGuide + "." : "") }));
        }
        right.appendChild(box);
      });
      body.appendChild(right);
    }
    x.parts.forEach(function (p, i) {
      var b = el("button", { type: "button", class: "te-pv-tab", text: p.title || "Part " + (i + 1), dir: "auto" });
      b.addEventListener("click", function () { open(i); });
      tabs.appendChild(b);
    });
    root.append(intro, tabs, body);
    if (x.parts.length) open(0);
    return root;
  }

  var closeOverlay = null;
  function previewOverlay(x) {
    var back = document.activeElement;
    var app = document.getElementById("te-app");
    var close = button("Close preview", function () { closeOverlay(); });
    var title = el("strong", { text: x.title || "Untitled", dir: "auto" });
    var box = el("div", { class: "te-overlay", role: "dialog", "aria-modal": "true", "aria-label": "Preview as student" },
      el("div", { class: "te-overlay-bar" },
        el("div", {}, title, el("span", { class: "te-muted", text: "Preview. " + (x.minutes || 0) + " min writing, " + (x.readingMinutes || 0) + " min reading, " + totals(x).toLowerCase() + "." })),
        close),
      paperView(x));
    function key(ev) { if (ev.key === "Escape") closeOverlay(); }
    closeOverlay = function () {
      document.removeEventListener("keydown", key);
      box.remove();
      app.inert = false;
      document.body.classList.remove("te-locked");
      closeOverlay = null;
      if (back && back.isConnected) back.focus();
    };
    document.body.appendChild(box);
    document.body.classList.add("te-locked");
    app.inert = true;
    document.addEventListener("keydown", key);
    close.focus();
  }

  /* ---------- editor ---------- */

  var ed = null; // the open editor: { id, exam, saved, dirty, leave }

  async function renderExam(root, id) {
    var start, errors = null, found = null, isNew = !has(id);
    if (isNew) {
      if (pendingNew) {
        start = pendingNew.exam;
        errors = pendingNew.errors;
        pendingNew = null;
      } else {
        var d = U.store.get(DRAFT + "new");
        if (!d) { T.go("#exams"); return; }
        start = normalise(d.exam);
      }
    } else {
      root.appendChild(el("p", { class: "te-muted", text: "Loading paper" }));
      var got = await T.api("GET", "exams/" + encodeURIComponent(id));
      if (!root.isConnected) return;
      root.textContent = "";
      var builtin = got.builtin;
      got = got.exam || got;
      if (builtin === undefined) builtin = got.builtin;
      start = normalise(got);
      if (builtin) { renderBuiltin(root, id, start); return; }
      found = U.store.get(DRAFT + id);
      if (found && JSON.stringify(found.exam) === JSON.stringify(start)) { U.store.del(DRAFT + id); found = null; }
    }
    editor(root, isNew ? "new" : id, start, errors, found);
  }

  function renderBuiltin(root, id, x) {
    root.append(
      el("div", { class: "te-head" },
        el("div", {}, el("h1", { text: x.title, dir: "auto" }),
          el("p", { class: "te-muted", text: "Starter paper. Make a copy to change it. " + x.minutes + " min writing, " + x.readingMinutes + " min reading, " + totals(x).toLowerCase() + "." })),
        el("div", { class: "te-actions" },
          button("Back to papers", function () { T.go("#exams"); }, "quiet"),
          button("Use in a session", function () { T.pendingExam = id; location.hash = "#sessions"; }),
          button("Make a copy to edit", function () { duplicate(id); }, "primary"))),
      paperView(x));
  }

  function editor(root, id, exam, errors, found) {
    var me = (ed = { id: id, exam: exam, saved: id === "new" ? null : JSON.stringify(exam), dirty: id === "new" });
    var counter = 0;
    var saving = false;

    function keepDraft() {
      if (ed !== me || !me.dirty) return;
      if (U.store.set(DRAFT + me.id, { exam: exam, at: Date.now() }) === false) me.noDraft = true;
    }
    var draftSoon = U.debounce(keepDraft, 600);
    function changed() {
      me.dirty = true;
      status();
      draftSoon();
    }
    function status() {
      state.textContent = saving ? "Saving" : me.dirty ? "Unsaved changes" : "All changes saved";
      state.classList.toggle("te-unsaved", me.dirty && !saving);
      save.disabled = saving;
      total.textContent = totals(exam);
    }
    function onUnload(ev) {
      keepDraft();
      if (me.dirty) { ev.preventDefault(); ev.returnValue = ""; }
    }
    function onKey(ev) {
      if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && ev.key.toLowerCase() === "s") {
        ev.preventDefault();
        if (!closeOverlay && root.isConnected) saveNow();
      }
    }
    window.addEventListener("beforeunload", onUnload);
    window.addEventListener("pagehide", keepDraft);
    document.addEventListener("keydown", onKey);
    me.leave = function () {
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("pagehide", keepDraft);
      document.removeEventListener("keydown", onKey);
      if (closeOverlay) closeOverlay();
      if (ed === me) ed = null;
    };
    me.discard = function () { me.dirty = false; U.store.del(DRAFT + me.id); };

    /* --- field builders --- */

    function field(label, input, path, hint, cls) {
      var key = "te-f" + ++counter;
      input.id = key;
      if (path) input.dataset.path = path;
      var err = el("p", { class: "te-error", id: key + "-e" });
      var ids = key + "-e";
      var box = el("div", { class: "field " + (cls || "") }, el("label", { for: key, text: label }), input);
      if (hint) { box.appendChild(el("p", { class: "te-hint", id: key + "-h", text: hint })); ids += " " + key + "-h"; }
      input.setAttribute("aria-describedby", ids);
      box.appendChild(err);
      return box;
    }
    function text(label, obj, key, path, hint, cls) {
      var i = el("input", { type: "text", dir: "auto" });
      i.value = obj[key] || "";
      i.addEventListener("input", function () { obj[key] = i.value; changed(); if (key === "title") links(); });
      return field(label, i, path, hint, cls);
    }
    function number(label, obj, key, path, min, max, hint) {
      var i = el("input", { type: "number", min: String(min), max: String(max), step: "1", inputmode: "numeric" });
      i.value = obj[key] == null ? "" : obj[key];
      i.addEventListener("input", function () { obj[key] = i.value === "" ? null : Number(i.value); changed(); });
      i.addEventListener("wheel", function () { i.blur(); }, { passive: true }); // no accidental changes while scrolling
      return field(label, i, path, hint, "te-narrow");
    }
    function markup(label, obj, key, path, opts) {
      var lang = opts.lang || exam.lang, dir = opts.dir || exam.dir;
      var ta = el("textarea", { rows: String(opts.rows), dir: dir, lang: lang, class: "te-text" + (opts.full ? " te-source" : "") });
      ta.value = obj[key] || "";
      var pv = el("div", { class: "te-preview" });
      var pvBox = el("div", { class: "te-preview-box" }, el("div", { class: "te-preview-label", text: "Preview" }), pv);
      function paint() {
        var plain = !/[*[\]!]|^\s*(?:##|-|>)\s/m.test(ta.value);
        pvBox.hidden = !opts.full && plain;
        if (pvBox.hidden) return;
        if (ta.value.trim()) show(pv, ta.value, lang, dir);
        else { pv.textContent = ""; pv.dir = "ltr"; pv.appendChild(el("p", { class: "te-muted", text: "The text appears here as students will see it." })); }
      }
      var paintSoon = U.debounce(paint, 120);
      ta.addEventListener("input", function () { obj[key] = ta.value; changed(); paintSoon(); });
      var box = field(label, ta, path, opts.hint);
      box.insertBefore(toolbar(ta, !!opts.full, label), ta);
      paint();
      return el("div", { class: "te-markup" + (opts.full ? " te-side" : "") }, box, pvBox);
    }

    /* --- paper details --- */

    function details() {
      var box = el("section", { class: "te-block", id: "te-details", "aria-label": "Paper details" });
      var langs = LANGS.slice();
      if (!langs.some(function (l) { return l[0] === exam.lang; })) langs.push([exam.lang, exam.lang]);
      var lang = select(langs, exam.lang, function (v) {
        exam.lang = v;
        exam.dir = RTL[v] ? "rtl" : "ltr";
        changed();
        redraw(".te-lang");
      });
      lang.classList.add("te-lang");
      var dir = select([["ltr", "Left to right"], ["rtl", "Right to left"]], exam.dir, function (v) { exam.dir = v; changed(); redraw(".te-dir"); });
      dir.classList.add("te-dir");
      var opts = [["", "All of them"]];
      for (var n = 1; n < Math.max(exam.parts.length, (exam.choose || 0) + 1); n++) opts.push([String(n), n + " of " + exam.parts.length + ", their choice"]);
      var choose = select(opts, exam.choose ? String(exam.choose) : "", function (v) { exam.choose = v ? Number(v) : null; changed(); });
      var practice = el("input", { type: "checkbox", id: "te-practice" });
      practice.checked = exam.practice;
      practice.addEventListener("change", function () { exam.practice = practice.checked; changed(); });
      box.append(
        el("h2", { text: "Paper details" }),
        el("div", { class: "te-grid" }, text("Title", exam, "title", "title", "", "te-wide"), text("Subject", exam, "subject", "subject", "", "te-wide")),
        el("div", { class: "te-grid" },
          field("Language of the paper", lang, "lang"),
          field("Text direction", dir, "dir"),
          number("Reading minutes", exam, "readingMinutes", "readingMinutes", 0, 60),
          number("Writing minutes", exam, "minutes", "minutes", 1, 600),
          field("Parts students answer", choose, "choose")),
        markup("Instructions to students", exam, "instructions", "instructions", { rows: 2 }),
        el("div", { class: "te-check" }, practice,
          el("label", { for: "te-practice" }, el("span", { text: "Show on the practice page" }),
            el("span", { class: "te-hint", text: "Anyone who can reach the practice page can then read the paper and its multiple choice answers. Leave this off for a real test." }))));
      return box;
    }

    /* --- parts and questions --- */

    function nextId(prefix, used) {
      var n = 1;
      while (used.indexOf(prefix + n) >= 0) n++;
      return prefix + n;
    }
    function allQ() {
      return exam.parts.reduce(function (a, p) { return a.concat(p.questions.map(function (q) { return q.id; })); }, []);
    }
    function moveButtons(list, i, what, key) {
      function go(step) {
        var item = list.splice(i, 1)[0];
        list.splice(i + step, 0, item);
        changed();
        var again = "[data-key='" + key + (step < 0 ? "-up" : "-down") + "']";
        redraw(again);
      }
      var up = button("Move up", function () { go(-1); }, "quiet te-mini", "Move " + what + " up");
      var down = button("Move down", function () { go(1); }, "quiet te-mini", "Move " + what + " down");
      up.dataset.key = key + "-up";
      down.dataset.key = key + "-down";
      up.disabled = i === 0;
      down.disabled = i === list.length - 1;
      return [up, down];
    }
    async function drop(list, i, what, full, focus) {
      if (full) {
        var sure = await U.dialog({
          title: "Remove " + what + "?", body: "Everything written in it is removed too.",
          actions: [{ label: "Cancel", value: null }, { label: "Remove", value: "yes", danger: true }]
        });
        if (sure !== "yes") return;
      }
      list.splice(i, 1);
      if (exam.choose && exam.choose >= exam.parts.length) exam.choose = null;
      changed();
      redraw(focus);
    }

    function partBlock(p, i) {
      var name = "part " + (i + 1);
      var path = "parts." + i;
      var box = el("section", { class: "te-block te-part", id: "te-part-" + i, tabindex: "-1", "aria-label": "Part " + (i + 1) });
      var del = button("Remove part", function () { drop(exam.parts, i, name, p.source.trim() || p.questions.some(function (q) { return q.prompt.trim(); }), ".te-add-part"); }, "quiet te-mini te-del", "Remove " + name);
      del.disabled = exam.parts.length === 1;
      box.appendChild(el("div", { class: "te-block-head" }, el("h2", { text: "Part " + (i + 1) }), el("div", { class: "te-actions" }, moveButtons(exam.parts, i, name, p.id), del)));
      var langs = [["", "Same as the paper (" + langName(exam.lang) + ")"]].concat(LANGS);
      if (p.lang && !LANGS.some(function (l) { return l[0] === p.lang; })) langs.push([p.lang, p.lang]);
      var lang = select(langs, p.lang || "", function (v) {
        if (v) { p.lang = v; p.dir = RTL[v] ? "rtl" : "ltr"; } else { delete p.lang; delete p.dir; }
        changed();
        redraw("[data-key='" + p.id + "-lang']");
      });
      lang.dataset.key = p.id + "-lang";
      box.appendChild(el("div", { class: "te-grid" }, text("Name shown to students", p, "title", path + ".title", "", "te-wide"), field("Language of the source text", lang, path + ".lang")));
      if (p.source.trim() || p.showSource) {
        box.appendChild(markup("Source text", p, "source", path + ".source", {
          full: true, rows: 14, lang: p.lang, dir: p.dir, hint: "One paragraph per line. Leave this empty if there is no text to read."
        }));
      } else {
        var add = button("Add a source text", function () {
          Object.defineProperty(p, "showSource", { value: true, configurable: true }); // not saved: hidden from JSON
          redraw("[data-path='" + path + ".source']");
        });
        add.dataset.path = path + ".source";
        add.id = "te-f" + ++counter;
        box.appendChild(el("div", { class: "field" }, add, el("p", { class: "te-hint", text: "A passage, poem or image students read beside their answer." }), el("p", { class: "te-error", id: add.id + "-e" })));
      }
      p.questions.forEach(function (q, k) { box.appendChild(questionBlock(p, i, q, k)); });
      var row = el("div", { class: "te-actions te-add-row", tabindex: "-1" }, button("Add a question", function () {
        var q = question(nextId("q", allQ()), "essay", 10);
        p.questions.push(q);
        changed();
        redraw("[data-key='" + q.id + "-type']");
      }));
      row.firstChild.dataset.path = path + ".questions";
      row.firstChild.dataset.key = p.id + "-add";
      row.firstChild.id = "te-f" + ++counter;
      row.appendChild(el("p", { class: "te-error", id: row.firstChild.id + "-e" }));
      box.appendChild(row);
      return box;
    }

    function questionBlock(p, i, q, k) {
      var name = "question " + (k + 1) + " in part " + (i + 1);
      var path = "parts." + i + ".questions." + k;
      var type = select(TYPES, q.type, function (v) {
        q.type = v;
        if (v === "mc" && !q.options) { q.options = ["", "", "", ""]; q.answer = 0; }
        changed();
        redraw("[data-key='" + q.id + "-type']");
      });
      type.dataset.key = q.id + "-type";
      var del = button("Remove question", function () { drop(p.questions, k, name, q.prompt.trim(), "[data-key='" + p.id + "-add']"); }, "quiet te-mini te-del", "Remove " + name);
      del.disabled = p.questions.length === 1;
      var box = el("fieldset", { class: "te-question" }, el("legend", { class: "sr-only", text: "Question " + (k + 1) + " in part " + (i + 1) }),
        el("div", { class: "te-block-head" }, el("h3", { text: "Question " + (k + 1) }), el("div", { class: "te-actions" }, moveButtons(p.questions, k, name, q.id), del)),
        el("div", { class: "te-grid" },
          field("Type of answer", type, path + ".type"),
          number("Marks", q, "marks", path + ".marks", 0, 200),
          q.type === "mc" ? "" : text("Suggested length (optional)", q, "wordGuide", path + ".wordGuide", "For example: 250 to 400 words")),
        markup("Question", q, "prompt", path + ".prompt", { rows: 3 }));
      if (q.type === "mc") box.appendChild(options(q, path));
      else {
        var marks = box.querySelector("[data-path='" + path + ".marks']");
        marks.disabled = !!(q.criteria && q.criteria.length);
        var criteria = Exam.criteria.editor({
          q: q, path: path, lang: p.lang || exam.lang, changed: changed, total: function (n) { marks.value = n; },
          redraw: function () { redraw("[data-key='" + q.id + "-criteria']"); }
        });
        criteria.dataset.path = path + ".criteria";
        criteria.id = "te-f" + ++counter;
        box.append(criteria, el("p", { class: "te-error", id: criteria.id + "-e" }));
      }
      return box;
    }

    function options(q, path) {
      var key = "te-f" + ++counter;
      var list = el("div", { class: "te-options", role: "group", "aria-label": "Options", id: key, "data-path": path + ".options", tabindex: "-1" });
      q.options.forEach(function (o, j) {
        var letter = String.fromCharCode(65 + j);
        var pick = el("input", { type: "radio", name: "te-key-" + q.id, "aria-label": "Option " + letter + " is correct" });
        pick.checked = q.answer === j;
        pick.addEventListener("change", function () { q.answer = j; changed(); });
        if (j === 0) { pick.dataset.path = path + ".answer"; pick.id = key + "-a"; }
        var i = el("input", { type: "text", dir: exam.dir, lang: exam.lang, "aria-label": "Option " + letter, id: key + "-o" + j });
        i.dataset.path = path + ".options." + j;
        i.value = o;
        i.addEventListener("input", function () { q.options[j] = i.value; changed(); });
        var del = button("Remove", function () {
          q.options.splice(j, 1);
          if (q.answer === j) q.answer = null;
          else if (q.answer > j) q.answer--;
          changed();
          redraw("[data-key='" + q.id + "-opt']");
        }, "quiet te-mini", "Remove option " + letter);
        del.disabled = q.options.length <= 2;
        list.appendChild(el("div", { class: "te-option" }, el("label", { class: "te-key" }, pick, el("span", { text: letter })), i, del,
          el("p", { class: "te-error", id: key + "-o" + j + "-e" })));
      });
      var add = button("Add an option", function () {
        q.options.push("");
        changed();
        redraw("[data-path='" + path + ".options." + (q.options.length - 1) + "']");
      });
      add.dataset.key = q.id + "-opt";
      add.disabled = q.options.length >= 10;
      return el("div", { class: "te-options-box" }, el("p", { class: "te-hint", text: "Fill in the options and mark the correct one." }),
        list, el("p", { class: "te-error", id: key + "-e" }), el("p", { class: "te-error", id: key + "-a-e" }), add);
    }

    function redraw(focus) {
      var y = window.scrollY;
      counter = 0;
      form.style.minHeight = form.offsetHeight + "px";
      form.textContent = "";
      form.appendChild(details());
      exam.parts.forEach(function (p, i) { form.appendChild(partBlock(p, i)); });
      var add = button("Add a part", function () {
        exam.parts.push({
          id: nextId("p", exam.parts.map(function (p) { return p.id; })), title: "Part " + (exam.parts.length + 1), source: "",
          questions: [question(nextId("q", allQ()), "essay", 10)]
        });
        changed();
        redraw("[data-path='parts." + (exam.parts.length - 1) + ".title']");
      }, "te-add-part");
      add.dataset.path = "parts";
      add.id = "te-f" + ++counter;
      form.append(add, el("p", { class: "te-error", id: add.id + "-e" }));
      form.style.minHeight = "";
      links();
      status();
      if (me.errors) paintErrors();
      window.scrollTo(0, y);
      var target = focus && form.querySelector(focus);
      if (target) {
        if (target.disabled) target = target.parentNode.querySelector("button:not(:disabled)") || target;
        target.focus();
        target.scrollIntoView({ block: "nearest" });
      }
    }

    function links() {
      jump.textContent = "";
      function one(label, sel) {
        jump.appendChild(el("button", { type: "button", class: "te-jump", dir: "auto", text: label, onclick: function () {
          var t = form.querySelector(sel);
          t.scrollIntoView({ block: "start" });
          var f = t.querySelector("input,select,textarea,button");
          if (f) f.focus({ preventScroll: true });
        } }));
      }
      one("Details", "#te-details");
      exam.parts.forEach(function (p, i) { one(p.title.trim() || "Part " + (i + 1), "#te-part-" + i); });
    }

    /* --- errors --- */

    function find(path) {
      var p = str(path).replace(/\[(\d+)\]/g, ".$1").replace(/^\.|^exam\./, "");
      while (p) {
        var hit = form.querySelector('[data-path="' + p.replace(/["\\]/g, "") + '"]');
        if (hit) return hit;
        p = p.indexOf(".") < 0 ? "" : p.slice(0, p.lastIndexOf("."));
      }
      return null;
    }
    function paintErrors() {
      form.querySelectorAll(".te-error").forEach(function (e) { e.textContent = ""; });
      form.querySelectorAll("[aria-invalid]").forEach(function (e) { e.removeAttribute("aria-invalid"); });
      summary.textContent = "";
      summary.hidden = !me.errors;
      if (!me.errors) return;
      summary.appendChild(el("p", {}, el("strong", { text: plural(me.errors.length, "thing") + " to put right before this paper can be saved" })));
      var ul = el("ul", {});
      me.errors.forEach(function (f) {
        var input = find(f.path);
        if (input) {
          input.setAttribute("aria-invalid", "true");
          var slot = document.getElementById(input.id + "-e");
          if (slot && slot.textContent.indexOf(f.message) < 0) slot.textContent += (slot.textContent ? " " : "") + f.message;
        }
        var li = el("li", {});
        if (input) {
          li.appendChild(el("button", { type: "button", class: "te-link", text: f.message, onclick: function () {
            var again = find(f.path);
            if (again) { again.focus(); again.scrollIntoView({ block: "center" }); }
          } }));
        } else li.textContent = f.message;
        ul.appendChild(li);
      });
      summary.appendChild(ul);
    }

    /* --- saving --- */

    async function saveNow() {
      if (saving) return false;
      saving = true;
      status();
      keepDraft();
      var sent = JSON.stringify(exam);
      try {
        var out = payload(exam), res;
        if (me.id === "new") res = await T.api("POST", "exams", out);
        else res = await T.api("PUT", "exams/" + encodeURIComponent(me.id), Object.assign({ id: me.id }, out));
        res = (res && res.exam) || res;
        U.store.del(DRAFT + me.id);
        if (me.id === "new") {
          me.id = res.id;
          heading.textContent = "Edit paper";
          if (ed === me) T.renamed("#exam/" + encodeURIComponent(me.id));
        }
        me.dirty = JSON.stringify(exam) !== sent; // typed while saving
        me.errors = null;
        notice.hidden = true;
        if (me.dirty) keepDraft();
        paintErrors();
        U.toast("Paper saved.");
        return true;
      } catch (e) {
        if (e.fields && e.fields.length) {
          me.errors = e.fields;
          paintErrors();
          summary.focus();
          summary.scrollIntoView({ block: "center" });
        } else {
          U.toast("Not saved. " + e.message, { kind: "error" });
        }
        return false;
      } finally {
        saving = false;
        status();
      }
    }
    me.save = saveNow;

    function preview() {
      if (exam.practice && !me.dirty) window.open("/practice", "_blank", "noopener");
      else previewOverlay(clone(exam));
    }

    /* --- page --- */

    var heading = el("h1", { class: "te-bar-title", text: id === "new" ? "New paper" : "Edit paper" });
    var state = el("span", { class: "te-state", role: "status" });
    var total = el("span", { class: "te-muted" });
    var save = button("Save paper", saveNow, "primary");
    var jump = el("nav", { class: "te-jumps", "aria-label": "Go to a part" });
    var summary = el("div", { class: "te-problem", tabindex: "-1", role: "alert" });
    summary.hidden = true;
    var notice = el("div", { class: "te-note" });
    notice.hidden = !found;
    var form = el("div", { class: "te-form" });
    if (found) {
      notice.append(
        el("p", { text: "Changes from " + new Date(found.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) + " were never saved. They are kept on this computer only." }),
        el("div", { class: "te-actions" },
          button("Bring them back", function () {
            exam = me.exam = normalise(found.exam);
            notice.hidden = true;
            changed();
            redraw();
          }),
          button("Throw them away", function () {
            if (!me.dirty) U.store.del(DRAFT + me.id);
            notice.hidden = true;
          }, "quiet")));
    }
    root.append(
      el("div", { class: "te-bar" },
        el("div", { class: "te-bar-row" },
          el("a", { href: "#exams", class: "te-back", text: "All papers" }),
          heading,
          state, total,
          el("div", { class: "te-actions te-bar-end" }, button("Preview as student", preview), save)),
        jump),
      notice, summary, form);
    if (errors) me.errors = errors;
    redraw();
    if (me.dirty) keepDraft();
  }

  async function canLeave() {
    if (!ed || !ed.dirty) return true;
    var me = ed;
    var v = await U.dialog({
      title: "Save your changes?",
      body: "This paper has changes that are not saved yet.",
      actions: [{ label: "Keep editing", value: null }, { label: "Leave without saving", value: "drop", danger: true }, { label: "Save and leave", value: "save", primary: true }]
    });
    if (v === "drop") { me.discard(); return true; }
    if (v === "save") return me.save();
    return false;
  }

  T.view("exams", { render: renderList });
  T.view("exam", { render: renderExam, canLeave: canLeave, leave: function () { if (ed) ed.leave(); } });
})();

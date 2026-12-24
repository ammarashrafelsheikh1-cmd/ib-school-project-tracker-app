/* Writing panes.
   Exam.editor.create({lang,dir,type,value,onInput,readOnly,label,wordGuide,maxChars})
     -> {el, setReadOnly(b), getValue(), setValue(v), focus()}
   Exam.editor.protect(textarea, {maxChars})  same paste guard and settings for any other textarea (used by notes)
   Exam.editor.forgetClips(overwrite)         empty the in-exam clipboard when another student starts on the same page;
                                              overwrite also clears the device clipboard if text was copied in the exam */
(function () {
  "use strict";
  var Exam = window.Exam = window.Exam || {};
  var DEFAULT_MAX = 60000;
  var LONG = 80;               // characters arriving in one step that nobody types
  var inserting = false;       // true while this file inserts text itself

  /* ---------- in-exam clipboard, shared by every pane and the source text ---------- */

  var clips = [];            // newest first: {raw, norm}
  var carried = false;       // the device clipboard may still hold text from this exam
  var fields = [];           // every protected textarea
  var expectedUndo = null;   // the pane a toolbar undo or redo was asked for

  function normalise(s) {
    s = String(s == null ? "" : s);
    if (s.normalize) s = s.normalize("NFC");
    return s.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\u00ad]/g, "").replace(/\s+/g, " ").trim();
  }

  function remember(raw) {
    var norm = normalise(raw);
    if (!norm) return;
    clips = clips.filter(function (c) { return c.norm !== norm; });
    clips.unshift({ raw: raw, norm: norm });
    if (clips.length > 20) clips.length = 20;
  }

  // For the end of an exam. The device's own clipboard may still hold part of an essay, which the next student could paste into
  // another app, so when something was copied it is overwritten. Browsers only allow that during a tap or a key press.
  function forgetClips(overwrite) {
    var copied = clips.length > 0 || carried;
    clips = [];
    fields = fields.filter(function (f) { return f.isConnected; });
    if (!overwrite || !copied) return;
    carried = true;
    function put(e) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.clipboardData) { e.clipboardData.setData("text/plain", " "); carried = false; }
    }
    window.addEventListener("copy", put, true);
    var t = document.createElement("textarea"), was = document.activeElement;
    t.value = "-";
    t.className = "sr-only";
    t.readOnly = true;
    document.body.appendChild(t);
    t.select();
    try { document.execCommand("copy"); } catch (e) { /* not allowed here */ }
    t.remove();
    if (was && was.focus) was.focus({ preventScroll: true });
    window.removeEventListener("copy", put, true);
  }

  function isTextField(n) {
    return !!n && (n.tagName === "TEXTAREA" || (n.tagName === "INPUT" && /^(text|search|)$/.test(n.type || "")));
  }

  function selectedText(target) {
    if (isTextField(target)) return target.value.slice(target.selectionStart, target.selectionEnd);
    var s = window.getSelection && window.getSelection();
    return s ? String(s) : "";
  }

  // Text already visible in the exam is not outside material. This also covers a copy made just before a page reload,
  // which the in-memory clipboard no longer knows about.
  function fromInside(text, self) {   // self: a field that already contains the text and so proves nothing
    var norm = normalise(text);
    if (!norm) return true;
    if (clips.some(function (c) { return c.norm === norm; })) return true;
    if (fields.some(function (f) { return f !== self && f.isConnected && normalise(f.value).indexOf(norm) >= 0; })) return true;
    return !!document.body && normalise(document.body.textContent).indexOf(norm) >= 0;
  }

  function onCopy(e) { remember(selectedText(e.target)); }
  document.addEventListener("copy", onCopy, true);
  document.addEventListener("cut", onCopy, true);
  document.addEventListener("dragstart", function (e) { remember(selectedText(e.target)); }, true);

  // A file dropped anywhere would make the browser leave the exam.
  function stopFiles(e) {
    var types = e.dataTransfer && e.dataTransfer.types;
    if (types && Array.prototype.indexOf.call(types, "Files") >= 0) {
      e.preventDefault();
      if (e.type === "dragover") e.dataTransfer.dropEffect = "none";
    }
  }
  document.addEventListener("dragover", stopFiles);
  document.addEventListener("drop", stopFiles);

  /* The browser keeps one undo list for the whole page, so undo in one answer can reach into another.
     Refuse any step that would change a pane other than the one in use. */
  document.addEventListener("beforeinput", function (e) {
    if (!/^history/.test(e.inputType || "")) return;
    if (fields.indexOf(e.target) >= 0 && document.activeElement !== e.target) e.preventDefault();
  }, true);
  var strayUndo = false;
  document.addEventListener("input", function (e) {
    if (expectedUndo && e.target !== expectedUndo) { strayUndo = true; e.stopImmediatePropagation(); }
  }, true);

  function history(ta, cmd) {
    var opposite = cmd === "undo" ? "redo" : "undo", before = ta.value, other;
    focusField(ta);
    expectedUndo = ta;
    strayUndo = false;
    try {
      document.execCommand(cmd);
      if (strayUndo) {
        other = document.activeElement;
        document.execCommand(opposite);
        if (other !== ta) focusField(ta);
      }
    } catch (err) { /* not supported: nothing changed */ }
    expectedUndo = null;
    if (ta.value === before) toast(cmd === "undo" ? "Nothing more to undo in this answer." : "Nothing more to redo in this answer.");
  }

  /* ---------- helpers ---------- */

  function toast(msg) {
    if (Exam.util && Exam.util.toast) Exam.util.toast(msg);
  }

  function focusField(ta) {
    if (document.activeElement === ta) return;
    var top = ta.scrollTop, left = ta.scrollLeft;
    try { ta.focus({ preventScroll: true }); } catch (e) { ta.focus(); }
    ta.scrollTop = top; ta.scrollLeft = left;
  }

  function insertText(ta, text) {
    if (ta.readOnly || ta.disabled) return false;
    focusField(ta);
    var before = ta.value, ok = false;
    inserting = true;
    // Safari joins this to the typing before it, and one Undo would then take both away. Moving the caret ends the run of typing.
    var from = ta.selectionStart, to = ta.selectionEnd;
    if (before) { ta.setSelectionRange(from ? 0 : before.length, from ? 0 : before.length); ta.setSelectionRange(from, to); }
    try { ok = document.execCommand("insertText", false, text); } catch (e) { ok = false; }
    inserting = false;
    if (!ok && ta.value === before) {
      var room = ta.maxLength > 0 ? ta.maxLength - (before.length - (ta.selectionEnd - ta.selectionStart)) : text.length;
      ta.setRangeText(text.slice(0, Math.max(0, room)), ta.selectionStart, ta.selectionEnd, "end");
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }
    return true;
  }

  function insertPair(ta, open, close) {
    var s = ta.selectionStart, e = ta.selectionEnd, inner = ta.value.slice(s, e);
    if (!insertText(ta, open + inner + close)) return;
    var at = s + open.length;
    if (ta.value.substr(s, open.length) === open) ta.setSelectionRange(at, at + inner.length);
  }

  function blocked(what) {
    document.dispatchEvent(new CustomEvent("exam:event", { detail: { type: "paste_blocked", detail: what } }));
    toast("You can only paste text you copied inside this exam.");
  }

  function characters(text) {
    var n = Array.from(text).length;
    return n + (n === 1 ? " character" : " characters");
  }

  /* ---------- guard for any textarea ---------- */

  function protect(ta, opts) {
    opts = opts || {};
    var attrs = {
      spellcheck: "false", autocorrect: "off", autocomplete: "off", autocapitalize: "off", writingsuggestions: "false",
      translate: "no", "data-gramm": "false", "data-gramm_editor": "false", "data-enable-grammarly": "false",
      "data-lt-active": "false", "data-ms-editor": "false", "data-1p-ignore": "", "data-lpignore": "true"
    };
    Object.keys(attrs).forEach(function (k) { ta.setAttribute(k, attrs[k]); });
    ta.spellcheck = false;
    var max = opts.maxChars || DEFAULT_MAX, warned = false;
    ta.maxLength = max;
    fields.push(ta);

    function check(e, data) {
      var text = "", files = 0;
      if (data) { text = data.getData("text/plain") || data.getData("text") || ""; files = data.files ? data.files.length : 0; }
      if (ta.readOnly) { e.preventDefault(); return; }
      if (text && fromInside(text)) {
        var room = max - (ta.value.length - (ta.selectionEnd - ta.selectionStart));
        if (text.length > room) toast("There was not enough room, so part of the pasted text was left out.");
        return;                                   // the browser inserts it, so undo works
      }
      e.preventDefault();
      blocked(text ? characters(text) : files ? "a file" : "no readable text");
    }
    ta.addEventListener("paste", function (e) { check(e, e.clipboardData); });
    ta.addEventListener("drop", function (e) { check(e, e.dataTransfer); });
    ta.addEventListener("beforeinput", function (e) {   // routes that skip the paste event
      if (!/^insertFrom(Paste|Drop|Yank)/.test(e.inputType || "")) return;
      var t = e.data || (e.dataTransfer && e.dataTransfer.getData("text/plain")) || "";
      if (t && !fromInside(t)) { e.preventDefault(); blocked(characters(t)); }
    });
    // Some Android keyboards insert from their own clipboard as if it had been typed, and rewriting tools replace whole passages,
    // both without a paste event. Dictation and handwriting look the same, so this is noted for the teacher and never blocked.
    var size = -1;
    ta.addEventListener("focus", function () { size = ta.value.length; });
    ta.addEventListener("beforeinput", function () { size = ta.value.length - (ta.selectionEnd - ta.selectionStart); });
    ta.addEventListener("input", function (e) {
      var added = size < 0 ? 0 : ta.value.length - size, kind = e.inputType || "";
      size = ta.value.length;
      if (added >= LONG && !inserting && /^insert(Text|CompositionText|FromComposition|ReplacementText)?$/.test(kind) &&
          !fromInside(ta.value.slice(Math.max(0, ta.selectionEnd - added), ta.selectionEnd), ta)) {
        document.dispatchEvent(new CustomEvent("exam:event", { detail: { type: "long_insert", detail: added + " characters" } }));
      }
    });
    ta.addEventListener("input", function () {
      if (ta.value.length >= max) {
        if (!warned) toast("This box is full (" + max.toLocaleString("en") + " characters).");
        warned = true;
      } else warned = false;
    });
    return ta;
  }

  /* ---------- special characters ---------- */

  function chars(s) { return s.split(" "); }
  function upper(list) { return list.filter(function (c) { return c !== "ß"; }).map(function (c) { return c.toUpperCase(); }); }
  var pair = function (a, b, name) { return { open: a, close: b, name: name }; };
  var named = function (c, name, show) { return { ch: c, name: name, show: show }; };

  var FR = chars("à â æ ç é è ê ë î ï ô œ ù û ü ÿ");
  var ES = chars("á é í ó ú ü ñ");
  var DE = chars("ä ö ü ß");
  var LATIN_PUNCT = [pair("“", "”", "Double quotation marks"), pair("‘", "’", "Single quotation marks"),
    named("’", "Apostrophe"), named("–", "En dash"), named("—", "Em dash"), named("…", "Ellipsis")];

  var PALETTES = {
    en: [["Punctuation", LATIN_PUNCT], ["Accents", chars("à á â ä ç é è ê ë í î ï ñ ó ô ö ú ù û ü æ œ")],
      ["Capitals", chars("À Á Ç É È Ê Í Ñ Ó Ö Ú Ü Æ Œ")]],
    fr: [["Accents", FR], ["Capitals", upper(FR)],
      ["Punctuation", [pair("«\u00a0", "\u00a0»", "French quotation marks")].concat(LATIN_PUNCT)]],
    es: [["Accents", ES], ["Capitals", upper(ES)],
      ["Punctuation", [named("¿", "Opening question mark"), named("¡", "Opening exclamation mark"), pair("¿", "?", "Question marks"),
        pair("¡", "!", "Exclamation marks"), pair("«", "»", "Angle quotation marks"), named("ª", "Feminine ordinal"), named("º", "Masculine ordinal")].concat(LATIN_PUNCT)]],
    de: [["Letters", DE], ["Capitals", upper(DE).concat(["ẞ"])],
      ["Punctuation", [pair("„", "“", "German quotation marks"), pair("‚", "‘", "German single quotation marks"),
        pair("»", "«", "Angle quotation marks"), named("’", "Apostrophe"), named("–", "Dash"), named("…", "Ellipsis"), named("§", "Section sign")]]],
    ar: [
      ["Punctuation", [named("،", "Arabic comma"), named("؛", "Arabic semicolon"), named("؟", "Arabic question mark"),
        pair("«", "»", "Quotation marks"), pair("(", ")", "Brackets"), pair("﴿", "﴾", "Ornate brackets"), named("–", "Dash"), named("…", "Ellipsis"),
        named("ـ", "Tatweel")]],
      ["Letters", [named("ء", "Hamza"), named("أ", "Alef with hamza above"), named("إ", "Alef with hamza below"), named("آ", "Alef with madda"),
        named("ؤ", "Waw with hamza"), named("ئ", "Yeh with hamza"), named("ٱ", "Alef wasla"), named("ى", "Alef maksura"), named("ة", "Teh marbuta"), named("لا", "Lam alef")]],
      ["Vowel marks", [named("\u064e", "Fatha"), named("\u064f", "Damma"), named("\u0650", "Kasra"), named("\u0652", "Sukun"), named("\u0651", "Shadda"),
        named("\u064b", "Tanwin fath"), named("\u064c", "Tanwin damm"), named("\u064d", "Tanwin kasr"), named("\u0670", "Dagger alef")]
        .map(function (k) { k.show = "\u25cc" + k.ch; return k; })],
      ["Digits", chars("٠ ١ ٢ ٣ ٤ ٥ ٦ ٧ ٨ ٩")]
    ]
  };
  var SAMPLE = { ar: "أ إ", fr: "é ç", es: "ñ ¿", de: "ä ß", en: "é “”" };

  /* ---------- small DOM pieces ---------- */

  function el(tag, attrs) { return Exam.util.el.apply(null, arguments); }

  var ICONS = {
    undo: "M8 5 4 9l4 4M4.5 9H14a5 5 0 0 1 0 10h-3", redo: "M16 5l4 4-4 4M19.500 9H10a5 5 0 0 0 0 10h3",
    cut: "M8.200 8 19 18M8.200 16 19 6M9 6.500a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0ZM9 17.500a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0Z",
    copy: "M9 9h10v11H9zM15 9V4H5v11h4", paste: "M9 5H6v15h12V5h-3M9 3.500h6V7H9zM9 11.500h6M9 15h6",
    lock: "M7 11V8a5 5 0 0 1 10 0v3M5.500 11h13v9h-13z"
  };
  function icon(name) {
    var ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"), p = document.createElementNS(ns, "path");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true"); svg.setAttribute("class", "ed-icon");
    p.setAttribute("d", ICONS[name]); svg.appendChild(p);
    return svg;
  }

  // One tab stop per toolbar; arrow keys move between its buttons.
  function roving(bar) {
    function items() { return Array.prototype.filter.call(bar.querySelectorAll("button"), function (b) { return !b.disabled && !b.hidden; }); }
    function mark(cur) { Array.prototype.forEach.call(bar.querySelectorAll("button"), function (b) { b.tabIndex = b === cur ? 0 : -1; }); }
    bar.addEventListener("focusin", function (e) { if (e.target.tagName === "BUTTON") mark(e.target); });
    bar.addEventListener("keydown", function (e) {
      var list = items(), i = list.indexOf(document.activeElement), rtl = getComputedStyle(bar).direction === "rtl", to = -1;
      if (i < 0) return;
      if (e.key === (rtl ? "ArrowLeft" : "ArrowRight")) to = (i + 1) % list.length;
      else if (e.key === (rtl ? "ArrowRight" : "ArrowLeft")) to = (i - 1 + list.length) % list.length;
      else if (e.key === "Home") to = 0;
      else if (e.key === "End") to = list.length - 1;
      if (to >= 0) { e.preventDefault(); list[to].focus(); }
    });
    function refresh() {
      var list = items(), cur = list.filter(function (b) { return b.tabIndex === 0; })[0];
      mark(cur || list[0]);
    }
    refresh();
    return refresh;
  }

  /* ---------- the pane ---------- */

  var countHidden = false;     // the same choice applies to every pane on the page
  var countDraws = [];
  var seq = 0;

  function create(o) {
    o = o || {};
    var lang = o.lang || "en", dir = o.dir || (/^(ar|fa|he|ur)\b/.test(lang) ? "rtl" : "ltr"), base = lang.slice(0, 2).toLowerCase();
    var short = o.type === "short", readOnly = false, id = "ed-" + (++seq);

    var ta = el("textarea", { class: "ed-text", id: id, dir: dir, lang: lang, "aria-label": o.label || "Your answer" });
    if (short) ta.rows = 5;
    protect(ta, { maxChars: o.maxChars });
    ta.value = o.value == null ? "" : String(o.value);

    function button(name, label, keys, run) {
      var b = el("button", { type: "button", class: "ed-btn", title: keys ? label + " (" + keys + ")" : label, "aria-label": label });
      b.appendChild(icon(name));
      b.addEventListener("click", run);
      return b;
    }
    var mod = /Mac|iP(hone|ad|od)/.test(navigator.platform || "") ? "Cmd" : "Ctrl";

    var undo = button("undo", "Undo", mod + "+Z", function () { history(ta, "undo"); });
    var redo = button("redo", "Redo", mod === "Cmd" ? "Cmd+Shift+Z" : "Ctrl+Y", function () { history(ta, "redo"); });
    var cut = button("cut", "Cut", mod + "+X", function () { take(true); });
    var copy = button("copy", "Copy", mod + "+C", function () { take(false); });
    var paste = button("paste", "Paste", mod + "+V", function () {
      if (!clips.length) { focusField(ta); toast("Nothing to paste yet. Copy some text in this exam first."); return; }
      if (clips[0].raw.length > ta.maxLength - ta.value.length + (ta.selectionEnd - ta.selectionStart))
        toast("There was not enough room, so part of the pasted text was left out.");
      insertText(ta, clips[0].raw.replace(/\r\n?/g, "\n"));
    });
    // Copies a selection in this answer or, when there is none, a selection in the source text.
    function take(remove) {
      var own = ta.value.slice(ta.selectionStart, ta.selectionEnd), outside = own ? "" : selectedText(null);
      if (!own && !(outside && !remove)) { focusField(ta); toast("Select some text first."); return; }
      if (own) focusField(ta);
      try { document.execCommand("copy"); } catch (e) { /* the in-exam clipboard below still has it */ }
      remember(own || outside);
      if (own && remove && !readOnly) {
        var ok = false, before = ta.value;
        try { ok = document.execCommand("delete"); } catch (e) { ok = false; }
        if (!ok && ta.value === before) { ta.setRangeText("", ta.selectionStart, ta.selectionEnd, "end"); ta.dispatchEvent(new Event("input", { bubbles: true })); }
      }
    }

    var sample = el("span", { class: "ed-sample", lang: base, "aria-hidden": "true", text: SAMPLE[base] || SAMPLE.en });
    var special = el("button", { type: "button", class: "ed-btn ed-special", "aria-expanded": "false", "aria-controls": id + "-chars",
      "aria-label": "Special characters", title: "Special characters" }, sample);
    var palette = buildPalette();
    palette.id = id + "-chars";
    palette.hidden = true;
    special.addEventListener("click", function () { showPalette(palette.hidden); });
    function showPalette(open) {
      palette.hidden = !open;
      special.setAttribute("aria-expanded", String(open));
    }
    palette.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); showPalette(false); special.focus(); }
    });

    var state = el("span", { class: "ed-state" }, icon("lock"), el("span", { text: "Typing is off" }));
    state.hidden = true;
    var toolbar = el("div", { class: "ed-toolbar", role: "toolbar", "aria-label": "Writing tools", "aria-controls": id, dir: "ltr" },
      el("span", { class: "ed-group" }, undo, redo), el("span", { class: "ed-group" }, cut, copy, paste), el("span", { class: "ed-group" }, special), state);
    var refreshRoving = roving(toolbar);

    // Buttons must not take the caret out of the answer when tapped.
    [toolbar, palette].forEach(function (bar) {
      bar.addEventListener("mousedown", function (e) { if (e.target.closest("button")) e.preventDefault(); });
    });

    function buildPalette() {
      var box = el("div", { class: "ed-palette", role: "toolbar", "aria-label": "Special characters", dir: base === "ar" ? "rtl" : "ltr" });
      (PALETTES[base] || PALETTES.en).forEach(function (g) {
        var keys = el("div", { class: "ed-keys", role: "group", "aria-label": g[0] });
        g[1].forEach(function (k) {
          if (typeof k === "string") k = { ch: k };
          var show = k.show || (k.open ? k.open.trim() + "\u2009" + k.close.trim() : k.ch);
          var b = el("button", { type: "button", class: "ed-key" + (k.open ? " ed-key-pair" : ""), lang: base, text: show });
          if (k.name) { b.setAttribute("aria-label", k.name); b.title = k.name; }
          b.addEventListener("click", function () {
            // Keyboard users stay on the palette; pointer users never left the answer.
            var back = document.activeElement === b ? b : null;
            if (k.open) { insertPair(ta, k.open, k.close); return; }
            insertText(ta, k.ch);
            if (back) back.focus();
          });
          keys.appendChild(b);
        });
        box.appendChild(keys);
      });
      roving(box);
      return box;
    }

    var countText = el("span", { class: "ed-count-n" });
    var countBtn = el("button", { type: "button", class: "ed-count-btn" });
    countBtn.addEventListener("click", function () {
      countHidden = !countHidden;
      countDraws.forEach(function (draw) { draw(); });
    });
    var foot = el("div", { class: "ed-foot", dir: "ltr" });
    if (o.wordGuide) foot.appendChild(el("span", { class: "ed-guide", dir: "auto", text: o.wordGuide }));
    foot.appendChild(el("span", { class: "ed-count" }, countText, countBtn));

    function drawCount() {
      countText.hidden = countHidden;
      countBtn.textContent = countHidden ? "Show word count" : "Hide";
      countBtn.setAttribute("aria-label", countHidden ? "Show word count" : "Hide word count");
      if (countHidden) return;
      var n = Exam.util.countWords(ta.value);
      countText.textContent = n + (n === 1 ? " word" : " words");
    }
    var timer = 0;
    function countSoon() {
      if (!timer) timer = setTimeout(function () { timer = 0; drawCount(); }, 150);
    }
    countDraws.push(drawCount);

    var root = el("div", { class: "ed " + (short ? "ed-short" : "ed-essay") }, toolbar, palette, ta, foot);

    ta.addEventListener("input", function () {
      if (typeof o.onInput === "function") o.onInput(ta.value);
      countSoon();
    });

    function setReadOnly(b) {
      b = !!b;
      if (b === readOnly) return;
      // Leaving the field first commits a half-finished IME word, so it is not lost.
      if (b && document.activeElement === ta) ta.blur();
      readOnly = b;
      ta.readOnly = b;
      ta.setAttribute("aria-readonly", String(b));
      root.classList.toggle("ed-locked", b);
      [undo, redo, cut, paste, special].forEach(function (x) { x.disabled = b; });
      if (b) showPalette(false);
      state.hidden = !b;
      refreshRoving();
    }

    function setValue(v) {
      v = v == null ? "" : String(v);
      if (v === ta.value) return;
      var s = ta.selectionStart, e = ta.selectionEnd, top = ta.scrollTop;
      ta.value = v;
      ta.setSelectionRange(Math.min(s, v.length), Math.min(e, v.length));
      ta.scrollTop = top;
      drawCount();
    }

    drawCount();
    if (o.readOnly) setReadOnly(true);
    return {
      el: root, setReadOnly: setReadOnly, setValue: setValue,
      getValue: function () { return ta.value; },
      focus: function () { focusField(ta); }
    };
  }

  Exam.editor = { create: create, protect: protect, forgetClips: forgetClips };
})();

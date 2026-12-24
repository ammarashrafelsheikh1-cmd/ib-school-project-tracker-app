/* Exam.util: small helpers shared by every page. No dependencies. */
(function () {
  "use strict";
  var Exam = (window.Exam = window.Exam || {});

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"'`]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" }[c];
    });
  }

  function append(node, child) {
    if (child == null || child === false || child === true) return;
    if (Array.isArray(child)) child.forEach(function (c) { append(node, c); });
    else node.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }

  // el("button", {class:"btn", text:"Go", onclick:fn, dataset:{id:1}, style:{top:"1px"}}, ...children)
  function el(tag, attrs) {
    var node = document.createElement(tag);
    var late = null;
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (k.indexOf("aria-") === 0 && typeof v === "boolean") { node.setAttribute(k, String(v)); return; }
      if (v == null || v === false) return;
      if (k === "class" || k === "className") node.className = Array.isArray(v) ? v.filter(Boolean).join(" ") : v;
      else if (k === "text") node.textContent = v;
      else if (k === "dataset") Object.keys(v).forEach(function (d) { if (v[d] != null) node.dataset[d] = v[d]; });
      else if (k === "style" && typeof v === "object") {
        Object.keys(v).forEach(function (p) {
          if (v[p] == null) return;
          if (p.indexOf("-") >= 0) node.style.setProperty(p, v[p]); else node.style[p] = v[p];
        });
      } else if (/^on/.test(k) && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === "value") late = v; // a select needs its options first
      else if (k === "checked" || k === "selected") { node[k] = !!v; if (v) node.setAttribute(k, ""); }
      else node.setAttribute(k, v === true ? "" : v);
    });
    for (var i = 2; i < arguments.length; i++) append(node, arguments[i]);
    if (late !== null) {
      if ("value" in node && tag.toLowerCase() !== "li") node.value = late;
      if (!/^(textarea|select)$/i.test(tag)) node.setAttribute("value", late);
    }
    return node;
  }

  function $(sel, root) { return (root || document).querySelector(sel); }

  // crypto.randomUUID needs https; getRandomValues does not.
  function uid() {
    var a = new Uint8Array(12), i;
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(a);
    else for (i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256);
    var out = "";
    for (i = 0; i < a.length; i++) out += ("0" + a[i].toString(16)).slice(-2);
    return out;
  }

  // Whitespace and long dashes separate words; "l'homme" and "well-known" are one word each.
  // Combining marks (Arabic diacritics) and tatweel are ignored. Han and kana count one per character.
  function countWords(s) {
    var text = String(s == null ? "" : s).normalize("NFC").replace(/[\p{M}\u0640\u200b-\u200f\u2060\ufeff]/gu, "");
    var cjk = 0;
    text = text.replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu, function () { cjk++; return " "; });
    var n = 0;
    text.split(/[\s\u2013\u2014\u2026]+/).forEach(function (w) { if (/[\p{L}\p{N}]/u.test(w)) n++; });
    return n + cjk;
  }

  function fmtTime(ms) {
    var t = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
    var h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    var ss = (s < 10 ? "0" : "") + s;
    return h ? h + ":" + (m < 10 ? "0" : "") + m + ":" + ss : m + ":" + ss;
  }

  function debounce(fn, ms) {
    var timer = null, args = null, self = null;
    function run() { timer = null; var a = args; args = null; fn.apply(self, a); }
    function d() { args = arguments; self = this; clearTimeout(timer); timer = setTimeout(run, ms); }
    d.flush = function () { if (timer) { clearTimeout(timer); run(); } };
    d.cancel = function () { clearTimeout(timer); timer = null; args = null; };
    return d;
  }

  /* ---------- storage ---------- */

  // When a write fails the value is kept in memory, and memory wins over the stale stored value.
  var memory = Object.create(null);

  // Some private windows and strict settings block localStorage. The browser's own history entry for this tab still survives
  // a reload, so the values are mirrored there: a reload then brings the student back into the exam.
  var blocked = false, mirrorTimer = null, mirroredAt = -1000;
  try { localStorage.setItem("exam-room:test", "1"); localStorage.removeItem("exam-room:test"); } catch (e) {
    // A full disk also fails to write, but what is stored can still be read.
    try { blocked = !window.localStorage || localStorage.length === 0; } catch (e2) { blocked = true; }
  }
  if (blocked) {
    try { Object.assign(memory, history.state && history.state.examStore); } catch (e) { /* nothing kept */ }
    window.addEventListener("pagehide", mirror);
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") mirror(); });
  }
  function mirror() {
    clearTimeout(mirrorTimer);
    mirrorTimer = null;
    mirroredAt = performance.now();
    try { history.replaceState(Object.assign({}, history.state, { examStore: Object.assign({}, memory) }), ""); } catch (e) { /* too big, or an embedded page */ }
  }
  // Safari allows 100 history changes in 30 seconds.
  function mirrorSoon() { if (blocked && !mirrorTimer) mirrorTimer = setTimeout(mirror, Math.max(0, mirroredAt + 400 - performance.now())); }

  var store = {
    get: function (key, def) {
      var raw = null;
      if (key in memory) raw = memory[key];
      else { try { raw = localStorage.getItem(key); } catch (e) { raw = null; } }
      if (raw == null) return def === undefined ? null : def;
      try { return JSON.parse(raw); } catch (e) { return def === undefined ? null : def; }
    },
    set: function (key, value) {
      var raw = JSON.stringify(value);
      try {
        localStorage.setItem(key, raw);
        delete memory[key];
        return true;
      } catch (e) {
        memory[key] = raw;
        mirrorSoon();
        return false;
      }
    },
    del: function (key) {
      delete memory[key];
      mirrorSoon();
      try { localStorage.removeItem(key); } catch (e) { /* blocked */ }
    }
  };

  /* ---------- dialog ---------- */

  var FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),' +
    'textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
  var stack = [];

  function focusables(box) {
    return Array.prototype.filter.call(box.querySelectorAll(FOCUSABLE), function (n) { return n.getClientRects().length > 0; });
  }

  // Resolves with the chosen action's value, or null when dismissed.
  // The returned promise has close(value) for callers that need to close it themselves.
  function dialog(opts) {
    opts = opts || {};
    var actions = opts.actions && opts.actions.length ? opts.actions : [{ label: "Close", value: null, primary: true }];
    var dismissable = opts.dismissable !== false;
    var previous = document.activeElement;
    var id = "dlg-" + uid().slice(0, 8);
    var resolve, done = false;
    var promise = new Promise(function (r) { resolve = r; });

    var buttons = actions.map(function (a) {
      return el("button", {
        type: "button",
        class: ["btn", a.primary && !a.danger && "primary", a.danger && "danger"],
        text: a.label,
        onclick: function () { close(typeof a.value === "function" ? a.value() : a.value === undefined ? a.label : a.value); }
      });
    });
    var primary = null;
    actions.forEach(function (a, i) { if (a.primary && !primary) primary = buttons[i]; });

    var body = el("div", { class: "dialog-body", id: id + "-b" });
    if (opts.body instanceof Node) body.appendChild(opts.body);
    else if (opts.body != null) String(opts.body).split(/\n+/).forEach(function (p) { body.appendChild(el("p", { text: p })); });

    var box = el("div", {
      class: ["dialog", opts.class], role: "dialog", "aria-modal": "true", tabindex: "-1",
      "aria-labelledby": opts.title ? id + "-t" : null,
      "aria-label": opts.title ? null : opts.label || "Message",
      "aria-describedby": typeof opts.body === "string" ? id + "-b" : null
    }, opts.title ? el("h2", { class: "dialog-title", id: id + "-t", text: opts.title }) : null, body,
      el("div", { class: "dialog-actions" }, buttons));
    var back = el("div", { class: "dialog-backdrop" }, box);
    var entry = { box: box };

    function onKey(e) {
      if (stack[stack.length - 1] !== entry) return;
      if (e.key === "Escape") {
        e.preventDefault(); e.stopPropagation();
        if (dismissable) close(null);
      } else if (e.key === "Tab") {
        var f = focusables(box), first = f[0], last = f[f.length - 1], at = document.activeElement;
        if (!first) { e.preventDefault(); box.focus(); }
        else if (e.shiftKey && (at === first || at === box || !box.contains(at))) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && (at === last || !box.contains(at))) { e.preventDefault(); first.focus(); }
      } else if (e.key === "Enter" && primary && !e.isComposing && e.target.matches &&
          e.target.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="file"])') && box.contains(e.target)) {
        e.preventDefault(); primary.click();
      }
    }
    function onFocus(e) {
      if (stack[stack.length - 1] === entry && !box.contains(e.target)) (focusables(box)[0] || box).focus();
    }
    function close(value) {
      if (done) return;
      done = true;
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("focusin", onFocus);
      stack.splice(stack.indexOf(entry), 1);
      back.remove();
      if (!stack.length) document.documentElement.classList.remove("has-dialog");
      if (previous && previous.isConnected && previous.focus) { try { previous.focus({ preventScroll: true }); } catch (e) { /* gone */ } }
      resolve(value === undefined ? null : value);
    }
    back.addEventListener("mousedown", function (e) { if (dismissable && e.target === back) { e.preventDefault(); close(null); } });

    stack.push(entry);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("focusin", onFocus);
    (opts.root || document.body).appendChild(back);
    document.documentElement.classList.add("has-dialog");
    // A danger action is never focused first unless it is all there is.
    var field = body.querySelector("[autofocus]") || body.querySelector('input:not([type="hidden"]),textarea,select');
    var safe = buttons.filter(function (b, i) { return !actions[i].danger; })[0];
    (field || primary && !primary.classList.contains("danger") && primary || safe || box).focus();
    promise.close = close;
    return promise;
  }

  /* ---------- toast ---------- */

  var toasts = null;
  // kind: "info" (default), "ok", "error". Returns a function that removes it.
  function toast(msg, opts) {
    opts = opts || {};
    if (!toasts || !toasts.isConnected) {
      toasts = el("div", { class: "toasts", role: "status", "aria-live": "polite" });
      document.body.appendChild(toasts);
    }
    var text = String(msg);
    Array.prototype.slice.call(toasts.children).forEach(function (t) { if (t.textContent === text) t.remove(); });
    while (toasts.children.length >= 3) toasts.firstChild.remove();
    var node = el("div", { class: ["toast", opts.kind], text: text });
    toasts.appendChild(node);
    var timer = setTimeout(remove, opts.ms || Math.max(4000, text.length * 70));
    function remove() { clearTimeout(timer); node.remove(); }
    node.addEventListener("click", remove);
    return remove;
  }

  Exam.util = {
    esc: esc, el: el, $: $, uid: uid, countWords: countWords, fmtTime: fmtTime, debounce: debounce,
    dialog: dialog, toast: toast, store: store
  };
})();

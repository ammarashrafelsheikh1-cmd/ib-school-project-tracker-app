/* Exam.annotate: highlights and margin notes on rendered text.
   A highlight is {id,s,e,style,note}; s and e are offsets into root.textContent, so nothing added to the root may contain text. */
(function () {
  "use strict";
  var Exam = (window.Exam = window.Exam || {});

  var STYLES = ["yellow", "blue", "pink", "underline"];
  var NAMES = { yellow: "Yellow", blue: "Blue", pink: "Pink", underline: "Underline" };
  var BLOCKS = "p,li,h1,h2,h3,h4,.an-line,figcaption,td,blockquote";
  var NOTE_MAX = 2000;
  var openPop = null; // one popover on the page at a time

  function h(tag, attrs, kids) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") node.textContent = attrs[k];
      else if (attrs[k] != null) node.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) node.appendChild(c); });
    return node;
  }

  function newId() {
    var u = Exam.util;
    return u && u.uid ? String(u.uid()) : "h" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function isEditable(n) {
    return !!(n && n.closest && n.closest("input,textarea,select,[contenteditable='true'],[contenteditable='']"));
  }

  function attach(root, opts) {
    var pop = null;        // { el, mode:"select"|"edit", id, s, e, undo, note, returnTo }
    var mouseDown = false;
    var inPop = false;     // a press that began in the popover must not be read as "selection lost"
    var touch = false;
    var timer = 0;
    var frame = 0;
    var destroyed = false;
    var dismissed = "";    // the selection the student closed the toolbar on
    var kb = null;         // { a, f, s, e } word indexes and offsets of the keyboard selection
    var hint = null;

    /* ---------- data ---------- */

    function list() {
      var l = opts.get && opts.get();
      return Array.isArray(l) ? l.slice() : [];
    }
    function enabled() { return !opts.enabled || !!opts.enabled(); }
    function byId(id) { return list().filter(function (x) { return x && String(x.id) === id; })[0] || null; }
    function emit(type, detail) { if (opts.onEvent) opts.onEvent({ t: Date.now(), type: type, detail: detail || "" }); }
    function save(l, repaint) {
      opts.set(l);
      if (repaint !== false) paint();
    }
    function patch(id, change, repaint) {
      save(list().map(function (x) { return x && String(x.id) === id ? Object.assign({}, x, change) : x; }), repaint);
    }

    /* ---------- offsets ---------- */

    function textNodes() {
      var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      var out = [];
      var at = 0;
      var n;
      while ((n = w.nextNode())) {
        if (n.data.length) out.push({ node: n, s: at, e: (at += n.data.length) });
      }
      return out;
    }

    function offsetOf(node, offset) {
      if (!root.contains(node)) {
        return root.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING ? 0 : root.textContent.length;
      }
      var r = document.createRange();
      r.selectNodeContents(root);
      r.setEnd(node, offset);
      return r.toString().length;
    }

    // An offset on a node boundary belongs to the following node for a start and the preceding one for an end.
    function pointAt(nodes, offset, isEnd) {
      for (var i = 0; i < nodes.length; i++) {
        var t = nodes[i];
        if (isEnd ? offset <= t.e : offset < t.e) return [t.node, Math.max(0, offset - t.s)];
      }
      var last = nodes[nodes.length - 1];
      return last ? [last.node, last.node.data.length] : [root, 0];
    }

    function rangeFor(s, e) {
      var nodes = textNodes();
      var a = pointAt(nodes, s, false);
      var b = pointAt(nodes, e, true);
      var r = document.createRange();
      r.setStart(a[0], a[1]);
      r.setEnd(b[0], b[1]);
      return r;
    }

    function readSelection() {
      var sel = document.getSelection();
      if (!sel || !sel.rangeCount || sel.isCollapsed || !root.contains(sel.anchorNode)) return null;
      var r = sel.getRangeAt(0);
      var s = offsetOf(r.startContainer, r.startOffset);
      var e = offsetOf(r.endContainer, r.endOffset);
      var text = root.textContent;
      var p = trim(text, s, e);
      return p && { s: p[0], e: p[1] };
    }

    // The range without spaces at its edges, or null when nothing is left.
    function trim(text, s, e) {
      e = Math.min(e, text.length);
      while (s < e && /\s/.test(text.charAt(s))) s++;
      while (e > s && /\s/.test(text.charAt(e - 1))) e--;
      return e > s ? [s, e] : null;
    }

    /* ---------- painting ---------- */

    function unpaint() {
      var marks = root.querySelectorAll(".an-mark, .an-pin");
      if (!marks.length) return;
      marks.forEach(function (m) {
        while (m.firstChild) m.parentNode.insertBefore(m.firstChild, m);
        m.remove();
      });
      root.normalize();
    }

    // Stored ranges can be stale or overlap. Clamp for display only; where two overlap the later one shows.
    function segments(length) {
      var items = list().filter(function (x) { return x && isFinite(x.s) && isFinite(x.e); }).map(function (x) {
        return { x: x, s: Math.max(0, Math.floor(x.s)), e: Math.min(length, Math.floor(x.e)) };
      }).filter(function (i) { return i.e > i.s; });
      var segs = [];
      items.forEach(function (item) {
        var next = [];
        segs.forEach(function (g) {
          if (g.e <= item.s || g.s >= item.e) { next.push(g); return; }
          if (g.s < item.s) next.push({ x: g.x, s: g.s, e: item.s });
          if (g.e > item.e) next.push({ x: g.x, s: item.e, e: g.e });
        });
        next.push(item);
        segs = next;
      });
      return segs.sort(function (a, b) { return a.s - b.s; });
    }

    function styleOf(x) { return STYLES.indexOf(x.style) < 0 ? "yellow" : x.style; }
    function noteOf(x) { return typeof x.note === "string" ? x.note : ""; }

    function paint() {
      if (destroyed) return;
      var sel = document.getSelection();
      var keep = null;
      if (sel && sel.rangeCount && root.contains(sel.anchorNode) && root.contains(sel.focusNode)) {
        keep = [offsetOf(sel.anchorNode, sel.anchorOffset), offsetOf(sel.focusNode, sel.focusOffset)];
      }
      var active = document.activeElement;
      var focusId = active && root.contains(active) && active.classList.contains("an-mark") ? active.getAttribute("data-an") : null;

      unpaint();
      var nodes = textNodes();
      var segs = segments(nodes.length ? nodes[nodes.length - 1].e : 0);
      var first = {};
      var last = {};
      var i = 0;
      nodes.forEach(function (t) {
        while (i < segs.length && segs[i].e <= t.s) i++;
        if (/^\s+$/.test(t.node.data) && /^(UL|OL|TABLE|TBODY|TR)$/.test(t.node.parentNode.nodeName)) return;
        var rest = t.node;
        var at = t.s;
        for (var j = i; j < segs.length && segs[j].s < t.e; j++) {
          var g = segs[j];
          var s = Math.max(g.s, t.s);
          var e = Math.min(g.e, t.e);
          if (s > at) { rest = rest.splitText(s - at); at = s; }
          var piece = rest;
          if (e < t.e) { rest = rest.splitText(e - at); at = e; }
          var id = String(g.x.id);
          var mark = h("mark", { "class": "an-mark an-" + styleOf(g.x) + (noteOf(g.x) ? " an-noted" : ""), "data-an": id });
          piece.parentNode.insertBefore(mark, piece);
          mark.appendChild(piece);
          if (!first[id]) first[id] = { mark: mark, x: g.x };
          last[id] = mark;
        }
      });
      // One tab stop per highlight, however many pieces it is drawn in.
      Object.keys(first).forEach(function (id) {
        var m = first[id].mark;
        var x = first[id].x;
        m.tabIndex = 0;
        m.setAttribute("role", "button");
        m.setAttribute("aria-haspopup", "dialog");
        m.setAttribute("aria-label", m.textContent + ", " + (styleOf(x) === "underline" ? "underlined" : styleOf(x) + " highlight") + (noteOf(x) ? ", has a note" : ""));
        if (noteOf(x)) {
          var end = last[id];
          end.parentNode.insertBefore(h("span", { "class": "an-pin", "data-an": id, "aria-hidden": "true" }), end.nextSibling);
        }
      });

      if (keep && nodes.length) {
        nodes = textNodes();
        var back = keep[0] > keep[1];
        var a = pointAt(nodes, keep[0], back);
        var f = pointAt(nodes, keep[1], !back);
        sel.setBaseAndExtent(a[0], a[1], f[0], f[1]);
      }
      if (focusId) focusMark(focusId);
    }

    function markFor(id, focusable) {
      var all = root.querySelectorAll(".an-mark" + (focusable ? "[tabindex]" : ""));
      for (var i = 0; i < all.length; i++) if (all[i].getAttribute("data-an") === id) return all[i];
      return null;
    }
    function focusMark(id) {
      var m = markFor(id, true);
      if (m) m.focus({ preventScroll: true });
      return !!m;
    }

    /* ---------- changing highlights ---------- */

    // The new highlight takes the stretch it covers. A note on an old one stays with whatever is left of it,
    // and moves into the new highlight if nothing is left.
    function add(s, e, style) {
      var text = root.textContent;
      var out = [];
      var notes = [];
      list().forEach(function (x) {
        if (!x || !(x.s < e && x.e > s)) { out.push(x); return; }
        var pieces = [trim(text, x.s, s), trim(text, e, x.e)].filter(Boolean);
        pieces.forEach(function (p, i) {
          out.push(Object.assign({}, x, { id: i ? newId() : x.id, s: p[0], e: p[1], note: i ? "" : noteOf(x) }));
        });
        if (!pieces.length && noteOf(x)) notes.push(noteOf(x));
      });
      var item = { id: newId(), s: s, e: e, style: style, note: notes.join("\n") };
      out.push(item);
      save(out);
      emit("highlight_added", style);
      return item;
    }

    function applyToSelection(style, withNote) {
      if (!pop || pop.mode !== "select") return;
      var p = pop;
      var byKeyboard = p.el.contains(document.activeElement) || document.activeElement === root;
      if (!enabled()) { close(); return; }
      var undo = list();
      close();
      var sel = document.getSelection();
      if (sel) sel.removeAllRanges();
      clearTimeout(timer);
      var item = add(p.s, p.e, style);
      if (withNote) openEdit(String(item.id), { focusNote: true, undo: item.note ? null : undo });
      else if (byKeyboard) root.focus({ preventScroll: true });
    }

    /* ---------- popover ---------- */

    function styleButtons(current, onPick) {
      return STYLES.map(function (st) {
        var b = h("button", {
          type: "button", "class": "an-btn", title: NAMES[st], "aria-label": NAMES[st],
          "aria-pressed": current == null ? null : String(st === current), "data-style": st
        }, [h("span", { "class": "an-swatch an-" + st, "aria-hidden": "true", text: "a" })]);
        b.addEventListener("click", function () { onPick(st); });
        return b;
      });
    }

    function textButton(label, fn, cls) {
      var b = h("button", { type: "button", "class": "an-btn an-word" + (cls ? " " + cls : ""), text: label });
      b.addEventListener("click", fn);
      return b;
    }

    function mount(p, label, role) {
      close();
      if (openPop) openPop();
      hideHint();
      p.el = h("div", { "class": "an-pop an-pop-" + p.mode, role: role, "aria-label": label, dir: "ltr", lang: "en" });
      p.el.addEventListener("pointerdown", function () { inPop = true; });
      // Pressing a button must not drop the text selection; the note field needs its normal behaviour.
      p.el.addEventListener("mousedown", function (ev) { if (!isEditable(ev.target)) ev.preventDefault(); });
      pop = p;
      openPop = close;
    }

    function show() {
      document.body.appendChild(pop.el);
      place();
    }

    function openSelect(sel) {
      mount({ mode: "select", s: sel.s, e: sel.e }, "Highlight the selected text", "toolbar");
      styleButtons(null, function (st) { applyToSelection(st); }).forEach(function (b) { pop.el.appendChild(b); });
      pop.el.appendChild(textButton("Add note", function () { applyToSelection("yellow", true); }));
      show();
    }

    function openEdit(id, o) {
      var x = byId(id);
      if (!x) return;
      o = o || {};
      var canEdit = enabled();
      if (!canEdit && !noteOf(x)) return;
      mount({ mode: "edit", id: id, undo: o.undo || null, returnTo: o.returnTo }, "Highlight", "dialog");
      var p = pop;

      var note = h("textarea", { "class": "an-note", rows: "3", dir: "auto", maxlength: String(NOTE_MAX), spellcheck: "false", autocomplete: "off", autocapitalize: "off", autocorrect: "off", writingsuggestions: "false", "data-gramm": "false", "data-gramm_editor": "false", "data-enable-grammarly": "false", "data-lt-active": "false" });
      note.value = noteOf(x);
      note.readOnly = !canEdit;
      p.note = note;
      note.addEventListener("input", function () {
        if (!enabled()) { note.readOnly = true; return; }
        patch(id, { note: note.value }, false); // stored on every key, drawn when the popover closes
        p.dirty = true;
      });
      var field = h("label", { "class": "an-field" }, [h("span", { text: "Note" }), note]);
      var tools = h("div", { "class": "an-row" });
      var foot = h("div", { "class": "an-row an-foot" });

      function normal() {
        foot.textContent = "";
        if (canEdit) foot.appendChild(textButton("Remove highlight", askRemove));
        foot.appendChild(textButton(canEdit ? "Done" : "Close", function () { finish(); }, "an-done"));
      }
      function askRemove() {
        if (!note.value.trim()) { remove(); return; }
        foot.textContent = "";
        foot.appendChild(h("span", { "class": "an-ask", role: "alert", text: "This also deletes your note." }));
        var keep = textButton("Keep", function () { normal(); foot.firstChild.focus(); });
        foot.appendChild(keep);
        foot.appendChild(textButton("Delete", remove, "an-danger"));
        keep.focus();
        place();
      }
      function remove() {
        if (!enabled()) { finish(); return; }
        p.undo = null;
        p.dirty = false;
        save(list().filter(function (y) { return !y || String(y.id) !== id; }));
        emit("highlight_removed");
        close();
        root.focus({ preventScroll: true });
      }

      if (canEdit) {
        styleButtons(styleOf(x), function (st) {
          if (!enabled()) { finish(); return; }
          patch(id, { style: st });
          p.undo = null; // choosing a colour means the highlight is wanted, note or no note
          emit("highlight_changed", st);
          tools.querySelectorAll("[data-style]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-style") === st)); });
        }).forEach(function (b) { tools.appendChild(b); });
        p.el.appendChild(tools);
      }
      p.el.appendChild(field);
      normal();
      p.el.appendChild(foot);
      show();
      if (o.focusNote) note.focus({ preventScroll: true });
      else if (o.keyboard) p.el.querySelector("button").focus({ preventScroll: true });
    }

    function close() {
      if (!pop) return;
      var p = pop;
      pop = null;
      inPop = false;
      openPop = null;
      p.el.remove();
      if (p.mode === "edit") {
        // "Add note" closed with nothing written: put things back as they were.
        if (p.undo && !p.note.value.trim() && enabled()) save(p.undo);
        else if (p.dirty) { paint(); emit("note_edited"); }
      }
    }

    // Close and hand focus back to where the student was reading.
    function finish() {
      if (!pop) return;
      var p = pop;
      var had = p.el.contains(document.activeElement);
      if (p.mode === "select") dismissed = p.s + ":" + p.e;
      close();
      if (had && !(p.id && focusMark(p.id))) root.focus({ preventScroll: true });
    }

    function place() {
      if (!pop) return;
      var rects;
      if (pop.mode === "select") rects = rangeFor(pop.s, pop.e).getClientRects();
      else {
        rects = [];
        root.querySelectorAll(".an-mark").forEach(function (m) {
          if (m.getAttribute("data-an") === pop.id) rects.push.apply(rects, m.getClientRects());
        });
      }
      rects = Array.prototype.filter.call(rects, function (r) { return r.width || r.height; });
      var vv = window.visualViewport;
      var vx = vv ? vv.offsetLeft : 0;
      var vy = vv ? vv.offsetTop : 0;
      var vw = vv ? vv.width : document.documentElement.clientWidth;
      var vh = vv ? vv.height : window.innerHeight;
      vw = Math.min(vw, document.documentElement.clientWidth);
      var gap = 8;
      var el = pop.el;
      el.style.maxWidth = vw - gap * 2 + "px";
      var w = el.offsetWidth;
      var ht = el.offsetHeight;
      if (!rects.length) rects = [root.getBoundingClientRect()];
      var clip = visibleBox();
      var top = Math.max(vy, clip.top);
      var bottom = Math.min(vy + vh, clip.bottom);
      var seen = rects.filter(function (r) { return r.bottom > top && r.top < bottom; });
      // Scrolled out of sight: hide the toolbar, but never a note someone may be typing in.
      el.classList.toggle("an-away", !seen.length && pop.mode === "select");
      if (!seen.length) seen = rects;
      var a = seen[0];
      var z = seen[seen.length - 1];
      // Phones and tablets put their own copy menu above the selection and drag handles below it.
      var space = touch && pop.mode === "select" ? 28 : gap;
      var above = a.top - ht - gap;
      var below = z.bottom + space;
      var fitsAbove = above >= vy + gap;
      var fitsBelow = below + ht <= vy + vh - gap;
      var up = (touch || pop.mode === "edit") ? !fitsBelow && fitsAbove : fitsAbove || !fitsBelow;
      var line = up ? a : z;
      var y = Math.min(Math.max(up ? above : below, vy + gap), Math.max(vy + gap, vy + vh - ht - gap));
      var x = Math.min(Math.max(line.left + line.width / 2 - w / 2, vx + gap), Math.max(vx + gap, vx + vw - w - gap));
      el.style.left = Math.round(x) + "px";
      el.style.top = Math.round(y) + "px";
    }

    // The part of the root's scrolling pane that is on screen.
    function visibleBox() {
      var box = { top: 0, bottom: window.innerHeight };
      for (var n = root; n && n !== document.documentElement; n = n.parentElement) {
        if (n === document.body) break;
        if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(n).overflowY)) {
          var r = n.getBoundingClientRect();
          box.top = Math.max(box.top, r.top);
          box.bottom = Math.min(box.bottom, r.bottom);
        }
      }
      return box;
    }

    /* ---------- selecting with mouse, touch or browser caret ---------- */

    var byMouse = false;
    function check() {
      clearTimeout(timer);
      if (destroyed || mouseDown || inPop || (pop && pop.mode === "edit")) return;
      var sel = readSelection();
      if (!sel || !enabled()) {
        if (pop) close();
        if (!sel) dismissed = "";
        return;
      }
      var key = sel.s + ":" + sel.e;
      if (key === dismissed) return;
      dismissed = "";
      if (pop && pop.s === sel.s && pop.e === sel.e) return;
      // Highlighter pen on: a mouse selection is marked at once. Touch and keyboard selections are still being adjusted, so they get the toolbar.
      var pen = byMouse && opts.pen && opts.pen();
      byMouse = false;
      if (pen) {
        if (pop) close();
        document.getSelection().removeAllRanges();
        add(sel.s, sel.e, pen);
        return;
      }
      openSelect(sel);
    }

    function onSelectionChange() {
      clearTimeout(timer);
      timer = setTimeout(check, touch ? 350 : 150);
    }
    function onPointerDown(ev) {
      touch = ev.pointerType !== "mouse"; // a finger or a stylus
      if (pop && pop.el.contains(ev.target)) return;
      inPop = false;
      hideHint();
      mouseDown = !touch && ev.button === 0;
      if (pop && (pop.mode === "edit" || !touch)) close();
      if (root.contains(ev.target)) dismissed = "";
      if (touch) dragStart(ev);
    }
    function onPointerUp(ev) {
      if (drag && ev.pointerId === drag.id) dragEnd(ev.type === "pointerup");
      var was = mouseDown || inPop;
      mouseDown = false;
      // Let the click on a popover button run first.
      setTimeout(function () { inPop = false; }, 0);
      byMouse = was && !touch;
      if (was) { clearTimeout(timer); timer = setTimeout(check, 30); }
    }
    /* With the highlighter pen on, a finger or stylus moving across the words marks them, a whole word at a time.
       Moving up or down still scrolls: the page's touch-action hands that to the browser, which cancels the drag. */
    var drag = null;
    function offsetAt(x, y) {
      var n, o, p;
      if (document.caretPositionFromPoint) { p = document.caretPositionFromPoint(x, y); n = p && p.offsetNode; o = p && p.offset; }
      else if (document.caretRangeFromPoint) { p = document.caretRangeFromPoint(x, y); n = p && p.startContainer; o = p && p.startOffset; }
      return n && n.nodeType === 3 && root.contains(n) ? offsetOf(n, o) : null;
    }
    function dragStart(ev) {
      dragEnd(false);
      if (!ev.isPrimary || !root.contains(ev.target) || !enabled() || !opts.pen || !opts.pen()) return;
      var at = offsetAt(ev.clientX, ev.clientY);
      if (at === null) return;
      drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, from: at, words: words(), range: null,
        layer: document.body.appendChild(h("div", { "class": "an-drag " + opts.pen(), "aria-hidden": "true" })) };
    }
    // Resting the finger first would start the tablet's own text selection and its Copy and Look Up menu.
    function onDragSelect(ev) { if (drag) ev.preventDefault(); }
    function onPointerMove(ev) {
      if (!drag || ev.pointerId !== drag.id) return;
      if (!drag.range && Math.abs(ev.clientX - drag.x) < 8 && Math.abs(ev.clientY - drag.y) < 8) return;
      var at = offsetAt(ev.clientX, ev.clientY);
      if (at === null) return;
      var lo = Math.min(at, drag.from), hi = Math.max(at, drag.from);
      var hit = drag.words.filter(function (w) { return w.e >= lo && w.s <= hi; });
      if (!hit.length) return;
      drag.range = { s: hit[0].s, e: hit[hit.length - 1].e };
      drag.layer.textContent = "";
      Array.prototype.forEach.call(rangeFor(drag.range.s, drag.range.e).getClientRects(), function (r) {
        var box = h("i", {});
        box.style.cssText = "left:" + r.left + "px;top:" + r.top + "px;width:" + r.width + "px;height:" + r.height + "px";
        drag.layer.appendChild(box);
      });
    }
    function dragEnd(keep) {
      if (!drag) return;
      var d = drag, style = opts.pen && opts.pen();
      drag = null;
      d.layer.remove();
      if (!keep || !d.range || !style || !enabled()) return;
      var sel = document.getSelection();
      if (sel) sel.removeAllRanges();
      if (pop) close();
      add(d.range.s, d.range.e, style);
    }

    function onClick(ev) {
      var hit = ev.target.closest && ev.target.closest(".an-mark, .an-pin");
      if (!hit || !root.contains(hit) || readSelection()) return;
      openEdit(hit.getAttribute("data-an"), {});
    }

    /* ---------- selecting word by word from the keyboard ---------- */

    function words() {
      var out = [];
      var run = null;
      var from = 0;
      function flush() {
        if (run === null) return;
        var re = /\S+/g;
        var m;
        while ((m = re.exec(run.text))) out.push({ s: from + m.index, e: from + m.index + m[0].length, block: run.block });
        run = null;
      }
      textNodes().forEach(function (t) {
        var block = t.node.parentElement.closest(BLOCKS) || root;
        if (run === null || run.block !== block) { flush(); run = { block: block, text: "" }; from = t.s; }
        run.text += t.node.data;
      });
      flush();
      return out;
    }

    function firstVisible(ws) {
      var top = visibleBox().top;
      for (var i = 0; i < ws.length; i++) {
        if (rangeFor(ws[i].s, ws[i].e).getBoundingClientRect().top >= top) return i;
      }
      return 0;
    }

    function moveByWord(ev) {
      var ws = words();
      if (!ws.length) return;
      var cur = readSelection();
      var mine = kb && kb.a < ws.length && kb.f < ws.length && (!cur || (cur.s === kb.s && cur.e === kb.e));
      if (cur && !mine) {
        if (ev.shiftKey) return; // a selection made another way: the browser extends it itself
        var near = ws.findIndex(function (w) { return w.e > cur.s; });
        kb = { a: near, f: near };
        mine = true;
      }
      ev.preventDefault();
      hideHint();
      if (!mine) {
        var start = firstVisible(ws);
        kb = { a: start, f: start };
      } else {
        // The passage's direction, not the paragraph's: otherwise an English line in an Arabic text would turn the keys round.
        var rtl = getComputedStyle(root.querySelector(".an-text") || root).direction === "rtl";
        var f = kb.f;
        if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") {
          f += (ev.key === "ArrowRight") !== rtl ? 1 : -1;
        } else {
          // Shift+Up/Down: to the edge of this block, then on to the next one.
          var step = ev.key === "ArrowDown" ? 1 : -1;
          f += step;
          while (ws[f] && ws[f + step] && ws[f + step].block === ws[f].block) f += step;
        }
        f = Math.max(0, Math.min(ws.length - 1, f));
        kb = { a: ev.shiftKey ? kb.a : f, f: f };
      }
      var lo = ws[Math.min(kb.a, kb.f)];
      var hi = ws[Math.max(kb.a, kb.f)];
      kb.s = lo.s;
      kb.e = hi.e;
      dismissed = "";
      var r = rangeFor(kb.s, kb.e);
      document.getSelection().setBaseAndExtent(r.startContainer, r.startOffset, r.endContainer, r.endOffset);
      reveal(rangeFor(ws[kb.f].s, ws[kb.f].e));
    }

    function reveal(range) {
      var r = range.getBoundingClientRect();
      var box = visibleBox();
      if (r.top >= box.top + 60 && r.bottom <= box.bottom - 30) return;
      range.startContainer.parentElement.scrollIntoView({ block: "nearest" });
      r = range.getBoundingClientRect();
      var by = r.top < box.top + 60 ? r.top - box.top - 60 : r.bottom > box.bottom - 30 ? r.bottom - box.bottom + 30 : 0;
      if (!by) return;
      for (var n = root; n; n = n.parentElement) {
        if (n.scrollHeight > n.clientHeight && (/(auto|scroll)/.test(getComputedStyle(n).overflowY) || n === document.scrollingElement)) { n.scrollTop += by; return; }
      }
    }

    function focusToolbar() {
      var sel = readSelection();
      if (!sel || !enabled()) return false;
      dismissed = "";
      if (!pop || pop.mode !== "select" || pop.s !== sel.s || pop.e !== sel.e) openSelect(sel);
      pop.el.querySelector("button").focus({ preventScroll: true });
      return true;
    }

    function onKeyDown(ev) {
      if (ev.defaultPrevented || ev.isComposing) return;
      var target = ev.target;
      var inside = pop && pop.el.contains(target);
      if (ev.key === "Escape" && pop) {
        ev.preventDefault();
        ev.stopPropagation();
        finish();
        return;
      }
      if (ev.altKey && !ev.ctrlKey && !ev.metaKey && ev.code === "KeyH") {
        if (focusToolbar()) ev.preventDefault();
        return;
      }
      if (inside) {
        var stops = Array.prototype.slice.call(pop.el.querySelectorAll("button,textarea"));
        var i = stops.indexOf(document.activeElement);
        var go = 0;
        if (ev.key === "Tab") go = ev.shiftKey ? -1 : 1;
        else if (!isEditable(target) && ev.key === "ArrowRight") go = 1;
        else if (!isEditable(target) && ev.key === "ArrowLeft") go = -1;
        if (go) {
          ev.preventDefault();
          stops[(i + go + stops.length) % stops.length].focus();
          return;
        }
        if (isEditable(target)) return;
      }
      if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
      if (target.classList && target.classList.contains("an-mark") && root.contains(target) && (ev.key === "Enter" || ev.key === " ")) {
        ev.preventDefault();
        openEdit(target.getAttribute("data-an"), { keyboard: true });
        return;
      }
      if (pop && pop.mode === "select" && !isEditable(target)) {
        var n = "1234".indexOf(ev.key);
        if (ev.key.length === 1 && n >= 0) { ev.preventDefault(); applyToSelection(STYLES[n]); return; }
        if (ev.code === "KeyN") { ev.preventDefault(); applyToSelection("yellow", true); return; }
      }
      if (target !== root && !(target.classList && target.classList.contains("an-mark") && root.contains(target))) return;
      if (ev.key === "Enter") { if (focusToolbar()) ev.preventDefault(); return; }
      var side = ev.key === "ArrowLeft" || ev.key === "ArrowRight";
      var line = ev.shiftKey && (ev.key === "ArrowUp" || ev.key === "ArrowDown");
      if ((side || line) && enabled()) moveByWord(ev);
    }

    /* ---------- hint for keyboard users ---------- */

    function onFocus() {
      var visible = false;
      try { visible = root.matches(":focus-visible"); } catch (e) { /* older browser: no hint */ }
      if (!visible || pop || hint || readSelection() || !enabled()) return;
      hint = h("div", { "class": "an-hint", "aria-hidden": "true", text: "Arrow keys pick a word, Shift+arrows pick more, Enter opens the highlighter" });
      document.body.appendChild(hint);
      var r = root.getBoundingClientRect();
      var box = visibleBox();
      hint.style.left = Math.round(Math.max(8, Math.min(r.left + r.width / 2 - hint.offsetWidth / 2, document.documentElement.clientWidth - hint.offsetWidth - 8))) + "px";
      hint.style.top = Math.round(Math.max(8, Math.min(box.bottom, r.bottom + hint.offsetHeight + 16) - hint.offsetHeight - 8)) + "px";
    }
    function hideHint() { if (hint) { hint.remove(); hint = null; } }

    function onMove() {
      if (!pop || frame) return;
      frame = requestAnimationFrame(function () { frame = 0; place(); });
    }

    /* ---------- wiring ---------- */

    var on = [
      [document, "selectionchange", onSelectionChange, false],
      [document, "pointerdown", onPointerDown, true],
      [document, "pointermove", onPointerMove, true],
      [document, "pointerup", onPointerUp, true],
      [document, "pointercancel", onPointerUp, true],
      [document, "selectstart", onDragSelect, true],
      [document, "contextmenu", onDragSelect, true],
      [document, "keydown", onKeyDown, true],
      [document, "scroll", onMove, true],
      [window, "resize", onMove, false],
      [root, "click", onClick, false],
      [root, "focus", onFocus, false],
      [root, "blur", hideHint, false]
    ];
    if (window.visualViewport) on.push([window.visualViewport, "resize", onMove, false], [window.visualViewport, "scroll", onMove, false]);
    on.forEach(function (l) { l[0].addEventListener(l[1], l[2], l[3]); });

    root.classList.add("an-root");
    var ownTab = !root.hasAttribute("tabindex");
    if (ownTab) root.tabIndex = 0;
    root.setAttribute("aria-description", "Arrow keys pick a word, Shift and arrow keys pick more, Enter opens the highlighter.");
    paint();

    return {
      refresh: function () {
        paint();
        if (pop && pop.mode === "edit" && !byId(pop.id)) { pop.undo = null; pop.dirty = false; close(); }
        else place();
      },
      clear: function () {
        if (pop) { pop.undo = null; pop.dirty = false; close(); }
        save([]);
        emit("highlights_cleared");
      },
      destroy: function () {
        if (destroyed) return;
        dragEnd(false);
        close();
        hideHint();
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        on.forEach(function (l) { l[0].removeEventListener(l[1], l[2], l[3]); });
        unpaint();
        destroyed = true;
        root.classList.remove("an-root");
        root.removeAttribute("aria-description");
        if (ownTab) root.removeAttribute("tabindex");
      }
    };
  }

  Exam.annotate = { attach: attach };
})();

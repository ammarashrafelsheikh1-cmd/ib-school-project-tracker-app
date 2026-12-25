/* Reading and display tools for the student screen.
   lineReader(container, {onChange(on)}?)          -> {toggle(force?), on(), destroy()}
   splitter({handle,container,start,end,onChange(mode, ratio)}) or splitter(handle, start, end, {onChange})
                                                   -> {set("start"|"both"|"end"|ratio 0..1), get() -> mode, destroy()}
     container is a flex row with the handle between the panes; handle is an empty <div> that is filled in here.
   textSize({get,set})                             -> {el, inc(), dec()}  value is a fraction, 0.85 to 2; also sets --read-scale on <html>
   notes({get,set,readOnly,onChange(on)?})         -> {toggle(force?), on(), setReadOnly(b), destroy()}
   theme({get,set})                                -> {el, apply("light"|"cream"|"dark")}
   help([[keys, what], ...]?)                      -> Promise; optional extra shortcuts from the shell */
(function () {
  "use strict";
  var Exam = window.Exam = window.Exam || {};
  var seq = 0;

  function el() { return Exam.util.el.apply(null, arguments); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(Math.max(lo, hi), v)); }

  function icon(d) {
    var ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"), p = document.createElementNS(ns, "path");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true"); svg.setAttribute("class", "tl-icon");
    p.setAttribute("d", d); svg.appendChild(p);
    return svg;
  }
  var I = { move: "M12 4v16M8.500 7.500 12 4l3.500 3.500M8.500 16.500 12 20l3.500-3.500", size: "M4 5h16M4 19h16M12 8.500v7M9.500 13l2.500 2.500 2.500-2.500M9.500 11 12 8.500l2.500 2.500",
    close: "M6 6l12 12M18 6 6 18", corner: "M19 10l-9 9M19 15l-4 4" };

  // Pointer drag. begin(e) returns false to ignore; move(dx, dy); end().
  function drag(node, begin, move, end) {
    var start = null;
    function down(e) {
      if (e.button || start || begin(e) === false) return;
      start = { x: e.clientX, y: e.clientY, id: e.pointerId };
      try { node.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ }
      document.documentElement.classList.add("tl-dragging");
      e.preventDefault();
      node.focus({ preventScroll: true });
    }
    function go(e) { if (start && e.pointerId === start.id) move(e.clientX - start.x, e.clientY - start.y); }
    function up(e) {
      if (!start || e.pointerId !== start.id) return;
      start = null;
      document.documentElement.classList.remove("tl-dragging");
      if (end) end();
    }
    node.addEventListener("pointerdown", down);
    node.addEventListener("pointermove", go);
    node.addEventListener("pointerup", up);
    node.addEventListener("pointercancel", up);
    node.addEventListener("lostpointercapture", up);
  }

  function giveFocusBack(node, from) {
    var at = document.activeElement;
    if (node && node.isConnected && (!at || at === document.body || from.contains(at))) node.focus({ preventScroll: true });
  }

  /* ---------- line reader ---------- */

  function lineReader(container, opts) {
    opts = opts || {};
    var BAR = 44, MIN = 36, active = false, top = 24, height = 0, box = null, poll = 0, watch = null, before = null;

    var shadeTop = el("div", { class: "tl-shade" }), shadeBottom = el("div", { class: "tl-shade" }), frame = el("div", { class: "tl-window" });
    var move = el("button", { type: "button", class: "tl-bar-btn tl-bar-move", "aria-label": "Move line reader. Drag, or use the up and down arrow keys." }, icon(I.move), el("span", { text: "Move" }));
    var size = el("button", { type: "button", class: "tl-bar-btn tl-bar-size", "aria-label": "Resize line reader. Drag, or use the up and down arrow keys." }, icon(I.size), el("span", { text: "Resize" }));
    var shut = el("button", { type: "button", class: "tl-bar-btn", "aria-label": "Close line reader", title: "Close line reader" }, icon(I.close));
    var bar = el("div", { class: "tl-bar", role: "group", "aria-label": "Line reader", dir: "ltr" }, move, size, shut);
    var root = el("div", { class: "tl-reader", dir: "ltr" }, shadeTop, frame, bar, shadeBottom);

    function scroller() {
      if (container.scrollHeight > container.clientHeight + 1) return container;
      var inside = Array.prototype.filter.call(container.querySelectorAll("*"), function (n) {
        return n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY);
      })[0];
      if (inside) return inside;
      for (var p = container.parentElement; p; p = p.parentElement)
        if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
      return document.scrollingElement;
    }

    function place() {
      if (!active) return;
      if (!container.isConnected) { toggle(false); return; }
      var r = container.getBoundingClientRect();
      var t = Math.max(0, r.top), b = Math.min(window.innerHeight, r.bottom);
      box = { top: t, height: b - t };
      root.hidden = r.width < 40 || box.height < BAR + MIN;
      if (root.hidden) return;
      height = clamp(height, MIN, box.height - BAR);
      top = clamp(top, 0, box.height - BAR - height);
      root.style.left = Math.max(0, r.left) + "px";
      root.style.top = t + "px";
      root.style.width = Math.min(window.innerWidth, r.right) - Math.max(0, r.left) + "px";
      root.style.height = box.height + "px";
      shadeTop.style.height = top + "px";
      frame.style.top = top + "px";
      frame.style.height = height + "px";
      bar.style.top = top + height + "px";
      shadeBottom.style.top = top + height + "px";
    }

    var from = 0;
    drag(move, function () { from = top; }, function (dx, dy) { top = from + dy; place(); });
    drag(size, function () { from = height; }, function (dx, dy) { height = Math.max(MIN, Math.min(from + dy, box.height - BAR - top)); place(); });

    function arrows(e) {
      var step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      step *= e.shiftKey ? 40 : 10;
      if (e.currentTarget === size) { height = clamp(height + step, MIN, box.height - BAR - top); place(); return; }
      var want = top + step, max = box.height - BAR - height;
      top = clamp(want, 0, max);
      if (want !== top) scroller().scrollTop += want - top;   // at an edge the text moves instead
      place();
    }
    move.addEventListener("keydown", arrows);
    size.addEventListener("keydown", arrows);
    shut.addEventListener("click", function () { toggle(false); });
    root.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); toggle(false); } });

    function toggle(force) {
      var want = typeof force === "boolean" ? force : !active;
      if (want === active) return active;
      active = want;
      if (active) {
        before = document.activeElement;
        if (!height) height = 96 * (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--read-scale")) || 1);
        root.hidden = false;
        document.body.appendChild(root);
        window.addEventListener("resize", place);
        document.addEventListener("scroll", place, true);
        if (window.ResizeObserver) { watch = new ResizeObserver(place); watch.observe(container); }
        poll = setInterval(place, 400);                      // the pane can also move without changing size
        place();
        move.focus({ preventScroll: true });
      } else {
        window.removeEventListener("resize", place);
        document.removeEventListener("scroll", place, true);
        if (watch) watch.disconnect();
        clearInterval(poll);
        giveFocusBack(before, root);
        root.remove();
      }
      if (opts.onChange) opts.onChange(active);
      return active;
    }

    return { toggle: toggle, on: function () { return active; }, destroy: function () { toggle(false); } };
  }

  /* ---------- splitter ---------- */

  function splitter(o, start, end, more) {
    if (o instanceof Element) o = { handle: o, container: o.parentNode, start: start, end: end, onChange: more && more.onChange };
    var handle = o.handle, box = o.container || handle.parentNode, mode = "both", ratio = 0.5;

    var grip = el("div", { class: "tl-grip", role: "separator", tabindex: "0", "aria-orientation": "vertical",
      "aria-label": "Divider between text and writing", "aria-valuemin": "0", "aria-valuemax": "100",
      title: "Drag to resize. Double-click for equal halves." });
    function view(name, label) {
      return el("button", { type: "button", class: "tl-view tl-view-" + name, "aria-label": label, title: label, onclick: function () { set(name); } },
        el("span", { class: "tl-view-pic", "aria-hidden": "true" }, el("i"), el("i")));
    }
    var views = { start: view("start", "Text only"), both: view("both", "Text and writing"), end: view("end", "Writing only") };
    var group = el("div", { class: "tl-views", role: "group", "aria-label": "Show" }, views.start, views.both, views.end);
    handle.textContent = "";
    handle.classList.add("tl-handle");
    box.classList.add("tl-split");
    o.start.classList.add("tl-start");
    o.end.classList.add("tl-end");
    handle.appendChild(group);
    handle.appendChild(grip);

    function rtl() { return getComputedStyle(box).direction === "rtl"; }
    function room() { return Math.max(1, box.clientWidth - handle.offsetWidth); }
    function limit(r) { var lo = Math.min(0.45, Math.max(0.2, 280 / room())); return clamp(r, lo, 1 - lo); }

    function draw() {
      box.style.setProperty("--tl-ratio", ratio);
      box.dataset.tlView = mode;
      o.start.classList.toggle("tl-away", mode === "end");
      o.end.classList.toggle("tl-away", mode === "start");
      Object.keys(views).forEach(function (k) { views[k].setAttribute("aria-pressed", String(k === mode)); });
      var now = mode === "both" ? Math.round(ratio * 100) : mode === "start" ? 100 : 0;
      grip.setAttribute("aria-valuenow", now);
      grip.setAttribute("aria-valuetext", mode === "both" ? "Text " + now + "%, writing " + (100 - now) + "%" : mode === "start" ? "Text only" : "Writing only");
    }
    function tell() { if (o.onChange) o.onChange(mode, ratio); }
    function set(v) {
      if (typeof v === "number" && isFinite(v)) { ratio = clamp(v, 0.2, 0.8); mode = "both"; }
      else if (views[v]) mode = v;
      else return;
      draw(); tell();
    }

    var base = 0, moved = false;
    drag(grip, function () { base = mode === "both" ? ratio : mode === "start" ? 1 : 0; moved = false; }, function (dx) {
      if (!moved && Math.abs(dx) < 4) return;
      moved = true;
      mode = "both";
      ratio = limit(base + (rtl() ? -dx : dx) / room());
      draw();
    }, function () { if (moved) tell(); });
    grip.addEventListener("dblclick", function () { set(0.5); });
    grip.addEventListener("keydown", function (e) {
      var step = e.shiftKey ? 0.1 : 0.02, by = e.key === "ArrowRight" ? step : e.key === "ArrowLeft" ? -step : 0;
      if (e.key === "Home" || e.key === "End") { e.preventDefault(); set(e.key === "Home" ? "end" : "start"); return; }
      if (e.key === "Enter") { e.preventDefault(); set(0.5); return; }
      if (!by) return;
      e.preventDefault();
      if (mode === "both") ratio = limit(ratio + (rtl() ? -by : by));
      else { ratio = limit(mode === "start" ? 1 : 0); mode = "both"; }
      draw(); tell();
    });

    draw();
    return {
      set: set, get: function () { return mode; },
      destroy: function () {
        [o.start, o.end].forEach(function (p) { p.classList.remove("tl-away", "tl-start", "tl-end"); });
        box.classList.remove("tl-split"); delete box.dataset.tlView;
        handle.classList.remove("tl-handle"); handle.textContent = "";
      }
    };
  }

  /* ---------- text size ---------- */

  var STEPS = [0.85, 1, 1.15, 1.3, 1.5, 1.75, 2];

  function textSize(o) {
    o = o || {};
    var v = Number(o.get && o.get()) || 1;
    if (v > 10) v /= 100;          // tolerate a stored percentage
    var i = 0;
    STEPS.forEach(function (s, k) { if (Math.abs(s - v) < Math.abs(STEPS[i] - v)) i = k; });

    var less = el("button", { type: "button", class: "tl-size-btn tl-size-less", "aria-label": "Smaller text", title: "Smaller text", text: "A", onclick: function () { step(-1); } });
    var more = el("button", { type: "button", class: "tl-size-btn tl-size-more", "aria-label": "Larger text", title: "Larger text", text: "A", onclick: function () { step(1); } });
    var out = el("span", { class: "tl-size-now", role: "status" });
    var root = el("div", { class: "tl-size", role: "group", "aria-label": "Text size", dir: "ltr" }, less, out, more);

    function draw() {
      document.documentElement.style.setProperty("--read-scale", String(STEPS[i]));
      out.textContent = Math.round(STEPS[i] * 100) + "%";
      // aria-disabled keeps keyboard focus on the button when the last step is reached.
      less.setAttribute("aria-disabled", String(i === 0));
      more.setAttribute("aria-disabled", String(i === STEPS.length - 1));
    }
    function step(by) {
      var to = clamp(i + by, 0, STEPS.length - 1);
      if (to === i) return;
      i = to; draw();
      if (o.set) o.set(STEPS[i]);
    }
    draw();
    return { el: root, inc: function () { step(1); }, dec: function () { step(-1); } };
  }

  /* ---------- planning notes ---------- */

  function notes(o) {
    o = o || {};
    var active = false, pos = null, before = null, id = "tl-notes-" + (++seq);
    var ta = el("textarea", { class: "tl-notes-text", dir: "auto", "aria-labelledby": id, "aria-describedby": id + "-d" });
    Exam.editor.protect(ta, { maxChars: 20000 });

    var grip = el("button", { type: "button", class: "tl-notes-grip", title: "Drag to move, or use the arrow keys", "aria-label": "Move notes. Drag, or use the arrow keys." },
      el("span", { class: "tl-notes-title", id: id, text: "Planning notes" }));
    var shut = el("button", { type: "button", class: "tl-notes-close", "aria-label": "Close notes", title: "Close notes", onclick: function () { toggle(false); } }, icon(I.close));
    var corner = el("button", { type: "button", class: "tl-notes-size", title: "Drag to resize, or use the arrow keys", "aria-label": "Resize notes. Drag, or use the arrow keys." }, icon(I.corner));
    var hint = el("span", { id: id + "-d" });
    var root = el("section", { class: "tl-notes", "aria-labelledby": id, dir: "ltr" },
      el("div", { class: "tl-notes-head" }, grip, shut), ta, el("div", { class: "tl-notes-foot" }, hint, corner));

    function place() {
      if (!active) return;
      var W = window.innerWidth, H = window.innerHeight, vv = window.visualViewport;
      if (!pos) pos = { w: 340, h: 340, x: W - 340 - 24, y: H - 340 - 88 };
      pos.w = clamp(pos.w, 240, W - 16); pos.h = clamp(pos.h, 200, H - 16);
      pos.x = clamp(pos.x, 8, W - pos.w - 8); pos.y = clamp(pos.y, 8, H - pos.h - 8);
      // An on-screen keyboard covers the foot of the page on an iPad: stay above it, and go back when it closes.
      var covered = vv && vv.scale < 1.05 && H - vv.height > 120, first = covered ? Math.max(0, vv.offsetTop) : 0, room = covered ? vv.height : H;
      var h = covered ? clamp(pos.h, 160, room - 16) : pos.h;
      root.style.left = pos.x + "px"; root.style.top = (covered ? clamp(pos.y, first + 8, first + room - h - 8) : pos.y) + "px";
      root.style.width = pos.w + "px"; root.style.height = h + "px";
    }
    var from = null;
    function hold() { from = { x: pos.x, y: pos.y, w: pos.w, h: pos.h }; }
    function shift(dx, dy) { pos.x = from.x + dx; pos.y = from.y + dy; place(); }
    function grow(dx, dy) {
      pos.w = Math.min(from.w + dx, window.innerWidth - 8 - pos.x);
      pos.h = Math.min(from.h + dy, window.innerHeight - 8 - pos.y);
      place();
    }
    drag(grip, hold, shift);
    drag(corner, hold, grow);
    [[grip, shift], [corner, grow]].forEach(function (p) {
      p[0].addEventListener("keydown", function (e) {
        var s = e.shiftKey ? 60 : 15, d = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key];
        if (d) { e.preventDefault(); hold(); p[1](d[0], d[1]); }
      });
    });
    root.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !e.isComposing) { e.preventDefault(); e.stopPropagation(); toggle(false); }
    });
    ta.addEventListener("input", function () { if (o.set) o.set(ta.value); });

    function setReadOnly(b) {
      b = !!b;
      if (b && !ta.readOnly && document.activeElement === ta) ta.blur();   // commits a half-finished IME word
      ta.readOnly = b;
      root.classList.toggle("tl-locked", b);
      hint.textContent = b ? "Typing is off" : "Saved with your exam. Not part of your answer.";
    }

    function toggle(force) {
      var want = typeof force === "boolean" ? force : !active;
      if (want === active) return active;
      if (want) {
        active = true;
        before = document.activeElement;
        var v = (o.get && o.get()) || "";
        if (ta.value !== v) ta.value = v;
        document.body.appendChild(root);
        window.addEventListener("resize", place);
        if (window.visualViewport) ["resize", "scroll"].forEach(function (n) { visualViewport.addEventListener(n, place); });
        place();
        (ta.readOnly ? grip : ta).focus({ preventScroll: true });
      } else {
        if (document.activeElement === ta) ta.blur();
        active = false;
        window.removeEventListener("resize", place);
        if (window.visualViewport) ["resize", "scroll"].forEach(function (n) { visualViewport.removeEventListener(n, place); });
        giveFocusBack(before, root);
        root.remove();
      }
      if (o.onChange) o.onChange(active);
      return active;
    }
    setReadOnly(o.readOnly);
    return { toggle: toggle, on: function () { return active; }, setReadOnly: setReadOnly, destroy: function () { toggle(false); } };
  }

  /* ---------- look ---------- */

  var LOOKS = [["light", "Light"], ["cream", "Cream"], ["dark", "Dark"]];

  function theme(o) {
    o = o || {};
    var name = "tl-look-" + (++seq), inputs = {};
    var root = el("div", { class: "tl-looks", role: "radiogroup", "aria-label": "Colours", dir: "ltr" }, LOOKS.map(function (l) {
      var input = inputs[l[0]] = el("input", { type: "radio", name: name, value: l[0], onchange: function () { apply(l[0]); if (o.set) o.set(l[0]); } });
      return el("label", { class: "tl-look" }, input, el("span", { class: "tl-swatch tl-swatch-" + l[0], "aria-hidden": "true", text: "Aa" }), el("span", { text: l[1] }));
    }));
    function apply(look) {
      if (!inputs[look]) look = "light";
      document.documentElement.setAttribute("data-look", look);
      inputs[look].checked = true;
    }
    apply(o.get && o.get());
    return { el: root, apply: apply };
  }

  /* ---------- help ---------- */

  function help(extra) {
    var mod = /Mac|iP(hone|ad|od)/.test(navigator.platform || "") ? "Cmd" : "Ctrl";
    var tools = [
      ["Highlights", "Select words to colour them, underline them or add a note. Or turn the highlighter on and drag over words to mark them straight away. Choose a highlight to change or remove it."],
      ["Line reader", "Shows a few lines at a time and dims the rest. Move it and resize it with the buttons underneath."],
      ["Planning notes", "A place to plan. Notes are saved with your exam but are not part of your answer."],
      ["Text size and look", "Make the text larger or smaller, and choose a light, cream or dark screen."],
      ["Divider", "Drag it to give more space to the text or to your writing. Its buttons show only one side."],
      ["Copy and paste", "You can paste text you copied inside this exam. Text from anywhere else is blocked" + (document.body.dataset.mode === "practice" ? "." : " and recorded for your teacher.")],
      ["Special characters", "Accents, punctuation and letters that may be missing from your keyboard."],
      ["Word count", "Updates as you write. Choose Hide if you find it distracting."]
    ];
    var keys = [
      [mod + " + Z", "Undo"], [mod === "Cmd" ? "Cmd + Shift + Z" : "Ctrl + Y", "Redo"],
      [mod + " + X, C, V", "Cut, copy, paste"],
      ["Tab, Shift + Tab", "Move to the next or previous control"],
      ["Arrow keys", "Move the line reader, the notes or the divider when it is selected. Hold Shift for bigger steps."],
      ["Esc", "Close the line reader, the notes or the special characters"]
    ].concat(Array.isArray(extra) ? extra : []);
    var body = el("div", { class: "tl-help", dir: "ltr", tabindex: "0", role: "region", "aria-label": "Tools and shortcuts" },
      el("dl", { class: "tl-help-list" }, tools.map(function (t) { return el("div", {}, el("dt", { text: t[0] }), el("dd", { text: t[1] })); })),
      el("h3", { text: "Keyboard" }),
      el("dl", { class: "tl-help-list tl-help-keys" }, keys.map(function (t) { return el("div", {}, el("dt", {}, el("kbd", { text: t[0] })), el("dd", { text: t[1] })); })));
    return Exam.util.dialog({ title: "Tools and shortcuts", class: "wide", body: body, actions: [{ label: "Close", value: null, primary: true }] });
  }

  Exam.tools = { lineReader: lineReader, splitter: splitter, textSize: textSize, notes: notes, theme: theme, help: help };
})();

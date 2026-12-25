/* Exam.guard: notes what happens around the exam window for the teacher to read. It records; it does not punish. */
(function () {
  "use strict";
  var Exam = (window.Exam = window.Exam || {});

  function create(opts) {
    opts = opts || {};
    var onEvent = opts.onEvent || function () {};
    var enabled = opts.enabled || function () { return true; };
    var on = false, awayAt = null, awayWall = 0, byTouch = false, awayEnabled = false, checkTimer = null, wasFull = false, lastBlocked = {};

    function isOn() { return on && enabled() !== false; }
    function emit(type, detail) { onEvent({ t: Date.now(), type: type, detail: detail == null ? "" : detail }); }
    // Holding a key down repeats it many times; one line in the log is enough.
    function emitOnce(type, detail) {
      var key = type + detail, now = performance.now();
      if (lastBlocked[key] && now - lastBlocked[key] < 2000) return;
      lastBlocked[key] = now;
      emit(type, detail);
    }
    function fullscreenElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }

    // Blur also fires for a moment when focus moves inside the page, for example into a dialog or when full screen
    // changes, so wait and ask the document whether it is really out of focus.
    function maybeAway() {
      if (awayAt !== null || checkTimer !== null) return;
      var since = performance.now(), sinceWall = Date.now();
      checkTimer = setTimeout(function () {
        checkTimer = null;
        if (!on || awayAt !== null || (document.visibilityState === "visible" && document.hasFocus())) return;
        awayAt = since;
        awayWall = sinceWall;
        awayEnabled = isOn();
        if (awayEnabled) emit("left_window", document.visibilityState === "hidden" ? "Page hidden" : "Another window in front");
      }, document.visibilityState === "hidden" ? 0 : 400);
    }
    function maybeBack() {
      if (awayAt === null || document.visibilityState !== "visible" || !document.hasFocus()) return;
      var seconds = Math.max(1, Math.round(Math.max(performance.now() - awayAt, Date.now() - awayWall) / 1000));
      awayAt = null;
      if (awayEnabled) emit("returned", seconds + (seconds === 1 ? " second away" : " seconds away"));
    }
    function onVisibility() {
      if (document.visibilityState === "hidden") { clearTimeout(checkTimer); checkTimer = null; maybeAway(); }
      else setTimeout(maybeBack, 50);
    }

    function onFullscreen() {
      var full = !!fullscreenElement();
      if (wasFull && !full && isOn()) emit("fullscreen_exit");
      wasFull = full;
    }

    function onKey(e) {
      if (!isOn()) return;
      var key = (e.key || "").toLowerCase(), cmd = e.ctrlKey || e.metaKey;
      // e.code keeps these working on an Arabic keyboard, where e.key is an Arabic letter.
      function is(letter) { return key === letter || (!/^[a-z]$/.test(key) && e.code === "Key" + letter.toUpperCase()); }
      if (cmd && !e.altKey && is("p")) { e.preventDefault(); emitOnce("print_blocked", "Shortcut"); }
      else if (cmd && !e.shiftKey && !e.altKey && is("s")) e.preventDefault(); // save page: harmless habit, not logged
      else if (key === "f12" || (cmd && (e.shiftKey || e.altKey) && (is("i") || is("j") || is("c"))) ||
          (cmd && !e.shiftKey && !e.altKey && is("u") && !e.target.closest("textarea,input"))) {
        // Ctrl+Alt is AltGr, which types ordinary characters on many European keyboards.
        if (e.ctrlKey && e.altKey) return;
        e.preventDefault();
        emitOnce("devtools_key", (e.metaKey ? "Cmd+" : e.ctrlKey ? "Ctrl+" : "") + (e.altKey ? "Alt+" : "") + (e.shiftKey ? "Shift+" : "") + (key.length === 1 ? e.code.replace("Key", "") : e.key));
      }
    }
    function onPointer(e) { byTouch = e.pointerType !== "mouse"; }
    // On Android a long press is how text gets selected, and it sends this event too: leave it alone.
    function onContext(e) { if (isOn() && !byTouch) e.preventDefault(); }
    function onBeforePrint() { if (isOn()) emitOnce("print_blocked", "Print menu"); }
    function onBeforeUnload(e) { if (isOn()) { e.preventDefault(); e.returnValue = ""; } }
    function onOffline() { if (isOn()) emit("offline"); }
    function onOnline() { if (isOn()) emit("online"); }
    function onRelay(e) { if (isOn() && e.detail && e.detail.type) emit(e.detail.type, e.detail.detail); }

    var bindings = [
      [window, "blur", maybeAway], [window, "focus", maybeBack], [document, "visibilitychange", onVisibility],
      [document, "fullscreenchange", onFullscreen], [document, "webkitfullscreenchange", onFullscreen],
      [document, "keydown", onKey, true], [document, "contextmenu", onContext], [document, "pointerdown", onPointer, true], [window, "beforeprint", onBeforePrint],
      [window, "beforeunload", onBeforeUnload], [window, "offline", onOffline], [window, "online", onOnline],
      [document, "exam:event", onRelay]
    ];

    return {
      start: function () {
        if (on) return;
        on = true;
        awayAt = null;
        wasFull = !!fullscreenElement();
        document.documentElement.classList.add("exam-guarded"); // hides the paper from print, see base.css
        bindings.forEach(function (b) { b[0].addEventListener(b[1], b[2], !!b[3]); });
      },
      stop: function () {
        if (!on) return;
        maybeBack();
        on = false;
        clearTimeout(checkTimer);
        checkTimer = null;
        document.documentElement.classList.remove("exam-guarded");
        bindings.forEach(function (b) { b[0].removeEventListener(b[1], b[2], !!b[3]); });
      },
      // Call from a click. Resolves true when the page is in full screen; false where that is not possible (iPhone, kiosk rules).
      requestFullscreen: function () {
        var root = document.documentElement, ask = root.requestFullscreen || root.webkitRequestFullscreen;
        if (fullscreenElement()) return Promise.resolve(true);
        if (!ask) return Promise.resolve(false);
        return Promise.resolve().then(function () { return ask.call(root, { navigationUI: "hide" }); })
          .then(function () { return true; }, function () { return false; });
      },
      exitFullscreen: function () {
        wasFull = false; // our own doing, not worth logging
        var leave = document.exitFullscreen || document.webkitExitFullscreen;
        if (!fullscreenElement() || !leave) return Promise.resolve();
        return Promise.resolve(leave.call(document)).catch(function () {});
      }
    };
  }

  Exam.guard = { create: create };
})();

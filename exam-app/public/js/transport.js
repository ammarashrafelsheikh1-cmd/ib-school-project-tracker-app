/* Exam.transport: keeps the student's work safe on the device and copies it to the exam server.
 *
 * Order of trust: every edit is written to localStorage before anything else happens, one request at a time
 * carries the newest copy to the server, and the local copy is only deleted once the server has confirmed the
 * final version. transport.local() offers the same interface for practice, with no server involved.
 */
(function () {
  "use strict";
  var Exam = (window.Exam = window.Exam || {});
  var util = Exam.util;

  var KEY = "exam-room:sit";            // token, work, unsent events, clock
  var KEY_VIEW = "exam-room:sit:view";  // the paper; separate so that a keystroke never rewrites it
  var KEY_KEPT = "exam-room:kept";      // unsent work of earlier students on a shared device
  var KEY_TAB = "exam-room:tab";        // which tab is in charge
  var KEY_PRACTICE = "exam-room:practice";
  var KEY_PRACTICE_TAB = "exam-room:practice:tab";
  var KEY_PRACTICE_EXAM = "exam-room:practice:exam";

  var SYNC_MS = 5000, LOBBY_MS = 3000, EDIT_MS = 1000, MAX_BACKOFF = 10000, TIMEOUT_MS = 12000;
  var BOUNDARY_MS = 1500;               // device and server may disagree this much about a phase change
  var MAX_EVENTS = 1000, EVENTS_PER_SYNC = 100;
  var KEEP_DAYS = 14;

  function noop() {}
  function fail(code, message, status) {
    var e = new Error(message);
    e.code = code;
    e.status = status || 0;
    return e;
  }

  /* ---------- clock ---------- */

  var ORDER = { lobby: 0, reading: 1, writing: 2, ended: 3 };

  // The clock `ms` after `c` was read. `writingMs` is the length of the writing phase that follows reading.
  function advance(c, ms) {
    var out = Object.assign({}, c);
    if (c.serverNow != null) out.serverNow = c.serverNow + ms;
    if (c.paused || c.phase === "lobby" || c.phase === "ended") return out;
    out.remainingMs = c.remainingMs - ms;
    if (out.phase === "reading" && out.remainingMs <= 0) {
      out.phase = "writing";
      out.totalMs = c.writingMs;
      out.remainingMs += c.writingMs;
    }
    if (out.phase === "writing" && out.remainingMs <= 0) { out.phase = "ended"; out.remainingMs = 0; }
    return out;
  }

  function writingLength(exam, extraPercent) {
    return exam ? (Number(exam.minutes) || 0) * 60000 * (1 + (Number(extraPercent) || 0) / 100) : 0;
  }

  function hasAnswers(work) {
    var a = work && work.answers;
    return !!a && Object.keys(a).some(function (k) { return a[k] != null && a[k] !== ""; });
  }

  /* ---------- http ---------- */

  // Resolves {status, data}. Rejects with code "offline" for anything that is not a JSON answer from our server:
  // no connection, a timeout, a wifi login page, a proxy error page.
  function request(method, path, token, body, keepalive, patience) {
    var ctl = window.AbortController ? new AbortController() : null;
    var timer;
    var headers = { Accept: "application/json", "X-Requested-With": "exam-room" };
    if (token) headers["X-Sit-Token"] = token;
    if (body != null) headers["Content-Type"] = "application/json";
    var opts = { method: method, headers: headers, body: body == null ? undefined : body, cache: "no-store", credentials: "same-origin" };
    if (ctl) opts.signal = ctl.signal;
    if (keepalive && body && body.length < 20000) opts.keepalive = true;
    var timeout = new Promise(function (_, reject) {
      timer = setTimeout(function () {
        reject(fail("offline", "The exam server did not answer."));
        if (ctl) ctl.abort();
      }, patience || TIMEOUT_MS);
    });
    var call = fetch(path, opts).then(function (res) {
      return res.text().then(function (text) {
        var data;
        try { data = JSON.parse(text); } catch (e) { data = undefined; }
        if (data === null || typeof data !== "object") throw fail("offline", "The exam server did not answer.", res.status);
        return { status: res.status, data: data };
      });
    }).catch(function (e) {
      throw e.code === "offline" ? e : fail("offline", "The exam server cannot be reached.");
    });
    return Promise.race([call, timeout]).then(
      function (r) { clearTimeout(timer); return r; },
      function (e) { clearTimeout(timer); throw e; }
    );
  }
  function ok(r) { return r.status >= 200 && r.status < 300; }
  function temporary(status) { return status >= 500 || status === 408 || status === 429; }

  /* ---------- work left behind by an earlier student on this device ---------- */

  function keepUnsent(rec, refused) {
    var list = util.store.get(KEY_KEPT, []);
    list.push({
      token: rec.token, sitId: rec.sitId, name: rec.name, number: rec.number, rev: rec.rev, work: rec.work,
      events: rec.events, submitWanted: rec.submitWanted, lastEditAt: rec.lastEditAt, at: Date.now(),
      refused: !!refused
    });
    return util.store.set(KEY_KEPT, list);
  }

  // What is still waiting on this device, for the join page to mention. Never the writing itself.
  function keptList() {
    return util.store.get(KEY_KEPT, []).filter(function (k) { return k.at > Date.now() - KEEP_DAYS * 864e5; })
      .map(function (k) { return { number: k.number, refused: !!k.refused }; });
  }

  var sendingKept = false;
  function sendKept() {
    var limit = Date.now() - KEEP_DAYS * 864e5;
    var all = util.store.get(KEY_KEPT, []);
    var fresh = all.filter(function (k) { return k.at > limit; });
    if (fresh.length !== all.length) util.store.set(KEY_KEPT, fresh);
    var next = fresh.filter(function (k) { return !k.refused; })[0];
    if (sendingKept || !next) return;
    sendingKept = true;
    var body = JSON.stringify({ rev: next.rev, work: next.work, events: (next.events || []).slice(0, EVENTS_PER_SYNC), lastEditAt: next.lastEditAt });
    request("POST", next.submitWanted ? "/api/sit/submit" : "/api/sit/sync", next.token, body).then(function (r) {
      if (temporary(r.status)) return false;
      // Only an accepted copy is dropped. A refused one stays on the device until it expires.
      var rest = [];
      util.store.get(KEY_KEPT, []).forEach(function (k) {
        if (k.sitId === next.sitId && k.rev === next.rev && k.at === next.at) {
          if ((ok(r) && !(r.data.savedRev < next.rev)) || r.data.kept === true) return;
          k.refused = true;
        }
        rest.push(k);
      });
      if (rest.length) util.store.set(KEY_KEPT, rest); else util.store.del(KEY_KEPT);
      return true;
    }).catch(function () { return false; }).then(function (more) {
      sendingKept = false;
      if (more) sendKept();
    });
  }

  /* ---------- exam mode ---------- */

  function server() {
    var tabId = util.uid();
    var rec = null;          // what is on disk, plus the parts below
    var view = null;         // last view, with the paper
    var base = null;         // clock at performance time `baseAt`
    var baseAt = 0;
    var workJson = "null";
    var callbacks = null;
    var running = false, moved = null, frozen = false, onDisk = false;
    var connection = "online", state = null, submittedAt = null, savedAt = null, serverPhase = null;
    var inFlight = false, backoff = 0, timer = null, lastDone = 0, firstUnsent = 0, ticker = null, slowTicks = 0;
    var baseWall = 0;
    var waiters = [], reported = {}, storageBad = false, lastKey = "", withoutEvents = false, fetchingView = false;

    /* clock */

    function setBase(c, spentMs) {
      c = Object.assign({}, c);
      if (c.writingMs == null) {
        c.writingMs = c.phase === "writing" ? c.totalMs
          : writingLength(view && view.exam, view && view.student && view.student.extraPercent);
      }
      base = spentMs ? advance(c, spentMs) : c;
      baseAt = performance.now();
      baseWall = Date.now();
    }
    // performance.now() stands still while a tablet or laptop sleeps. The date does not, so a clear gap between them
    // means the device slept and that time counts. A device clock set back is ignored.
    function sinceBase() {
      var ran = performance.now() - baseAt, wall = Date.now() - baseWall;
      return wall - ran > 5000 ? wall : ran;
    }
    function clock() {
      return base ? advance(base, sinceBase()) : null;
    }
    function takeServerClock(c, roundTrip) {
      if (!c || !c.phase) return;
      serverPhase = c.phase;
      var mine = clock();
      // At a phase change the server can be a moment behind this device. Do not flip back for a few milliseconds.
      if (mine && !c.paused && ORDER[mine.phase] === ORDER[c.phase] + 1 && c.phase !== "lobby" && c.remainingMs < BOUNDARY_MS) return;
      setBase(c, Math.min(roundTrip || 0, 4000) / 2);
    }
    // Best guess of the server's time now, so that a wrong device clock does not matter.
    function serverNow() {
      var c = clock();
      return c && c.serverNow != null ? Math.round(c.serverNow) : Date.now();
    }

    /* local copy */

    function dirty() { return !!rec && rec.rev > rec.savedRev; }

    function persist() {
      if (!rec || moved) return;
      rec.clock = clock();
      rec.wall = Date.now();
      if (util.store.set(KEY, rec)) { onDisk = true; return; }
      // Full: the paper can be fetched again, the writing cannot.
      util.store.del(KEY_VIEW);
      if (util.store.set(KEY, rec)) onDisk = true;
      storageProblem();
    }
    function persistView() {
      if (!view) return;
      var copy = Object.assign({}, view);
      delete copy.work;
      if (!util.store.set(KEY_VIEW, copy)) { util.store.del(KEY_VIEW); storageProblem(); }
    }
    function storageProblem() {
      storageBad = true;
      report("storage", "This device cannot keep a backup copy. Keep this page open so that your work reaches the server.");
    }
    function forget() {
      onDisk = false;
      util.store.del(KEY);
      util.store.del(KEY_VIEW);
    }
    function report(code, message, extra) {
      if (!callbacks || reported[code]) return;
      reported[code] = true;
      callbacks.onError(Object.assign({ code: code, message: message }, extra));
    }

    // Reads the work from the page. Returns true when it differs from the copy we hold.
    function capture() {
      if (!callbacks || !callbacks.getWork) return false;
      var work = callbacks.getWork();
      if (work == null) return false;
      var json = JSON.stringify(work);
      if (json === workJson) return false;
      var pageRev = callbacks.getRev ? Number(callbacks.getRev()) || 0 : 0;
      workJson = json;
      rec.work = JSON.parse(json);
      rec.rev = Math.max(rec.rev + 1, pageRev);
      rec.lastEditAt = serverNow();
      return true;
    }

    /* reporting */

    function emit(extra) {
      if (!callbacks || !rec) return;
      callbacks.onState(Object.assign({
        clock: clock(), status: rec.status, connection: connection, rev: rec.rev, savedRev: rec.savedRev, savedAt: savedAt,
        pending: dirty() || rec.submitWanted, submitPending: rec.submitWanted, submittedAt: submittedAt,
        examReady: !!(view && view.exam), state: state
      }, extra));
    }

    /* sending */

    function plan(ms) {
      clearTimeout(timer);
      if (running && !moved) timer = setTimeout(send, Math.max(0, ms));
    }
    function planNext() {
      if (backoff) return plan(backoff);
      if (rec.submitWanted) return plan(0);
      if (dirty() || rec.events.length > EVENTS_PER_SYNC) return plan(EDIT_MS);
      if (serverPhase !== "ended" && clock() && clock().phase === "ended") return plan(EDIT_MS);
      plan((clock() && clock().phase === "lobby" ? LOBBY_MS : SYNC_MS) * (0.9 + Math.random() * 0.2));
    }

    function send() {
      if (inFlight || !running || moved) return;
      clearTimeout(timer);
      if (!frozen && capture()) persist();
      var submitting = rec.submitWanted;
      var sent = {
        rev: rec.rev, work: submitting || dirty(), answers: hasAnswers(rec.work),
        events: withoutEvents ? [] : rec.events.slice(0, EVENTS_PER_SYNC)
      };
      var body = '{"rev":' + sent.rev + (sent.work && rec.work ? ',"work":' + workJson : "") +
        ',"events":' + JSON.stringify(sent.events) + ',"lastEditAt":' + JSON.stringify(rec.lastEditAt || null) + "}";
      var at = performance.now();
      inFlight = true;
      firstUnsent = 0;
      request("POST", submitting ? "/api/sit/submit" : "/api/sit/sync", rec.token, body, document.visibilityState === "hidden").then(function (r) {
        inFlight = false;
        if (!running) { if (ok(r)) noteSaved(r.data, sent, submitting); return; }
        lastDone = performance.now();
        if (ok(r)) return accepted(r.data, sent, submitting, lastDone - at);
        refused(r.status, r.data, sent, submitting);
      }, function () {
        inFlight = false;
        if (running) unreachable();
      }).catch(function (e) {
        // A fault in the page's own handlers must not stop the saving.
        if (window.console) console.error(e);
        if (running && !moved && rec && rec.status !== "submitted") plan(SYNC_MS);
      });
    }

    function noteSaved(data, sent, submitting) {
      var ids = {};
      sent.events.forEach(function (e) { ids[e.id] = true; });
      rec.events = rec.events.filter(function (e) { return !ids[e.id]; });
      var saved = typeof data.savedRev === "number" ? data.savedRev : submitting || sent.work ? sent.rev : rec.savedRev;
      if (saved > sent.rev) {
        // Something else has written with this token. If we hold newer edits, number them above it so they are kept.
        rec.rev = rec.rev > rec.savedRev ? Math.max(rec.rev, saved) + 1 : saved;
      }
      rec.savedRev = saved; // can also go down, if the server came back with older data: then the work is sent again
      if (saved >= sent.rev && (sent.work || !savedAt)) savedAt = Date.now();
    }

    function accepted(data, sent, submitting, roundTrip) {
      connection = "online";
      backoff = 0;
      withoutEvents = false;
      reported.refused = false;
      noteSaved(data, sent, submitting);
      takeServerClock(data.clock, roundTrip);
      if (data.state) state = data.state;
      if (data.status) rec.status = data.status;
      if (submitting || rec.status === "submitted") return submitted(data);

      // The server ignores answers while it is still in reading time. If it was a moment behind us, send them again.
      if (data.clock && data.clock.phase === "reading") rec.resend = sent.work && sent.answers || rec.resend;
      else if (rec.resend) { rec.resend = false; rec.rev = Math.max(rec.rev, rec.savedRev) + 1; }

      if (clock() && clock().phase !== "ended") frozen = false;
      var finished = frozen && serverPhase === "ended" && !dirty() && !rec.events.length;
      if (finished) forget();
      else { if (!onDisk) persistView(); persist(); }
      if (data.examReady && !(view && view.exam)) fetchView();
      watchPhase();
      emit();
      planNext();
    }

    function submitted(data) {
      rec.status = "submitted";
      rec.submitWanted = false;
      submittedAt = data && data.submittedAt || submittedAt || serverNow();
      clearTimeout(timer);
      if (dirty()) persist(); else forget();
      emit();
      settle({ status: "submitted", submittedAt: submittedAt });
      halt();
    }

    function refused(status, data, sent, submitting) {
      if (status === 401) return isMoved(data.code === "moved" ? "device" : "bad_token");
      if (data.code === "submitted") {
        // The server closed this sitting. It sets late work aside for the teacher; anything it did not take stays on the device.
        connection = "online";
        if (data.kept === true && sent.work) rec.savedRev = sent.rev;
        submitted(data);
        return;
      }
      if (temporary(status)) return unreachable();
      if (submitting) {
        rec.submitWanted = false;
        persist();
        var err = fail(data.code || "refused", data.error || "The exam server did not accept the submission.", status);
        settle(null, err);
        report("submit", err.message, { status: status });
        reported.submit = false;
        emit();
        return plan(0);
      }
      // Not a connection problem. Keep the work here, say so once, keep trying; leave the events out every other time
      // in case they are what the server objects to.
      withoutEvents = !withoutEvents && sent.events.length > 0;
      report("refused", data.error || "The exam server did not accept the last save.", { status: status, reason: data.code });
      unreachable();
    }

    function unreachable() {
      connection = "offline";
      backoff = backoff ? Math.min(MAX_BACKOFF, backoff * 2) : 1000;
      if (rec.submitWanted) settle({ status: "pending" });
      emit();
      plan(backoff * (0.85 + Math.random() * 0.15));
    }

    function isMoved(reason) {
      // The other tab now owns the stored copy, and already has everything typed here.
      if (!moved && !frozen && reason !== "tab") { capture(); persist(); }
      moved = reason || "device";
      clearTimeout(timer);
      var code = moved === "bad_token" ? "bad_token" : "moved";
      var message = moved === "tab" ? "This exam is now open in another tab on this device."
        : moved === "device" ? "This exam is now open on another device."
        : "The exam server no longer knows this device. Your work is still here: save a copy, then tell your teacher.";
      settle(null, fail(code, message));
      emit();
      report(code, message, { reason: moved });
    }

    function settle(value, err) {
      waiters.splice(0).forEach(function (w) { if (err) w.reject(err); else w.resolve(value); });
    }

    function fetchView() {
      if (fetchingView) return;
      fetchingView = true;
      var at = performance.now();
      request("GET", "/api/sit", rec.token).then(function (r) {
        fetchingView = false;
        if (!running || !ok(r) || !r.data.exam) return; // the next sync asks again
        useView(r.data, performance.now() - at);
        persistView();
        persist();
        emit({ view: mergedView() });
      }, function () { fetchingView = false; }).catch(function (e) { if (window.console) console.error(e); });
    }

    /* phases */

    function watchPhase() {
      var c = clock();
      if (!c) return false;
      var key = c.phase + (c.paused ? ":paused" : "");
      if (key === lastKey) return false;
      var first = !lastKey;
      lastKey = key;
      if (c.phase === "ended") {
        // Give the page a moment to hand over the last keystrokes, then fix the final version and send it.
        setTimeout(function () {
          if (!running || moved || !clock() || clock().phase !== "ended") return;
          capture();
          frozen = true;
          persist();
          backoff = 0;
          send(); // when a request is already out, planNext follows it up
        }, 300);
      } else frozen = false;
      return !first;
    }

    function tick() {
      if (watchPhase()) {
        emit();
        if (clock().phase !== "ended") { persist(); if (!backoff) plan(0); }
      }
      if (++slowTicks % 20 === 0 && onDisk) { // every 5 s: catch edits nobody announced, and keep the stored clock fresh
        if (!frozen) capture();
        persist();
      }
      if (slowTicks % 240 === 0) sendKept();
    }

    function onStorage(e) {
      if (e.key === KEY_TAB && e.newValue && e.newValue !== JSON.stringify(tabId) && running && !moved) isMoved("tab");
    }
    // Safari keeps a page in memory when the student goes somewhere else, and brings it back as it was. If the exam was
    // opened again in the meantime, this copy is old and must not save over the newer work.
    function onShow(e) {
      if (e.persisted && running && !moved && util.store.get(KEY_TAB, tabId) !== tabId) {
        halt();
        report("stale", "");
        return;
      }
      wake();
    }
    function onHide() {
      if (!running || moved) return;
      if (!frozen) capture();
      if (dirty() || onDisk) persist();
      if (dirty()) send();
    }
    function onVisibility() { if (document.visibilityState === "hidden") onHide(); else wake(); }
    function wake() {
      if (!running || moved) return;
      backoff = 0;
      if (watchPhase()) emit();
      plan(0);
      sendKept();
    }

    function halt() {
      running = false;
      clearTimeout(timer);
      clearInterval(ticker);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", onVisibility);
    }

    /* views */

    function useView(v, roundTrip) {
      view = v;
      state = v.session && v.session.state || state;
      if (rec) rec.status = v.status || rec.status;
      takeServerClock(v.clock, roundTrip);
    }
    function mergedView() {
      return Object.assign({}, view, {
        work: rec.work, rev: rec.rev, savedRev: rec.savedRev, clock: clock(), status: rec.status,
        submitPending: rec.submitWanted, connection: connection
      });
    }
    function newRecord(token, sitId, v, number) {
      var s = v.student || {};
      return {
        v: 1, token: token, sitId: sitId, name: s.name, number: s.number || number, rev: v.rev || 0, savedRev: v.rev || 0,
        work: v.work || null, events: [], submitWanted: false, lastEditAt: null, status: v.status || "active", resend: false
      };
    }
    function reset() {
      halt();
      rec = view = base = null;
      moved = null; frozen = false; reported = {}; lastKey = ""; backoff = 0; connection = "online";
      submittedAt = savedAt = serverPhase = null; state = null; withoutEvents = false; fetchingView = false;
    }

    /* interface */

    function join(who) {
      var at = performance.now();
      return request("POST", "/api/join", null, JSON.stringify({ code: who.code, name: who.name, number: who.number })).catch(function () {
        throw fail("offline", "The exam server cannot be reached. Check the wifi, then try again.");
      }).then(function (r) {
        if (!ok(r)) throw fail(r.data.code || "error", r.data.error || "That did not work. Try again.", r.status);
        var v = r.data.view;
        reset();
        // Something unsent may already be here: ours from before the teacher let us back in, or another student's.
        var old = util.store.get(KEY);
        if (old && old.work && old.rev > old.savedRev) keepUnsent(old);
        rec = newRecord(r.data.token, r.data.sitId, v, who.number);
        var mine = util.store.get(KEY_KEPT, []).filter(function (k) { return k.sitId === rec.sitId && k.rev > rec.rev; })
          .sort(function (a, b) { return b.rev - a.rev; })[0];
        if (mine) {
          rec.work = mine.work;
          rec.rev = mine.rev;
          rec.lastEditAt = mine.lastEditAt;
          rec.events = mine.events || [];
        }
        workJson = JSON.stringify(rec.work);
        useView(v, performance.now() - at);
        util.store.set(KEY_TAB, tabId);
        persistView();
        persist();
        if (mine && !storageBad) {
          util.store.set(KEY_KEPT, util.store.get(KEY_KEPT, []).filter(function (k) { return k.sitId !== rec.sitId || k.rev > mine.rev; }));
        }
        sendKept();
        return mergedView();
      });
    }

    function resume() {
      sendKept();
      var found = util.store.get(KEY);
      if (!found || !found.token) return Promise.resolve(null);
      reset();
      rec = found;
      rec.events = rec.events || [];
      onDisk = true;
      workJson = JSON.stringify(rec.work == null ? null : rec.work);
      util.store.set(KEY_TAB, tabId);
      var cached = util.store.get(KEY_VIEW);
      var at = performance.now();

      function fromDevice() {
        if (!cached) return false;
        view = cached;
        state = cached.session && cached.session.state || null;
        if (rec.clock) setBase(rec.clock, Math.max(0, Date.now() - (rec.wall || Date.now())));
        return true;
      }

      return request("GET", "/api/sit", rec.token, null, false, cached ? 5000 : 0).then(function (r) {
        if (temporary(r.status)) throw fail("offline", "The exam server cannot be reached.");
        if (ok(r)) {
          var v = r.data;
          if (!(rec.rev > (v.rev || 0))) {
            rec.rev = v.rev || 0;
            rec.work = v.work || null;
            workJson = JSON.stringify(rec.work);
          }
          rec.savedRev = v.rev || 0;
          useView(v, performance.now() - at);
          if (rec.status === "submitted") {
            rec.submitWanted = false;
            if (dirty()) keepUnsent(rec);
            forget();
          } else { persistView(); persist(); }
          return mergedView();
        }
        // The token no longer works. After a move the server has all but our unsent edits; when it does not know the
        // token at all (session deleted, data lost) this may be the only copy, so any writing is worth keeping.
        var unknown = r.status !== 401 || r.data.code !== "moved";
        var worth = dirty() || unknown && hasAnswers(rec.work);
        if (!worth || !fromDevice()) {
          if (worth) keepUnsent(rec, true);
          reset();
          forget();
          return null;
        }
        moved = unknown ? "bad_token" : "device";
        return Object.assign(mergedView(), { moved: true });
      }).catch(function (e) {
        if (e.code !== "offline") throw e;
        connection = "offline";
        if (!fromDevice()) throw fail("offline", "The exam server cannot be reached. Your work is still on this device. Reload this page when the wifi is back.");
        return mergedView();
      });
    }

    function start(cb) {
      if (!rec) throw fail("not_joined", "Join before starting.");
      halt();
      callbacks = { getWork: cb.getWork, getRev: cb.getRev, onState: cb.onState || noop, onError: cb.onError || noop };
      if (rec.status === "submitted") return emit();
      if (moved) { var why = moved; moved = null; frozen = true; return isMoved(why); }
      running = true;
      lastDone = performance.now();
      // The page may fill in defaults. That is not an edit, so it is not worth a new revision.
      if (cb.getWork) {
        var now = cb.getWork();
        if (now != null && JSON.stringify(now.answers || {}) === JSON.stringify(rec.work && rec.work.answers || {})) workJson = JSON.stringify(now);
      }
      window.addEventListener("storage", onStorage);
      window.addEventListener("pagehide", onHide);
      window.addEventListener("pageshow", onShow);
      window.addEventListener("online", wake);
      document.addEventListener("visibilitychange", onVisibility);
      ticker = setInterval(tick, 250);
      watchPhase();
      if (storageBad) storageProblem();
      emit();
      plan(0);
    }

    function touch() {
      if (!rec || !callbacks || moved || !running) return;
      var was = dirty();
      if (!capture()) {
        if (frozen) return;
        rec.rev++;                       // told about an edit: believe it
        rec.lastEditAt = serverNow();
      }
      persist();
      if (!was) emit();
      if (backoff || inFlight) return;   // already due, or sent as soon as the current request ends
      var t = performance.now();
      if (!firstUnsent) firstUnsent = t;
      plan(Math.min(EDIT_MS, firstUnsent + SYNC_MS - t)); // a second after the last key, five at most
    }

    function event(e) {
      if (!rec || moved || rec.status === "submitted") return;
      rec.events.push({ id: util.uid(), t: serverNow(), type: String(e.type), detail: e.detail == null ? "" : e.detail });
      if (rec.events.length > MAX_EVENTS) rec.events.splice(0, rec.events.length - MAX_EVENTS);
      if (onDisk || dirty()) persist();
    }

    function submit() {
      if (rec && rec.status === "submitted") return Promise.resolve({ status: "submitted", submittedAt: submittedAt });
      if (!rec || !running) return Promise.reject(fail("not_started", "The exam is not running."));
      if (moved) return Promise.reject(fail("moved", "This exam is open somewhere else."));
      if (!frozen) capture();
      rec.submitWanted = true;
      persist();
      emit();
      return new Promise(function (resolve, reject) {
        waiters.push({ resolve: resolve, reject: reject });
        if (!inFlight) send();
      });
    }

    function stop() {
      if (running && !moved) {
        if (!frozen) capture();
        if (dirty() || onDisk) persist();
      }
      halt();
    }

    // Clears this student from the device. Work the server has not confirmed is set aside and still sent when possible.
    function clearDevice() {
      var left = rec || util.store.get(KEY);
      if (rec && running && !moved && !frozen) capture();
      if (left && left.work && (left.rev > left.savedRev || moved === "bad_token" && hasAnswers(left.work))) keepUnsent(left, moved === "bad_token");
      reset();
      callbacks = null;
      forget();
      sendKept();
    }

    return {
      mode: "server", join: join, resume: resume, start: start, touch: touch, event: event, submit: submit, clock: clock,
      stop: stop, clearDevice: clearDevice, kept: keptList, rev: function () { return rec ? rec.rev : 0; }
    };
  }

  /* ---------- practice mode ---------- */

  function local(exams) {
    var rec = null, exam = null, callbacks = null, running = false, ticker = null, slow = 0;
    var runAt = null;      // performance time since which rec.elapsed is growing; null while the clock stands still
    var warned = false, lastKey = "", tabId = util.uid();

    function readingMs() { return (Number(exam.readingMinutes) || 0) * 60000; }
    function elapsed() { return rec.elapsed + (runAt === null ? 0 : performance.now() - runAt); }
    function hold() { rec.elapsed = elapsed(); runAt = null; }
    function go() { if (runAt === null && !rec.paused && rec.status === "active") runAt = performance.now(); }

    function clock() {
      if (!rec) return null;
      var writing = writingLength(exam, rec.extraPercent), t = elapsed(), reading = readingMs();
      var c = { phase: "reading", paused: rec.paused, remainingMs: reading - t, totalMs: reading, serverNow: Date.now() };
      if (t >= reading) { c.phase = "writing"; c.totalMs = writing; c.remainingMs = reading + writing - t; }
      if (c.remainingMs <= 0 || rec.status === "timeup") { c.phase = "ended"; c.remainingMs = 0; c.paused = false; }
      return c;
    }

    function persist() {
      if (!rec) return;
      if (runAt !== null) { hold(); runAt = performance.now(); }
      if (util.store.set(KEY_PRACTICE, rec)) return;
      util.store.del(KEY_PRACTICE_EXAM);
      if (util.store.set(KEY_PRACTICE, rec) || warned || !callbacks) return;
      warned = true;
      callbacks.onError({ code: "storage", message: "This browser is not keeping a copy of your work. Keep this page open, and download your answers when you finish." });
    }
    function capture() {
      var work = callbacks && callbacks.getWork && callbacks.getWork();
      if (work == null) return;
      var json = JSON.stringify(work);
      if (json === JSON.stringify(rec.work)) return;
      rec.work = JSON.parse(json);
      rec.rev = Math.max(rec.rev + 1, callbacks.getRev ? Number(callbacks.getRev()) || 0 : 0);
    }
    function emit() {
      if (callbacks && rec) {
        callbacks.onState({
          clock: clock(), status: rec.status, connection: "online", local: true, rev: rec.rev, savedRev: rec.rev, savedAt: Date.now(),
          pending: false, submitPending: false, submittedAt: rec.submittedAt || null, examReady: true, state: state()
        });
      }
    }
    function state() { return rec.status !== "active" ? "ended" : rec.paused ? "paused" : "running"; }
    function makeView() {
      return {
        session: { title: exam.title, state: state(), code: "" }, student: { name: rec.name, number: "", extraPercent: rec.extraPercent },
        exam: exam, clock: clock(), status: rec.status, rev: rec.rev, savedRev: rec.rev, work: rec.work, practice: true
      };
    }

    function tick() {
      var c = clock(), key = c.phase + c.paused;
      if (key !== lastKey) {
        lastKey = key;
        if (c.phase === "ended" && rec.status === "active") {
          hold();
          rec.status = "timeup";
          emit(); // the page locks here
          setTimeout(function () { if (rec && callbacks) { capture(); persist(); emit(); } }, 300);
          return;
        }
        persist();
        emit();
      }
      if (++slow % 20 === 0 && rec.status === "active") { capture(); persist(); }
    }
    function onHide() { if (rec && running) { if (rec.status === "active") capture(); persist(); } }
    // Two tabs with the same practice would save over each other: the newest one carries on, as in an exam.
    function onStorage(e) {
      if (e.key !== KEY_PRACTICE_TAB || !e.newValue || e.newValue === JSON.stringify(tabId) || !running) return;
      halt();
      rec = null;
      callbacks.onError({ code: "moved", reason: "tab", message: "This practice is now open in another tab on this device." });
    }
    function onShow(e) {
      if (!e.persisted || !running || util.store.get(KEY_PRACTICE_TAB, tabId) === tabId) return;
      halt();
      rec = null;
      callbacks.onError({ code: "stale", message: "" });
    }

    function getJson(path) {
      return request("GET", path).then(function (r) {
        if (!ok(r)) throw fail(r.data.code || "error", r.data.error || "The paper could not be loaded.", r.status);
        return r.data;
      });
    }
    function list() {
      return exams ? Promise.resolve(exams.map(function (e) {
        return { id: e.id, title: e.title, subject: e.subject, lang: e.lang, dir: e.dir, minutes: e.minutes, readingMinutes: e.readingMinutes,
          choose: e.choose, partCount: (e.parts || []).length };
      })) : getJson("/api/practice");
    }
    function findExam(id) {
      if (!exams) return getJson("/api/practice/" + encodeURIComponent(id));
      var hit = exams.filter(function (e) { return e.id === id; })[0];
      return hit ? Promise.resolve(hit) : Promise.reject(fail("not_found", "That paper is not available."));
    }

    function join(who) {
      return findExam(who.examId).then(function (e) {
        halt();
        exam = e;
        rec = { v: 1, examId: e.id, name: who.name || "", extraPercent: Number(who.extraPercent) || 0, elapsed: 0, paused: false,
          status: "active", rev: 0, work: null, submittedAt: null };
        runAt = null;
        lastKey = "";
        if (!exams) util.store.set(KEY_PRACTICE_EXAM, e);
        persist();
        return makeView();
      });
    }

    // Time only counts while the practice page is open.
    function resume() {
      var found = util.store.get(KEY_PRACTICE);
      if (!found || !found.examId) return Promise.resolve(null);
      var kept = exams ? null : util.store.get(KEY_PRACTICE_EXAM);
      return (kept && kept.id === found.examId ? Promise.resolve(kept) : findExam(found.examId)).then(function (e) {
        halt();
        rec = found;
        exam = e;
        runAt = null;
        lastKey = "";
        return makeView();
      }, function (e) {
        if (e.status === 404 || e.code === "not_found") return null;
        throw e;
      });
    }

    function start(cb) {
      if (!rec) throw fail("not_joined", "Choose a paper before starting.");
      halt();
      callbacks = { getWork: cb.getWork, getRev: cb.getRev, onState: cb.onState || noop, onError: cb.onError || noop };
      if (rec.status !== "active") return emit();
      running = true;
      util.store.set(KEY_PRACTICE_TAB, tabId);
      window.addEventListener("storage", onStorage);
      window.addEventListener("pageshow", onShow);
      go();
      ticker = setInterval(tick, 250);
      window.addEventListener("pagehide", onHide);
      document.addEventListener("visibilitychange", onHide);
      tick();
    }
    function halt() {
      if (rec) hold();
      running = false;
      clearInterval(ticker);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", onShow);
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onHide);
    }

    return {
      mode: "local", list: list, join: join, resume: resume, start: start, clock: clock,
      touch: function () {
        if (!rec || !callbacks || rec.status === "submitted") return;
        capture();
        persist();
      },
      event: noop, // practice keeps no activity log
      submit: function () {
        if (!rec) return Promise.reject(fail("not_started", "The exam is not running."));
        if (rec.status !== "submitted") {
          if (rec.status === "active") capture();
          halt();
          rec.status = "submitted";
          rec.submittedAt = Date.now();
          persist(); // stays on the device until the student starts over
          emit();
        }
        return Promise.resolve({ status: "submitted", submittedAt: rec.submittedAt });
      },
      stop: function () { if (rec) { if (running) capture(); halt(); persist(); } },
      clearDevice: function () {
        halt();
        rec = exam = callbacks = null;
        util.store.del(KEY_PRACTICE);
        util.store.del(KEY_PRACTICE_EXAM);
      },
      pause: function () { if (rec && !rec.paused && rec.status === "active") { hold(); rec.paused = true; tick(); } },
      resumeClock: function () { if (rec && rec.paused) { rec.paused = false; if (running) go(); tick(); } },
      finishReading: function () {
        if (!rec || clock().phase !== "reading") return;
        var on = runAt !== null;
        rec.elapsed = readingMs();
        runAt = on ? performance.now() : null;
        if (running) tick();
      },
      mcScore: function () { return mcScore(exam, rec && rec.work); },
      rev: function () { return rec ? rec.rev : 0; }
    };
  }

  // Score for the multiple choice questions in the parts that count:
  // {count, correct, marks, maxMarks, items:[{id, given, answer, correct, marks}]}
  function mcScore(exam, work) {
    var out = { count: 0, correct: 0, marks: 0, maxMarks: 0, items: [] };
    var answers = work && work.answers || {}, chosen = work && work.chosen || [];
    (exam && exam.parts || []).forEach(function (part) {
      if (exam.choose && chosen.indexOf(part.id) < 0) return;
      (part.questions || []).forEach(function (q) {
        if (q.type !== "mc" || typeof q.answer !== "number") return;
        var given = typeof answers[q.id] === "number" ? answers[q.id] : null;
        var right = given === q.answer, marks = Number(q.marks) || 0;
        out.count++;
        out.maxMarks += marks;
        if (right) { out.correct++; out.marks += marks; }
        out.items.push({ id: q.id, given: given, answer: q.answer, correct: right, marks: right ? marks : 0 });
      });
    });
    return out;
  }

  Exam.transport = { server: server, local: local, mcScore: mcScore };
})();

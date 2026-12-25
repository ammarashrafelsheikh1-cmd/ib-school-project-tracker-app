/* Exam.device: what kind of device this is, and small protections that depend on it.
   apple, ios, android, installed, coarse
   holdBack(onBack) -> {on(), off()}   swiping or pressing Back stays on the page while on
   keepAwake()      -> {on(), off()}   the screen does not dim, where the browser allows a page to ask
   shared()         -> true when a tablet shows another app beside this page (Split View, Slide Over, Android split screen)
   describe()       -> "iPad, Safari 17.4" for the device check */
(function () {
  "use strict";
  var Exam = (window.Exam = window.Exam || {});
  var ua = navigator.userAgent, platform = navigator.platform || "";

  function media(q) { return !!(window.matchMedia && matchMedia(q).matches); }

  // iPadOS calls itself a Mac, but no Mac has a touch screen.
  var ios = /iPad|iPhone|iPod/.test(ua) || (platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var apple = ios || /^Mac/.test(platform);
  var android = /Android/.test(ua);

  /* ---------- Back ---------- */

  // A swipe from the edge of an iPad, the Android back button and a two-finger swipe on a laptop all mean Back. iPads ask no
  // question first. One extra history entry takes the step instead of the exam, and the page moves forward onto it again.
  function holdBack(onBack) {
    var on = false;
    function held() { try { return !!(history.state && history.state.examHold); } catch (e) { return true; } }
    function push() { try { history.pushState(Object.assign({}, history.state, { examHold: true }), ""); } catch (e) { /* embedded page */ } }
    function onPop() {
      if (!on || held()) return;
      history.go(1);
      setTimeout(function () { if (on && !held()) push(); }, 400);
      if (onBack) onBack();
    }
    return {
      on: function () {
        if (on || window.self !== window.top) return;
        on = true;
        window.addEventListener("popstate", onPop);
        if (!held()) push();
      },
      off: function () {
        on = false;
        window.removeEventListener("popstate", onPop);
      }
    };
  }

  /* ---------- screen ---------- */

  // Only offered on https and localhost. Elsewhere the device's own auto-lock setting decides (see DEVICE-CHECK.md).
  function keepAwake() {
    var want = false, lock = null, asking = false;
    function ask() {
      if (!want || lock || asking || !navigator.wakeLock || document.visibilityState !== "visible") return;
      asking = true;
      navigator.wakeLock.request("screen").then(function (l) {
        asking = false;
        lock = l;
        l.addEventListener("release", function () { if (lock === l) lock = null; });
        if (!want) l.release();
      }, function () { asking = false; });
    }
    return {
      on: function () {
        if (!want) document.addEventListener("visibilitychange", ask);
        want = true;
        ask();
      },
      off: function () {
        want = false;
        document.removeEventListener("visibilitychange", ask);
        if (lock) lock.release().catch(function () {});
        lock = null;
      }
    };
  }

  // Zooming the page changes innerWidth but not outerWidth, so both have to be narrower than the screen is, either way up.
  function shared() {
    if (!ios && !android) return false;
    var vv = window.visualViewport;
    if (!window.screen || !screen.width || (vv && vv.scale > 1.05)) return false;
    function narrower(w) { return w > 0 && Math.abs(w - screen.width) > 40 && Math.abs(w - screen.height) > 40 && w < Math.max(screen.width, screen.height); }
    return narrower(window.innerWidth) && narrower(window.outerWidth);
  }

  function describe() {
    var m, name = /iPhone/.test(ua) ? "iPhone" : ios ? "iPad" : android ? (/Mobile/.test(ua) ? "Android phone" : "Android tablet")
      : /CrOS/.test(ua) ? "Chromebook" : /Windows/.test(ua) ? "Windows" : apple ? "Mac" : /Linux/.test(ua) ? "Linux" : "Unknown device";
    var list = [[/EdgA?\/(\d+)/, "Edge"], [/EdgiOS\/(\d+)/, "Edge"], [/SamsungBrowser\/([\d.]+)/, "Samsung Internet"], [/OPR\/(\d+)/, "Opera"],
      [/CriOS\/(\d+)/, "Chrome"], [/FxiOS\/(\d+)/, "Firefox"], [/Firefox\/(\d+)/, "Firefox"], [/Chrome\/(\d+)/, "Chrome"], [/Version\/([\d.]+).*Safari/, "Safari"]];
    for (var i = 0; i < list.length; i++) if ((m = list[i][0].exec(ua))) return name + ", " + list[i][1] + " " + m[1].replace(/(\.0)+$/, "");
    return name + ", " + (ios ? "home-screen app or in-app browser" : "unknown browser");
  }

  Exam.device = {
    apple: apple, ios: ios, android: android, coarse: media("(pointer: coarse)"),
    installed: navigator.standalone === true || media("(display-mode: standalone), (display-mode: fullscreen)"),
    holdBack: holdBack, keepAwake: keepAwake, shared: shared, describe: describe
  };
})();

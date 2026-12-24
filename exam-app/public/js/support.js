/* Runs before everything else, in JavaScript that very old browsers can read. If the browser is too old, or part of the
   page did not arrive, it says so instead of leaving a blank page. student.js looks at Exam.unsupported. */
(function () {
  var Exam = (window.Exam = window.Exam || {});

  function show(title, text, reload) {
    if (Exam.unsupported) return;
    Exam.unsupported = true;
    var box = document.getElementById("app"), body = document.body, h = document.createElement("h1"), p = document.createElement("p"), b;
    if (!box) { box = document.createElement("div"); body.insertBefore(box, body.firstChild); }
    box.innerHTML = "";
    box.className = "st-boot";
    box.style.cssText = "max-width:34rem;margin:0 auto;padding:3rem 1.5rem;font:18px/1.5 sans-serif";
    h.style.fontSize = "24px";
    h.appendChild(document.createTextNode(title));
    p.appendChild(document.createTextNode(text));
    box.appendChild(h);
    box.appendChild(p);
    if (reload) {
      b = document.createElement("button");
      b.type = "button";
      b.className = "btn primary";
      b.style.marginTop = "1rem";
      b.appendChild(document.createTextNode("Load it again"));
      b.onclick = function () { location.reload(); };
      box.appendChild(b);
    }
  }

  function modern() {
    try {
      new RegExp("[\\p{L}]", "u");                        // word counts
      return !!(document.body.replaceChildren && window.PointerEvent && window.Promise && window.fetch && Object.fromEntries &&
        window.CSS && CSS.supports && CSS.supports("inset", "0"));
    } catch (e) { return false; }
  }

  if (!modern()) {
    show("This browser is too old for Exam Room", "Update it, or use another device. Exam Room needs an iPad on iPadOS 15 or later, or Chrome, Edge, " +
      "Firefox or Samsung Internet from 2022 or later.");
  }

  // A dropped connection can lose one file of the page. Half an exam screen is worse than a clear message.
  if (window.addEventListener) {
    window.addEventListener("error", function (e) {
      var t = e.target, tag = t && t.tagName;
      if ((tag === "SCRIPT" && t.src) || (tag === "LINK" && t.rel === "stylesheet")) {
        show("The page did not load completely", "Check the wifi, then load it again. Nothing you have written is lost.", true);
      }
    }, true);
  }
})();

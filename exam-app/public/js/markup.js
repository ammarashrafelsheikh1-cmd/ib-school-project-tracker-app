/* Exam.markup: turns the small exam markup into DOM nodes. Text only ever goes in through text nodes. */
(function () {
  "use strict";
  var Exam = (window.Exam = window.Exam || {});

  var ARABIC = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;
  var LATIN = /[A-Za-z\u00C0-\u024F\u0370-\u052F]/;
  var MAX_NESTING = 20;

  /* ---------- inline: **bold**, *italic*, nested; anything unmatched stays as typed ---------- */

  // A run of asterisks can open when text follows it and close when text precedes it. Punctuation is deliberately
  // not special: Arabic often attaches letters straight after a closing mark, as in **«كلمة»**و.
  function parseInline(text) {
    var out = [];
    var openers = [];
    var parts = text.split(/(\*+)/);
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i];
      if (!part) continue;
      if (i % 2 === 0 || part.length > 3) { out.push(part); continue; }
      var before = i > 0 ? parts[i - 1] : "";
      var after = parts[i + 1] || "";
      var canOpen = /^\S/.test(after);
      var canClose = /\S$/.test(before);
      var size = part.length;
      var left = size;
      while (left > 0 && canClose) {
        var k = openers.length - 1;
        for (; k >= 0; k--) {
          var o = openers[k];
          // As in CommonMark, so that "**a *b***" and "**a*b**" pair up the way a reader expects.
          var clash = (o.both || (canOpen && canClose)) && (o.size + size) % 3 === 0 && !(o.size % 3 === 0 && size % 3 === 0);
          if (!clash) break;
        }
        if (k < 0) break;
        var opener = openers[k];
        var use = opener.left >= 2 && left >= 2 ? 2 : 1;
        var inner = out.splice(out.lastIndexOf(opener) + 1);
        openers.length = k + 1;
        opener.left -= use;
        if (!opener.left) { out.pop(); openers.pop(); }
        out.push({ tag: use === 2 ? "strong" : "em", kids: inner });
        left -= use;
      }
      if (left > 0) {
        if (canOpen && openers.length < MAX_NESTING) {
          var run = { left: left, size: size, both: canClose };
          out.push(run);
          openers.push(run);
        } else {
          out.push("*".repeat(left));
        }
      }
    }
    return out;
  }

  function inlineText(nodes) {
    return nodes.map(function (n) {
      return typeof n === "string" ? n : n.tag ? inlineText(n.kids) : "*".repeat(n.left);
    }).join("");
  }

  function addInline(parent, nodes) {
    var text = "";
    function flush() {
      if (text) parent.appendChild(document.createTextNode(text));
      text = "";
    }
    nodes.forEach(function (n) {
      if (typeof n === "string") { text += n; return; }
      if (!n.tag) { text += "*".repeat(n.left); return; }
      flush();
      var node = document.createElement(n.tag);
      // Arabic type has no italic; the stylesheet gives these a different face instead of a fake slant.
      if (n.tag === "em" && ARABIC.test(inlineText(n.kids))) node.className = "an-em-ar";
      addInline(node, n.kids);
      parent.appendChild(node);
    });
    flush();
  }

  /* ---------- blocks ---------- */

  function safeImage(src) {
    if (/^\/media\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,200}$/.test(src)) return true;
    var head = /^data:image\/(?:png|jpeg|webp|gif);base64,/.exec(src.slice(0, 40));
    // Only look for a bad character: a "match everything" pattern can exhaust the regex stack on a 5 MB image.
    return !!head && src.length > head[0].length && !/[^A-Za-z0-9+/=]/.test(src.slice(head[0].length));
  }

  function parseImage(line) {
    if (line.slice(0, 2) !== "![" || line.slice(-1) !== ")") return null;
    var mid = line.lastIndexOf("](");
    if (mid < 2) return null;
    return { type: "image", alt: line.slice(2, mid).trim(), src: line.slice(mid + 2, -1).trim() };
  }

  // True when the first bracket closes at the very end, so "[a] and [b]" stays an ordinary paragraph.
  // "[...]" marks an omission in a quoted text, not a picture.
  function isDescription(line) {
    if (line.charAt(0) !== "[" || line.slice(-1) !== "]") return false;
    var depth = 0;
    for (var i = 0; i < line.length; i++) {
      var c = line.charAt(i);
      if (c === "[") depth++;
      else if (c === "]" && --depth === 0 && i < line.length - 1) return false;
    }
    return depth === 0 && !/^[\s.\u2026]*$/.test(line.slice(1, -1));
  }

  function parse(text) {
    var blocks = [];
    var last = null;
    var gap = false;
    String(text == null ? "" : text).split(/\r\n|[\n\r\u2028\u2029]/).forEach(function (raw) {
      var line = raw.trim();
      if (!line) { gap = true; return; }
      var m, block;
      if ((m = /^>(?: ?)(.*)$/.exec(raw.trimStart()))) {
        var verse = m[1].trimEnd();
        if (!verse) { gap = true; return; } // a bare ">" separates stanzas
        if (last && last.type === "verse" && !gap) last.lines.push(verse);
        else block = { type: "verse", lines: [verse] };
      } else if ((m = /^- +(.*)$/.exec(line))) {
        if (last && last.type === "list") last.lines.push(m[1]);
        else block = { type: "list", lines: [m[1]] };
      } else if ((m = /^## +(.*)$/.exec(line))) {
        block = { type: "heading", lines: [m[1]] };
      } else if ((block = parseImage(line))) {
        // An address that is not allowed is never requested; the description still helps the reader.
        if (!safeImage(block.src)) block = block.alt ? { type: "box", lines: [block.alt] } : { type: "para", lines: ["[Image not available]"] };
      } else if (isDescription(line)) {
        block = { type: "box", lines: [line.slice(1, -1).trim()] };
      } else {
        block = { type: "para", lines: [line] };
      }
      if (block) { blocks.push(block); last = block; }
      gap = false;
    });
    return blocks;
  }

  function render(text, opts) {
    opts = opts || {};
    var lang = opts.lang ? String(opts.lang) : "";
    var dir = opts.dir === "rtl" || opts.dir === "ltr" ? opts.dir : /^(ar|fa|ur|he)\b/i.test(lang) ? "rtl" : "";
    var frag = document.createDocumentFragment();
    var wrap = document.createElement("div");
    wrap.className = "an-text";
    if (lang) wrap.lang = lang;
    if (dir) wrap.dir = dir;

    function make(tag, cls, line, parent) {
      var node = document.createElement(tag);
      if (cls) node.className = cls;
      if (line != null) addInline(node, parseInline(line));
      (parent || wrap).appendChild(node);
      return node;
    }

    parse(text).forEach(function (b) {
      if (b.type === "verse") {
        var verse = make("p", "an-verse");
        b.lines.forEach(function (l) { make("span", "an-line", l, verse); });
      } else if (b.type === "list") {
        var list = make("ul", "an-list");
        b.lines.forEach(function (l) { make("li", "", l, list); });
      } else if (b.type === "heading") {
        make("h3", "an-heading", b.lines[0]);
      } else if (b.type === "box") {
        make("p", "an-visual", b.lines[0]);
      } else if (b.type === "image") {
        var img = document.createElement("img");
        img.alt = b.alt;
        img.draggable = false;
        img.src = b.src;
        make("figure", "an-figure").appendChild(img);
      } else {
        var p = make("p", "an-para", b.lines[0]);
        // A paragraph wholly in the other script (an English quotation in an Arabic text) reads its own way.
        var ar = ARABIC.test(b.lines[0]);
        var la = LATIN.test(b.lines[0]);
        if (dir === "rtl" && la && !ar) p.dir = "ltr";
        else if (dir === "ltr" && ar && !la) p.dir = "rtl";
      }
    });
    frag.appendChild(wrap);
    return frag;
  }

  function plain(text) {
    return parse(text).map(function (b) {
      if (b.type === "image") return b.alt ? "[" + b.alt + "]" : "";
      return b.lines.map(function (l) {
        var t = inlineText(parseInline(l));
        return b.type === "box" ? "[" + t + "]" : t;
      }).join("\n");
    }).filter(Boolean).join("\n");
  }

  Exam.markup = { render: render, plain: plain };
})();

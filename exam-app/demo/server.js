/* Demo only: lets the server's own files (lib/http, exams, media, sessions, grading, clock) run inside the page.
 * build-teacher-demo.js puts them in DEMO.files; this file gives them the few Node parts they use, a data folder in
 * memory, and answers the page's fetch("/api/...") from them. Closing or reloading the page forgets everything. */
(function () {
  "use strict";
  var DEMO = window.DEMO;
  var te = new TextEncoder(), td = new TextDecoder();

  // ----- the parts of Node that lib/ uses -----
  class Bytes extends Uint8Array {
    toString(kind, from, to) {
      var part = this.subarray(from || 0, to === undefined ? this.length : to);
      if (kind === "hex") return Array.from(part, function (b) { return b.toString(16).padStart(2, "0"); }).join("");
      if (kind === "latin1" || kind === "base64url") {
        var s = Array.from(part, function (b) { return String.fromCharCode(b); }).join("");
        return kind === "latin1" ? s : btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      }
      return td.decode(part);
    }
  }
  var Buffer = {
    from: function (x) { return new Bytes(typeof x === "string" ? te.encode(x) : x); },
    isBuffer: function (x) { return x instanceof Bytes; },
    byteLength: function (s) { return te.encode(s).length; },
    concat: function (list) {
      var out = new Bytes(list.reduce(function (n, b) { return n + b.length; }, 0)), at = 0;
      list.forEach(function (b) { out.set(b, at); at += b.length; });
      return out;
    }
  };
  // Only used to look things up in this demo, so it does not have to be a secure hash.
  function hash(text) {
    var out = "";
    for (var seed = 1; seed <= 8; seed++) {
      var h = 2166136261 ^ (seed * 0x9e3779b1);
      for (var i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
      out += ((h ^ (h >>> 13)) >>> 0).toString(16).padStart(8, "0");
    }
    return out;
  }
  var crypto = {
    randomBytes: function (n) { return window.crypto.getRandomValues(new Bytes(n)); },
    randomInt: function (n) { return Math.floor(Math.random() * n); },
    createHash: function () { var s = ""; return { update: function (x) { s += x; return this; }, digest: function () { return hash(s); } }; }
  };
  var path = {
    join: function () { return Array.prototype.join.call(arguments, "/").replace(/\/+/g, "/"); },
    resolve: function (p) { return p; },
    extname: function (p) { return (/\.[^./]+$/.exec(p) || [""])[0]; }
  };

  var disk = new Map(); // path -> text or bytes
  function gone() { return Object.assign(new Error("No such file"), { code: "ENOENT" }); }
  function read(p) { if (!disk.has(p)) throw gone(); return disk.get(p); }
  var fs = {
    readdirSync: function () { return Object.keys(DEMO.exams); },
    readFileSync: function (p) { return DEMO.exams[p.split("/").pop()]; },
    promises: {
      readFile: async function (p) { return read(p); },
      writeFile: async function (p, x) { disk.set(p, x); },
      rename: async function (a, b) { disk.set(b, read(a)); disk.delete(a); },
      mkdir: async function () {}, rm: async function (p) { disk.delete(p); }
    }
  };
  var at = function (rel) { return "/data/" + rel; };
  var store = {
    dir: "/data",
    readJson: function (rel, def) { return disk.has(at(rel)) ? JSON.parse(disk.get(at(rel))) : def; },
    writeJson: async function (rel, x) { disk.set(at(rel), JSON.stringify(x)); },
    append: async function (rel, line) { disk.set(at(rel), (disk.get(at(rel)) || "") + line + "\n"); },
    remove: async function (rel) {
      Array.from(disk.keys()).forEach(function (k) { if (k === at(rel) || k.startsWith(at(rel) + "/")) disk.delete(k); });
    },
    list: function (rel) {
      var start = at(rel) + "/", names = new Set();
      disk.forEach(function (v, k) { if (k.startsWith(start)) names.add(k.slice(start.length).split("/")[0]); });
      return Array.from(names).sort();
    }
  };

  var node = { fs: fs, path: path, crypto: crypto, perf_hooks: { performance: performance } };
  var loaded = {};
  function load(name) {
    if (node[name]) return node[name];
    name = name.split("/").pop().replace(/\.js$/, "");
    if (!loaded[name]) {
      var module = loaded[name] = { exports: {} };
      DEMO.files[name](module, module.exports, load, Buffer);
    }
    return loaded[name].exports;
  }

  // ----- the app, put together as server.js does it, without sign-in -----
  var http = load("./http"), HttpError = http.HttpError;
  var router = http.createRouter();
  var auth = { requireTeacher: function () {} };
  var ahead = 0; // how far the demo's clock is ahead of the real one, in ms
  function now() { return Date.now() + ahead; }
  var exams = load("./exams").register(router, { store: store, auth: auth, builtinDir: "/exams" });
  load("./media").register(router, { store: store, auth: auth });
  load("./sessions").register(router, { store: store, auth: auth, exams: exams, now: now, limits: { off: true } });

  var onlyHere = false;
  function realOnly() { throw new HttpError(403, "demo", "That works in the real app. The demo has no password."); }
  router.route("GET", "/api/teacher/me", async function () { await window.Demo.ready; return { joinUrls: ["http://teacher-computer:8080"] }; });
  router.route("GET", "/api/teacher/access", function () { return { teacherLocalOnly: onlyHere, fixed: false, here: true }; });
  router.route("PUT", "/api/teacher/access", async function (ctx) { onlyHere = Boolean((await ctx.json()).teacherLocalOnly); return { teacherLocalOnly: onlyHere }; });
  ["logout", "logout-all", "password", "login"].forEach(function (x) { router.route("POST", "/api/teacher/" + x, realOnly); });

  // One request through the router. Resolves with { status, headers, body }.
  function handle(method, url, headers, body) {
    return new Promise(function (resolve) {
      var on = {}, out = {}, bytes = body === undefined ? new Bytes(0) : Buffer.from(body);
      var req = {
        method: method, url: url, headers: headers, socket: { remoteAddress: "demo" },
        on: function (name, fn) {
          on[name] = fn;
          if (name === "end") queueMicrotask(function () { if (bytes.length && on.data) on.data(bytes); if (on.end) on.end(); });
        },
        off: function (name) { delete on[name]; }
      };
      var res = {
        statusCode: 200, headersSent: false, writableEnded: false,
        setHeader: function (k, v) { out[k.toLowerCase()] = String(v); },
        hasHeader: function (k) { return k.toLowerCase() in out; },
        removeHeader: function (k) { delete out[k.toLowerCase()]; },
        appendHeader: function () {}, destroy: function () {},
        end: function (x) { res.headersSent = res.writableEnded = true; resolve({ status: res.statusCode, headers: out, body: x }); }
      };
      router.handle(req, res);
    });
  }

  var realFetch = window.fetch.bind(window);
  window.fetch = async function (url, opts) {
    if (typeof url !== "string" || !/^\/(api|media)\//.test(url)) return realFetch(url, opts);
    opts = opts || {};
    var headers = {};
    Object.keys(opts.headers || {}).forEach(function (k) { headers[k.toLowerCase()] = opts.headers[k]; });
    var body = opts.body instanceof Blob ? new Uint8Array(await opts.body.arrayBuffer()) : opts.body;
    var r = await handle(opts.method || "GET", url, headers, body);
    return new Response(r.status === 204 ? null : r.body, { status: r.status, headers: r.headers });
  };

  window.Demo = {
    now: now,
    skip: function (ms) { ahead += ms; },
    /** A call that skips the page's own fetch. Resolves with the reply, or throws with .status and .code. */
    call: async function (method, url, body, token) {
      var r = await handle(method, url, token ? { "x-sit-token": token } : {}, body === undefined ? undefined : JSON.stringify(body));
      var data = r.body ? JSON.parse(r.body.toString()) : null;
      if (r.status >= 400) throw Object.assign(new Error(data.error), { status: r.status, code: data.code });
      return data;
    },
    picture: function (url) { var b = disk.get(at(url.slice(1))); return b ? URL.createObjectURL(new Blob([b])) : ""; }
  };
})();

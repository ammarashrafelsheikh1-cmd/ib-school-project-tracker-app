'use strict';
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PASSWORD = 'staff-room-kettle-42';
const MIN = 60000;

const tempDir = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

// A server on a free port with its own data folder. `clock.t` is the injected
// time; leave clock out to run on real time.
async function startApp({ dataDir = tempDir('exam-room-'), clock } = {}) {
  const { createApp } = require('../server.js');
  const app = await createApp({
    dataDir,
    builtinDir: path.join(ROOT, 'exams'),
    publicDir: path.join(ROOT, 'public'),
    teacherPassword: PASSWORD,
    ...(clock ? { now: () => clock.t } : {}),
  });
  if (!app.server.listening) {
    await new Promise((ok, no) => app.server.once('error', no).listen(0, '127.0.0.1', ok));
  }
  return { base: `http://127.0.0.1:${app.server.address().port}`, dataDir, close: () => app.close() };
}

// Sends the path byte for byte (fetch would tidy "../" away first).
function rawGet(base, rawPath, headers = {}) {
  const u = new URL(base);
  return new Promise((ok, no) => {
    http.get({ host: u.hostname, port: u.port, path: rawPath, headers, agent: false }, (res) => {
      const parts = [];
      res.on('data', (d) => parts.push(d));
      res.on('end', () => ok({ status: res.statusCode, headers: res.headers, text: Buffer.concat(parts).toString('utf8') }));
    }).on('error', no);
  });
}

async function call(base, method, url, { body, headers = {}, raw } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined,
  });
  const buf = Buffer.from(await res.arrayBuffer());
  let json = null;
  try { json = JSON.parse(buf.toString('utf8')); } catch { /* not JSON */ }
  return { status: res.status, headers: res.headers, buf, json };
}

class Teacher {
  constructor(base, cookie = '') { this.base = base; this.cookie = cookie; }
  async login(password = PASSWORD) {
    const r = await call(this.base, 'POST', '/api/teacher/login',
      { body: { password }, headers: { 'X-Requested-With': 'exam-room' } });
    this.setCookie = r.headers.getSetCookie();
    if (this.setCookie.length) this.cookie = this.setCookie.map((c) => c.split(';')[0]).join('; ');
    return r;
  }
  req(method, url, body, extra = {}) {
    return call(this.base, method, '/api/teacher' + url, {
      body, raw: extra.raw,
      headers: { Cookie: this.cookie, 'X-Requested-With': 'exam-room', ...extra.headers },
    });
  }
}

class Student {
  constructor(base, token) { this.base = base; this.token = token; this.rev = 0; }
  async join(code, name, number) {
    const r = await call(this.base, 'POST', '/api/join', { body: { code, name, number } });
    if (r.json && r.json.token) { this.token = r.json.token; this.id = r.json.sitId; }
    return r;
  }
  req(method, url, body) {
    return call(this.base, method, url, { body, headers: { 'X-Sit-Token': this.token || '' } });
  }
  view() { return this.req('GET', '/api/sit'); }
  beat() { return this.req('POST', '/api/sit/sync', { rev: this.rev, events: [] }); }
  save(answers, more = {}, rev = this.rev + 1) {
    this.rev = Math.max(rev, this.rev);
    return this.req('POST', '/api/sit/sync', { rev, work: work(answers, more), events: [] });
  }
  submit(answers, more = {}) {
    this.rev += 1;
    return this.req('POST', '/api/sit/submit', { rev: this.rev, work: work(answers, more), events: [] });
  }
}

const work = (answers = {}, more = {}) => ({
  answers, chosen: [], flags: {}, eliminated: {}, highlights: {}, notes: '', current: 'p1', ...more,
});

module.exports = { ROOT, PASSWORD, MIN, tempDir, startApp, rawGet, call, Teacher, Student, work };

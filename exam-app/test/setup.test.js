'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { ROOT, tempDir, call, Teacher } = require('./helpers');
const { createApp } = require('../server.js');
const { passwordProblem } = require('../lib/setup.js');

const GOOD = 'purple kettle march';
const TOOLS = { 'X-Requested-With': 'exam-room' };

async function fresh(dataDir = tempDir('exam-setup-')) {
  const app = createApp({ dataDir });
  await new Promise((ok) => app.server.listen(0, '0.0.0.0', ok));
  const port = app.server.address().port;
  return { app, dataDir, port, base: `http://127.0.0.1:${port}`, key: app.startUrl().split('#key=')[1] };
}
// fetch does not let a test forge the Host header.
function raw(port, method, url, headers, body, host = '127.0.0.1') {
  return new Promise((ok, no) => {
    const req = http.request({ host, port, method, path: url, headers, agent: false }, (res) => {
      let text = '';
      res.on('data', (d) => { text += d; });
      res.on('end', () => ok({ status: res.statusCode, location: res.headers.location, text }));
    });
    req.on('error', no);
    req.end(body);
  });
}

test('the first password: only from this computer, with the key, and once', async () => {
  const { app, dataDir, port, base, key } = await fresh();
  try {
    const body = JSON.stringify({ key, password: GOOD });
    const send = (headers, host) => raw(port, 'POST', '/api/setup', { 'Content-Type': 'application/json', ...TOOLS, ...headers }, body, host);
    const local = `127.0.0.1:${port}`;
    assert.equal((await send({ Host: 'evil.example' })).status, 421, 'a web site pointed at this computer');
    assert.equal((await send({ Host: local, Origin: 'http://evil.example' })).status, 403, 'a page from another site');
    assert.equal((await send({ Host: local, 'X-Forwarded-For': '10.0.0.9' })).status, 403, 'passed on for another device');
    assert.equal((await send({ Host: local, 'X-Requested-With': '' })).status, 403, 'no header');
    for (const headers of [{ Host: local, Via: '1.1 x' }]) {
      const page = await raw(port, 'GET', '/setup', headers);
      assert.equal(page.status, 302);
      assert.equal(page.location, '/teacher');
    }
    for (const bad of [undefined, '', 'x', key + 'x', { toString: 1 }, [key]]) {
      const r = await call(base, 'POST', '/api/setup', { body: { key: bad, password: GOOD }, headers: TOOLS });
      assert.equal(r.status, 403);
    }
    for (const bad of [undefined, '', 'short', 'Greenfield2026!', 'password1234', 7, null, 'x'.repeat(300)]) {
      const r = await call(base, 'POST', '/api/setup', { body: { key, password: bad }, headers: TOOLS });
      assert.equal(r.status, 400, String(bad));
    }
    const early = await call(base, 'GET', '/api/teacher/me');
    assert.equal(early.json.code, 'setup_needed');
    assert.equal((await new Teacher(base).login('')).json.code, 'setup_needed');
    assert.equal((await call(base, 'GET', '/setup')).status, 200);

    // Two people pressing at once: one wins.
    const both = await Promise.all([GOOD, 'another lamp river'].map((password) =>
      call(base, 'POST', '/api/setup', { body: { key, password }, headers: TOOLS })));
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
    const won = both[0].status === 200 ? GOOD : 'another lamp river';
    assert.equal((await send({ Host: local })).status, 409);
    assert.equal((await new Teacher(base).login(won)).status, 200);
    await app.close();
    assert.ok(!fs.existsSync(path.join(dataDir, 'setup.json')));
    assert.ok(!fs.readFileSync(path.join(dataDir, 'auth.json'), 'utf8').includes(won));
    const again = await fresh(dataDir);
    assert.equal(again.key, undefined);
    assert.equal((await new Teacher(again.base).login(won)).status, 200);
    await again.app.close();
  } finally { await app.close(); }
});

test('changing the password signs everybody else out', async () => {
  const { app, base, key } = await fresh();
  try {
    await call(base, 'POST', '/api/setup', { body: { key, password: GOOD }, headers: TOOLS });
    const one = new Teacher(base); const two = new Teacher(base);
    await one.login(GOOD); await two.login(GOOD);
    const next = 'seven copper boats';
    assert.equal((await one.req('POST', '/password', { current: 'wrong one here', password: next })).status, 403);
    assert.equal((await one.req('POST', '/password', { current: GOOD, password: 'school2026' })).status, 400);
    assert.equal((await new Teacher(base).req('POST', '/password', { current: GOOD, password: next })).status, 401);
    assert.equal((await one.req('POST', '/password', { current: GOOD, password: next })).status, 200);
    assert.equal((await two.req('GET', '/me')).status, 401);
    assert.equal((await new Teacher(base).login(GOOD)).status, 401);
    assert.equal((await new Teacher(base).login(next)).status, 200);
  } finally { await app.close(); }
});

test('passwords that people would guess are refused', () => {
  for (const p of ['password123!', 'greenfield2026', 'Greenfield High 2026', 'GreenfieldAcademy2025!', 'ExamRoom-IB-2026', 'P@ssw0rd2026',
    '1234567890', 'qwertyuiop', 'aaaaaaaaaaaa', 'professional1']) assert.ok(passwordProblem(p), p);
  for (const p of [GOOD, 'k7mq-x2pd-9fhr', 'correcthorsebattery', '\u0642\u0644\u0645 \u0646\u0627\u0641\u0630\u0629 \u0628\u062d\u0631']) assert.equal(passwordProblem(p), '', p);
});

test('the launcher starts the server, finds a running copy, and explains a missing Node', { skip: process.platform === 'win32' }, async () => {
  const port = await new Promise((ok) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => ok(p)); }); });
  const env = { ...process.env, PORT: String(port), DATA_DIR: tempDir('exam-launch-'), EXAM_ROOM_NO_BROWSER: '1' };
  const run = (extra) => {
    const child = spawn('/bin/sh', [path.join(ROOT, 'Start Exam Room.command')], { env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'], cwd: os.tmpdir() });
    child.text = '';
    child.stdout.on('data', (d) => { child.text += d; });
    child.done = new Promise((ok) => child.on('exit', ok));
    return child;
  };
  const first = run();
  let pid = 0;
  try {
    for (let i = 0; i < 100 && !/#key=/.test(first.text); i++) await new Promise((r) => setTimeout(r, 100));
    assert.match(first.text, new RegExp(`http://localhost:${port}/setup#key=`));
    pid = Number(fs.readFileSync(`/proc/${first.pid}/task/${first.pid}/children`, 'utf8').trim().split(' ')[0]);
    const second = run();
    assert.equal(await second.done, 0);
    assert.match(second.text, /already running/);
  } finally { if (pid) process.kill(pid, 'SIGTERM'); else first.kill(); }
  assert.equal(await first.done, 0);
});

test('the Windows launcher has Windows line endings', () => {
  const bat = fs.readFileSync(path.join(ROOT, 'Start Exam Room.bat'), 'utf8');
  assert.ok(!/[^\r]\n/.test(bat));
  for (const [, label] of bat.matchAll(/goto (\w+)/g)) assert.ok(bat.includes(`\r\n:${label}\r\n`), label);
});

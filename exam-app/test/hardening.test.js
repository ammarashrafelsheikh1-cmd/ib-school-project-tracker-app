'use strict';
// Accidents and mischief: full disks, floods, broken files, clock changes, two servers on one folder.
const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { ROOT, PASSWORD, MIN, tempDir, call, rawGet, Teacher, Student, work } = require('./helpers');
const { createApp } = require('../server.js');

const open = [];
async function start(opts = {}) {
  const app = createApp({ dataDir: tempDir('exam-room-hard-'), teacherPassword: PASSWORD, ...opts });
  await new Promise((ok, no) => app.server.once('error', no).listen(0, '127.0.0.1', ok));
  app.base = `http://127.0.0.1:${app.server.address().port}`;
  app.teacher = new Teacher(app.base);
  assert.equal((await app.teacher.login()).status, 200);
  open.push(app);
  return app;
}
after(() => Promise.all(open.map((a) => a.close())));

async function room(app, examId = 'eng-p1-sl') {
  const r = await app.teacher.req('POST', '/sessions', { examId, title: 'Mock' });
  assert.equal(r.status, 200, String(r.buf));
  return r.json;
}
const act = (app, id, action, minutes) => app.teacher.req('POST', `/sessions/${id}/action`, { action, minutes });

/* Runs fn while every write to disk fails, as on a full disk. */
async function diskFull(fn) {
  const real = fs.promises.writeFile;
  const open_ = fs.promises.open;
  const full = () => Promise.reject(Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' }));
  fs.promises.writeFile = full;
  fs.promises.open = (file, flags, ...rest) => (String(flags).startsWith('a') ? full() : open_(file, flags, ...rest));
  try { return await fn(); } finally { fs.promises.writeFile = real; fs.promises.open = open_; }
}

const children = [];
after(() => { for (const c of children) if (c.exitCode === null && c.signalCode === null) c.kill('SIGKILL'); });
/* The real program in its own process. Resolves once it listens or exits. */
function run({ dataDir = tempDir('exam-room-run-'), args = [], env = {}, limit } = {}) {
  const cmd = [process.execPath, path.join(ROOT, 'server.js'), ...args];
  const child = limit
    ? spawn('sh', ['-c', `ulimit -n ${limit}; exec "$@"`, 'sh', ...cmd], { env: { ...process.env, ...env, ...common(dataDir) } })
    : spawn(cmd[0], cmd.slice(1), { env: { ...process.env, ...common(dataDir), ...env } });
  children.push(child);
  const p = { child, dataDir, out: '' };
  p.exited = new Promise((ok) => child.once('exit', (code) => ok(code)));
  p.up = new Promise((ok) => {
    const add = (d) => { p.out += d; if (/Press Ctrl\+C/.test(p.out)) ok(true); };
    child.stdout.on('data', add);
    child.stderr.on('data', add);
    p.exited.then(() => ok(false));
  });
  p.base = `http://127.0.0.1:${common.port}`;
  p.stop = async (signal = 'SIGTERM') => { child.kill(signal); return p.exited; };
  return p;
}
function common(dataDir) {
  common.port = 20000 + Math.floor(Math.random() * 30000);
  return { DATA_DIR: dataDir, PORT: String(common.port), HOST: '127.0.0.1', TEACHER_PASSWORD: PASSWORD };
}

describe('a full disk', () => {
  test('a join that could not be saved can be tried again', async () => {
    const app = await start();
    const r = await room(app);
    const s = new Student(app.base);
    assert.equal((await diskFull(() => s.join(r.code, 'Lena Osei', '7'))).status, 500);
    assert.equal((await s.join(r.code, 'Lena Osei', '7')).status, 200);
  });

  test('a student let back in can try again too', async () => {
    const app = await start();
    const r = await room(app);
    const s = new Student(app.base);
    await s.join(r.code, 'Lena Osei', '7');
    await app.teacher.req('PATCH', `/sessions/${r.id}/students/${s.id}`, { released: true });
    const again = new Student(app.base);
    assert.equal((await diskFull(() => again.join(r.code, 'Lena Osei', '7'))).status, 500);
    assert.equal((await again.join(r.code, 'Lena Osei', '7')).status, 200);
  });

  test('the teacher can still sign in to delete things', async () => {
    const app = await start();
    const t = new Teacher(app.base);
    assert.equal((await diskFull(() => t.login())).status, 200);
    assert.equal((await t.req('GET', '/me')).status, 200);
  });

  test('work is not reported as saved, and is saved by the next heartbeat', async () => {
    const app = await start();
    const r = await room(app, 'quick-tour');
    const s = new Student(app.base);
    await s.join(r.code, 'Lena Osei', '7');
    await act(app, r.id, 'start');
    await act(app, r.id, 'add', 60);
    const saved = await diskFull(() => s.save({}, { notes: 'on a full disk' }));
    assert.equal(saved.status, 500);
    assert.equal((await s.beat()).status, 200);
    const file = JSON.parse(fs.readFileSync(path.join(app.store.dir, 'sessions', r.id, `s-${s.id}.json`), 'utf8'));
    assert.equal(file.work.notes, 'on a full disk');
  });

  test('a version that could not be added to the history is added later', async () => {
    const clock = { t: Date.UTC(2026, 4, 4, 8) };
    const app = await start({ now: () => clock.t });
    const r = await room(app);
    const s = new Student(app.base);
    await s.join(r.code, 'Lena Osei', '7');
    await act(app, r.id, 'start');
    clock.t += 6 * MIN;
    const long = 'a long answer '.repeat(40);
    await s.save({ q1: 'first' });
    await s.save({ q1: long });
    await diskFull(() => s.save({ q1: 'gone' }));
    await s.beat();
    const h = (await app.teacher.req('GET', `/sessions/${r.id}/students/${s.id}/history`)).json;
    assert.ok(h.some((v) => v.answers.q1 === long), 'the replaced version is missing');
  });
});

describe('one device cannot spoil it for the others', () => {
  test('a flood of wrong codes does not lock the class out', async () => {
    const app = await start();
    const r = await room(app);
    const flood = await Promise.all(Array.from({ length: 100 }, () => new Student(app.base).join('ZZZZZZ', 'x', '1')));
    assert.ok(flood.some((x) => x.status === 429), 'guessing is still limited');
    assert.equal((await new Student(app.base).join(r.code, 'Lena Osei', '7')).status, 200);
  });

  test('one device cannot fill a session with made-up students', async () => {
    const app = await start();
    const r = await room(app);
    const join = (n) => call(app.base, 'POST', '/api/join',
      { body: { code: r.code, name: 'x', number: `N${n}` } });
    let last;
    for (let i = 0; i < 520 && (!last || last.status === 200); i++) last = await join(i);
    assert.equal(last.status, 429);
    assert.equal(last.json.code, 'too_many_joins');
  });

  test('a flood from one token is slowed, other students are not', async () => {
    const app = await start();
    const r = await room(app);
    const [a, b] = [new Student(app.base), new Student(app.base)];
    await a.join(r.code, 'A', '1');
    await b.join(r.code, 'B', '2');
    const res = [];
    for (let i = 0; i < 10; i++) res.push(...await Promise.all(Array.from({ length: 50 }, () => a.beat())));
    const slowed = res.filter((x) => x.status === 429);
    assert.ok(slowed.length > 100, `${slowed.length} of 500 refused`);
    assert.equal(slowed[0].json.code, 'too_many_requests');
    assert.ok(Number(slowed[0].headers.get('retry-after')) >= 1);
    assert.equal((await b.beat()).status, 200);
    await new Promise((ok) => setTimeout(ok, 1200));
    assert.equal((await a.beat()).status, 200, 'it recovers by itself');
  });

  test('the version history of one student cannot fill the disk', async () => {
    const { register } = require('../lib/sessions');
    assert.equal(typeof register, 'function');
    const clock = { t: Date.UTC(2026, 4, 4, 8) };
    const app = await start({ now: () => clock.t, limits: { history: 300000, off: true } });
    const r = await room(app);
    const s = new Student(app.base);
    await s.join(r.code, 'Lena Osei', '7');
    await act(app, r.id, 'start');
    clock.t += 6 * MIN;
    const big = 'word '.repeat(10000);
    for (let i = 0; i < 40; i++) await s.save({ q1: i % 2 ? '' : big + i });
    const file = path.join(app.store.dir, 'sessions', r.id, `h-${s.id}.jsonl`);
    assert.ok(fs.statSync(file).size < 500000, `${fs.statSync(file).size} bytes`);
    await s.submit({ q1: 'the end' });
    const h = (await app.teacher.req('GET', `/sessions/${r.id}/students/${s.id}/history`)).json;
    assert.equal(h.at(-1).reason, 'submitted', 'the submitted version is always kept');
  });

  test('running out of connections does not stop the server', { skip: process.platform === 'win32' }, async () => {
    const p = run({ limit: 60 });
    assert.equal(await p.up, true, p.out);
    const { port, hostname } = new URL(p.base);
    const socks = Array.from({ length: 150 }, () => net.connect(port, hostname).on('error', () => {}));
    await new Promise((ok) => setTimeout(ok, 700));
    for (const s of socks) s.destroy();
    await new Promise((ok) => setTimeout(ok, 300));
    assert.equal(p.child.exitCode, null, p.out);
    assert.equal((await call(p.base, 'GET', '/api/practice')).status, 200);
    await p.stop();
  });

  test('an unfinished request does not hold a connection for minutes', async () => {
    const app = await start();
    assert.ok(app.server.requestTimeout <= 120000 && app.server.headersTimeout <= 30000);
  });
});

describe('broken files', () => {
  test('one unusable student file does not hide the rest of the session', async () => {
    const app = await start();
    const r = await room(app);
    await new Student(app.base).join(r.code, 'Lena Osei', '7');
    await app.close();
    const dir = path.join(app.store.dir, 'sessions', r.id);
    fs.writeFileSync(path.join(dir, 's-00000000000000aa.json'), '{}');
    fs.writeFileSync(path.join(dir, 's-00000000000000ab.json'), '\0\0\0\0');
    fs.writeFileSync(path.join(dir, 's-00000000000000ac.json'), JSON.stringify({ id: '00000000000000ac', name: 'x' }));
    const again = await start({ dataDir: app.store.dir });
    const d = await again.teacher.req('GET', `/sessions/${r.id}`);
    assert.equal(d.status, 200, String(d.buf));
    assert.ok(d.json.students.some((s) => s.name === 'Lena Osei'));
  });
});

describe('requests that try to trick the server', () => {
  test('odd JSON never breaks saved work', async () => {
    const app = await start();
    const r = await room(app, 'quick-tour');
    const s = new Student(app.base);
    await s.join(r.code, 'Lena Osei', '7');
    await act(app, r.id, 'start');
    await act(app, r.id, 'add', 60);
    await s.save({}, { notes: 'mine' });
    const send = (raw) => call(app.base, 'POST', '/api/sit/sync', { raw, headers: { 'X-Sit-Token': s.token } });
    const bad = ['{"rev":9,"work":', '{"rev":9,"work":"x"}', '{"rev":-1,"work":{}}', '{"rev":1e999,"work":{}}', '{"rev":"9","work":{}}',
      '[]', '"x"', 'null', '{"rev":9,"work":[]}'];
    for (const raw of bad) assert.ok((await send(raw)).status < 500, raw);
    const odd = '{"rev":10,"__proto__":{"admin":1},"events":[null,{"type":"__proto__"},{"type":{}}],"work":{"answers":{"__proto__":"x",'
      + '"constructor":"y","toString":"z"},"flags":{"__proto__":true},"highlights":{"__proto__":[],"p1:__proto__":[{"s":0,"e":1}]},"notes":"mine","marks":{"q1":9}}}';
    assert.equal((await send(odd)).status, 200);
    assert.equal(({}).admin, undefined);
    const full = (await app.teacher.req('GET', `/sessions/${r.id}/students/${s.id}`)).json;
    assert.equal(full.work.notes, 'mine');
    assert.deepEqual(Object.keys(full.work.answers), []);
    assert.deepEqual(full.marks, {});
    assert.equal((await send('['.repeat(1000000))).status, 400);
    assert.equal((await send(JSON.stringify({ rev: 11, work: { notes: 'x'.repeat(3e6) } }))).status, 413);
    assert.equal((await s.view()).json.work.notes, 'mine');
  });

  test('forwarding headers are ignored unless a proxy is configured', async () => {
    const app = await start();
    const guess = (ip) => call(app.base, 'POST', '/api/teacher/login',
      { body: { password: 'wrong' }, headers: { 'X-Requested-With': 'exam-room', 'X-Forwarded-For': ip } });
    const res = [];
    for (let i = 0; i < 11; i++) res.push((await guess(`10.1.1.${i}`)).status);
    assert.equal(res.at(-1), 429);
  });

  test('odd paths and headers', async () => {
    const app = await start();
    for (const p of ['/js/..%2f..%2fserver.js', '/js/%2e%2e/%2e%2e/server.js', '/js/..%5c..%5cserver.js', '/media/..%2fauth.json',
      '/%00', '/js/%00.js', '//evil.example/js/util.js', '/js//util.js', '/__proto__', '/js/__proto__', '/api/practice/__proto__',
      '/api/practice/%0d%0aSet-Cookie:x', '/data/auth.json', '/css/../../data/auth.json']) {
      const res = await rawGet(app.base, p);
      assert.ok(res.status === 404 || res.status === 400, `${p}: ${res.status}`);
      assert.equal(res.headers['set-cookie'], undefined);
    }
  });
});

describe('the clock on the server computer', () => {
  test('changing it during an exam does not change the time left', async () => {
    const real = Date.now;
    let hours = 0;
    Date.now = () => real() + hours * 60 * MIN;
    try {
      const app = await start();
      const r = await room(app);
      const s = new Student(app.base);
      await s.join(r.code, 'Lena Osei', '7');
      await act(app, r.id, 'start');
      const before = (await s.view()).json.clock.remainingMs;
      for (hours of [1, -1, 24 * 365]) {
        const c = (await s.view()).json.clock;
        assert.equal(c.phase, 'reading', `${hours} hours`);
        assert.ok(Math.abs(c.remainingMs - before) < 5000, `${hours} hours: ${c.remainingMs}`);
      }
    } finally { Date.now = real; }
  });
});

describe('two servers', () => {
  test('a second server on the same data folder refuses to start', async () => {
    const one = run();
    assert.equal(await one.up, true, one.out);
    const two = run({ dataDir: one.dataDir });
    assert.equal(await two.up, false, 'the second server started');
    assert.equal(await two.exited, 1);
    assert.match(two.out, /already (being )?used/);
    assert.equal((await call(one.base, 'GET', '/api/practice')).status, 200);
    await one.stop('SIGKILL');
    let three = run({ dataDir: one.dataDir });
    // Another test running at the same moment can take the port this one picked.
    for (let i = 0; i < 5 && !(await three.up) && /Port \d+ is already in use/.test(three.out); i++) three = run({ dataDir: one.dataDir });
    assert.equal(await three.up, true, `after a crash: ${three.out}`);
    await three.stop();
  });
});

test('exam time follows the running time, counts sleep, and survives a restart after a date change', () => {
  const { createTime } = require('../lib/time');
  const files = {};
  const store = { readJson: (k, d) => files[k] || d, writeJson: async (k, v) => { files[k] = v; }, remove: async (k) => { delete files[k]; } };
  const pc = { date: 1e12, up: 100, ran: 0 };
  const pass = (ms, awake = ms) => { pc.date += ms; pc.up += ms / 1000; pc.ran += awake; };
  const make = () => createTime({ store, wall: () => pc.date, uptime: () => pc.up, mono: () => pc.ran });
  let live = true;
  let time = make();
  time.start(() => live);
  const t0 = time.now();
  pass(5 * MIN, 1000); // asleep nearly all of it
  assert.equal(time.now() - t0, 5 * MIN);
  pc.date += 60 * MIN; // somebody sets the clock an hour ahead
  time.check();
  assert.equal(time.now() - t0, 5 * MIN);
  time.close();
  pass(2 * MIN); // the server is restarted
  time = make();
  time.start(() => live);
  assert.equal(time.now() - t0, 7 * MIN);
  time.close();
  pc.date -= 500 * MIN; // an empty clock battery
  time = make();
  time.start(() => live);
  assert.ok(time.now() - t0 >= 5 * MIN && time.now() - t0 <= 7 * MIN);
  live = false;
  time.check();
  assert.equal(time.now(), pc.date, 'the date counts again once no exam is running');
  time.close();
});

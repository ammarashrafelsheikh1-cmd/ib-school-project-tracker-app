'use strict';
// Other web sites, guessing, the teacher pages setting, response headers, and what one student can reach.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const os = require('os');
const { PASSWORD, MIN, tempDir, call, Teacher, Student } = require('./helpers');
const { createApp } = require('../server.js');

const clock = { t: Date.UTC(2026, 4, 4, 8) };
const open = [];
async function start(opts = {}, address = '127.0.0.1') {
  const app = createApp({ dataDir: tempDir('exam-room-sec-'), teacherPassword: PASSWORD, now: () => clock.t, ...opts });
  await new Promise((ok) => app.server.listen(0, address, ok));
  app.port = app.server.address().port;
  app.base = `http://127.0.0.1:${app.port}`;
  app.teacher = new Teacher(app.base);
  open.push(app);
  return app;
}
/* Any Host and Origin, which fetch would not allow. */
function ask(app, method, path, { headers = {}, body, ip = '127.0.0.1' } = {}) {
  return new Promise((ok, no) => {
    const req = http.request({ host: ip, port: app.port, method, path, headers, agent: false }, (res) => {
      let text = '';
      res.on('data', (d) => { text += d; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(text); } catch { /* a page */ }
        ok({ status: res.statusCode, headers: res.headers, text, json });
      });
    }).on('error', no);
    req.end(body && JSON.stringify(body));
  });
}
const lan = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal);
let app;
before(async () => {
  app = await start();
  await app.teacher.login();
});
after(() => Promise.all(open.map((a) => a.close())));

async function room(on = app, examId = 'eng-p1-sl') {
  await on.teacher.login(); // the clock of these tests jumps by days
  return (await on.teacher.req('POST', '/sessions', { examId, title: 'Mock' })).json;
}
const own = (more) => ({ Cookie: app.teacher.cookie, 'X-Requested-With': 'exam-room', ...more });

describe('other web sites', () => {
  test('a name that is not ours is refused everywhere (DNS rebinding)', async () => {
    for (const path of ['/', '/teacher', '/api/practice', '/api/teacher/me']) {
      const r = await ask(app, 'GET', path, { headers: own({ Host: `evil.example:${app.port}` }) });
      assert.equal(r.status, 421, path);
      assert.ok(!/evil/.test(r.text));
    }
    for (const Host of ['192.168.1.5:8080', 'localhost', '[::1]:8080', 'exam-pc', 'exam-pc.local', `${os.hostname()}:80`]) {
      assert.equal((await ask(app, 'GET', '/api/practice', { headers: { Host } })).status, 200, Host);
    }
  });

  test('a configured name works', async () => {
    const named = await start({ publicUrl: 'https://exams.school.example', allowedHosts: ['other.school.example'] });
    for (const Host of ['exams.school.example', 'other.school.example']) {
      assert.equal((await ask(named, 'GET', '/api/practice', { headers: { Host } })).status, 200, Host);
    }
    const headers = { Host: '127.0.0.1:8080', Origin: 'https://exams.school.example', 'X-Requested-With': 'exam-room' };
    assert.equal((await ask(named, 'POST', '/api/teacher/login', { headers, body: { password: PASSWORD } })).status, 200);
    assert.deepEqual(named.joinUrls(), ['https://exams.school.example']);
  });

  test('a page on another site cannot change anything, even with the teacher cookie', async () => {
    const r = await room();
    const url = `/api/teacher/sessions/${r.id}/action`;
    const tries = [{ Origin: 'http://evil.example' }, { Origin: 'null', 'X-Requested-With': '' }, { Origin: 'http://127.0.0.1:1' },
      { Origin: 'garbage' }, { 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'same-site' }];
    for (const h of tries) {
      const x = await ask(app, 'POST', url, { headers: own(h), body: { action: 'start' } });
      assert.equal(x.status, 403, JSON.stringify(h));
      assert.equal(x.headers['access-control-allow-origin'], undefined);
      const j = await ask(app, 'POST', '/api/join', { headers: h, body: { code: r.code, name: 'x', number: '1' } });
      assert.equal(j.status, 403, JSON.stringify(h));
    }
    assert.equal((await ask(app, 'OPTIONS', url, { headers: { Origin: 'http://evil.example' } })).headers['access-control-allow-origin'], undefined);
    assert.equal((await ask(app, 'GET', '/api/teacher/sessions', { headers: own({ 'Sec-Fetch-Site': 'cross-site' }) })).status, 403);
    const d = (await app.teacher.req('GET', `/sessions/${r.id}`)).json;
    assert.equal(d.session.state, 'lobby');
    assert.equal(d.students.length, 0);
    const good = await ask(app, 'POST', url, { headers: own({ Origin: app.base }), body: { action: 'start' } });
    assert.equal(good.status, 200, good.text);
  });
});

describe('the teacher pages on this computer only', () => {
  const lanTest = { skip: lan ? false : 'needs a network address' };

  test('another device cannot open them, and students still can join', lanTest, async () => {
    const a = await start({}, '0.0.0.0');
    await a.teacher.login();
    const r = await room(a);
    const put = await a.teacher.req('PUT', '/access', { teacherLocalOnly: true });
    assert.deepEqual(put.json, { teacherLocalOnly: true, fixed: false, here: true });
    // A forwarding header is what a request through a web server on this computer carries.
    const outside = { 'X-Forwarded-For': '192.168.1.50' };
    for (const path of ['/teacher', '/teacher/', '/teacher.html', '/%74eacher', '/api/teacher/me', '/api/teacher/sessions', '/api/%74eacher/me']) {
      const x = await ask(a, 'GET', path, { headers: { ...outside, Cookie: a.teacher.cookie } });
      assert.equal(x.status, 403, path);
    }
    const login = await ask(a, 'POST', '/api/teacher/login', { headers: { ...outside, 'X-Requested-With': 'exam-room' }, body: { password: PASSWORD } });
    assert.equal(login.json.code, 'teacher_local_only');
    assert.equal((await ask(a, 'POST', '/api/join', { headers: outside, body: { code: r.code, name: 'Lena', number: '1' } })).status, 200);
    // This computer, by either of its addresses.
    for (const ip of ['127.0.0.1', lan.address]) assert.equal((await ask(a, 'GET', '/teacher', { ip })).status, 200, ip);
  });

  test('a header cannot pretend to be this computer', () => {
    const { here } = require('../lib/access');
    const from = (remoteAddress, headers = {}) => here({ req: { socket: { remoteAddress, localAddress: '192.168.1.5' }, headers } });
    assert.equal(from('192.168.1.50'), false);
    assert.equal(from('192.168.1.50', { 'x-forwarded-for': '127.0.0.1', host: 'localhost' }), false);
    assert.equal(from('127.0.0.1', { 'x-forwarded-for': '127.0.0.1' }), false);
    assert.equal(from(undefined), false);
    for (const ip of ['127.0.0.1', '::1', '::ffff:127.0.0.1', '192.168.1.5', '::ffff:192.168.1.5']) assert.equal(from(ip), true, ip);
  });

  test('the setting survives a restart, and only this computer can change it', async () => {
    const a = await start();
    await a.teacher.login();
    const r = await ask(a, 'PUT', '/api/teacher/access', { headers: { Cookie: a.teacher.cookie, 'X-Requested-With': 'exam-room', 'X-Real-IP': '10.0.0.9' }, body: { teacherLocalOnly: true } });
    assert.equal(r.json.code, 'not_here');
    assert.equal((await a.teacher.req('PUT', '/access', { teacherLocalOnly: 'yes' })).status, 400);
    assert.equal((await a.teacher.req('PUT', '/access', { teacherLocalOnly: true })).status, 200);
    await a.close();
    const b = await start({ dataDir: a.store.dir });
    assert.equal(b.access.teacherLocalOnly(), true);
    await b.close();
    const c = await start({ dataDir: a.store.dir, teacherLocalOnly: false });
    await c.teacher.login();
    assert.equal((await c.teacher.req('PUT', '/access', { teacherLocalOnly: true })).json.code, 'fixed_setting');
    assert.equal((await ask(c, 'GET', '/teacher', { headers: { 'X-Forwarded-For': '10.0.0.9' } })).status, 200);
  });
});

describe('signing in', () => {
  test('a class that shares the address cannot use up the attempts of a teacher who has signed in before', async () => {
    const a = await start();
    const login = (password, Cookie = '') => call(a.base, 'POST', '/api/teacher/login', { body: { password }, headers: { 'X-Requested-With': 'exam-room', Cookie } });
    const first = await login(PASSWORD);
    const device = first.headers.getSetCookie().find((c) => c.startsWith('exam_room_device=')).split(';')[0];
    for (let i = 0; i < 12; i++) await login(`guess ${i}`);
    assert.equal((await login(PASSWORD)).status, 429);
    assert.equal((await login(PASSWORD, device)).status, 200);
    assert.equal((await login(PASSWORD, `${device}x`)).status, 429, 'a made-up mark does not help');
    let last;
    for (let i = 0; i < 12; i++) last = await login(`guess ${i}`, device);
    assert.equal(last.status, 429, 'the mark does not allow endless guessing');
  });

  test('sign-ins end after 12 idle hours or 7 days, everywhere at once, and with a new password', async () => {
    const a = await start();
    const [one, two] = [new Teacher(a.base), new Teacher(a.base)];
    await one.login();
    await two.login();
    assert.equal((await one.req('POST', '/logout-all')).status, 200);
    for (const t of [one, two]) assert.equal((await t.req('GET', '/me')).status, 401);
    await one.login();
    clock.t += 13 * 60 * MIN;
    assert.equal((await one.req('GET', '/me')).status, 401);
    await one.login();
    for (let h = 0; h < 7 * 24; h += 10) { clock.t += 10 * 60 * MIN; await one.req('GET', '/me'); }
    assert.equal((await one.req('GET', '/me')).status, 401);
    await one.login();
    await a.close();
    const b = await start({ dataDir: a.store.dir, teacherPassword: 'another-long-one-7' });
    one.base = b.base;
    assert.equal((await one.req('GET', '/me')).status, 401);
  });
});

test('response headers', async () => {
  for (const path of ['/', '/practice', '/teacher', '/js/util.js', '/api/practice', '/nope']) {
    const { headers } = await ask(app, 'GET', path);
    const csp = headers['content-security-policy'];
    assert.match(csp, /default-src 'none'.*base-uri 'none'.*form-action 'none'.*frame-ancestors 'none'/, path);
    assert.doesNotMatch(csp, /unsafe|\*|http/, path);
    assert.equal(headers['x-content-type-options'], 'nosniff');
    assert.equal(headers['x-frame-options'], 'DENY');
    assert.equal(headers['referrer-policy'], 'same-origin');
    assert.equal(headers['cross-origin-resource-policy'], 'same-origin');
  }
  const r = await room();
  const s = new Student(app.base);
  const joined = await s.join(r.code, 'Lena', '1');
  const id = `/sessions/${r.id}`;
  const all = [joined, await s.view(), await s.beat()];
  for (const p of ['/sessions', id, `${id}/all`, `${id}/students/${s.id}`, `${id}/students/${s.id}/history`, `${id}/export.csv`]) all.push(await app.teacher.req('GET', p));
  for (const x of all) assert.equal(x.headers.get('cache-control'), 'no-store');
});

describe('what one student can reach', () => {
  const token = (t) => ({ headers: { 'X-Sit-Token': t } });

  test('nothing about the paper before the start, whatever is sent', async () => {
    const r = await room();
    const paper = r.exam;
    const s = new Student(app.base);
    const seen = [await s.join(r.code, 'Lena', '1'), await s.view(), await s.save({ q1: 'x', q2: 'x' }), await s.submit({ q1: 'x' })];
    const real = await s.save({ q1: 'x' }, { chosen: ['p1'], highlights: { 'p1:source': [{ s: 0, e: 1 }] } });
    const madeUp = await s.save({ zz: 'x' }, { chosen: ['zz'], highlights: { 'zz:source': [{ s: 0, e: 1 }] } });
    const same = (x) => ({ ...x.json, clock: null });
    assert.deepEqual(same(real), same(madeUp), 'a guess at the paper is answered like nonsense');
    for (const x of [...seen, real, madeUp]) {
      const text = x.buf.toString();
      for (const p of paper.parts) {
        assert.ok(!text.includes(p.source.slice(0, 40)));
        for (const q of p.questions) assert.ok(!text.includes(JSON.stringify(q.prompt.slice(0, 30)).slice(1, -1)));
      }
    }
    assert.equal((await s.view()).json.exam, null);
  });

  test('a paper that exists but is not for practice looks like one that does not exist', async () => {
    const made = (await app.teacher.req('POST', '/exams/eng-p1-sl/duplicate')).json;
    const [real, none] = [await call(app.base, 'GET', `/api/practice/${made.id}`), await call(app.base, 'GET', '/api/practice/x-0000000000000000')];
    assert.equal(real.status, 404);
    assert.deepEqual(real.json, none.json);
  });

  test('no other student, session, mark or teacher page', async () => {
    const [r1, r2] = [await room(), await room()];
    const [a, b] = [new Student(app.base), new Student(app.base)];
    await a.join(r1.code, 'Lena', '1');
    await b.join(r2.code, 'Omar', '2');
    for (const r of [r1, r2]) await app.teacher.req('POST', `/sessions/${r.id}/action`, { action: 'start' });
    clock.t += 6 * MIN;
    await b.save({ q1: 'secret writing of Omar' }, { chosen: ['p1'] });
    await app.teacher.req('PATCH', `/sessions/${r2.id}/students/${b.id}`, { marks: { q1: { score: 3, comment: 'private comment' } } });
    const mine = await a.req('POST', `/api/sit/sync?sitId=${b.id}`, { rev: 1, sitId: b.id, sessionId: r2.id, id: b.id, work: { answers: { q1: 'x' } } });
    for (const x of [mine, await a.view(), await b.view()]) {
      if (x !== mine) assert.equal(x.status, 200);
      assert.ok(!/private comment|"marks":\{|tokenHash|"answer":/.test(x.buf.toString()));
    }
    assert.ok(!(await a.view()).buf.toString().includes('Omar'));
    for (const p of [`/api/teacher/sessions/${r2.id}/students/${b.id}`, `/api/teacher/sessions/${r2.id}/export.csv`, '/api/teacher/exams']) {
      const x = await call(app.base, 'GET', p, { headers: { ...token(a.token).headers, Cookie: `exam_room_teacher=${a.token}` } });
      assert.equal(x.status, 401, p);
    }
    for (const t of ['', 'x', '__proto__', b.id, `${a.token}x`]) assert.equal((await call(app.base, 'GET', '/api/sit', token(t))).status, 401);
  });
});

test('pictures: the bytes decide, and only pictures are served', async () => {
  await app.teacher.login();
  const send = (body, type) => app.teacher.req('POST', '/media', undefined, { raw: body, headers: { 'Content-Type': type } });
  for (const text of ['<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>', '<!doctype html><script>alert(1)</script>', '%PDF-1.7 aaaaaaaaaaaaaaaaa']) {
    for (const type of ['image/png', 'image/svg+xml', 'text/html']) assert.equal((await send(text, type)).status, 415);
  }
  // HTML hidden behind the first bytes of a picture is still only ever a picture.
  const trick = Buffer.concat([Buffer.from('GIF89a'), Buffer.from('/*<html><script>alert(1)</script>*/')]);
  const { url } = (await send(trick, 'text/html')).json;
  assert.match(url, /^\/media\/[0-9a-f]{32}\.gif$/);
  const got = await call(app.base, 'GET', url);
  assert.equal(got.headers.get('content-type'), 'image/gif');
  assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
  assert.match(got.headers.get('content-security-policy'), /default-src 'none'; sandbox/);
  const exam = (source) => ({ title: 't', lang: 'en', minutes: 5, parts: [{ title: 'p', source, questions: [{ type: 'essay', prompt: 'q', marks: 1 }] }] });
  for (const src of ['data:image/svg+xml;base64,AAAA', 'data:text/html;base64,AAAA', 'http://evil.example/a.png', '//evil.example/a.png', 'javascript:alert(1)', '/media/../auth.json', '/api/teacher/logout']) {
    assert.equal((await app.teacher.req('POST', '/exams', exam(`![x](${src})`))).status, 400, src);
  }
  const named = (await app.teacher.req('POST', '/exams', { ...exam('x'), id: '../../auth' })).json;
  assert.match(named.id, /^x-[0-9a-f]{16}$/, 'the server chooses the file name');
});

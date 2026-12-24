'use strict';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ROOT, MIN, tempDir, startApp, rawGet, call, Teacher, Student, work } = require('./helpers');

const clock = { t: Date.UTC(2026, 4, 4, 8, 0, 0) };
const near = (actual, expected, label) =>
  assert.ok(Math.abs(actual - expected) < 1500, `${label || 'time'}: expected about ${expected}, got ${actual}`);

let app;
let teacher;
let seq = 0;

async function room(examId = 'eng-p1-sl', title = 'Mock') {
  const r = await teacher.req('POST', '/sessions', { examId, title });
  assert.ok(r.status === 200 || r.status === 201, `create session: ${r.status} ${r.buf}`);
  const s = r.json.session || r.json;
  return {
    ...s,
    act: async (action, minutes) => {
      const a = await teacher.req('POST', `/sessions/${s.id}/action`, { action, minutes });
      assert.equal(a.status, 200, `${action}: ${a.buf}`);
      return a.json;
    },
    detail: async () => (await teacher.req('GET', `/sessions/${s.id}`)).json,
    sitting: async (sid) => (await teacher.req('GET', `/sessions/${s.id}/students/${sid}`)).json,
    patch: (sid, body) => teacher.req('PATCH', `/sessions/${s.id}/students/${sid}`, body),
    history: async (sid) => (await teacher.req('GET', `/sessions/${s.id}/students/${sid}/history`)).json,
  };
}

async function sit(r, name = 'Lena Osei', number) {
  const s = new Student(app.base);
  const j = await s.join(r.code, name, number || `N${++seq}`);
  assert.ok(j.status === 200 || j.status === 201, `join: ${j.status} ${j.buf}`);
  s.first = j.json.view;
  return s;
}

// A room that is already in the writing phase, with one student.
async function writing(examId = 'eng-p1-sl') {
  const r = await room(examId);
  const s = await sit(r);
  await r.act('start');
  clock.t += (examId === 'quick-tour' ? 1 : 5) * MIN + 1000;
  return { r, s };
}

const rejects = (res, status, code) => {
  assert.equal(res.status, status, String(res.buf));
  if (code) assert.equal(res.json.code, code);
  assert.equal(typeof res.json.error, 'string');
};

before(async () => {
  app = await startApp({ clock });
  teacher = new Teacher(app.base);
  assert.equal((await teacher.login()).status, 200);
});
after(() => app && app.close());

describe('joining', () => {
  test('code format, and codes work in lower case', async () => {
    const r = await room();
    assert.match(r.code, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    const s = new Student(app.base);
    assert.equal((await s.join(` ${r.code.toLowerCase()} `, 'Lena Osei', '7')).status, 200);
  });

  test('a wrong code is 404 bad_code', async () => {
    rejects(await new Student(app.base).join('ZZZZZZ', 'Lena', '1'), 404, 'bad_code');
  });

  test('a name and a number are required', async () => {
    const r = await room();
    assert.equal((await new Student(app.base).join(r.code, '  ', '1')).status, 400);
    assert.equal((await new Student(app.base).join(r.code, 'Lena', '')).status, 400);
  });

  test('the lobby does not contain the paper', async () => {
    const r = await room();
    const s = await sit(r);
    for (const view of [s.first, (await s.view()).json]) {
      assert.equal(view.exam, null);
      assert.equal(view.clock.phase, 'lobby');
      assert.equal(view.student.name, 'Lena Osei');
      assert.ok(!JSON.stringify(view).includes('LUMA'), 'source text sent to the lobby');
    }
    const b = await s.beat();
    assert.equal(b.json.examReady, false);
    await r.act('start');
    assert.equal((await s.beat()).json.examReady, true);
    assert.equal((await s.view()).json.exam.parts.length, 2);
  });

  test('the same number cannot join twice until the teacher releases it', async () => {
    const { r, s } = await writing();
    await s.save({ q1: 'Kept across devices.' }, { chosen: ['p1'] });
    const number = s.first.student.number;
    rejects(await new Student(app.base).join(r.code, 'Lena Osei', number), 409, 'already_joined');

    assert.equal((await r.patch(s.id, { released: true })).status, 200);
    const second = new Student(app.base);
    const j = await second.join(r.code, 'Lena Osei', number);
    assert.equal(j.status, 200);
    assert.equal(j.json.sitId, s.id);
    assert.equal(j.json.view.work.answers.q1, 'Kept across devices.');
    assert.notEqual(second.token, s.token);

    rejects(await s.save({ q1: 'from the old device' }), 401, 'moved');
    rejects(await new Student(app.base).join(r.code, 'Lena Osei', number), 409, 'already_joined');
  });

  test('an ended session is 410', async () => {
    const r = await room();
    await r.act('start');
    await r.act('end');
    rejects(await new Student(app.base).join(r.code, 'Lena', '1'), 410, 'session_ended');
  });

  test('a made-up or missing token is refused', async () => {
    assert.equal((await new Student(app.base, 'x'.repeat(40)).view()).status, 401);
    assert.equal((await new Student(app.base, '').view()).status, 401);
  });
});

describe('timing', () => {
  test('reading, writing and ended follow the clock', async () => {
    const r = await room();
    const s = await sit(r);
    await r.act('start');
    let c = (await s.beat()).json.clock;
    assert.equal(c.phase, 'reading');
    near(c.remainingMs, 5 * MIN);
    clock.t += 5 * MIN - 2000;
    assert.equal((await s.beat()).json.clock.phase, 'reading');
    clock.t += 2000;
    c = (await s.beat()).json.clock;
    assert.equal(c.phase, 'writing');
    near(c.remainingMs, 75 * MIN);
    near(c.totalMs, 75 * MIN);
    clock.t += 75 * MIN;
    const end = (await s.beat()).json;
    assert.equal(end.clock.phase, 'ended');
    assert.equal(end.clock.remainingMs, 0);
    assert.equal(end.status, 'timeup');
  });

  test('extra time: percent, minutes for one student, minutes for all', async () => {
    const { r, s } = await writing();
    const other = await sit(r, 'Omar Haddad');
    await r.patch(s.id, { extraPercent: 25 });
    near((await s.beat()).json.clock.remainingMs, 75 * 1.25 * MIN - 1000);
    await r.patch(s.id, { addMinutes: 3 });
    await r.act('add', 5);
    near((await s.beat()).json.clock.remainingMs, (75 * 1.25 + 8) * MIN - 1000);
    near((await other.beat()).json.clock.remainingMs, 80 * MIN - 1000);
    assert.equal((await s.view()).json.student.extraPercent, 25);

    clock.t += 80 * MIN;
    assert.equal((await other.beat()).json.clock.phase, 'ended');
    assert.equal((await s.beat()).json.clock.phase, 'writing');
  });

  test('extra time given after time ran out opens the paper again', async () => {
    const { r, s } = await writing();
    clock.t += 76 * MIN;
    assert.equal((await s.beat()).json.status, 'timeup');
    await r.patch(s.id, { extraPercent: 25 });
    const b = (await s.beat()).json;
    assert.equal(b.clock.phase, 'writing');
    assert.equal(b.status, 'active');
  });

  test('a pause stops the clock and keeps work', async () => {
    const { r, s } = await writing();
    clock.t += 10 * MIN;
    await r.act('pause');
    clock.t += 30 * MIN;
    const b = await s.save({ q1: 'last words before the pause' });
    assert.equal(b.status, 200);
    assert.equal(b.json.clock.paused, true);
    near(b.json.clock.remainingMs, 65 * MIN - 1000);
    await r.act('resume');
    clock.t += 5 * MIN;
    const c = (await s.beat()).json.clock;
    assert.equal(c.paused, false);
    near(c.remainingMs, 60 * MIN - 1000);
    assert.equal((await r.sitting(s.id)).work.answers.q1, 'last words before the pause');
  });

  test('ending and reopening a session', async () => {
    const { r, s } = await writing();
    await s.save({ q1: 'so far' });
    await r.act('end');
    assert.equal((await s.beat()).json.clock.phase, 'ended');
    await r.act('reopen');
    const b = (await s.beat()).json;
    assert.equal(b.clock.phase, 'writing');
    assert.equal(b.status, 'active');
    assert.equal((await s.save({ q1: 'so far and more' })).json.status, 'active');
  });
});

describe('saving', () => {
  test('answers typed in reading time are ignored, annotations are kept', async () => {
    const r = await room();
    const s = await sit(r);
    await r.act('start');
    const hl = { 'p1:source': [{ id: 'a', s: 0, e: 5, style: 'yellow', note: 'tone' }] };
    const res = await s.save({ q1: 'too early' }, { highlights: hl, notes: 'plan' });
    assert.equal(res.status, 200);
    const w = (await r.sitting(s.id)).work;
    assert.ok(!w.answers || !w.answers.q1);
    assert.deepEqual(w.highlights, hl);
    assert.equal(w.notes, 'plan');
  });

  test('a stale or repeated rev changes nothing', async () => {
    const { r, s } = await writing();
    assert.equal((await s.save({ q1: 'new' }, {}, 5)).json.savedRev, 5);
    for (const rev of [5, 3]) {
      const res = await s.save({ q1: 'old' }, {}, rev);
      assert.equal(res.status, 200);
      assert.equal(res.json.savedRev, 5);
    }
    assert.equal((await r.sitting(s.id)).work.answers.q1, 'new');
    assert.equal((await s.view()).json.work.answers.q1, 'new');
  });

  test('a heartbeat does not wipe the work, and events are logged', async () => {
    const { r, s } = await writing();
    await s.save({ q1: 'here' });
    await s.req('POST', '/api/sit/sync', { rev: s.rev, events: [{ t: clock.t, type: 'left_window', detail: '' }] });
    const full = await r.sitting(s.id);
    assert.equal(full.work.answers.q1, 'here');
    assert.ok(full.events.some((e) => e.type === 'left_window'));
    assert.equal(full.tokenHash, undefined);
  });

  test('work of the wrong shape or size is refused and the saved copy stays', async () => {
    const { r, s } = await writing();
    await s.save({ q1: 'safe' });
    for (const bad of ['text', [1, 2]]) {
      const res = await s.req('POST', '/api/sit/sync', { rev: 50, work: bad, events: [] });
      assert.equal(res.status, 400, `accepted ${JSON.stringify(bad)}`);
    }
    await s.req('POST', '/api/sit/sync', { rev: 50, work: { answers: 'x' }, events: [] });
    const big = await s.req('POST', '/api/sit/sync', { rev: 51, work: work({ q1: 'x'.repeat(3e6) }), events: [] });
    assert.ok([400, 413].includes(big.status), `oversize: ${big.status}`);
    assert.equal((await r.sitting(s.id)).work.answers.q1, 'safe');
  });

  test('within a minute of the deadline is on time, later is kept and marked late', async () => {
    const { r, s } = await writing();
    await s.save({ q1: 'one' });
    clock.t += 75 * MIN + 30000;
    const grace = await s.save({ q1: 'one two' });
    assert.equal(grace.status, 200);
    assert.equal(grace.json.status, 'timeup');
    let full = await r.sitting(s.id);
    assert.equal(full.work.answers.q1, 'one two');
    assert.equal(full.late, null);

    clock.t += 10 * MIN;
    assert.equal((await s.save({ q1: 'one two three' })).status, 200);
    full = await r.sitting(s.id);
    assert.equal(full.work.answers.q1, 'one two three');
    near(full.late.byMs, 10 * MIN + 29000 + 2000, 'late.byMs');
    const h = await r.history(s.id);
    assert.ok(h.some((v) => v.answers.q1 === 'one two'), 'the on-time version is in the history');
  });

  test('history keeps earlier versions, at most one a minute', async () => {
    const { r, s } = await writing();
    for (let i = 0; i < 20; i++) {
      await s.save({ q1: 'word '.repeat(i + 1) });
      clock.t += 10000;
    }
    const h = await r.history(s.id);
    assert.ok(h.length >= 2 && h.length <= 6, `${h.length} versions in 200 seconds`);
    assert.equal(typeof h[0].rev, 'number');
  });
});

describe('submitting', () => {
  test('not in the lobby or reading time', async () => {
    const r = await room();
    const s = await sit(r);
    assert.ok([400, 403, 409].includes((await s.submit({})).status));
    await r.act('start');
    assert.ok([400, 403, 409].includes((await s.submit({})).status));
    assert.equal((await s.beat()).json.status, 'active');
  });

  test('is final and idempotent, and the teacher can reopen it', async () => {
    const { r, s } = await writing();
    const a = await s.submit({ q1: 'finished' }, { chosen: ['p1'] });
    assert.equal(a.status, 200);
    assert.equal(a.json.status, 'submitted');
    const b = await s.req('POST', '/api/sit/submit', { rev: s.rev, work: work({ q1: 'finished' }), events: [] });
    assert.equal(b.status, 200);
    assert.equal(b.json.submittedAt, a.json.submittedAt);
    rejects(await s.save({ q1: 'changed my mind' }), 409, 'submitted');
    assert.equal((await r.sitting(s.id)).work.answers.q1, 'finished');

    assert.equal((await r.patch(s.id, { status: 'active' })).status, 200);
    assert.equal((await s.save({ q1: 'finished again' })).status, 200);
  });

  test('marks and comments are stored and totalled', async () => {
    const { r, s } = await writing();
    await s.submit({ q1: 'finished' }, { chosen: ['p1'] });
    const p = await r.patch(s.id, { marks: { q1: { score: 14, comment: 'Clear thesis' } } });
    assert.equal(p.status, 200, String(p.buf));
    assert.deepEqual((await r.sitting(s.id)).marks.q1, { score: 14, comment: 'Clear thesis' });
    const row = (await r.detail()).students.find((x) => x.id === s.id);
    assert.equal(row.marksTotal, 14);
    assert.equal(row.status, 'submitted');
    assert.ok(!JSON.stringify((await s.view()).json).includes('Clear thesis'), 'marks sent to the student');
  });
});

describe('the answer key', () => {
  test('is never sent to a student sitting a session', async () => {
    const { r, s } = await writing('quick-tour');
    const key = /"answer"\s*:/;
    const bodies = [
      (await s.view()).buf, (await s.save({ q1: 0 })).buf,
      (await new Student(app.base).join(r.code, 'Late Student', 'late-1')).buf,
      (await s.submit({ q1: 0 })).buf, (await s.view()).buf,
    ];
    bodies.forEach((b, i) => assert.doesNotMatch(String(b), key, `response ${i}`));
    const q = JSON.parse(bodies[0]).exam.parts[0].questions[0];
    assert.equal(q.options.length, 4);
    // The teacher still has it.
    assert.match(JSON.stringify((await r.detail()).session.exam), key);
  });
});

describe('teacher access', () => {
  test('every teacher route needs a login', async () => {
    const r = await room();
    const s = await sit(r);
    const anon = new Teacher(app.base);
    for (const [m, u, b] of [
      ['GET', '/me'], ['GET', '/exams'], ['GET', '/exams/quick-tour'], ['POST', '/exams', {}],
      ['PUT', '/exams/x', {}], ['DELETE', '/exams/x'], ['POST', '/exams/quick-tour/duplicate', {}],
      ['POST', '/media', {}], ['GET', '/sessions'], ['POST', '/sessions', { examId: 'eng-p2' }],
      ['GET', `/sessions/${r.id}`], ['DELETE', `/sessions/${r.id}`], ['GET', `/sessions/${r.id}/all`],
      ['GET', `/sessions/${r.id}/export.csv`], ['POST', `/sessions/${r.id}/action`, { action: 'start' }],
      ['GET', `/sessions/${r.id}/students/${s.id}`], ['PATCH', `/sessions/${r.id}/students/${s.id}`, { extraPercent: 100 }],
      ['GET', `/sessions/${r.id}/students/${s.id}/history`], ['DELETE', `/sessions/${r.id}/students/${s.id}`],
    ]) {
      assert.equal((await anon.req(m, u, b)).status, 401, `${m} ${u}`);
    }
    assert.equal((await r.detail()).session.state, 'lobby');
  });

  test('wrong password, cookie flags, missing header, logout', async () => {
    const t = new Teacher(app.base);
    assert.equal((await t.login('nope')).status, 401);
    await t.login();
    assert.match(t.setCookie.join(), /HttpOnly/i);
    assert.match(t.setCookie.join(), /SameSite=Strict/i);
    assert.equal((await t.req('GET', '/me')).json.ok, true);
    const noHeader = await call(app.base, 'POST', '/api/teacher/sessions',
      { body: { examId: 'eng-p2', title: 'x' }, headers: { Cookie: t.cookie } });
    assert.ok([400, 401, 403].includes(noHeader.status), `without X-Requested-With: ${noHeader.status}`);
    await t.req('POST', '/logout', {});
    assert.equal((await t.req('GET', '/me')).status, 401);
  });

  test('login attempts are limited', async () => {
    const own = await startApp();
    try {
      const t = new Teacher(own.base);
      let last;
      for (let i = 0; i < 12; i++) last = await t.login('guess ' + i);
      assert.equal(last.status, 429);
    } finally { await own.close(); }
  });

  test('sessions list, delete student, delete session', async () => {
    const { r, s } = await writing();
    const row = (await teacher.req('GET', '/sessions')).json.find((x) => x.id === r.id);
    assert.equal(row.count, 1);
    assert.equal(row.state, 'running');
    assert.ok((await teacher.req('DELETE', `/sessions/${r.id}/students/${s.id}`)).status < 300);
    assert.equal((await s.view()).status, 401);
    assert.ok((await teacher.req('DELETE', `/sessions/${r.id}`)).status < 300);
    assert.equal((await teacher.req('GET', `/sessions/${r.id}`)).status, 404);
    const dir = path.join(app.dataDir, 'sessions', r.id);
    assert.ok(!fs.existsSync(dir) || fs.readdirSync(dir).length === 0, 'student files left on disk');
  });

  test('CSV has a BOM and cannot carry formulas', async () => {
    const r = await room();
    await sit(r, '=HYPERLINK("http://x")', '+1');
    const csv = await teacher.req('GET', `/sessions/${r.id}/export.csv`);
    assert.equal(csv.status, 200);
    assert.deepEqual([...csv.buf.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    const text = csv.buf.toString('utf8');
    assert.ok(text.includes('HYPERLINK'));
    assert.doesNotMatch(text, /(^|[,\n"])[=+]/m);
  });
});

describe('papers', () => {
  test('every starter paper is valid and listed for practice', async () => {
    const { validateExam } = require('../lib/exams.js');
    const files = fs.readdirSync(path.join(ROOT, 'exams')).filter((f) => f.endsWith('.json'));
    const list = (await call(app.base, 'GET', '/api/practice')).json;
    for (const f of files) {
      const exam = JSON.parse(fs.readFileSync(path.join(ROOT, 'exams', f), 'utf8'));
      const { errors } = validateExam(exam);
      assert.deepEqual(errors || [], [], f);
      assert.equal(exam.id + '.json', f);
      assert.equal(list.find((x) => x.id === exam.id).partCount, exam.parts.length);
      assert.deepEqual((await call(app.base, 'GET', '/api/practice/' + exam.id)).json, exam);
    }
  });

  test('make, change, duplicate and delete a paper; built-ins are fixed', async () => {
    const made = await teacher.req('POST', '/exams', {
      title: 'Class test', subject: 'English A', lang: 'en', dir: 'ltr', readingMinutes: 0, minutes: 20, choose: null,
      instructions: 'Answer.', practice: false,
      parts: [{ id: 'p1', title: 'One', source: '', questions: [{ id: 'q1', type: 'essay', prompt: 'Why?', marks: 5 }] }],
    });
    assert.ok(made.status < 300, String(made.buf));
    const exam = made.json.exam || made.json;
    exam.title = 'Class test 2';
    assert.equal((await teacher.req('PUT', '/exams/' + exam.id, exam)).status, 200);
    const got = await teacher.req('GET', '/exams/' + exam.id);
    assert.equal((got.json.exam || got.json).title, 'Class test 2');
    assert.equal((await call(app.base, 'GET', '/api/practice/' + exam.id)).status, 404, 'a private paper is public');
    assert.ok(!(await call(app.base, 'GET', '/api/practice')).json.some((x) => x.id === exam.id));
    assert.ok((await teacher.req('DELETE', '/exams/' + exam.id)).status < 300);

    assert.equal((await teacher.req('DELETE', '/exams/eng-p2')).status, 403);
    assert.equal((await teacher.req('PUT', '/exams/eng-p2', exam)).status, 403);
    const copy = await teacher.req('POST', '/exams/eng-p2/duplicate', {});
    assert.ok(copy.status < 300);
    assert.notEqual((copy.json.exam || copy.json).id, 'eng-p2');
  });

  test('a broken paper is 400 with the fields named', async () => {
    const res = await teacher.req('POST', '/exams', { title: '', minutes: -5, parts: [] });
    assert.equal(res.status, 400);
    assert.ok(res.json.fields.length >= 2);
    assert.ok(res.json.fields.every((f) => f.path !== undefined && f.message));
  });

  test('editing a paper does not change a session already made from it', async () => {
    const copy = (await teacher.req('POST', '/exams/quick-tour/duplicate', {})).json;
    const exam = copy.exam || copy;
    const r = await room(exam.id);
    await teacher.req('PUT', '/exams/' + exam.id, { ...exam, minutes: 99 });
    assert.equal((await r.detail()).session.exam.minutes, 10);
  });
});

describe('files', () => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const upload = (raw, type) => teacher.req('POST', '/media', undefined, { raw, headers: { 'Content-Type': type } });

  test('the image type comes from the bytes, not the label', async () => {
    const ok = await upload(PNG, 'application/octet-stream');
    assert.ok(ok.status < 300, String(ok.buf));
    assert.match(ok.json.url, /^\/media\/[\w-]{20,}\.png$/);
    const got = await call(app.base, 'GET', ok.json.url);
    assert.equal(got.headers.get('content-type'), 'image/png');
    assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(got.buf, PNG);

    for (const bad of ['<html><script>alert(1)</script>', '<svg xmlns="http://www.w3.org/2000/svg"/>', 'RIFF0000WAVEfmt ', '']) {
      const res = await upload(Buffer.from(bad), 'image/png');
      assert.ok(res.status >= 400 && res.status < 500, `accepted ${JSON.stringify(bad)}: ${res.status}`);
    }
    const big = await upload(Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024 + 1)]), 'image/png').catch(() => ({ status: 413 }));
    assert.ok([400, 413].includes(big.status), `over 5 MB: ${big.status}`);
  });

  test('paths cannot leave the public and media folders', async () => {
    const secrets = /tokenHash|scrypt|createApp|"dependencies"|"scripts"|root:x:/;
    for (const p of [
      '/../server.js', '/js/../../server.js', '/js/..%2f..%2fserver.js', '/js/%2e%2e/%2e%2e/server.js',
      '/js/..%5c..%5cserver.js', '/js//etc/passwd', '/js/%00', '/js/%', '/css/../../data/auth.json',
      '/media/../auth.json', '/media/..%2fauth.json', '/media/..%2f..%2fpackage.json', '/media/%2e%2e%2fauth.json',
      '/api/practice/..%2f..%2fpackage', '/api/practice/..%2fpackage', '/api/practice/__proto__',
      '/server.js', '/data/auth.json', '/exams/quick-tour.json',
    ]) {
      const res = await rawGet(app.base, p);
      assert.ok(res.status >= 400 && res.status < 500, `${p}: ${res.status}`);
      assert.doesNotMatch(res.text, secrets, p);
    }
    for (const p of ['/exams/..%2fauth', '/sessions/..%2f..%2fauth', '/sessions/__proto__', '/sessions/x/students/..%2fsession']) {
      const res = await rawGet(app.base, '/api/teacher' + p, { Cookie: teacher.cookie });
      assert.ok(res.status >= 400 && res.status < 500, `${p}: ${res.status}`);
      assert.doesNotMatch(res.text, secrets, p);
    }
  });

  test('pages are served with the security headers', async () => {
    for (const p of ['/', '/practice', '/teacher', '/js/util.js', '/css/base.css']) {
      const res = await call(app.base, 'GET', p);
      assert.equal(res.status, 200, p);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff', p);
      assert.match(res.headers.get('content-security-policy') || '', /default-src 'none'; script-src 'self'/, p);
    }
  });

  test('bad JSON is a 400 and the server stays up', async () => {
    const res = await call(app.base, 'POST', '/api/join', { raw: '{"code":', headers: { 'Content-Type': 'application/json' } });
    assert.equal(res.status, 400);
    for (const body of [null, [], 'x', 3]) assert.ok((await call(app.base, 'POST', '/api/join', { body })).status < 500);
    assert.equal((await call(app.base, 'GET', '/api/practice')).status, 200);
  });
});

test('a restart mid-exam keeps the time, the work and the logins', async () => {
  const t = { t: clock.t };
  const dataDir = tempDir('exam-room-restart-');
  let one = await startApp({ dataDir, clock: t });
  const admin = new Teacher(one.base);
  await admin.login();
  const made = (await admin.req('POST', '/sessions', { examId: 'eng-p1-sl', title: 'Restart' })).json;
  const s = new Student(one.base);
  await s.join(made.code, 'Lena Osei', '1');
  await admin.req('POST', `/sessions/${made.id}/action`, { action: 'start' });
  t.t += 15 * MIN;
  assert.equal((await s.save({ q2: 'written before the restart' }, { chosen: ['p2'] })).status, 200);
  await one.close();

  t.t += 4 * MIN;
  one = await startApp({ dataDir, clock: t });
  try {
    s.base = one.base;
    admin.base = one.base;
    const v = await s.view();
    assert.equal(v.status, 200);
    assert.equal(v.json.work.answers.q2, 'written before the restart');
    assert.equal(v.json.rev, s.rev);
    assert.equal(v.json.clock.phase, 'writing');
    near(v.json.clock.remainingMs, (5 + 75 - 19) * MIN);
    assert.equal((await admin.req('GET', '/me')).status, 200);
    assert.equal((await s.save({ q2: 'and after' })).status, 200);
  } finally { await one.close(); }
});

test('a hall of 100 students saving at once', async () => {
  const r = await room();
  const hall = await Promise.all(Array.from({ length: 100 }, (_, i) => sit(r, `Student ${i}`, `H${i}`)));
  await r.act('start');
  clock.t += 6 * MIN;
  const started = Date.now();
  for (let round = 1; round <= 3; round++) {
    const res = await Promise.all(hall.map((s, i) => s.save({ q1: `${i} `.repeat(600 * round) }, { chosen: ['p1'] })));
    assert.ok(res.every((x) => x.status === 200));
  }
  const took = Date.now() - started;
  assert.ok(took < 15000, `three rounds took ${took} ms, the budget is 5 s each`);
  const d = await r.detail();
  assert.equal(d.students.length, 100);
  assert.ok(d.students.every((x) => x.words.q1 === 1800), 'a student lost work');
});

test('the single-file practice page has everything inlined', () => {
  const { html, count } = require('../tools/build-practice.js').build();
  assert.ok(count >= 6);
  assert.match(html, /<title>[^<]+<\/title>\s*<meta name="claude:search" content="[^"]+">/);
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+stylesheet/i);
  const data = /<script type="application\/json" id="exam-data">([\s\S]*?)<\/script>/.exec(html)[1];
  assert.ok(!data.includes('<'));
  assert.equal(JSON.parse(data).length, count);
  // Each inlined script still parses.
  const vm = require('vm');
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(m[1]);
});

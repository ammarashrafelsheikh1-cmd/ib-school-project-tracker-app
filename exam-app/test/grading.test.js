'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { MIN, startApp, Teacher, Student } = require('./helpers');

const clock = { t: Date.UTC(2026, 4, 4, 8, 0, 0) };
let app, teacher;
before(async () => { app = await startApp({ clock }); teacher = new Teacher(app.base); await teacher.login(); });
after(() => app.close());

const scale = (...from) => ({ name: 'Mock', basis: 'percent', bands: from.map((f, i) => ({ label: String(from.length - i), from: f })) });

test('boundaries give a grade only once marking is finished, are logged, and never reach the student', async () => {
  const r = (await teacher.req('POST', '/sessions', { examId: 'eng-p1-sl', title: 'M' })).json;
  const s = new Student(app.base);
  await s.join(r.code, 'Lena', '1');
  await teacher.req('POST', `/sessions/${r.id}/action`, { action: 'start' });
  clock.t += 5 * MIN + 1000;
  await s.save({ q1: 'text' }, { chosen: ['p1'] });
  const url = `/sessions/${r.id}`;
  const result = async () => (await teacher.req('GET', url)).json.students[0].result;
  assert.equal((await teacher.req('POST', `${url}/scale`, { scale: scale(80, 70, 0), by: 'Ms K' })).status, 200);
  assert.deepEqual([(await result()).grade, (await result()).ready], [null, false]);
  await teacher.req('PATCH', `${url}/students/${s.id}`, { marks: { q1: { score: 14, comment: 'Clear' } }, by: 'Ms K' });
  const got = await result();
  assert.deepEqual([got.total, got.max, got.percent, got.grade], [14, 20, 70, '2']);
  for (const bad of [{}, scale(70, 80, 0), scale(NaN, 0), scale('5', 0), { basis: '__proto__', bands: 1 }]) {
    assert.equal((await teacher.req('POST', `${url}/scale`, { scale: bad })).status, 400);
  }
  assert.equal((await result()).grade, '2');
  const log = (await teacher.req('GET', `${url}/marking-history`)).json;
  assert.deepEqual(log.map((l) => [l.type, l.by]), [['scale', 'Ms K'], ['mark', 'Ms K']]);
  assert.deepEqual([log[1].from.score, log[1].to.score], [null, 14]);
  for (const res of [await s.view(), await s.beat(), await s.save({ q1: 'more' }, { chosen: ['p1'] }), await s.submit({ q1: 'more' }, { chosen: ['p1'] })]) {
    assert.doesNotMatch(String(res.buf), /Clear|"scale"|"grade"|"percent"|"result"|"score"|"bands"|marksTotal/);
  }
  assert.match(String((await teacher.req('GET', `${url}/export.csv`)).buf), /Percentage,Grade,Marking[\s\S]*14,20,70,2,Finished/);
  await teacher.req('POST', `${url}/scale`, { scale: null });
  assert.equal((await result()).grade, null);
});

test('scales are saved, reused and deleted, by a teacher only', async () => {
  assert.deepEqual((await teacher.req('GET', '/scales')).json, []);
  const one = await teacher.req('POST', '/scales', scale(60, 0));
  assert.equal(one.status, 200);
  assert.equal((await teacher.req('POST', '/scales', scale(60, 0))).status, 409);
  assert.equal((await teacher.req('POST', '/scales', { ...scale(60, 0), name: '' })).status, 400);
  assert.equal((await teacher.req('GET', '/scales')).json.length, 1);
  for (const [m, u] of [['GET', '/scales'], ['POST', '/scales'], ['DELETE', `/scales/${one.json.id}`], ['POST', '/sessions/x/scale'], ['GET', '/sessions/x/marking-history']]) {
    assert.equal((await new Teacher(app.base).req(m, u, m === 'POST' ? {} : undefined)).status, 401, u);
  }
  assert.equal((await teacher.req('DELETE', `/scales/${one.json.id}`)).status, 200);
  assert.deepEqual((await teacher.req('GET', '/scales')).json, []);
});

test('marks by criteria: the sum, limits, hostile values, and two teachers at once', async () => {
  const r = (await teacher.req('POST', '/sessions', { examId: 'eng-p1-sl', title: 'C' })).json;
  const s = new Student(app.base);
  await s.join(r.code, 'Omar', '2');
  await teacher.req('POST', `/sessions/${r.id}/action`, { action: 'start' });
  clock.t += 5 * MIN + 1000;
  await s.submit({ q1: 'text' }, { chosen: ['p1'] });
  assert.doesNotMatch(String((await s.view()).buf), /criteria/);
  const url = `/sessions/${r.id}/students/${s.id}`;
  const mark = async (m) => { const x = await teacher.req('PATCH', url, { marks: { q1: m } }); return [x.status, x.status === 200 ? x.json.marks.q1 : x.json]; };
  assert.deepEqual(await mark({ criteria: { c1: 4 }, comment: '', from: {} }), [200, { score: null, comment: '', criteria: { c1: 4 } }]);
  assert.equal((await teacher.req('GET', url)).json.result.ready, false);
  const full = { c1: 4, c2: 3.5, c3: 5, c4: 2 };
  const first = await mark({ criteria: full, comment: 'A', from: { criteria: { c1: 4 } } });
  assert.deepEqual(first, [200, { score: 14.5, comment: 'A', criteria: full }]);
  assert.deepEqual(await mark({ criteria: full, comment: 'A', from: { criteria: { c1: 4 } } }), first, 'a resend is fine');
  const [status, err] = await mark({ criteria: { ...full, c1: 1 }, comment: 'B', from: { criteria: { c1: 4 } } });
  assert.deepEqual([status, err.code, err.mark.comment], [409, 'mark_changed', 'A']);
  const before = (await teacher.req('GET', url)).json.marks;
  for (const criteria of [{ c1: 6 }, { c1: -1 }, { c1: '3' }, { c1: [] }, { zz: 1 }, JSON.parse('{"__proto__":1}'), [1], 'x']) {
    assert.equal((await mark({ criteria }))[0], 400, JSON.stringify(criteria));
  }
  const raw = await teacher.req('PATCH', url, undefined, { raw: '{"marks":{"q1":{"criteria":{"c1":1e400}}}}', headers: { 'Content-Type': 'application/json' } });
  assert.equal(raw.status, 400);
  assert.deepEqual((await teacher.req('GET', url)).json.marks, before);
  assert.match(String((await teacher.req('GET', `/sessions/${r.id}/export.csv`)).buf), /Q1 Understanding the text \(max 5\)[\s\S]*,4,3\.5,5,2,14\.5,A,/);
});

test('criteria on a paper are checked', () => {
  const { validateExam } = require('../lib/exams.js');
  const run = (criteria, marks = 10) => validateExam({ title: 'x', minutes: 5, parts: [{ title: 'p', questions: [{ type: 'essay', prompt: 'a', marks, criteria }] }] });
  const ok = run([{ name: ' A  b ', max: 4 }, { id: 'c1', name: 'B', max: 6, about: 'why' }]);
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.exam.parts[0].questions[0].criteria, [{ id: 'c2', name: 'A b', max: 4 }, { id: 'c1', name: 'B', max: 6, about: 'why' }]);
  for (const bad of ['x', [null], [{ name: '', max: 10 }], [{ name: 'a', max: 9 }], [{ name: 'a', max: 1e400 }], [{ id: '__proto__', name: 'a', max: 10 }],
    [{ id: 'c1', name: 'a', max: 5 }, { id: 'c1', name: 'b', max: 5 }], Array(11).fill({ name: 'a', max: 1 })]) assert.ok(run(bad).errors.length, JSON.stringify(bad));
});

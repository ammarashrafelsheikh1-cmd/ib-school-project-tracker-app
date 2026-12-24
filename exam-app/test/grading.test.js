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

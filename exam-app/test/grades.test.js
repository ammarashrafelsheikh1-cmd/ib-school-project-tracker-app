'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const G = require('../public/js/grades.js');

const q = (id, marks) => ({ id, type: 'essay', marks });
const exam = (choose, ...parts) => ({ choose, parts: parts.map((questions, i) => ({ id: `p${i + 1}`, questions })) });
const scale = (basis, ...from) => ({ basis, bands: from.map((f, i) => ({ label: String(from.length - i), from: f })) });
const marks = (o) => Object.fromEntries(Object.entries(o).map(([k, score]) => [k, { score }]));

test('percentages round once, half up, exactly', () => {
  assert.equal(G.percent(1, 8), 13); // 12.5
  assert.equal(G.percent(1, 3), 33);
  assert.equal(G.percent(2, 3), 67);
  assert.equal(G.percent(0, 20), 0);
  assert.equal(G.percent(5, 0), null);
  for (let i = 0; i < 5000; i++) {
    const m = 1 + Math.floor(Math.random() * 400), t = Math.floor(Math.random() * (m + 1));
    const exact = Number((200n * BigInt(t) + BigInt(m)) / (2n * BigInt(m)));
    assert.equal(G.percent(t / 2, m / 2), exact, `${t / 2}/${m / 2}`);
    assert.equal(G.weighted([{ total: t / 2, max: m / 2, weight: 100 }]).percent, exact);
  }
});

test('marks add up without floating point dust; hostile values are not marks', () => {
  assert.equal(G.add([0.1, 0.2]), 0.3);
  assert.equal(G.add([7.5, 7.5, 0.5]), 15.5);
  for (const v of [NaN, 1e400, -1, '5', null, undefined, {}, [], true]) assert.equal(G.cents(v), null);
});

test('weighted totals are one exact fraction', () => {
  const third = { total: 1, max: 3, weight: 50 };
  assert.deepEqual(G.weighted([third, { total: 2, max: 3, weight: 50 }]), { weight: 100, percent: 50 });
  assert.deepEqual(G.weighted([{ total: 14, max: 20, weight: 35 }, { total: 21, max: 30, weight: 35 }]), { weight: 70, percent: 70 });
  assert.equal(G.weighted([{ total: 1, max: 0, weight: 50 }]), null);
  assert.equal(G.weighted([]), null);
});

test('no percentage or grade until every question that counts has a mark', () => {
  const s = scale('percent', 50, 0);
  const x = exam(null, [q('q1', 20)], [q('q2', 20)]);
  const half = G.paper(x, [], marks({ q1: 15 }));
  assert.deepEqual([half.total, half.max, half.percent, half.ready, half.unmarked], [15, 40, null, false, [2]]);
  assert.equal(G.grade(s, half), null);
  const full = G.paper(x, [], marks({ q1: 15, q2: 0 }));
  assert.deepEqual([full.total, full.percent, G.grade(s, full)], [15, 38, '1']);
  assert.equal(G.grade(null, full), null);
  assert.equal(G.paper(x, [], JSON.parse('{"__proto__":{"q1":{"score":3}}}')).total, null);
});

test('only chosen parts count, never more than allowed; too few is not finished', () => {
  const x = exam(1, [q('q1', 20)], [q('q2', 30)]);
  const m = marks({ q1: 10, q2: 30 });
  assert.deepEqual([G.paper(x, ['p1'], m).total, G.paper(x, ['p1'], m).max], [10, 20]);
  assert.equal(G.paper(x, ['p1', 'p2'], m).total, 10);
  const none = G.paper(x, [], m);
  assert.deepEqual([none.ready, none.missingParts, none.max, none.percent], [false, 1, 30, null]);
});

test('a question without a mark total blocks the percentage and is named', () => {
  const r = G.paper(exam(null, [q('q1', 20), q('q2', 0)]), [], marks({ q1: 10 }));
  assert.deepEqual([r.percent, r.noMax, r.ready], [null, [2], true]);
  assert.equal(G.grade(scale('percent', 50, 0), r), null);
  assert.equal(G.grade(scale('marks', 10, 0), r), '2');
});

test('boundaries: on the line, just under it, and the shown percentage is the one compared', () => {
  const s = scale('marks', 14, 0);
  const x = exam(null, [q('q1', 20)]);
  assert.equal(G.grade(s, G.paper(x, [], marks({ q1: 14 }))), '2');
  assert.equal(G.grade(s, G.paper(x, [], marks({ q1: 13.5 }))), '1');
  const r = G.paper(exam(null, [q('q1', 200)]), [], marks({ q1: 139 })); // 69.5 is shown as 70
  assert.deepEqual([r.percent, G.grade(scale('percent', 70, 0), r)], [70, '2']);
});

test('scales are checked', () => {
  const errors = (x) => G.checkScale(x).errors.length;
  assert.equal(errors(scale('percent', 80, 70, 60, 50, 40, 30, 0)), 0);
  for (const x of [null, {}, scale('percent', 50, 50, 0), scale('percent', 50, 10), scale('percent', 101, 0), scale('percent', 49.5, 0),
    scale('marks', NaN, 0), scale('marks', 1e400, 0), scale('marks', '12', 0), scale('other', 5, 0),
    { basis: 'marks', bands: [{ label: '', from: 5 }, { label: 'b', from: 0 }] },
    { basis: 'marks', bands: [{ label: 'a', from: 5 }, { label: 'a', from: 0 }] }]) assert.ok(errors(x) > 0, JSON.stringify(x));
  assert.equal(errors({ basis: 'marks', bands: [{ label: '__proto__', from: 5.5 }, { label: 'Pass', from: 0 }] }), 0);
});

test('the browser gets the same functions', () => {
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/js/grades.js'), 'utf8'), { window });
  assert.deepEqual(Object.keys(window.Exam.grades), Object.keys(G));
  assert.equal(window.Exam.grades.percent(1, 8), 13);
});

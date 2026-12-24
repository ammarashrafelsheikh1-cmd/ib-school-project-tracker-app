'use strict';
/*
 * Paper grades: boundaries a teacher sets for a session, scales saved for reuse, and the marking history.
 * No boundaries come with the app. The sums are in public/js/grades.js, shared with the pages.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { HttpError } = require('./http');
const G = require('../public/js/grades.js');

const MAX_SCALES = 200;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const obj = (v) => (isObj(v) ? v : {});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Marks, percentage and grade for one student. percent and grade are null until marking is finished. */
function resultOf(session, sitting) {
  const r = G.paper(session.exam, sitting.work.chosen, sitting.marks);
  return { ...r, grade: G.grade(session.scale, r) };
}

/** Lines for the marking history: every score or comment that changed between two sets of marks. */
function markChanges(before, after, sid) {
  const at = (m, id) => { const x = Object.prototype.hasOwnProperty.call(obj(m), id) ? obj(m[id]) : {}; return { score: x.score ?? null, comment: x.comment || '', ...(x.criteria ? { criteria: x.criteria } : {}) }; };
  const out = [];
  for (const id of new Set([...Object.keys(obj(before)), ...Object.keys(obj(after))])) {
    const a = at(before, id), b = at(after, id);
    if (!same(a, b)) out.push({ type: 'mark', student: sid, question: id, from: a, to: b });
  }
  return out;
}

const badMark = (message, code = 'bad_mark') => new HttpError(400, code, message);

/**
 * The mark to keep from what a teacher sent: { score, comment, criteria?, auto? }. Parts not sent keep their old value.
 * With criteria the score is their sum, null until each has a mark. A single score for the whole question is still
 * accepted. from (optional) is the mark the teacher was looking at: if it has changed since, nothing is overwritten.
 */
function nextMark(q, old, sent) {
  if (!isObj(sent)) throw badMark('Marks could not be read.', 'bad_value');
  const now = { score: null, comment: '', ...obj(old) };
  const criteriaNow = obj(now.criteria);
  if (isObj(sent.from)) {
    const seen = { score: sent.from.score ?? null, comment: sent.from.comment || '', criteria: obj(sent.from.criteria) };
    const wanted = { score: sent.score ?? null, comment: sent.comment || '', criteria: obj(sent.criteria) };
    // With criteria the score only follows from them.
    const is = (x) => (sent.criteria !== undefined || x.score === now.score) && x.comment === now.comment
      && [...Object.keys(x.criteria), ...Object.keys(criteriaNow)].every((k) => x.criteria[k] === criteriaNow[k]);
    if (!is(seen) && !is(wanted)) {
      throw new HttpError(409, 'mark_changed', 'Another teacher changed this mark while you were working.', { mark: now });
    }
  }
  const out = { score: now.score, comment: typeof sent.comment === 'string' ? sent.comment.toWellFormed().slice(0, 20000) : now.comment };
  const usable = (n, max) => {
    if (n === null) return null;
    if (G.cents(n) === null || (typeof max === 'number' && n > max)) throw badMark(`The mark must be between 0 and ${max}.`);
    return G.cents(n) / 100;
  };
  if (sent.criteria !== undefined && sent.criteria !== null && Array.isArray(q.criteria)) {
    if (!isObj(sent.criteria)) throw badMark('Marks could not be read.', 'bad_value');
    const known = new Map(q.criteria.map((c) => [c.id, c]));
    const criteria = {};
    for (const [id, n] of Object.entries(sent.criteria)) {
      if (!known.has(id)) throw badMark('This criterion is not part of the question.');
      const v = usable(n, known.get(id).max);
      if (v !== null) criteria[id] = v;
    }
    if (Object.keys(criteria).length || Object.keys(criteriaNow).length || sent.score === null) out.score = G.criteriaTotal(q.criteria, criteria);
    if (Object.keys(criteria).length) out.criteria = criteria;
  } else if (sent.score !== undefined) {
    out.score = usable(sent.score, q.marks);
    if (sent.auto === true && out.score !== null) out.auto = true;
  } else {
    if (now.criteria) out.criteria = now.criteria;
    if (now.auto) out.auto = true;
  }
  return out;
}

function register({ router, teacher, auth, store, now, save, getRoom }) {
  const file = (room) => `sessions/${room.data.id}/marking.jsonl`;
  /** Adds to the history. The files are only ever appended to. */
  async function log(room, by, lines) {
    if (!lines.length) return;
    const who = typeof by === 'string' ? by.replace(/\s+/g, ' ').trim().slice(0, 100) : '';
    const t = now();
    await store.append(file(room), lines.map((l) => JSON.stringify({ t, by: who, ...l })).join('\n'));
  }

  function checked(input) {
    const { scale, errors } = G.checkScale(input);
    if (errors.length) throw new HttpError(400, 'bad_scale', errors[0], { errors });
    return scale;
  }

  // null takes the boundaries away.
  teacher('POST', '/:id/scale', async (ctx) => {
    getRoom(ctx);
    const body = obj(await ctx.json());
    const room = getRoom(ctx);
    const next = body.scale === null ? null : checked(body.scale);
    const old = room.data.scale || null;
    if (!same(old, next)) {
      room.data.scale = next;
      await Promise.all([save(room), log(room, body.by, [{ type: 'scale', from: old, to: next }])]);
    }
    return { scale: next };
  });

  teacher('GET', '/:id/marking-history', async (ctx) => {
    let text = '';
    try { text = await fs.promises.readFile(path.join(store.dir, file(getRoom(ctx))), 'utf8'); } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    return text.split('\n').flatMap((l) => { try { return l.trim() ? [JSON.parse(l)] : []; } catch { return []; } });
  });

  // ----- saved scales -----

  const saved = store.readJson('scales.json', []);
  const scales = Array.isArray(saved) ? saved : [];
  const own = (method, url, fn) => router.route(method, `/api/teacher/scales${url}`, async (ctx) => {
    await auth.requireTeacher(ctx);
    return fn(ctx);
  });
  own('GET', '', () => scales);
  own('POST', '', async (ctx) => {
    const scale = checked(await ctx.json());
    if (!scale.name) throw new HttpError(400, 'bad_scale', 'Give the scale a name.');
    if (scales.length >= MAX_SCALES) throw new HttpError(409, 'too_many', 'There are too many saved scales. Delete one first.');
    if (scales.some((s) => s.name === scale.name)) throw new HttpError(409, 'name_taken', 'There is already a scale with this name.');
    const item = { id: crypto.randomBytes(8).toString('hex'), ...scale };
    scales.push(item);
    await store.writeJson('scales.json', scales);
    return item;
  });
  own('DELETE', '/:scale', async (ctx) => {
    const i = scales.findIndex((s) => s.id === ctx.params.scale);
    if (i < 0) throw new HttpError(404, 'not_found', 'This scale does not exist any more.');
    scales.splice(i, 1);
    await store.writeJson('scales.json', scales);
    return { ok: true };
  });

  return { log };
}

module.exports = { register, resultOf, markChanges, nextMark };

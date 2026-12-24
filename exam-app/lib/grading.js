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
  const at = (m, id) => { const x = Object.prototype.hasOwnProperty.call(obj(m), id) ? obj(m[id]) : {}; return { score: x.score ?? null, comment: x.comment || '' }; };
  const out = [];
  for (const id of new Set([...Object.keys(obj(before)), ...Object.keys(obj(after))])) {
    const a = at(before, id), b = at(after, id);
    if (!same(a, b)) out.push({ type: 'mark', student: sid, question: id, from: a, to: b });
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

module.exports = { register, resultOf, markChanges };

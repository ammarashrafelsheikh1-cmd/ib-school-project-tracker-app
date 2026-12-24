'use strict';
// Exam sessions (rooms) and sittings (one student in one room).
// Everything lives in memory and is written through to disk before a reply says it was saved.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { performance } = require('perf_hooks');
const { HttpError } = require('./http');
const { clock, elapsed, endedAt } = require('./clock');
const grading = require('./grading');

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAX_WORK_BYTES = 1.5 * 1024 * 1024;
const BODY_LIMIT = 2 * 1024 * 1024;
const MAX_EVENTS = 500;
const MAX_STUDENTS = 500;
const HISTORY_EVERY = 60000;
const LATE_GRACE = 60000;
// A device a few seconds ahead of the server may start writing just before reading time ends. Keep that text.
const READING_GRACE = 10000;
const ONLINE_MS = 20000;
const WRONG_CODES_PER_MINUTE = 60;
const MAX_LATE_VERSIONS = 200;
const MAX_ASIDE = 5;
// One device may add this many students to a session (a class can share one address), so it cannot fill the room.
const MAX_JOINS_PER_IP = 300;
// Kept versions of one student's work, in bytes. Ordinary use stays far below; it stops one device filling the disk.
const HISTORY_BYTES = 40 * 1024 * 1024;
// Requests per device: a burst, then a steady rate. The app sends about one a second at most.
const BURST = 120;
const PER_SECOND = 8;
const MAX_AT_ONCE = 8;

const STYLES = new Set(['yellow', 'blue', 'pink', 'underline']);
const NOTABLE = new Set(['left_window', 'fullscreen_exit', 'paste_blocked', 'drop_blocked', 'devtools_key',
  'print_blocked', 'extra_work_kept', 'screen_shared', 'long_insert']);
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// ---------- small helpers ----------

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const obj = (v) => (isObj(v) ? v : {});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const newId = () => crypto.randomBytes(8).toString('hex');

function cleanLine(v, max) {
  if (typeof v !== 'string' && typeof v !== 'number') return '';
  return String(v).normalize('NFC').replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Candidate numbers match whatever the case, spacing or digit style ("a 12" = "A12", Arabic-Indic digits too). */
function numberKey(v) {
  return v.normalize('NFKC').replace(/\s+/g, '').toUpperCase()
    .replace(/[\u0660-\u0669]/g, (c) => c.charCodeAt(0) - 0x660)
    .replace(/[\u06f0-\u06f9]/g, (c) => c.charCodeAt(0) - 0x6f0);
}

/**
 * Words in a text. Diacritics, tatweel and invisible joiners are ignored, so vowelled Arabic counts the same as
 * unvowelled. "don't" and "well-known" are one word. Chinese and Japanese characters count one each.
 */
function countWords(s) {
  if (typeof s !== 'string' || !s) return 0;
  let cjk = 0;
  // Same rules as Exam.util.countWords, so students and teachers see the same number.
  const text = s.normalize('NFC').replace(/[\p{M}\u0640\u200b-\u200f\u2060\ufeff]/gu, '')
    .replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu, () => { cjk++; return ' '; });
  return cjk + text.split(/[\s\u2013\u2014\u2026]+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

const wordCache = new WeakMap();
function wordsOf(answers) {
  if (!isObj(answers)) return {};
  let w = wordCache.get(answers);
  if (!w) {
    w = {};
    for (const [q, a] of Object.entries(answers)) if (typeof a === 'string') w[q] = countWords(a);
    wordCache.set(answers, w);
  }
  return w;
}

const questionsOf = (exam) => exam.parts.flatMap((p) => (p.questions || []).map((q) => ({ q, part: p })));

/** The paper as a student may see it: known fields only, so an answer key cannot slip through. */
function studentExam(exam) {
  const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
  return {
    ...pick(exam, ['id', 'title', 'subject', 'lang', 'dir', 'readingMinutes', 'minutes', 'choose', 'instructions']),
    parts: exam.parts.map((p) => ({
      ...pick(p, ['id', 'title', 'source', 'dir', 'lang']),
      questions: (p.questions || []).map((q) => pick(q, ['id', 'type', 'prompt', 'marks', 'options', 'wordGuide'])),
    })),
  };
}

// ---------- work ----------

const emptyWork = (exam) => ({
  answers: {}, chosen: [], flags: {}, eliminated: {}, highlights: {}, notes: '',
  current: exam.parts[0] ? exam.parts[0].id : '',
});

/** Keep the known fields in their proper shape. Fields the device did not send keep their stored value. */
function cleanWork(raw, exam, stored) {
  if (!isObj(raw)) throw new HttpError(400, 'bad_work', 'The work sent by the device could not be read.');
  const questions = new Map(questionsOf(exam).map(({ q }) => [q.id, q]));
  const parts = new Set(exam.parts.map((p) => p.id));
  const out = { ...stored };
  const entries = (v, ok) => Object.entries(v).filter(([k]) => !BAD_KEYS.has(k) && ok(k));
  const knownQ = (k) => questions.has(k);

  if (isObj(raw.answers)) {
    out.answers = {};
    for (const [id, a] of entries(raw.answers, knownQ)) {
      const q = questions.get(id);
      if (q.type === 'mc') {
        const n = typeof a === 'string' && /^\d+$/.test(a) ? Number(a) : a;
        out.answers[id] = Number.isInteger(n) && n >= 0 && n < (q.options || []).length ? n : null;
      } else if (typeof a === 'string') out.answers[id] = a;
      else out.answers[id] = typeof a === 'number' ? String(a) : null;
    }
  }
  if (Array.isArray(raw.chosen)) {
    out.chosen = [...new Set(raw.chosen.filter((id) => parts.has(id)))];
    if (exam.choose) out.chosen = out.chosen.slice(0, exam.choose);
  }
  if (isObj(raw.flags)) {
    out.flags = {};
    for (const [id, v] of entries(raw.flags, knownQ)) if (v) out.flags[id] = true;
  }
  if (isObj(raw.eliminated)) {
    out.eliminated = {};
    for (const [id, v] of entries(raw.eliminated, knownQ)) {
      const max = (questions.get(id).options || []).length;
      if (Array.isArray(v)) out.eliminated[id] = [...new Set(v.filter((n) => Number.isInteger(n) && n >= 0 && n < max))];
    }
  }
  if (isObj(raw.highlights)) {
    out.highlights = {};
    const okKey = (k) => k.length <= 200 && k.includes(':') &&
      (parts.has(k.slice(0, k.lastIndexOf(':'))) || questions.has(k.slice(0, k.lastIndexOf(':'))));
    for (const [key, list] of entries(raw.highlights, okKey)) {
      if (!Array.isArray(list)) continue;
      out.highlights[key] = list.slice(0, 2000)
        .filter((h) => isObj(h) && Number.isSafeInteger(h.s) && Number.isSafeInteger(h.e) && h.s >= 0 && h.e > h.s)
        .map((h) => ({
          id: String(typeof h.id === 'string' || typeof h.id === 'number' ? h.id : newId()).slice(0, 64),
          s: h.s, e: h.e,
          style: STYLES.has(h.style) ? h.style : 'yellow',
          note: typeof h.note === 'string' ? h.note : '',
        }));
    }
  }
  if (typeof raw.notes === 'string') out.notes = raw.notes;
  if (typeof raw.current === 'string') out.current = raw.current.slice(0, 100);

  if (Buffer.byteLength(JSON.stringify(out)) > MAX_WORK_BYTES) {
    throw new HttpError(413, 'too_large', 'This work is too large to save. Shorten the longest answer or your notes.');
  }
  return out;
}

const textSize = (answers) => Object.values(answers).reduce((n, a) => n + (typeof a === 'string' ? a.length : 0), 0);

/** What would be marked: a change here counts as a change of the student's answers. */
const sameAnswers = (a, b) => same(a.answers, b.answers) && same(a.chosen, b.chosen);

// ---------- events ----------

function cleanEvents(list, session, now) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const e of list.slice(-MAX_EVENTS)) {
    if (!isObj(e) || typeof e.type !== 'string' || !/^[a-z0-9_]{1,40}$/i.test(e.type)) continue;
    let t = typeof e.t === 'string' ? Date.parse(e.t) : e.t;
    // A device with a wrong clock would put events on another day; use the time they arrived instead.
    if (!Number.isFinite(t) || t < session.createdAt - 60000 || t > now + 60000) t = now;
    const detail = typeof e.detail === 'string' || typeof e.detail === 'number' ? cleanLine(e.detail, 200) : '';
    out.push({ t: Math.round(t), type: e.type, detail });
  }
  return out;
}

/** Adds events, ignoring repeats from a resend. Returns true when something was added. */
function addEvents(s, events) {
  const seen = new Set(s.events.map((e) => `${e.t}|${e.type}|${e.detail}`));
  let added = false;
  for (const e of events) {
    const k = `${e.t}|${e.type}|${e.detail}`;
    if (seen.has(k)) continue;
    seen.add(k);
    s.events.push(e);
    added = true;
  }
  // When full, drop the oldest routine entries first so that noise cannot push out the ones that matter.
  let over = s.events.length - MAX_EVENTS;
  if (over > 0) {
    s.events = s.events.filter((e) => NOTABLE.has(e.type) || over-- <= 0);
    s.events = s.events.slice(-MAX_EVENTS);
  }
  return added;
}

// ---------- CSV ----------

function csvCell(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(v);
  let s = String(v);
  if (/^\s*[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const pad = (n) => String(n).padStart(2, '0');
function localTime(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// ---------- module ----------

function register(router, { store, auth, exams, now = Date.now, limits = {} }) {
  const historyBytes = limits.history || HISTORY_BYTES;
  const sessions = new Map(); // id -> room { path, data, sittings: Map, version, saved, running }
  const tokens = new Map(); // token hash -> { room, entry, old }
  const wrongCodes = new Map(); // ip -> [times]

  const holder = (rel, data) => ({ path: rel, data, version: 0, saved: 0, running: null, deleted: false });

  /** Marks a file as changed and resolves once that change is on disk. Several waiting changes share one write. */
  function save(h) {
    h.version++;
    return flush(h);
  }
  async function flush(h) {
    const target = h.version;
    while (h.saved < target && !h.deleted) {
      if (!h.running) {
        const v = h.version;
        h.running = (async () => { await store.writeJson(h.path, h.data); h.saved = v; })()
          .finally(() => { h.running = null; });
      }
      await h.running;
    }
  }

  // ----- loading -----

  function addRoom(data) {
    const room = holder(`sessions/${data.id}/session.json`, data);
    room.sittings = new Map();
    room.joins = new Map(); // ip -> students added
    room.paper = studentExam(data.exam);
    sessions.set(data.id, room);
    return room;
  }
  function addSitting(room, data) {
    const entry = holder(`sessions/${room.data.id}/s-${data.id}.json`, data);
    entry.room = room;
    entry.unwritten = []; // history lines that could not be written yet
    entry.historyPath = `sessions/${room.data.id}/h-${data.id}.jsonl`;
    room.sittings.set(data.id, entry);
    if (data.tokenHash) tokens.set(data.tokenHash, { entry, old: false });
    for (const t of data.oldTokenHashes || []) tokens.set(t, { entry, old: true });
    return entry;
  }

  const newSitting = (room, who) => ({
    id: newId(), sessionId: room.data.id, name: '', number: '', tokenHash: null, joinedAt: 0, lastSeen: 0,
    extraPercent: 0, addMinutes: 0, released: false, status: 'active', submittedAt: null,
    rev: 0, work: emptyWork(room.data.exam), events: [], late: null, marks: {}, lastSaved: null, ...who,
  });

  async function load() {
    for (const id of (await store.list('sessions')) || []) {
      if (!/^[a-f0-9]{16}$/.test(id)) continue;
      try {
        const data = await store.readJson(`sessions/${id}/session.json`, null);
        if (!data || !data.exam) { console.error(`Session ${id} has no readable session.json and was skipped.`); continue; }
        const room = addRoom(data);
        for (const f of await store.list(`sessions/${id}`)) {
          const m = /^s-([a-f0-9]{16})\.json$/.exec(f);
          if (!m) continue;
          try {
            const s = await store.readJson(`sessions/${id}/${f}`, null);
            if (!s) continue;
            if (s.id !== m[1] || typeof s.number !== 'string') { console.error(`sessions/${id}/${f} is not a student's work and was skipped.`); continue; }
            addSitting(room, {
              ...newSitting(room, {}), ...s, work: { ...emptyWork(data.exam), ...obj(s.work) },
              marks: obj(s.marks), events: Array.isArray(s.events) ? s.events : [],
            });
          } catch (e) { console.error(`Could not read sessions/${id}/${f}: ${e.message}`); }
        }
      } catch (e) { console.error(`Could not read session ${id}: ${e.message}`); }
    }
  }
  const ready = load();
  ready.catch((e) => console.error(`Could not load sessions: ${e.message}`));

  // ----- lookups -----

  function getRoom(ctx) {
    const room = sessions.get(ctx.params.id);
    if (!room) throw new HttpError(404, 'not_found', 'This session does not exist.');
    return room;
  }
  function getEntry(ctx) {
    const entry = getRoom(ctx).sittings.get(ctx.params.sid);
    if (!entry) throw new HttpError(404, 'not_found', 'This student is not in the session.');
    return entry;
  }

  /** Works out the status from the clock: time over -> timeup, time given back -> active. */
  function refresh(entry, t) {
    const s = entry.data;
    const c = clock(entry.room.data, s, t);
    if (s.status !== 'submitted') s.status = c.phase === 'ended' ? 'timeup' : 'active';
    return c;
  }

  // ----- history -----

  function appendHistory(entry, line) {
    const text = JSON.stringify(line);
    entry.data.histBytes = (entry.data.histBytes || 0) + Buffer.byteLength(text);
    entry.unwritten.push(text);
    return writeHistory(entry);
  }
  /** Lines that fail, for example on a full disk, stay in memory and are tried again with the next request. */
  async function writeHistory(entry) {
    if (!entry.unwritten.length || entry.deleted) return;
    const lines = entry.unwritten;
    entry.unwritten = [];
    try {
      await store.append(entry.historyPath, lines.join('\n'));
    } catch (e) {
      entry.unwritten = [...lines, ...entry.unwritten];
      console.error(`Could not write ${entry.historyPath}: ${e.message}`);
    }
  }
  const version = (rev, work, t, reason) => ({
    t, rev, ...(reason ? { reason } : {}), words: wordsOf(work.answers), answers: work.answers, chosen: work.chosen,
  });
  function snapshot(entry, t, reason) {
    const s = entry.data;
    s.hist = { at: t, rev: s.rev };
    return appendHistory(entry, version(s.rev, s.work, t, reason));
  }

  /** Work that cannot become the current version (old device, or after submitting) is kept in the history. */
  // Resolves true when the device may delete its copy: the answers are here, or were already.
  async function keepAside(entry, body, t, reason) {
    const s = entry.data;
    if (!isObj(body.work) || !Number.isSafeInteger(body.rev) || clock(entry.room.data, s, t).phase === 'lobby') return false;
    s.aside = s.aside || {};
    const last = s.aside[reason] || { rev: 0, n: 0 };
    let work;
    try { work = cleanWork(body.work, entry.room.data.exam, s.work); } catch { return false; }
    const hash = sha(JSON.stringify(work.answers));
    if (sameAnswers(work, s.work) || textSize(work.answers) === 0 || last.hash === hash) return true;
    if (body.rev <= last.rev || last.n >= MAX_ASIDE) return false;
    s.aside[reason] = { rev: body.rev, n: last.n + 1, hash };
    addEvents(s, [{ t, type: 'extra_work_kept', detail: reason === 'old_device'
      ? 'Different writing arrived from the previous device. It is in the version history.'
      : 'Different writing arrived after submitting. It is in the version history.' }]);
    await Promise.all([appendHistory(entry, version(body.rev, work, t, reason)), save(entry)]);
    return true;
  }

  // ----- applying work -----

  /** Applies a newer version in memory. Returns { changed, waits } without awaiting, so requests cannot interleave. */
  function applyWork(entry, body, t) {
    const none = { changed: false, waits: [] };
    if (body.work === undefined || body.work === null) return none;
    if (!Number.isSafeInteger(body.rev) || body.rev < 0) throw new HttpError(400, 'bad_rev', 'The version number is missing or wrong.');
    const s = entry.data;
    const c = refresh(entry, t);
    if (c.phase === 'lobby' || !entry.room.data.startedAt || body.rev <= s.rev) return none;

    const before = s.work;
    const work = cleanWork(body.work, entry.room.data.exam, before);
    if (c.phase === 'reading' && c.remainingMs > READING_GRACE) work.answers = before.answers;
    if (same(work.answers, before.answers)) work.answers = before.answers; // keeps the word cache
    const answersChanged = !sameAnswers(work, before);
    const waits = [];
    const hist = s.hist || { at: 0, rev: 0 };
    const room = (s.histBytes || 0) < historyBytes;

    if (answersChanged) {
      const stopped = c.phase === 'ended' ? endedAt(entry.room.data, s, t) : null;
      const late = stopped !== null && t > stopped + LATE_GRACE;
      const shrunk = textSize(before.answers) - textSize(work.answers) > 200;
      if (late) s.lateSaves = (s.lateSaves || 0) + 1;
      // Keep the version about to be replaced when it is the last one from exam time, or when a lot of text goes.
      if (s.rev > hist.rev && ((late && s.lateSaves <= MAX_LATE_VERSIONS && (s.histBytes || 0) < 2 * historyBytes) || (shrunk && room))) {
        waits.push(snapshot(entry, s.lastSaved || t, late ? 'before_late' : undefined));
      }
      if (late) {
        s.late = { at: t, byMs: t - stopped };
        if (Number.isFinite(body.lastEditAt)) s.late.lastEditAt = body.lastEditAt;
      }
    }
    s.work = work;
    s.rev = body.rev;
    s.lastSaved = t;
    if (answersChanged && room && t - hist.at >= HISTORY_EVERY) waits.push(snapshot(entry, t));
    return { changed: true, waits };
  }

  // ----- student routes -----

  const examReady = (session) => Boolean(session.startedAt);

  function view(entry, t) {
    const c = refresh(entry, t);
    const s = entry.data;
    const { title, state, code } = entry.room.data;
    return {
      session: { title, state, code },
      student: { name: s.name, number: s.number, extraPercent: s.extraPercent },
      exam: examReady(entry.room.data) ? entry.room.paper : null,
      examReady: examReady(entry.room.data),
      clock: c, status: s.status, submittedAt: s.submittedAt, rev: s.rev, work: s.work,
    };
  }

  function lookup(ctx) {
    const token = ctx.req.headers['x-sit-token'];
    const hit = typeof token === 'string' && token ? tokens.get(sha(token)) : null;
    if (!hit) throw new HttpError(401, 'bad_token', 'This device is not signed in to an exam. Join again with the code.');
    return hit;
  }
  /** Slows a device that sends far more than the app does. The app treats 429 as "try again soon" and keeps the work. */
  function takeTurn(ctx, hit) {
    const t = performance.now();
    const p = hit.pace || (hit.pace = { left: BURST, at: t, open: 0 });
    p.left = Math.min(BURST, p.left + (t - p.at) / 1000 * PER_SECOND);
    p.at = t;
    if (!limits.off && (p.left < 1 || p.open >= MAX_AT_ONCE)) {
      ctx.res.setHeader('Retry-After', '1');
      throw new HttpError(429, 'too_many_requests', 'This device is sending too much at once. It will try again by itself.');
    }
    p.left -= 1;
    return p;
  }
  const moved = () => new HttpError(401, 'moved', 'This exam was opened on another device.');

  /** Reads the body, then finds the sitting: the token may have changed while the body was arriving. */
  const withKept = (err, kept) => { err.extra = { ...err.extra, kept }; return err; };
  async function studentRequest(ctx) {
    await ready;
    const hit = lookup(ctx);
    const pace = takeTurn(ctx, hit);
    pace.open++;
    let body;
    try { body = obj(await ctx.json(BODY_LIMIT)); } finally { pace.open--; }
    // Charged afterwards, so work that has arrived is never turned away for its size.
    pace.left -= Number(ctx.req.headers['content-length'] || 0) / 65536;
    const { entry, old } = lookup(ctx);
    const t = now();
    if (old) {
      throw withKept(moved(), await keepAside(entry, body, t, 'old_device'));
    }
    entry.data.lastSeen = t;
    return { entry, body, t };
  }

  function rateLimit(ip, t) {
    const list = (wrongCodes.get(ip) || []).filter((x) => t - x < 60000);
    if (list.length) wrongCodes.set(ip, list); else wrongCodes.delete(ip);
    if (list.length >= WRONG_CODES_PER_MINUTE) {
      throw new HttpError(429, 'too_many', 'Too many wrong codes from this network. Wait a minute and try again.');
    }
  }
  function wrongCode(ip, t) {
    if (wrongCodes.size > 5000) wrongCodes.clear();
    wrongCodes.set(ip, [...(wrongCodes.get(ip) || []), t]);
  }

  function issueToken(entry) {
    const s = entry.data;
    if (s.tokenHash) {
      s.oldTokenHashes = [...(s.oldTokenHashes || []), s.tokenHash];
      tokens.set(s.tokenHash, { entry, old: true });
      while (s.oldTokenHashes.length > 20) tokens.delete(s.oldTokenHashes.shift());
    }
    const token = crypto.randomBytes(32).toString('base64url');
    s.tokenHash = sha(token);
    tokens.set(s.tokenHash, { entry, old: false });
    return token;
  }

  router.route('POST', '/api/join', async (ctx) => {
    await ready;
    const body = obj(await ctx.json(16 * 1024));
    const t = now();
    const code = String(typeof body.code === 'string' ? body.code : '').normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const room = [...sessions.values()].find((r) => r.data.code === code);
    if (!room) {
      // Only wrong codes are limited: a class shares one address, and one student guessing must not keep the others out.
      rateLimit(ctx.ip, t);
      wrongCode(ctx.ip, t);
      throw new HttpError(404, 'bad_code', 'No exam has this code. Check it and try again.');
    }
    if (room.data.state === 'ended') throw new HttpError(410, 'session_ended', 'This exam has ended.');
    const name = cleanLine(body.name, 100);
    const number = cleanLine(body.number, 40);
    if (!name) throw new HttpError(400, 'name_required', 'Enter your name.');
    if (!number) throw new HttpError(400, 'number_required', 'Enter your candidate number.');

    const key = numberKey(number);
    let entry = [...room.sittings.values()].find((e) => numberKey(e.data.number) === key);
    let token;
    let isNew = false;
    if (entry) {
      const s = entry.data;
      if (!s.released) {
        throw new HttpError(409, 'already_joined', 'This candidate number has already joined. Ask your teacher to let you back in.');
      }
      token = issueToken(entry);
      s.released = false;
      s.lastSeen = t;
      const as = numberKey(name) === numberKey(s.name) ? '' : `Joined with the name ${name}`;
      addEvents(s, [{ t, type: 'rejoined', detail: cleanLine(as, 200) }]);
    } else {
      if (room.sittings.size >= MAX_STUDENTS) throw new HttpError(409, 'session_full', 'This session is full.');
      const joins = room.joins.get(ctx.ip) || 0;
      if (joins >= MAX_JOINS_PER_IP) {
        throw new HttpError(429, 'too_many_joins', 'Too many students have joined from this device or network. Tell your teacher.');
      }
      room.joins.set(ctx.ip, joins + 1);
      entry = addSitting(room, newSitting(room, { name, number, joinedAt: t, lastSeen: t }));
      isNew = true;
      token = issueToken(entry);
    }
    const out = { token, sitId: entry.data.id, view: view(entry, t) };
    try { await save(entry); } catch (e) {
      // The device never got its token, so the number has to stay free for another try.
      if (isNew) await drop(entry); else entry.data.released = true;
      throw e;
    }
    return out;
  });

  router.route('GET', '/api/sit', async (ctx) => {
    await ready;
    const hit = lookup(ctx);
    takeTurn(ctx, hit);
    const { entry, old } = hit;
    if (old) throw moved();
    const t = now();
    entry.data.lastSeen = t;
    await flush(entry); // never report work that is not on disk yet
    return view(entry, now());
  });

  const alreadySubmitted = (s) => new HttpError(409, 'submitted', 'This exam has already been submitted.', { submittedAt: s.submittedAt });

  router.route('POST', '/api/sit/sync', async (ctx) => {
    const { entry, body, t } = await studentRequest(ctx);
    const s = entry.data;
    if (s.status === 'submitted') {
      throw withKept(alreadySubmitted(s), await keepAside(entry, body, t, 'after_submit'));
    }
    const { changed, waits } = applyWork(entry, body, t);
    const added = addEvents(s, cleanEvents(body.events, entry.room.data, t));
    const savedRev = s.rev;
    // A heartbeat writes nothing, but it does retry a write that failed earlier.
    await Promise.all([...waits, writeHistory(entry), changed || added ? save(entry) : flush(entry)]);
    const c = refresh(entry, now());
    return { clock: c, status: s.status, savedRev, state: entry.room.data.state, examReady: examReady(entry.room.data) };
  });

  router.route('POST', '/api/sit/submit', async (ctx) => {
    const { entry, body, t } = await studentRequest(ctx);
    const s = entry.data;
    if (s.status === 'submitted') {
      const kept = await keepAside(entry, body, t, 'after_submit');
      await flush(entry);
      return { status: 'submitted', submittedAt: s.submittedAt, ...(kept ? {} : { savedRev: s.rev }) };
    }
    const c = refresh(entry, t);
    if (!entry.room.data.startedAt || c.phase === 'lobby' || c.phase === 'reading') {
      throw new HttpError(409, 'not_yet', 'You can submit once writing time has started.');
    }
    const { waits } = applyWork(entry, body, t);
    addEvents(s, cleanEvents(body.events, entry.room.data, t));
    s.status = 'submitted';
    s.submittedAt = t;
    if (s.rev > (s.hist ? s.hist.rev : 0)) waits.push(snapshot(entry, t, 'submitted'));
    await Promise.all([...waits, save(entry)]);
    return { status: 'submitted', submittedAt: t };
  });

  // ----- teacher views -----

  /** Questions that count for this student (all of them, or those in the chosen parts). */
  function counted(session, s) {
    const chosen = new Set(s.work.chosen);
    return questionsOf(session.exam).filter(({ part }) => !session.exam.choose || chosen.has(part.id)).map(({ q }) => q);
  }
  function marksTotal(session, s) {
    const scores = counted(session, s).map((q) => has(s.marks, q.id) && s.marks[q.id].score).filter((n) => typeof n === 'number');
    return scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) * 100) / 100 : null;
  }

  function row(entry, t) {
    const c = refresh(entry, t);
    const s = entry.data;
    return {
      id: s.id, name: s.name, number: s.number, status: s.status, online: t - s.lastSeen < ONLINE_MS,
      joinedAt: s.joinedAt, lastSeen: s.lastSeen, lastSaved: s.lastSaved, submittedAt: s.submittedAt,
      extraPercent: s.extraPercent, addMinutes: s.addMinutes, released: s.released,
      current: s.work.current, words: wordsOf(s.work.answers), chosen: s.work.chosen,
      flagCount: s.events.filter((e) => NOTABLE.has(e.type)).length,
      clock: c, late: s.late, marksTotal: marksTotal(entry.room.data, s), result: grading.resultOf(entry.room.data, s),
    };
  }
  function full(entry, t) {
    const c = refresh(entry, t);
    const { tokenHash, oldTokenHashes, hist, histBytes, aside, lateSaves, ...rest } = entry.data;
    return { ...rest, words: wordsOf(rest.work.answers), marksTotal: marksTotal(entry.room.data, rest), result: grading.resultOf(entry.room.data, rest), clock: c };
  }
  const inOrder = (room) => [...room.sittings.values()].sort((a, b) =>
    a.data.number.localeCompare(b.data.number, 'en', { numeric: true }) || a.data.joinedAt - b.data.joinedAt);

  function detail(room, t) {
    return { session: room.data, clock: clock(room.data, null, t), students: inOrder(room).map((e) => row(e, t)) };
  }

  // ----- teacher routes -----

  const teacher = (method, url, handler) => router.route(method, `/api/teacher/sessions${url}`, async (ctx) => {
    await auth.requireTeacher(ctx);
    await ready;
    return handler(ctx);
  });

  const marking = grading.register({ router, teacher, auth, store, now, save, getRoom });

  function newCode() {
    // Unique among every stored session, so a reopened one can keep its code.
    const used = new Set([...sessions.values()].map((r) => r.data.code));
    for (;;) {
      let code = '';
      for (let i = 0; i < 6; i++) code += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
      if (!used.has(code)) return code;
    }
  }

  teacher('GET', '', () => {
    const t = now();
    return [...sessions.values()].sort((a, b) => b.data.createdAt - a.data.createdAt).map((room) => {
      const { id, code, title, exam, state, createdAt, startedAt } = room.data;
      const list = [...room.sittings.values()];
      return {
        id, code, title, examTitle: exam.title, state, createdAt, startedAt,
        timeOver: clock(room.data, null, t).phase === 'ended',
        count: list.length, submitted: list.filter((e) => e.data.status === 'submitted').length,
      };
    });
  });

  teacher('POST', '', async (ctx) => {
    const body = obj(await ctx.json());
    const exam = typeof body.examId === 'string' ? await exams.getExam(body.examId) : null;
    if (!exam) throw new HttpError(404, 'exam_not_found', 'This exam does not exist any more.');
    const room = addRoom({
      id: newId(), code: newCode(), title: cleanLine(body.title, 200) || exam.title, exam: structuredClone(exam),
      state: 'lobby', createdAt: now(), startedAt: null, pausedAt: null, pausedMs: 0, addMinutes: 0, endedAt: null,
    });
    try { await save(room); } catch (e) { sessions.delete(room.data.id); throw e; }
    return room.data;
  });

  teacher('GET', '/:id', (ctx) => detail(getRoom(ctx), now()));

  /**
   * "Add 5 minutes" pressed after everybody has run out of time should give five minutes from now,
   * so the idle stretch since the last student's time ran out is taken off the clock, like a pause.
   */
  function dropIdleTime(room, t) {
    const d = room.data;
    if (!d.startedAt) return;
    const at = d.pausedAt || d.endedAt || t;
    const writing = [...room.sittings.values()].map((e) => e.data).filter((s) => s.status !== 'submitted');
    const running = { ...d, state: 'running', endedAt: null };
    const ends = [null, ...writing].map((s) => endedAt(running, s, at));
    if (ends.some((e) => e === null)) return;
    d.pausedMs += Math.max(0, at - Math.max(...ends));
  }

  teacher('POST', '/:id/action', async (ctx) => {
    const room = getRoom(ctx);
    const body = obj(await ctx.json());
    const d = room.data;
    const t = now();
    const wrong = (message) => new HttpError(409, 'bad_state', message);
    switch (body.action) {
      case 'start':
        if (d.state === 'ended') throw wrong('This session has ended. Reopen it first.');
        if (d.state === 'lobby') { d.state = 'running'; d.startedAt = t; d.pausedAt = null; d.pausedMs = 0; }
        break;
      case 'pause':
        if (d.state === 'lobby' || d.state === 'ended') throw wrong('Only a running exam can be paused.');
        if (d.state === 'running') { d.state = 'paused'; d.pausedAt = t; }
        break;
      case 'resume':
        if (d.state === 'lobby' || d.state === 'ended') throw wrong('Only a paused exam can be resumed.');
        if (d.state === 'paused') { d.state = 'running'; d.pausedMs += Math.max(0, t - d.pausedAt); d.pausedAt = null; }
        break;
      case 'add': {
        const m = body.minutes === undefined ? 5 : body.minutes;
        if (typeof m !== 'number' || !Number.isFinite(m) || m === 0 || Math.abs(m) > 300) {
          throw new HttpError(400, 'bad_minutes', 'Enter a number of minutes up to 300.');
        }
        if (m > 0) dropIdleTime(room, t);
        d.addMinutes += m;
        break;
      }
      case 'end':
        if (d.state !== 'ended') { d.state = 'ended'; d.endedAt = t; }
        break;
      case 'reopen':
        if (d.state === 'ended') {
          // Carry on from the moment it was ended, in the state it was in.
          if (!d.startedAt) d.state = 'lobby';
          else if (d.pausedAt) d.state = 'paused';
          else { d.state = 'running'; d.pausedMs += Math.max(0, t - d.endedAt); }
          d.endedAt = null;
        }
        break;
      default:
        throw new HttpError(400, 'bad_action', 'Unknown action.');
    }
    for (const e of room.sittings.values()) refresh(e, t);
    await save(room);
    return detail(room, now());
  });

  async function drop(entry) {
    entry.deleted = true;
    entry.room.sittings.delete(entry.data.id);
    for (const [k, v] of tokens) if (v.entry === entry) tokens.delete(k);
    if (entry.running) await entry.running.catch(() => {});
  }

  teacher('DELETE', '/:id', async (ctx) => {
    const room = getRoom(ctx);
    sessions.delete(room.data.id);
    room.deleted = true;
    for (const e of [...room.sittings.values()]) await drop(e);
    if (room.running) await room.running.catch(() => {});
    await store.remove(`sessions/${room.data.id}`);
    return { ok: true };
  });

  teacher('GET', '/:id/all', (ctx) => {
    const t = now();
    return inOrder(getRoom(ctx)).map((e) => full(e, t));
  });

  teacher('GET', '/:id/students/:sid', (ctx) => full(getEntry(ctx), now()));

  teacher('PATCH', '/:id/students/:sid', async (ctx) => {
    getEntry(ctx);
    const body = obj(await ctx.json());
    const entry = getEntry(ctx);
    const s = entry.data;
    const t = now();
    const bad = (message, code = 'bad_value') => new HttpError(400, code, message);
    const next = {};
    const range = (k, min, max, message) => {
      if (body[k] === undefined) return;
      if (typeof body[k] !== 'number' || !(body[k] >= min && body[k] <= max)) throw bad(message);
      next[k] = body[k];
    };
    // Check everything before changing anything.
    range('extraPercent', 0, 300, 'Extra time must be between 0 and 300 percent.');
    range('addMinutes', -300, 600, 'Added minutes must be between -300 and 600.');
    if (body.released !== undefined) {
      if (typeof body.released !== 'boolean') throw bad('released must be true or false.');
      next.released = body.released;
    }
    for (const [k, max, message] of [['name', 100, 'Enter a name.'], ['number', 40, 'Enter a candidate number.']]) {
      if (body[k] === undefined) continue;
      next[k] = cleanLine(body[k], max);
      if (!next[k]) throw bad(message);
    }
    if (next.number && [...entry.room.sittings.values()].some((e) => e !== entry && numberKey(e.data.number) === numberKey(next.number))) {
      throw new HttpError(409, 'number_taken', 'Another student in this session has this candidate number.');
    }
    if (body.marks !== undefined) {
      if (!isObj(body.marks)) throw bad('Marks could not be read.');
      const questions = new Map(questionsOf(entry.room.data.exam).map(({ q }) => [q.id, q]));
      next.marks = { ...s.marks };
      for (const [id, m] of Object.entries(body.marks)) {
        const q = questions.get(id);
        if (!q || BAD_KEYS.has(id)) continue;
        if (m === null) { delete next.marks[id]; continue; }
        next.marks[id] = grading.nextMark(q, has(s.marks, id) ? s.marks[id] : null, m);
      }
    }
    if (body.status !== undefined && body.status !== 'active') throw bad('The status can only be set to active.');
    if (body.status === 'active' && s.status === 'submitted') {
      next.status = 'active';
      next.submittedAt = null;
      // Student devices forget the exam once it is submitted, so the student has to be able to join again.
      if (next.released === undefined) next.released = true;
      addEvents(s, [{ t, type: 'reopened', detail: '' }]);
    }
    const marked = next.marks ? grading.markChanges(s.marks, next.marks, s.id) : [];
    Object.assign(s, next);
    refresh(entry, t);
    await Promise.all([save(entry), marking.log(entry.room, body.by, marked)]);
    return full(entry, now());
  });

  teacher('DELETE', '/:id/students/:sid', async (ctx) => {
    const entry = getEntry(ctx);
    await drop(entry);
    await store.remove(entry.path);
    await store.remove(entry.historyPath);
    return { ok: true };
  });

  teacher('GET', '/:id/students/:sid/history', async (ctx) => {
    const entry = getEntry(ctx);
    let text = '';
    try { text = await fs.promises.readFile(path.join(store.dir, entry.historyPath), 'utf8'); } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    const out = [];
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try { out.push(JSON.parse(line)); } catch { /* a line cut short by a power cut */ }
    }
    return out;
  });

  teacher('GET', '/:id/export.csv', (ctx) => {
    const room = getRoom(ctx);
    const t = now();
    const { exam } = room.data;
    const questions = questionsOf(exam);
    const partTitle = new Map(exam.parts.map((p) => [p.id, p.title || p.id]));
    const head = ['Name', 'Number', 'Status', 'Joined', 'Submitted', 'Last saved', 'Late by (minutes)', 'Extra time %',
      'Added minutes', 'Activity count', ...(exam.choose ? ['Chosen'] : [])];
    questions.forEach(({ q }, i) => {
      const n = `Q${i + 1}`;
      head.push(q.type === 'mc' ? `${n} answer` : `${n} words`, ...(q.criteria || []).map((c) => `${n} ${c.name} (max ${c.max})`), `${n} mark${q.marks ? ` (max ${q.marks})` : ''}`, `${n} comment`);
    });
    head.push('Total', 'Out of', 'Percentage', 'Grade', 'Marking');
    const lines = [head];
    for (const e of inOrder(room)) {
      const r = row(e, t);
      const s = e.data;
      const line = [r.name, r.number, { active: 'In progress', timeup: 'Time over', submitted: 'Submitted' }[r.status],
        localTime(s.joinedAt), localTime(s.submittedAt), localTime(s.lastSaved),
        s.late ? Math.round(s.late.byMs / 6000) / 10 : '', r.extraPercent, r.addMinutes, r.flagCount];
      if (exam.choose) line.push(r.chosen.map((id) => partTitle.get(id)).join('; '));
      for (const { q } of questions) {
        const a = has(s.work.answers, q.id) ? s.work.answers[q.id] : null;
        const m = has(s.marks, q.id) ? s.marks[q.id] : { score: null, comment: '' };
        line.push(q.type === 'mc' ? (Number.isInteger(a) ? String.fromCharCode(65 + a) : '') : r.words[q.id] || 0,
          ...(q.criteria || []).map((c) => obj(m.criteria)[c.id]), m.score, m.comment);
      }
      line.push(r.marksTotal, r.result.max, r.result.percent, r.result.grade, r.result.ready ? 'Finished' : 'Not fully marked');
      lines.push(line);
    }
    const body = `\ufeff${lines.map((l) => l.map(csvCell).join(',')).join('\r\n')}\r\n`;
    ctx.send(body, {
      type: 'text/csv; charset=utf-8',
      headers: { 'Content-Disposition': `attachment; filename="results-${room.data.code}.csv"`, 'Cache-Control': 'no-store' },
    });
  });

  /** Resolves when every pending write has finished, for a clean shutdown. */
  async function close() {
    await ready;
    const all = [...sessions.values()].flatMap((r) => [r, ...r.sittings.values()]);
    await Promise.allSettled(all.map(flush));
  }

  /** Is an exam under way? A session nobody ended stops counting after a day. */
  const live = (t) => [...sessions.values()].some(({ data: d }) => d.startedAt && d.state !== 'ended'
    && t - d.startedAt < 24 * 60 * 60000 && (d.pausedAt || clock(d, { extraPercent: 100 }, t).phase !== 'ended'));

  return { ready, close, live };
}

module.exports = { register, countWords, cleanWork, studentExam, csvCell };

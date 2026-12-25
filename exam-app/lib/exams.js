'use strict';
/*
 * Exam papers: validation, storage and routes.
 * Every paper is held in memory; an id from a request is only ever looked up in a Map, never used as a path.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { HttpError } = require('./http');

const LIMITS = {
  title: 200, subject: 200, instructions: 10000, source: 100000, prompt: 10000, option: 1000, wordGuide: 200,
  withImages: 1500000, parts: 20, questions: 50, options: 10, readingMinutes: 60, minutes: 600, marks: 200, errors: 50, criteria: 10,
};
const EXAM_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const ITEM_ID = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
const LANG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/;
const RTL_LANG = /^(ar|he|fa|ur|ps|sd|ug|yi|dv|ckb)(-|$)/;
const MEDIA_SRC = /^\/media\/[A-Za-z0-9_-]{1,64}\.(png|jpe?g|webp|gif)$/;
const DATA_HEAD = /^data:image\/(png|jpeg|webp|gif);base64,/;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const usableId = (v) => typeof v === 'string' && ITEM_ID.test(v) && !(v in {}); // ids become object keys

function allowedSource(src) {
  if (MEDIA_SRC.test(src)) return true;
  const head = DATA_HEAD.exec(src.slice(0, 40));
  // Looks for one bad character: matching the whole of a large picture can exhaust the regex stack.
  return !!head && src.length > head[0].length && !/[^A-Za-z0-9+/=]/.test(src.slice(head[0].length));
}

/* Sources of all ![alt](src) in a text. Plain scanning: a regex here can be made very slow. */
function imageSources(text) {
  const found = [];
  for (const line of text.split('\n')) {
    let at = line.indexOf('![');
    while (at >= 0) {
      const open = line.indexOf('](', at + 2);
      const end = open < 0 ? -1 : line.indexOf(')', open + 2);
      if (end < 0) break;
      found.push(line.slice(open + 2, end).trim());
      at = line.indexOf('![', end);
    }
  }
  return found;
}

/* validateExam(obj) → {exam, errors}. exam is a new object with known fields only; use it only if errors is empty. */
function validateExam(input) {
  const errors = [];
  const fail = (at, message) => { if (errors.length < LIMITS.errors) errors.push({ path: at, message }); };
  if (!isObject(input)) {
    fail('', 'This is not a paper.');
    return { exam: null, errors };
  }

  function text(value, at, name, { max, required, line }) {
    if (value === undefined || value === null) value = '';
    if (typeof value !== 'string') {
      fail(at, `${name} must be text.`);
      return '';
    }
    let s = value.toWellFormed().replace(/\r\n?/g, '\n').replace(/[\0-\x08\x0b-\x1f\x7f]/g, '');
    s = line ? s.replace(/\s+/g, ' ').trim() : s.trimEnd().replace(/^(?:[ \t]*\n)+/, '');
    if (required && !s.trim()) {
      fail(at, `${name} is empty.`);
      return s;
    }
    let length = s.length;
    if (!line) {
      const sources = imageSources(s);
      for (const src of sources) if (src.startsWith('data:')) length -= src.length;
      if (!sources.every(allowedSource)) {
        fail(at, `${name} has a picture from another website or in a format that does not work here. Upload the picture instead.`);
      }
    }
    if (length > max) fail(at, `${name} is too long: ${length} characters, and the limit is ${max}.`);
    else if (s.length > LIMITS.withImages) fail(at, `${name} has pictures that are too large. Upload them instead of pasting them in.`);
    return s;
  }

  function whole(value, at, name, min, max) {
    const n = typeof value === 'string' && /^\s*\d{1,6}\s*$/.test(value) ? Number(value) : value;
    if (Number.isInteger(n) && n >= min && n <= max) return n;
    fail(at, `${name} must be a whole number from ${min} to ${max}.`);
    return min;
  }

  function direction(value, at) {
    if (value === 'ltr' || value === 'rtl') return value;
    fail(at, 'Text direction must be left to right or right to left.');
    return 'ltr';
  }

  function language(value, at) {
    if (typeof value === 'string' && LANG.test(value)) return value;
    fail(at, 'Choose a language from the list.');
    return 'en';
  }

  function list(value, at, max, none, many) {
    if (!Array.isArray(value) || !value.length) {
      fail(at, none);
      return [];
    }
    if (value.length > max) fail(at, many);
    return value.slice(0, max);
  }

  // Ids already in the paper are reserved first, so an added one never takes the id of a later item.
  function idMaker(items, prefix) {
    const reserved = new Set(items.map((i) => (isObject(i) ? i.id : null)).filter(usableId));
    const used = new Set();
    return (item, at, name) => {
      let { id } = item;
      if (id === undefined || id === null || id === '') {
        let n = 1;
        while (reserved.has(prefix + n)) n++;
        id = prefix + n;
        reserved.add(id);
      } else if (!usableId(id)) {
        fail(`${at}.id`, `${name} has an id that cannot be used. Use letters, digits and hyphens, starting with a letter.`);
        return null;
      } else if (used.has(id)) {
        fail(`${at}.id`, `${name} has the same id as an earlier one (${id}). Each needs its own.`);
      }
      used.add(id);
      return id;
    };
  }

  const exam = {};
  if (typeof input.id === 'string' && EXAM_ID.test(input.id)) exam.id = input.id;
  exam.title = text(input.title, 'title', 'The paper title', { max: LIMITS.title, required: true, line: true });
  exam.subject = text(input.subject, 'subject', 'The subject', { max: LIMITS.subject, line: true });
  exam.lang = language(input.lang ?? 'en', 'lang');
  exam.dir = direction(input.dir ?? (RTL_LANG.test(exam.lang) ? 'rtl' : 'ltr'), 'dir');
  exam.readingMinutes = whole(input.readingMinutes ?? 5, 'readingMinutes', 'Reading time', 0, LIMITS.readingMinutes);
  exam.minutes = whole(input.minutes, 'minutes', 'Writing time', 1, LIMITS.minutes);
  exam.choose = null;
  exam.instructions = text(input.instructions, 'instructions', 'The instructions', { max: LIMITS.instructions });
  exam.practice = input.practice === true;

  const parts = list(input.parts, 'parts', LIMITS.parts, 'Add at least one text or part.',
    `A paper can have at most ${LIMITS.parts} parts.`);
  const partId = idMaker(parts, 'p');
  const questionId = idMaker(parts.flatMap((p) => (isObject(p) && Array.isArray(p.questions) ? p.questions : [])), 'q');

  exam.parts = parts.map((part, i) => {
    const at = `parts.${i}`;
    const name = `Part ${i + 1}`;
    if (!isObject(part)) {
      fail(at, `${name} could not be read.`);
      return null;
    }
    const out = { id: partId(part, at, name) };
    out.title = text(part.title, `${at}.title`, `The title of part ${i + 1}`, { max: LIMITS.title, required: true, line: true });
    out.source = text(part.source, `${at}.source`, `The source text of part ${i + 1}`, { max: LIMITS.source });
    if (part.lang) out.lang = language(part.lang, `${at}.lang`);
    if (part.dir) out.dir = direction(part.dir, `${at}.dir`);
    const questions = list(part.questions, `${at}.questions`, LIMITS.questions, `${name} has no questions. Add at least one.`,
      `${name} has too many questions. The limit is ${LIMITS.questions}.`);
    out.questions = questions.map((q, j) => question(q, `${at}.questions.${j}`, `Question ${j + 1} in part ${i + 1}`));
    return out;
  });

  /* Optional list of {id, name, max, about}. The maxima must add up to the marks of the question. */
  function markingCriteria(value, at, where, marks) {
    if (value === undefined || value === null || (Array.isArray(value) && !value.length)) return null;
    if (!Array.isArray(value) || value.length > LIMITS.criteria) {
      fail(at, `Question ${where} can have at most ${LIMITS.criteria} marking criteria.`);
      return null;
    }
    const newId = idMaker(value, 'c');
    const out = value.map((raw, i) => {
      const c = isObject(raw) ? raw : {};
      const what = `criterion ${i + 1} of question ${where}`;
      const one = {
        id: newId(c, `${at}.${i}`, `Criterion ${i + 1} of question ${where}`),
        name: text(c.name, `${at}.${i}.name`, `The name of ${what}`, { max: 80, required: true, line: true }),
        max: whole(c.max, `${at}.${i}.max`, `Marks for ${what}`, 1, 100),
      };
      const about = text(c.about, `${at}.${i}.about`, `The description of ${what}`, { max: 300, line: true });
      return about ? { ...one, about } : one;
    });
    const total = out.reduce((n, c) => n + c.max, 0);
    if (total !== marks) fail(at, `The criteria of question ${where} add up to ${total}, but it is worth ${marks} marks.`);
    return out;
  }

  function question(q, at, name) {
    if (!isObject(q)) {
      fail(at, `${name} could not be read.`);
      return null;
    }
    const out = { id: questionId(q, at, name), type: q.type };
    if (!['essay', 'short', 'mc'].includes(q.type)) {
      fail(`${at}.type`, `${name} needs a type: essay, short answer or multiple choice.`);
      out.type = 'essay';
    }
    out.prompt = text(q.prompt, `${at}.prompt`, name, { max: LIMITS.prompt, required: true });
    out.marks = whole(q.marks, `${at}.marks`, `Marks for question ${place(at)}`, 0, LIMITS.marks);
    if (out.type !== 'mc') {
      const guide = text(q.wordGuide, `${at}.wordGuide`, `The word guide of question ${place(at)}`, { max: LIMITS.wordGuide, line: true });
      if (guide) out.wordGuide = guide;
      const criteria = markingCriteria(q.criteria, `${at}.criteria`, place(at), out.marks);
      if (criteria) out.criteria = criteria;
      return out;
    }
    const options = Array.isArray(q.options) ? q.options : [];
    if (options.length < 2) fail(`${at}.options`, `${name} needs at least 2 options.`);
    if (options.length > LIMITS.options) fail(`${at}.options`, `${name} can have at most ${LIMITS.options} options.`);
    out.options = options.slice(0, LIMITS.options).map((o, k) => text(o, `${at}.options.${k}`,
      `Option ${k + 1} of question ${place(at)}`, { max: LIMITS.option, required: true }));
    out.answer = q.answer;
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= options.length) {
      fail(`${at}.answer`, `${name} needs one option marked as the correct answer.`);
      out.answer = 0;
    }
    return out;
  }

  if (input.choose !== null && input.choose !== undefined && input.choose !== '') {
    const n = typeof input.choose === 'string' ? Number(input.choose) : input.choose;
    if (!Number.isInteger(n) || n < 1) {
      fail('choose', 'The number of parts to answer must be a whole number of 1 or more, or left empty for all.');
    } else if (parts.length && n > parts.length) {
      fail('choose', `Students are asked to answer ${n} parts, but the paper has only ${parts.length}.`);
    } else exam.choose = n;
  }
  return { exam, errors };
}

/* "2 in part 1" from parts.0.questions.1 */
function place(at) {
  const [, part, q] = /^parts\.(\d+)\.questions\.(\d+)/.exec(at);
  return `${Number(q) + 1} in part ${Number(part) + 1}`;
}

function register(router, { store, auth, builtinDir }) {
  const builtins = new Map();
  const own = new Map();

  function load(target, name, read) {
    const id = name.slice(0, -'.json'.length);
    try {
      if (!EXAM_ID.test(id)) throw new Error('the file name may only have small letters, digits and hyphens');
      if (builtins.has(id)) throw new Error('a starter paper has the same name');
      const { exam, errors } = validateExam(read());
      if (errors.length) throw new Error(errors.map((e) => `${e.path || 'file'}: ${e.message}`).join(' '));
      target.set(id, { ...exam, id });
    } catch (err) {
      console.error(`Paper ${name} was not loaded: ${err.message}`);
    }
  }

  let files = [];
  try { files = fs.readdirSync(builtinDir).sort(); } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  for (const name of files.filter((n) => /^[^.].*\.json$/.test(n))) {
    load(builtins, name, () => JSON.parse(fs.readFileSync(path.join(builtinDir, name), 'utf8').replace(/^\uFEFF/, '')));
  }
  for (const name of store.list('exams').filter((n) => /^[^.].*\.json$/.test(n))) {
    load(own, name, () => store.readJson(`exams/${name}`, null));
  }

  const find = (id) => own.get(id) || builtins.get(id);
  const getExam = (id) => { const e = find(id); return e ? structuredClone(e) : null; };

  const summary = (e) => ({
    id: e.id, title: e.title, subject: e.subject, lang: e.lang, dir: e.dir,
    minutes: e.minutes, readingMinutes: e.readingMinutes, choose: e.choose, partCount: e.parts.length,
  });
  const byTitle = (a, b) => a.title.localeCompare(b.title, 'en', { numeric: true }) || (a.id < b.id ? -1 : 1);
  const listExams = () => [...[...own.values()].sort(byTitle), ...[...builtins.values()].sort(byTitle)]
    .map((e) => ({ ...summary(e), practice: e.practice, builtin: builtins.has(e.id) }));

  const forTeacher = (e) => ({ ...e, builtin: builtins.has(e.id) });
  const missing = () => new HttpError(404, 'not_found', 'That paper does not exist. It may have been deleted.');

  function existing(id) {
    const exam = find(id);
    if (!exam) throw missing();
    return exam;
  }

  function editable(id) {
    const exam = existing(id);
    if (builtins.has(id)) {
      throw new HttpError(403, 'builtin', 'Starter papers cannot be changed or deleted. Make a copy and edit that.');
    }
    return exam;
  }

  async function valid(ctx) {
    const { exam, errors } = validateExam(await ctx.json());
    if (errors.length) {
      const more = errors.length === 1 ? 'one thing needs' : `${errors.length} things need`;
      throw new HttpError(400, 'invalid_exam', `The paper was not saved: ${more} fixing.`, { fields: errors });
    }
    return exam;
  }

  async function keep(id, exam) {
    const next = { ...exam, id };
    await store.writeJson(`exams/${id}.json`, next);
    own.set(id, next);
    return forTeacher(next);
  }

  const newId = () => `x-${crypto.randomBytes(8).toString('hex')}`;
  const teacher = (method, url, handler) => router.route(method, url, (ctx) => {
    auth.requireTeacher(ctx);
    return handler(ctx);
  });

  router.route('GET', '/api/practice', () => [...builtins.values(), ...own.values()]
    .filter((e) => e.practice).sort(byTitle).map(summary));
  router.route('GET', '/api/practice/:id', (ctx) => {
    const exam = find(ctx.params.id);
    if (!exam || !exam.practice) throw new HttpError(404, 'not_found', 'That practice paper does not exist.');
    return exam;
  });

  teacher('GET', '/api/teacher/exams', () => listExams());
  teacher('POST', '/api/teacher/exams', async (ctx) => keep(newId(), await valid(ctx)));
  teacher('GET', '/api/teacher/exams/:id', (ctx) => forTeacher(existing(ctx.params.id)));
  teacher('PUT', '/api/teacher/exams/:id', async (ctx) => {
    editable(ctx.params.id);
    const exam = await valid(ctx);
    return keep(editable(ctx.params.id).id, exam); // checked again: it may have been deleted meanwhile
  });
  teacher('DELETE', '/api/teacher/exams/:id', async (ctx) => {
    const { id } = editable(ctx.params.id);
    own.delete(id);
    await store.remove(`exams/${id}.json`);
    return { ok: true };
  });
  teacher('POST', '/api/teacher/exams/:id/duplicate', (ctx) => {
    const exam = getExam(existing(ctx.params.id).id);
    exam.title = `${exam.title.slice(0, LIMITS.title - 10)} (copy)`.toWellFormed();
    // The practice page is public and shows the answers, so a copy goes there only when the teacher says so.
    exam.practice = false;
    return keep(newId(), exam);
  });

  return { getExam, listExams };
}

module.exports = { register, validateExam };

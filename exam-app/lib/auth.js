'use strict';
/*
 * Teacher sign-in: one password for the school, cookie sessions.
 *
 * data/auth.json              {salt, hash, source:"env"|"generated"|"chosen"}  scrypt, never the password itself
 * With no password yet, nobody can sign in until one is chosen on the server computer (lib/setup.js).
 * data/teacher-sessions.json  {salt, list:[{hash, createdAt, lastSeen}]}  SHA-256 of each cookie token
 * Sessions belong to the salt of the password they were opened with, so changing the password signs everyone out.
 */
const crypto = require('crypto');
const { HttpError } = require('./http');

const COOKIE = 'exam_room_teacher';
const DEVICE = 'exam_room_device';
const HEADER = 'exam-room';
const MINUTE = 60 * 1000;
const IDLE_LIMIT = 12 * 60 * MINUTE;
const AGE_LIMIT = 7 * 24 * 60 * MINUTE;
const LOGIN_WINDOW = 5 * MINUTE;
const LOGIN_FAILURES = 10;
const MAX_SESSIONS = 200;
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEY_LENGTH = 32;
const PASSWORD_LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');
// The same password typed on two keyboards can arrive as different code points.
const normalise = (password) => password.normalize('NFKC');

function derive(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(normalise(password), Buffer.from(salt, 'hex'), KEY_LENGTH, SCRYPT,
      (err, key) => (err ? reject(err) : resolve(key)));
  });
}

function deriveSync(password, salt) {
  return crypto.scryptSync(normalise(password), Buffer.from(salt, 'hex'), KEY_LENGTH, SCRYPT);
}

function sameKey(key, hex) {
  const other = Buffer.from(hex, 'hex');
  return key.length === other.length && crypto.timingSafeEqual(key, other);
}

function makePassword() {
  const group = () => Array.from({ length: 4 }, () => PASSWORD_LETTERS[crypto.randomInt(PASSWORD_LETTERS.length)]).join('');
  return `${group()}-${group()}-${group()}`;
}

function makeRecord(password, source) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, hash: deriveSync(password, salt).toString('hex'), source };
}

const isRecord = (r) => !!r && /^[0-9a-f]{32}$/.test(r.salt) && /^[0-9a-f]{64}$/.test(r.hash);

function loadPassword(store, config) {
  const reset = config.resetPassword || process.argv.slice(2).includes('--reset-password');
  let record = store.readJson('auth.json', null);
  if (!isRecord(record)) record = null;

  if (config.teacherPassword) {
    const password = String(config.teacherPassword);
    if (reset) console.log('The teacher password is set by TEACHER_PASSWORD. Change it there; nothing was reset.');
    if (record && sameKey(deriveSync(password, record.salt), record.hash)) return record;
    record = makeRecord(password, 'env');
  } else {
    if (!reset) return record;
    const password = makePassword();
    record = makeRecord(password, 'generated');
    console.log(`\nTeacher password: ${password}\nWrite it down: it is not shown again. To get a new one, run: node server.js --reset-password\n`);
  }
  store.writeJson('auth.json', record);
  return record;
}

let latest = null; // for callers that use the module instead of the object register() returns

function register(router, { store, config = {} }) {
  const now = config.now || Date.now;
  let record = loadPassword(store, config);
  const sessions = new Map(); // token hash -> {createdAt, lastSeen}
  const failures = new Map(); // ip -> [time]

  const alive = (s, t) => t - s.lastSeen < IDLE_LIMIT && t - s.createdAt < AGE_LIMIT;

  const saved = store.readJson('teacher-sessions.json', null);
  if (saved && record && saved.salt === record.salt && Array.isArray(saved.list)) {
    for (const s of saved.list) {
      if (s && /^[0-9a-f]{64}$/.test(s.hash) && alive(s, now())) {
        sessions.set(s.hash, { createdAt: s.createdAt, lastSeen: s.lastSeen });
      }
    }
  }

  function save() {
    const list = [...sessions].map(([hash, s]) => ({ hash, ...s }));
    return store.writeJson('teacher-sessions.json', { salt: record.salt, list });
  }

  function tokenHash(ctx) {
    const token = ctx.cookies[COOKIE];
    return typeof token === 'string' && token.length < 200 ? sha256(token) : null;
  }

  function requireHeader(ctx) {
    if (ctx.req.headers['x-requested-with'] !== HEADER) {
      throw new HttpError(403, 'bad_request_source', 'This request did not come from the teacher page. Reload the page and try again.');
    }
  }

  const setupNeeded = (status) => new HttpError(status, 'setup_needed',
    'Nobody has chosen a teacher password yet. Do that on the computer that runs Exam Room.');

  function requireTeacher(ctx) {
    if (!record) throw setupNeeded(401);
    const hash = tokenHash(ctx);
    const session = hash && sessions.get(hash);
    const t = now();
    if (session && !alive(session, t)) {
      sessions.delete(hash);
      save();
    }
    if (!session || !alive(session, t)) throw new HttpError(401, 'login_required', 'Please sign in.');
    if (ctx.req.method !== 'GET' && ctx.req.method !== 'HEAD') requireHeader(ctx);
    if (t - session.lastSeen > 5 * MINUTE) {
      session.lastSeen = t;
      save();
    }
  }

  // A browser that has signed in before has its own count of wrong passwords, so a class that shares an address with the
  // teacher cannot use up the teacher's attempts by guessing. A new password makes the marks of old devices worthless.
  const signDevice = (id) => crypto.createHmac('sha256', record.hash).update(`device:${id}`).digest('base64url');
  function guesser(ctx) {
    const [id, mark] = String(ctx.cookies[DEVICE] || '').split('.');
    if (id && mark && mark.length === 43) {
      const [a, b] = [Buffer.from(mark), Buffer.from(signDevice(id))];
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) return `device ${id}`;
    }
    return ctx.ip;
  }

  function recentFailures(ip, t) {
    const list = (failures.get(ip) || []).filter((x) => t - x < LOGIN_WINDOW);
    if (list.length) failures.set(ip, list); else failures.delete(ip);
    return list;
  }

  router.route('POST', '/api/teacher/login', async (ctx) => {
    requireHeader(ctx);
    const { password } = await ctx.json(10 * 1024);
    if (!record) throw setupNeeded(409);
    if (typeof password !== 'string' || !password) throw new HttpError(400, 'password_missing', 'Enter the teacher password.');
    const who = await checkPassword(ctx, password);
    await openSession(ctx, who);
    return { ok: true };
  });

  /** Throws unless this is the teacher password. Wrong guesses are counted. */
  async function checkPassword(ctx, password) {
    const t = now();
    const who = guesser(ctx);
    const recent = recentFailures(who, t);
    if (recent.length >= LOGIN_FAILURES) {
      const wait = Math.max(1, Math.ceil((recent[0] + LOGIN_WINDOW - t) / 1000));
      ctx.res.setHeader('Retry-After', String(wait));
      const minutes = Math.ceil(wait / 60);
      throw new HttpError(429, 'too_many_attempts', `Too many wrong passwords. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`);
    }
    // Counted before the slow check, so sending many guesses at once does not get around the limit.
    failures.set(who, [...recent, t]);
    const asked = record;
    if (!sameKey(await derive(password, asked.salt), asked.hash) || asked !== record) {
      if (failures.size > 5000) for (const ip of [...failures.keys()]) recentFailures(ip, t);
      throw new HttpError(401, 'bad_password', 'That password is not right.');
    }
    failures.delete(who);
    return who;
  }

  async function openSession(ctx, who = ctx.ip) {
    const t = now();
    for (const [hash, s] of sessions) if (!alive(s, t)) sessions.delete(hash);
    sessions.delete(tokenHash(ctx));
    while (sessions.size >= MAX_SESSIONS) sessions.delete(sessions.keys().next().value);
    const token = crypto.randomBytes(32).toString('base64url');
    sessions.set(sha256(token), { createdAt: t, lastSeen: t });
    await save().catch(() => {}); // a full disk must not keep the teacher out: only a restart would sign them out
    // No Max-Age: closing the browser on a shared computer signs the teacher out.
    ctx.setCookie(COOKIE, token, { httpOnly: true, sameSite: 'Strict' });
    if (who === ctx.ip) {
      const id = crypto.randomBytes(12).toString('base64url');
      ctx.setCookie(DEVICE, `${id}.${signDevice(id)}`, { httpOnly: true, sameSite: 'Strict', path: '/api/teacher/login', maxAge: 180 * 24 * 3600 });
    }
  }

  /** Replaces the password, signs everybody out, and signs this browser in. */
  async function setPassword(ctx, password) {
    const next = makeRecord(password, 'chosen');
    await store.writeJson('auth.json', next);
    record = next;
    sessions.clear();
    await openSession(ctx);
  }

  router.route('POST', '/api/teacher/logout', async (ctx) => {
    requireHeader(ctx);
    if (sessions.delete(tokenHash(ctx))) await save();
    ctx.setCookie(COOKIE, '', { httpOnly: true, sameSite: 'Strict', maxAge: 0 });
    return { ok: true };
  });

  /* Signs out every browser, for a lost device or a password somebody saw being typed. */
  router.route('POST', '/api/teacher/logout-all', async (ctx) => {
    requireTeacher(ctx);
    sessions.clear();
    await save();
    ctx.setCookie(COOKIE, '', { httpOnly: true, sameSite: 'Strict', maxAge: 0 });
    return { ok: true };
  });

  router.route('GET', '/api/teacher/me', (ctx) => {
    requireTeacher(ctx);
    const urls = typeof config.joinUrls === 'function' ? config.joinUrls() : config.joinUrls;
    return { ok: true, joinUrls: urls || [] };
  });

  latest = {
    requireTeacher, requireHeader, checkPassword, setPassword,
    hasPassword: () => Boolean(record),
    fixedPassword: () => Boolean(config.teacherPassword),
  };
  return latest;
}

function requireTeacher(ctx) {
  if (!latest) throw new HttpError(401, 'login_required', 'Please sign in.');
  latest.requireTeacher(ctx);
}

module.exports = { register, requireTeacher };

'use strict';
/*
 * Choosing the teacher password the first time, and changing it later.
 *
 * data/setup.json     {key}  exists only until a password is chosen
 *
 * Choosing the first password needs three things together: a connection from this computer, a page opened at a name for
 * this computer (so another web site cannot do it through the teacher's browser), and the one-time key from the link
 * that the server opens or prints. The key also covers a web server on the same computer that passes requests on from
 * the network, because those look as if they came from here.
 */
const crypto = require('crypto');
const os = require('os');
const { HttpError } = require('./http');
const { here } = require('./access');

const MIN_LENGTH = 10;
const MAX_LENGTH = 200;
// The first things a student would try. They may be part of a password, but they do not count towards it.
const GUESSABLE = ['examroom', 'password', 'passcode', 'passwort', 'motdepasse', 'contrasena', 'classroom', 'secondary', 'international',
  'baccalaureate', 'teachers', 'teacher', 'students', 'student', 'language', 'academy', 'college', 'english', 'spanish', 'american', 'british',
  'welcome', 'letmein', 'iloveyou', 'sunshine', 'football', 'princess', 'dragon', 'monkey', 'qwertyuiop', 'qwerty', 'azerty', 'asdfgh', 'zxcvbn',
  'abcdefgh', 'abcdef', 'abcd', 'abc', 'school', 'arabic', 'french', 'german', 'primary', 'middle', 'high', 'exams', 'exam', 'mocks', 'mock', 'class', 'admin',
  'staff', 'login', 'secret', 'year', 'test', 'pass', 'room', 'the', 'of', 'ib', 'dp',
  '\u0645\u062f\u0631\u0633\u0629', '\u0645\u0639\u0644\u0645', '\u0627\u0645\u062a\u062d\u0627\u0646'];
const GUESSABLE_NUMBERS = /(?:19|20)\d\d|0?123456789\d*|0?12345\d*|1234|123|987654\d*|(\d)\1{2,}/g;

const digest = (s) => crypto.createHash('sha256').update(String(s)).digest();
const loopback = (ip) => ip === '::1' || /^127\./.test(ip);
const plainIp = (ip) => String(ip || '').replace(/^::ffff:/, '');

/** True when it was made here and the page was opened at an address that means this computer. */
function atThisComputer(ctx) {
  if (!here(ctx)) return false;
  const { origin } = ctx.req.headers;
  let host;
  try {
    const url = new URL(`http://${ctx.req.headers.host}`);
    if (origin !== undefined && origin !== url.origin) return false; // sent by a page from somewhere else
    host = url.hostname.replace(/^\[|\]$/g, '');
  } catch { return false; }
  return host === 'localhost' || loopback(host) || host === plainIp(ctx.req.socket.localAddress);
}

function passwordProblem(password) {
  if (typeof password !== 'string' || !password.trim()) return 'Enter a password.';
  if (password !== password.trim()) return 'Leave out the space at the start or end.';
  if ([...password].length < MIN_LENGTH) return `Use at least ${MIN_LENGTH} characters. Three unrelated words are easy to remember and hard to guess.`;
  if (password.length > MAX_LENGTH) return `Use at most ${MAX_LENGTH} characters.`;
  // What is left once the parts anybody would try are taken out. One word with a year after it, such as the name of
  // the school, is not enough.
  let rest = password.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  const plain = rest.replace(/[@4]/g, 'a').replace(/0/g, 'o').replace(/[1!]/g, 'i').replace(/3/g, 'e').replace(/[$5]/g, 's');
  if (GUESSABLE.some((w) => w.length > 5 && plain.includes(w) && !rest.includes(w))) rest = plain;
  rest = rest.replace(GUESSABLE_NUMBERS, ' ');
  const known = [...GUESSABLE, ...os.hostname().toLowerCase().split(/[^a-z]+/)];
  for (const word of known) if (word.length > 4) rest = rest.split(word).join(' ');
  rest = rest.replace(/\p{L}+/gu, (w) => (known.includes(w) ? ' ' : w)); // short ones only when they stand alone
  const chunks = rest.match(/\p{L}+|\p{N}+/gu) || [];
  const words = chunks.filter((c) => /\p{L}/u.test(c));
  const size = chunks.join('').length;
  if (words.length < 2 && !(words.length === 1 && [...words[0]].length >= 16) || size < 6 || new Set(chunks.join('')).size < 5) {
    return 'That is easy to guess. The school name, a subject, a year or one word with a number after it are the first things people try. Use three unrelated words, for example.';
  }
  return '';
}

function register(router, { store, auth, config }) {
  let key = '';
  if (!auth.hasPassword()) {
    const saved = store.readJson('setup.json', null);
    key = saved && /^[\w-]{20,}$/.test(saved.key) ? saved.key : crypto.randomBytes(18).toString('base64url');
    if (!saved || saved.key !== key) store.writeJson('setup.json', { key });
  } else if (store.readJson('setup.json', null)) store.remove('setup.json');

  // ----- the first password -----

  let busy = false;

  router.route('GET', '/api/setup', (ctx) => ({ needed: !auth.hasPassword(), here: atThisComputer(ctx) }));

  router.route('POST', '/api/setup', async (ctx) => {
    auth.requireHeader(ctx);
    if (!atThisComputer(ctx)) {
      throw new HttpError(403, 'not_here', 'The first password can only be chosen on the computer that runs Exam Room.');
    }
    const body = await ctx.json(10 * 1024);
    const check = () => {
      if (auth.hasPassword()) throw new HttpError(409, 'already_set', 'A teacher password has already been chosen. Sign in with it.');
    };
    check();
    if (typeof body.key !== 'string' || !crypto.timingSafeEqual(digest(body.key), digest(key))) {
      throw new HttpError(403, 'bad_key', 'This link is not the right one. Use the link shown in the Exam Room window.');
    }
    const problem = passwordProblem(body.password);
    if (problem) throw new HttpError(400, 'weak_password', problem);
    if (busy) throw new HttpError(409, 'already_set', 'A teacher password is already being saved.');
    busy = true;
    try { await auth.setPassword(ctx, body.password); } finally { busy = false; }
    store.remove('setup.json');
    return { ok: true };
  });

  router.route('POST', '/api/teacher/password', async (ctx) => {
    auth.requireTeacher(ctx);
    if (auth.fixedPassword()) {
      throw new HttpError(409, 'fixed_password', 'The password is set with TEACHER_PASSWORD on the server computer. Change it there.');
    }
    const body = await ctx.json(10 * 1024);
    if (typeof body.current !== 'string' || !body.current) throw new HttpError(400, 'password_missing', 'Enter the password you use now.');
    const problem = passwordProblem(body.password);
    if (problem) throw new HttpError(400, 'weak_password', problem);
    try { await auth.checkPassword(ctx, body.current); } catch (err) {
      // 401 would make the teacher page ask for a new sign-in.
      if (err instanceof HttpError && err.status === 401) throw new HttpError(403, 'bad_password', 'The password you use now is not right.');
      throw err;
    }
    await auth.setPassword(ctx, body.password);
    return { ok: true };
  });

  // Lets a second start find the copy that is already running, and nothing more.
  router.route('GET', '/api/check', () => ({ app: 'exam-room', id: config.instance }));

  return { setupKey: () => (auth.hasPassword() ? '' : key), atThisComputer };
}

module.exports = { register, passwordProblem };

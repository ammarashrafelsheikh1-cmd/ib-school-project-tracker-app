'use strict';
/*
 * Who may ask for what, before any route runs.
 *
 * - The address in the browser has to be one this server is known by. This stops a web site that points its own name at
 *   this computer (DNS rebinding) from reading pages here.
 * - A request that changes something has to come from our own pages, not from another site.
 * - The teacher pages can be limited to the computer that runs the server (teacherLocalOnly).
 *
 * data/access.json {teacherLocalOnly}, unless TEACHER_LOCAL_ONLY fixes it.
 */
const os = require('os');
const { HttpError } = require('./http');

const LOCAL_NAME = /(^|\.)(localhost|local|lan|home|internal|localdomain|home\.arpa)$/;
const FORWARDED = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-real-ip', 'via'];

const plainIp = (ip) => String(ip || '').replace(/^::ffff:/, '');
const isIp = (name) => /^\d+\.\d+\.\d+\.\d+$/.test(name) || name.startsWith('[');
function parse(url) { try { return new URL(url); } catch { return null; } }

/** True when the connection was made on this computer itself. Decided by the connection; headers can only make it false. */
function here(ctx) {
  const { socket, headers } = ctx.req;
  const from = plainIp(socket.remoteAddress);
  const local = from === '::1' || /^127\./.test(from) || (from !== '' && from === plainIp(socket.localAddress));
  return local && !FORWARDED.some((h) => headers[h] !== undefined);
}

/* teacherLocalOnly: true or false fixes the setting; undefined leaves it to the teacher. publicUrl: "https://exams.school.example" */
function createAccess({ store, joinUrls = () => [], publicUrl = '', allowedHosts = [], teacherLocalOnly }) {
  const fixed = typeof teacherLocalOnly === 'boolean';
  let localOnly = fixed ? teacherLocalOnly : (store.readJson('access.json', null) || {}).teacherLocalOnly === true;
  const own = parse(publicUrl);
  const names = new Set([...allowedHosts.map((h) => String(h).trim().toLowerCase()).filter(Boolean), os.hostname().toLowerCase()]);
  if (own) names.add(own.hostname);

  function known(name) {
    if (isIp(name) || !name.includes('.') || LOCAL_NAME.test(name) || names.has(name)) return true;
    return joinUrls().some((u) => (parse(u) || {}).hostname === name);
  }

  function sameSite(ctx) {
    const { origin, host } = ctx.req.headers;
    const site = ctx.req.headers['sec-fetch-site'];
    if (site === 'cross-site' || site === 'same-site') return false;
    if (origin === undefined || site === 'same-origin') return true;
    // Some browsers hide the origin. Another site cannot send these headers without our permission, which it never gets.
    if (origin === 'null') return ctx.req.headers['x-requested-with'] === 'exam-room' || ctx.req.headers['x-sit-token'] !== undefined;
    const from = parse(origin);
    if (!from) return false;
    if (own && from.origin === own.origin) return true;
    const to = parse(`${from.protocol}//${host}`);
    return Boolean(to) && to.host === from.host;
  }

  const isTeacher = (parts) => parts[0] === 'teacher' || parts[0] === 'teacher.html' || (parts[0] === 'api' && parts[1] === 'teacher');

  /** Runs before every route. parts: the decoded path, split at "/". */
  function check(ctx, parts) {
    const { host } = ctx.req.headers;
    const asked = host === undefined ? null : parse(`http://${host}`);
    if (host !== undefined && (!asked || !known(asked.hostname.replace(/\.$/, '')))) {
      throw new HttpError(421, 'unknown_host', 'Exam Room does not know this web address. Open it with the address shown on the server computer, or add this name with ALLOWED_HOSTS there.');
    }
    const reads = ctx.req.method === 'GET' || ctx.req.method === 'HEAD';
    if (reads ? parts[0] === 'api' && ctx.req.headers['sec-fetch-site'] === 'cross-site' : !sameSite(ctx)) {
      throw new HttpError(403, 'other_site', 'This request came from another web site. Open Exam Room itself and try again.');
    }
    if (localOnly && isTeacher(parts) && !here(ctx)) {
      const message = 'The teacher pages can only be opened on the computer that runs Exam Room.';
      if (parts[0] !== 'api') { ctx.send(message, { status: 403, headers: { 'Cache-Control': 'no-store' } }); return; }
      throw new HttpError(403, 'teacher_local_only', message);
    }
  }

  function register(router, auth) {
    const state = (ctx) => ({ teacherLocalOnly: localOnly, fixed, here: here(ctx) });
    router.route('GET', '/api/teacher/access', (ctx) => {
      auth.requireTeacher(ctx);
      return state(ctx);
    });
    router.route('PUT', '/api/teacher/access', async (ctx) => {
      auth.requireTeacher(ctx);
      const body = await ctx.json(1024);
      if (typeof body.teacherLocalOnly !== 'boolean') throw new HttpError(400, 'bad_value', 'teacherLocalOnly must be true or false.');
      if (fixed) throw new HttpError(409, 'fixed_setting', 'This is set with TEACHER_LOCAL_ONLY on the server computer. Change it there.');
      if (!here(ctx)) throw new HttpError(403, 'not_here', 'This can only be changed on the computer that runs Exam Room.');
      await store.writeJson('access.json', { teacherLocalOnly: body.teacherLocalOnly });
      localOnly = body.teacherLocalOnly;
      return state(ctx);
    });
  }

  return { check, register, teacherLocalOnly: () => localOnly };
}

module.exports = { createAccess, here };

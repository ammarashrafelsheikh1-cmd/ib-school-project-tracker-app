'use strict';
/*
 * Small HTTP layer: router, request context, static files, security headers.
 *
 * Handler: async (ctx) => value. The value is sent as JSON; undefined is sent as {ok:true}.
 * ctx.send(body, {status, type, headers}) sends a string or Buffer instead (body null = no body).
 * ctx.query and ctx.cookies are plain objects. ctx.json() of an empty body is {}.
 * ctx.setCookie opts: maxAge (seconds), path, httpOnly, sameSite, secure.
 */
const fs = require('fs');
const path = require('path');

// Everything comes from this server: no inline code or styles, no framing, and no form can send a page's content away.
const CSP = ["default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' data: blob:", "media-src 'self' blob:",
  "connect-src 'self'", "font-src 'self'", "manifest-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"].join('; ');
const JSON_LIMIT = 2 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

class HttpError extends Error {
  constructor(status, code, message, extra) {
    super(message || code);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

function setSecurityHeaders(res) {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  // Not "no-referrer": some browsers then hide the origin of our own requests too.
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
}

function parseCookies(header) {
  const out = Object.create(null);
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const name = part.slice(0, i).trim();
    let value = part.slice(i + 1).trim();
    if (value.length > 1 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    try { value = decodeURIComponent(value); } catch { /* keep the raw text */ }
    if (!(name in out)) out[name] = value;
  }
  return out;
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const tooLarge = () => new HttpError(413, 'too_large', 'That is too large to send.');
    // An unread body is drained by Node once the response has been sent.
    if (Number(req.headers['content-length']) > limit) return reject(tooLarge());
    const chunks = [];
    let size = 0;
    const done = (err) => {
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('close', onAbort);
      if (err) reject(err); else resolve(Buffer.concat(chunks, size));
    };
    const onData = (chunk) => {
      size += chunk.length;
      if (size > limit) done(tooLarge()); else chunks.push(chunk);
    };
    const onEnd = () => done();
    const onAbort = () => done(new HttpError(400, 'aborted', 'The request was cut off.'));
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('close', onAbort);
    req.on('error', () => {}); // a dropped connection also emits 'close'
    if (req.destroyed && !req.readableEnded) onAbort();
  });
}

function splitUrl(url) {
  const q = url.indexOf('?');
  return q < 0 ? [url, ''] : [url.slice(0, q), url.slice(q + 1)];
}

function createContext(req, res) {
  let statusCode = 200;
  let body = null;
  const ctx = {
    req,
    res,
    params: {},
    query: {},
    cookies: parseCookies(req.headers.cookie),
    ip: String(req.socket.remoteAddress || '').replace(/^::ffff:/, ''),
    get sent() { return res.headersSent || res.writableEnded; },
    status(n) { statusCode = n; return ctx; },
    async raw(limit = JSON_LIMIT) {
      if (!body) body = readBody(req, limit);
      return body;
    },
    async json(limit = JSON_LIMIT) {
      const text = (await ctx.raw(limit)).toString('utf8').replace(/^\uFEFF/, '');
      if (!text.trim()) return {};
      let value;
      try { value = JSON.parse(text); } catch {
        throw new HttpError(400, 'bad_json', 'The request was not valid JSON.');
      }
      if (value === null || typeof value !== 'object') {
        throw new HttpError(400, 'bad_json', 'The request must be a JSON object.');
      }
      return value;
    },
    setCookie(name, value, opts = {}) {
      let c = `${name}=${encodeURIComponent(value)}; Path=${opts.path || '/'}`;
      if (opts.maxAge !== undefined) c += `; Max-Age=${Math.floor(opts.maxAge)}`;
      if (opts.httpOnly !== false) c += '; HttpOnly';
      c += `; SameSite=${opts.sameSite || 'Strict'}`;
      if (opts.secure) c += '; Secure';
      res.appendHeader('Set-Cookie', c);
    },
    send(data, { status, type, headers } = {}) {
      if (ctx.sent) return;
      for (const [k, v] of Object.entries(headers || {})) res.setHeader(k, v);
      if (type) res.setHeader('Content-Type', type);
      res.statusCode = status || statusCode;
      if (data === null || data === undefined) {
        if (res.statusCode !== 204 && res.statusCode !== 304) res.setHeader('Content-Length', 0);
        res.end();
        return;
      }
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
      if (!res.hasHeader('Content-Type')) res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Length', buf.length);
      if (req.method === 'HEAD') res.end(); else res.end(buf);
    },
    sendJson(value, status) {
      if (!res.hasHeader('Cache-Control')) res.setHeader('Cache-Control', 'no-store');
      ctx.send(JSON.stringify(value === undefined ? { ok: true } : value), { status, type: MIME['.json'] });
    },
  };
  return ctx;
}

/* check(ctx, segments) runs before every route and may throw or answer (lib/access.js). */
function createRouter({ check = () => {} } = {}) {
  const routes = [];

  function route(method, pattern, handler) {
    routes.push({ method: method.toUpperCase(), parts: pattern.split('/').slice(1), handler });
  }

  // A trailing "*" part matches the rest of the path, given to the handler as params.rest (an array).
  function match(parts, segments) {
    const params = Object.create(null);
    for (let i = 0; i < parts.length; i++) {
      if (parts[i] === '*') {
        params.rest = segments.slice(i);
        return params.rest.length ? params : null;
      }
      if (i >= segments.length) return null;
      if (parts[i][0] === ':') {
        if (!segments[i]) return null;
        params[parts[i].slice(1)] = segments[i];
      } else if (parts[i] !== segments[i]) return null;
    }
    return parts.length === segments.length ? params : null;
  }

  async function dispatch(ctx) {
    const { req, res } = ctx;
    const [pathname, search] = splitUrl(req.url);
    if (pathname[0] !== '/') throw new HttpError(400, 'bad_url', 'That address is not valid.');
    let segments;
    try { segments = pathname.slice(1).split('/').map(decodeURIComponent); } catch {
      throw new HttpError(400, 'bad_url', 'That address is not valid.');
    }
    check(ctx, segments);
    if (ctx.sent) return;
    ctx.query = Object.fromEntries(new URLSearchParams(search));
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    const allowed = new Set();
    for (const r of routes) {
      const params = match(r.parts, segments);
      if (!params) continue;
      if (r.method !== method) {
        allowed.add(r.method);
        if (r.method === 'GET') allowed.add('HEAD');
        continue;
      }
      ctx.params = params;
      const value = await r.handler(ctx);
      if (!ctx.sent) ctx.sendJson(value);
      return;
    }
    if (allowed.size) {
      res.setHeader('Allow', [...allowed].join(', '));
      throw new HttpError(405, 'method_not_allowed', 'That action is not available here.');
    }
    throw new HttpError(404, 'not_found', 'Not found.');
  }

  async function handle(req, res) {
    setSecurityHeaders(res);
    const ctx = createContext(req, res);
    try {
      await dispatch(ctx);
    } catch (err) {
      if (ctx.sent) {
        if (!res.writableEnded) res.destroy();
        if (!(err instanceof HttpError)) console.error(err);
        return;
      }
      res.removeHeader('Content-Length');
      if (err instanceof HttpError) {
        ctx.sendJson({ ...err.extra, error: err.message, code: err.code }, err.status);
      } else {
        console.error(`${req.method} ${splitUrl(req.url)[0]} failed:`, err);
        ctx.sendJson({ error: 'Something went wrong on the server.', code: 'server_error' }, 500);
      }
    }
  }

  return { route, handle };
}

/* serveStatic(dir) → async (ctx, segments): sends dir/<segments>, or throws a 404. Segments are already decoded. */
function serveStatic(dir) {
  const root = path.resolve(dir);
  return async function send(ctx, segments) {
    const missing = () => new HttpError(404, 'not_found', 'Not found.');
    const safe = segments.length > 0 && segments.every((s) => s && s[0] !== '.' && !/[\\/:\0]/.test(s));
    if (!safe) throw missing();
    const file = path.join(root, ...segments);
    const type = MIME[path.extname(file).toLowerCase()];
    if (!type) throw missing();
    let handle;
    try {
      handle = await fs.promises.open(file, 'r');
      const stat = await handle.stat();
      if (!stat.isFile()) throw missing();
      const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
      const headers = { 'Cache-Control': 'no-cache', ETag: etag };
      const seen = String(ctx.req.headers['if-none-match'] || '').split(',').map((t) => t.trim().replace(/^W\//, ''));
      if (seen.includes(etag)) return ctx.send(null, { status: 304, headers });
      ctx.send(await handle.readFile(), { type, headers });
    } catch (err) {
      if (['ENOENT', 'ENOTDIR', 'EISDIR', 'ENAMETOOLONG'].includes(err.code)) throw missing();
      throw err;
    } finally {
      if (handle) await handle.close();
    }
  };
}

module.exports = { createRouter, HttpError, serveStatic, MIME };

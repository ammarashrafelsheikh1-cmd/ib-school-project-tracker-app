'use strict';
/* Pictures for papers, stored as data/media/<32 hex digits>.<type>. The type comes from the bytes, not the request. */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { HttpError } = require('./http');

const MAX_BYTES = 5 * 1024 * 1024;
const NAME = /^[0-9a-f]{32}\.(png|jpg|webp|gif)$/;
const TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

function sniff(buf) {
  const ascii = (from, to) => buf.toString('latin1', from, to);
  if (buf.length < 16) return null;
  if (ascii(0, 8) === '\x89PNG\r\n\x1a\n') return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  if (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a') return 'gif';
  return null;
}

function register(router, { store, auth }) {
  const dir = path.join(store.dir, 'media');

  router.route('POST', '/api/teacher/media', async (ctx) => {
    auth.requireTeacher(ctx);
    let body;
    try { body = await ctx.raw(MAX_BYTES); } catch (err) {
      if (err.status === 413) throw new HttpError(413, 'too_large', 'That picture is too large. The limit is 5 MB.');
      throw err;
    }
    const type = sniff(body);
    if (!type) throw new HttpError(415, 'not_an_image', 'That file is not a picture we can use. Use PNG, JPEG, WebP or GIF.');
    const name = `${crypto.randomBytes(16).toString('hex')}.${type}`;
    const tmp = path.join(dir, `.${name}.tmp`);
    await fs.promises.mkdir(dir, { recursive: true });
    try {
      await fs.promises.writeFile(tmp, body, { mode: 0o600, flush: true });
      await fs.promises.rename(tmp, path.join(dir, name));
    } catch (err) {
      await fs.promises.rm(tmp, { force: true }).catch(() => {});
      throw err;
    }
    return { url: `/media/${name}` };
  });

  router.route('GET', '/media/:name', async (ctx) => {
    const missing = () => new HttpError(404, 'not_found', 'Not found.');
    const match = NAME.exec(ctx.params.name);
    if (!match) throw missing();
    let body;
    try { body = await fs.promises.readFile(path.join(dir, match[0])); } catch (err) {
      if (err.code === 'ENOENT') throw missing();
      throw err;
    }
    ctx.send(body, {
      type: TYPES[match[1]],
      headers: {
        'Cache-Control': 'public, max-age=31536000, immutable', // a name never gets new contents
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  });
}

module.exports = { register };

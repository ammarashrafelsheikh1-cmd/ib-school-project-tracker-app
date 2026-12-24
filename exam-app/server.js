'use strict';
const http = require('http');
const os = require('os');
const path = require('path');
const { createRouter, serveStatic, HttpError } = require('./lib/http');
const { createStore } = require('./lib/store');

/* Addresses other devices on the school network can use, most likely one first. */
function lanUrls(host, port) {
  const suffix = port === 80 ? '' : `:${port}`;
  if (host && host !== '0.0.0.0' && host !== '::') {
    return [`http://${host.includes(':') ? `[${host}]` : host}${suffix}`];
  }
  const found = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      const virtual = /docker|veth|virbr|vbox|vmnet|vmware|virtual|wsl|br-|tun|utun|tailscale/i.test(name);
      found.push({ url: `http://${a.address}${suffix}`, rank: virtual ? 1 : 0 });
    }
  }
  found.sort((a, b) => a.rank - b.rank);
  return found.length ? found.map((f) => f.url) : [`http://localhost${suffix}`];
}

function createApp({
  dataDir = path.join(__dirname, 'data'),
  builtinDir = path.join(__dirname, 'exams'),
  publicDir = path.join(__dirname, 'public'),
  teacherPassword,
  now = Date.now,
  host = '',
  limits,
} = {}) {
  const store = createStore(dataDir);
  const router = createRouter();
  const server = http.createServer(router.handle);
  // Longer than the 5 second sync interval, so a device keeps one connection for the whole exam.
  server.keepAliveTimeout = 65000;
  // A device that starts a request and never finishes it is cut off.
  server.headersTimeout = 20000;
  server.requestTimeout = 120000;

  const joinUrls = () => {
    const address = server.address();
    return lanUrls(host, address && address.port ? address.port : 8080);
  };
  const config = { teacherPassword, now, joinUrls };

  const auth = require('./lib/auth');
  const authApi = { ...auth, ...auth.register(router, { store, config }) };
  const exams = require('./lib/exams').register(router, { store, auth: authApi, builtinDir });
  const media = require('./lib/media').register(router, { store, auth: authApi });
  const sessions = require('./lib/sessions').register(router, { store, auth: authApi, exams, now, limits });

  const sendFile = serveStatic(publicDir);
  const pages = { '/': 'index.html', '/practice': 'practice.html', '/teacher': 'teacher.html' };
  for (const [url, file] of Object.entries(pages)) {
    router.route('GET', url, (ctx) => sendFile(ctx, [file]));
    router.route('GET', `/${file}`, (ctx) => sendFile(ctx, [file]));
    if (url !== '/') router.route('GET', `${url}/`, (ctx) => ctx.send(null, { status: 308, headers: { Location: url } }));
  }
  // The home-screen icon and its description, for tablets.
  for (const file of ['icon.png', 'app.webmanifest']) router.route('GET', `/${file}`, (ctx) => sendFile(ctx, [file]));
  for (const dir of ['js', 'css']) {
    router.route('GET', `/${dir}/*`, (ctx) => sendFile(ctx, [dir, ...ctx.params.rest]));
  }
  router.route('GET', '/favicon.ico', async (ctx) => {
    try { await sendFile(ctx, ['favicon.ico']); } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      ctx.send(null, { status: 204 });
    }
  });

  let closing;
  /* Finishes requests in progress, then waits until every queued write is on disk. */
  function close() {
    if (!closing) {
      closing = (async () => {
        if (server.listening) {
          const force = setTimeout(() => server.closeAllConnections(), 3000);
          await new Promise((resolve) => {
            server.close(resolve);
            server.closeIdleConnections();
          });
          clearTimeout(force);
        }
        for (const part of [sessions, media, exams, authApi]) {
          if (part && typeof part.close === 'function') await part.close();
        }
        await store.flush();
      })();
    }
    return closing;
  }

  return { server, close, store, joinUrls };
}

function main() {
  const port = process.env.PORT === undefined || process.env.PORT === '' ? 8080 : Number(process.env.PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`PORT must be a number from 0 to 65535, not "${process.env.PORT}".`);
    process.exit(1);
  }
  const host = process.env.HOST || '0.0.0.0';
  const app = createApp({
    dataDir: path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data')),
    teacherPassword: process.env.TEACHER_PASSWORD || undefined,
    host,
  });

  // An unexpected error in one request must not stop everyone else's exam.
  process.on('uncaughtException', (err) => console.error('Unexpected error:', err));
  process.on('unhandledRejection', (err) => console.error('Unexpected error:', err));

  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    console.log('Saving and stopping...');
    try {
      await app.close();
      process.exit(0);
    } catch (err) {
      console.error('Could not stop cleanly:', err);
      process.exit(1);
    }
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop);

  app.server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') console.error(`Port ${port} is already in use. Set PORT to another number.`);
    else console.error(`Could not start: ${err.message}`);
    app.store.flush().finally(() => process.exit(1));
  });
  app.server.listen(port, host, () => {
    const [first, ...others] = app.joinUrls();
    console.log('Exam Room is running.');
    console.log(`  Students:  ${first}`);
    for (const url of others) console.log(`         or  ${url}`);
    console.log(`  Practice:  ${first}/practice`);
    console.log(`  Teacher:   ${first}/teacher`);
    console.log('Press Ctrl+C to stop.');
  });
}

module.exports = { createApp };

if (require.main === module) main();

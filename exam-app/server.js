'use strict';
const crypto = require('crypto');
const http = require('http');
const os = require('os');
const path = require('path');
const { createRouter, serveStatic, HttpError } = require('./lib/http');
const { createStore } = require('./lib/store');
const { acquire } = require('./lib/lock');
const { createAccess } = require('./lib/access');
const { createTime } = require('./lib/time');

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
  now,
  host = '',
  limits,
  publicUrl,
  allowedHosts,
  teacherLocalOnly, // true or false fixes the setting, undefined leaves it to the teacher
  onLost = () => {},
} = {}) {
  const release = acquire(dataDir, onLost);
  const store = createStore(dataDir);
  const time = now ? null : createTime({ store });
  if (time) now = time.now;
  const joinUrls = () => (publicUrl ? [publicUrl.replace(/\/+$/, '')] : ownUrls());
  const access = createAccess({ store, joinUrls: () => config.joinUrls(), publicUrl, allowedHosts, teacherLocalOnly });
  const router = createRouter({ check: access.check });
  const server = http.createServer(router.handle);
  // Longer than the 5 second sync interval, so a device keeps one connection for the whole exam.
  server.keepAliveTimeout = 65000;
  // A device that starts a request and never finishes it is cut off.
  server.headersTimeout = 20000;
  server.requestTimeout = 120000;

  const ownUrls = () => {
    const address = server.address();
    return lanUrls(host, address && address.port ? address.port : 8080);
  };
  const config = { teacherPassword, now, joinUrls };

  const auth = require('./lib/auth');
  const authApi = { ...auth, ...auth.register(router, { store, config }) };
  access.register(router, authApi);
  const setup = require('./lib/setup').register(router, { store, auth: authApi, config: { instance: instanceId(dataDir) } });
  const exams = require('./lib/exams').register(router, { store, auth: authApi, builtinDir });
  const media = require('./lib/media').register(router, { store, auth: authApi });
  const sessions = require('./lib/sessions').register(router, { store, auth: authApi, exams, now, limits });
  if (time) sessions.ready.then(() => time.start(sessions.live));

  const sendFile = serveStatic(publicDir);
  const pages = { '/': 'index.html', '/practice': 'practice.html', '/teacher': 'teacher.html' };
  for (const [url, file] of Object.entries(pages)) {
    router.route('GET', url, (ctx) => sendFile(ctx, [file]));
    router.route('GET', `/${file}`, (ctx) => sendFile(ctx, [file]));
    if (url !== '/') router.route('GET', `${url}/`, (ctx) => ctx.send(null, { status: 308, headers: { Location: url } }));
  }
  // Choosing the first password: only from this computer, and only while there is none.
  router.route('GET', '/setup', (ctx) => (setup.setupKey() && setup.atThisComputer(ctx)
    ? sendFile(ctx, ['setup.html']) : ctx.send(null, { status: 302, headers: { Location: '/teacher', 'Cache-Control': 'no-store' } })));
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
        if (time) time.close();
        await store.flush();
        release();
      })();
    }
    return closing;
  }

  /* The page to open on this computer: choosing the password the first time, the teacher page after that. */
  function startUrl() {
    const { port } = server.address();
    const name = host && host !== '0.0.0.0' && host !== '::' ? (host.includes(':') ? `[${host}]` : host) : 'localhost';
    const key = setup.setupKey();
    return `http://${name}${port === 80 ? '' : `:${port}`}${key ? `/setup#key=${key}` : '/teacher'}`;
  }

  return { server, close, store, joinUrls, access, startUrl, needsPassword: () => Boolean(setup.setupKey()) };
}

/* Tells two copies of Exam Room apart without showing where they are on the disk. */
function instanceId(dataDir) {
  return crypto.createHash('sha256').update(`exam-room:${path.resolve(dataDir)}`).digest('hex').slice(0, 16);
}

/* onReady(app) runs once the server listens. nextPorts: how many ports to try after the first when it is taken. */
function main({ onReady, nextPorts = 0 } = {}) {
  let port = process.env.PORT === undefined || process.env.PORT === '' ? 8080 : Number(process.env.PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`PORT must be a number from 0 to 65535, not "${process.env.PORT}".`);
    process.exit(1);
  }
  const host = process.env.HOST || '0.0.0.0';
  let app;
  const yes = { 1: true, yes: true, true: true, on: true, 0: false, no: false, false: false, off: false };
  const options = {
    dataDir: path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data')),
    teacherPassword: process.env.TEACHER_PASSWORD || undefined,
    host,
    publicUrl: process.env.PUBLIC_URL || '',
    allowedHosts: (process.env.ALLOWED_HOSTS || '').split(','),
    teacherLocalOnly: yes[String(process.env.TEACHER_LOCAL_ONLY || '').toLowerCase()],
    onLost: () => {
      console.error('Another Exam Room server has taken over this data folder. This one stops, so that it cannot overwrite newer work.');
      process.exit(1);
    },
  };
  try { app = createApp(options); } catch (err) {
    console.error(err.code === 'DATA_IN_USE' ? err.message : `Could not start: ${err.message}`);
    process.exit(1);
  }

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
    // Once it is running, one failed connection must not end the exam for everyone.
    if (app.server.listening) { console.error('Connection problem:', err.message); return; }
    if (err.code === 'EADDRINUSE' && nextPorts > 0) {
      nextPorts -= 1;
      port += 1;
      app.server.listen(port, host);
      return;
    }
    if (err.code === 'EADDRINUSE') console.error(`Port ${port} is already in use. Set PORT to another number.`);
    else console.error(`Could not start: ${err.message}`);
    app.store.flush().finally(() => process.exit(1));
  });
  app.server.once('listening', () => {
    if (onReady) { onReady(app); return; }
    const [first, ...others] = app.joinUrls();
    console.log('Exam Room is running.');
    console.log(`  Students:  ${first}`);
    for (const url of others) console.log(`         or  ${url}`);
    console.log(`  Practice:  ${first}/practice`);
    console.log(app.access.teacherLocalOnly()
      ? `  Teacher:   http://localhost${port === 80 ? '' : `:${app.server.address().port}`}/teacher (only on this computer)`
      : `  Teacher:   ${first}/teacher`);
    if (app.needsPassword()) {
      console.log('\nChoose the teacher password first. Open this address on this computer:');
      console.log(`  ${app.startUrl()}`);
      console.log('Without a browser on this computer, stop and run: node server.js --reset-password\n');
    }
    console.log('Press Ctrl+C to stop.');
  });
  app.server.listen(port, host);
}

module.exports = { createApp, main, instanceId };

if (require.main === module) main();

'use strict';
/*
 * File store under one data folder.
 *
 * readJson(rel, def) and list(relDir) are synchronous and see writes that are still queued.
 * writeJson, append, remove and flush return promises. Each file has its own queue: while one write is on its way
 * to disk, later writes to that file are merged so only the newest is written. A failed write is logged, and its
 * promise rejects; callers that do not await it will not crash the process.
 * remove(rel) deletes a file or a whole folder. list returns names of files and folders, [] if there is no such folder.
 */
const fs = require('fs');
const path = require('path');
const fsp = fs.promises;

const HIDDEN = /^\..*\.tmp$|\.corrupt-\d+$/;

function createStore(dataDir) {
  const root = path.resolve(dataDir);
  fs.mkdirSync(root, { recursive: true });
  const queues = new Map(); // key -> { ops: [op], working }
  const removals = new Set(); // { key, done }
  const checkedTails = new Set();
  let tmpCount = 0;

  function keyOf(rel, allowRoot) {
    const parts = typeof rel === 'string' ? rel.split('/').filter((p) => p !== '') : [];
    const bad = typeof rel !== 'string' || rel[0] === '/' || /[\\:\0]/.test(rel)
      || parts.some((p) => p === '.' || p === '..') || (!parts.length && !allowRoot);
    if (bad) throw new Error('Invalid store path');
    return parts.join('/');
  }
  const fileOf = (key) => path.join(root, ...key.split('/'));
  const covers = (outer, key) => key === outer || key.startsWith(outer + '/');
  const beingRemoved = (key) => [...removals].some((r) => covers(r.key, key));

  function enqueue(key, kind, text) {
    let q = queues.get(key);
    if (!q) queues.set(key, q = { ops: [], working: null });
    let op = q.ops[q.ops.length - 1];
    if (op && !op.started && op.kind === kind) {
      op.text = kind === 'write' ? text : op.text + text;
    } else {
      op = { kind, text, started: false };
      op.promise = new Promise((resolve, reject) => { op.resolve = resolve; op.reject = reject; });
      op.promise.catch(() => {});
      q.ops.push(op);
    }
    if (!q.working) q.working = work(key, q);
    return op.promise;
  }

  async function work(key, q) {
    await null; // lets a burst of writes in the same tick merge
    while (q.ops.length) {
      const blocking = [...removals].filter((r) => covers(r.key, key));
      if (blocking.length) {
        await Promise.all(blocking.map((r) => r.done));
        continue;
      }
      const op = q.ops[0];
      op.started = true;
      try {
        if (op.kind === 'write') await writeAtomic(fileOf(key), op.text);
        else await appendText(key, op.text);
        op.resolve();
      } catch (err) {
        console.error(`Could not save ${key}: ${err.message}`);
        op.reject(err);
      }
      q.ops.shift();
    }
    q.working = null;
    if (queues.get(key) === q) queues.delete(key);
  }

  async function writeAtomic(file, text) {
    const dir = path.dirname(file);
    await fsp.mkdir(dir, { recursive: true });
    const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}-${++tmpCount}.tmp`);
    try {
      await fsp.writeFile(tmp, text, { encoding: 'utf8', flush: true, mode: 0o600 });
      await rename(tmp, file);
    } catch (err) {
      await fsp.rm(tmp, { force: true }).catch(() => {});
      throw err;
    }
    await syncDir(dir);
  }

  // On Windows a virus scanner can hold a file open for a moment, which makes the rename fail.
  async function rename(from, to) {
    for (let attempt = 0; ; attempt++) {
      try { return await fsp.rename(from, to); } catch (err) {
        if (attempt >= 6 || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code)) throw err;
        await new Promise((r) => setTimeout(r, 20 * 2 ** attempt));
      }
    }
  }

  async function syncDir(dir) {
    if (process.platform === 'win32') return;
    let h;
    try {
      h = await fsp.open(dir, 'r');
      await h.sync();
    } catch { /* not supported on every file system */ } finally {
      if (h) await h.close().catch(() => {});
    }
  }

  async function appendText(key, text) {
    const file = fileOf(key);
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const h = await fsp.open(file, 'a+', 0o600);
    try {
      // After a power cut the last line may be incomplete: start on a new line so only that one is lost.
      if (!checkedTails.has(key)) {
        const { size } = await h.stat();
        if (size) {
          const last = Buffer.alloc(1);
          await h.read(last, 0, 1, size - 1);
          if (last[0] !== 10) text = '\n' + text;
        }
      }
      checkedTails.delete(key);
      await h.writeFile(text, 'utf8');
      await h.sync();
      checkedTails.add(key);
    } finally {
      await h.close();
    }
  }

  function readJson(rel, def) {
    const key = keyOf(rel);
    const q = queues.get(key);
    const queued = q && q.ops.findLast((op) => op.kind === 'write');
    if (queued) return JSON.parse(queued.text);
    if (beingRemoved(key)) return def;
    const file = fileOf(key);
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch (err) {
      if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return def;
      throw err;
    }
    try { return JSON.parse(text); } catch {
      // Keep the damaged file so nothing in it is overwritten.
      const aside = `${file}.corrupt-${Date.now()}`;
      fs.renameSync(file, aside);
      console.error(`${key} is damaged and was set aside as ${path.basename(aside)}`);
      return def;
    }
  }

  function writeJson(rel, obj) {
    const text = JSON.stringify(obj);
    if (text === undefined) throw new Error('Nothing to write');
    return enqueue(keyOf(rel), 'write', text);
  }

  function append(rel, line) {
    const text = typeof line === 'string' ? line.replace(/\r?\n$/, '') : JSON.stringify(line);
    return enqueue(keyOf(rel), 'append', text + '\n');
  }

  function remove(rel) {
    const key = keyOf(rel);
    const running = [];
    for (const [k, q] of queues) {
      if (!covers(key, k)) continue;
      const kept = q.ops.filter((op) => op.started);
      for (const op of q.ops) if (!op.started) op.resolve();
      for (const op of kept) running.push(op.promise.catch(() => {}));
      q.ops = kept;
      // A write that is under way no longer counts for readers; new writes go to a fresh queue after the removal.
      queues.delete(k);
    }
    const removal = { key };
    const earlier = [...removals].map((r) => r.done);
    const job = (async () => {
      await Promise.all([...running, ...earlier]);
      await fsp.rm(fileOf(key), { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      for (const k of checkedTails) if (covers(key, k)) checkedTails.delete(k);
    })();
    removal.done = job.catch((err) => console.error(`Could not remove ${key}: ${err.message}`))
      .then(() => { removals.delete(removal); });
    removals.add(removal);
    const result = removal.done.then(() => job);
    result.catch(() => {});
    return result;
  }

  function list(relDir = '') {
    const key = keyOf(relDir, true);
    const names = new Set();
    if (!key || !beingRemoved(key)) {
      try {
        for (const name of fs.readdirSync(key ? fileOf(key) : root)) {
          if (!beingRemoved(key ? `${key}/${name}` : name)) names.add(name);
        }
      } catch (err) {
        if (err.code !== 'ENOENT' && err.code !== 'ENOTDIR') throw err;
      }
    }
    const prefix = key ? key + '/' : '';
    for (const k of queues.keys()) if (k.startsWith(prefix)) names.add(k.slice(prefix.length).split('/')[0]);
    return [...names].filter((n) => !HIDDEN.test(n)).sort();
  }

  async function flush() {
    while (queues.size || removals.size) {
      await Promise.all([...[...queues.values()].map((q) => q.working), ...[...removals].map((r) => r.done)]);
    }
  }

  return { dir: root, readJson, writeJson, append, remove, list, flush };
}

module.exports = { createStore };

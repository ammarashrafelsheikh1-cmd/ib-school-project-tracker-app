'use strict';
/*
 * Keeps two servers from using one data folder: each would overwrite what the other saved.
 *
 * data/.lock holds {id, pid, host}. The server that owns it touches the file every two seconds. A lock left by a crash
 * is recognised by a process that no longer exists, or by a file that nobody touches while we watch it.
 */
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BEAT_MS = 2000;
const WATCH_MS = 7000;
const held = new Set(); // folders in use by this process

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); // only used while starting

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; }
}

function read(file) {
  let beat;
  try {
    beat = fs.statSync(file).mtimeMs;
    return { ...JSON.parse(fs.readFileSync(file, 'utf8')), beat };
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    if (err instanceof SyntaxError) return { id: null, beat }; // cut off by a crash, or being written now
    throw err;
  }
}

function inUse(file) {
  const first = read(file);
  if (!first) return false;
  if (first.host === os.hostname() && (first.pid === process.pid || !alive(first.pid))) return false;
  for (let waited = 0; waited < WATCH_MS; waited += 500) {
    sleep(500);
    const next = read(file);
    if (!next) return false;
    if (next.beat !== first.beat || next.id !== first.id) return true;
  }
  return false;
}

/** Throws an error with code DATA_IN_USE when another server is running on this folder. onLost: another one took over. */
function acquire(dir, onLost) {
  const root = path.resolve(dir);
  const file = path.join(root, '.lock');
  const refuse = () => {
    throw Object.assign(new Error(`The data folder ${root} is already being used by another Exam Room server. Use the one that is running, or stop it first.`), { code: 'DATA_IN_USE' });
  };
  fs.mkdirSync(root, { recursive: true });
  if (held.has(root) || inUse(file)) refuse();
  const id = crypto.randomBytes(8).toString('hex');
  fs.rmSync(file, { force: true });
  try {
    fs.writeFileSync(file, JSON.stringify({ id, pid: process.pid, host: os.hostname() }), { flag: 'wx', mode: 0o600 });
  } catch (err) {
    if (err.code === 'EEXIST') refuse();
    // A full disk must not stop the exam from coming back after a restart.
    if (!['ENOSPC', 'EDQUOT'].includes(err.code)) throw err;
  }
  held.add(root);

  const timer = setInterval(async () => {
    try {
      if (JSON.parse(await fs.promises.readFile(file, 'utf8')).id !== id) {
        clearInterval(timer);
        onLost();
        return;
      }
      const t = new Date();
      await fs.promises.utimes(file, t, t);
    } catch { /* deleted by hand, or the disk is full: carry on */ }
  }, BEAT_MS);
  timer.unref();

  return function release() {
    clearInterval(timer);
    held.delete(root);
    let now = null;
    try { now = read(file); } catch { /* cannot be read: leave it */ }
    if (now && now.id === id) fs.rmSync(file, { force: true });
  };
}

module.exports = { acquire };

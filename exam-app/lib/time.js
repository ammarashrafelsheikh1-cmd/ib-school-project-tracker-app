'use strict';
/*
 * The time used for exams. It follows the computer's running time, not its date, so changing the date or an automatic
 * correction during an exam does not add or remove exam time. Time the computer spent asleep does count.
 *
 * The date is followed again as soon as no exam is running. While one is, the difference is kept in data/clock.json,
 * so that a restart in the middle of the exam does not bring the jump back.
 */
const os = require('os');
const { performance } = require('perf_hooks');

const JUMP_MS = 2000; // smaller differences are normal drift
const CHECK_MS = 15000;
const NOTE_MS = 60000;

function createTime({ store, wall = Date.now, uptime = os.uptime, mono = () => performance.now() }) {
  let base = { at: wall(), up: uptime(), mono: mono() };
  let skew = 0; // exam time minus the computer's date
  let live = () => false;
  let timer = null;
  let notedAt = 0;

  const set = (at) => { base = { at, up: uptime(), mono: mono() }; };

  function now() {
    const ran = mono() - base.mono; // stands still during sleep on some systems
    const up = (uptime() - base.up) * 1000; // counts sleep, but in steps of up to a second
    if (up - ran > 3000) set(base.at + up);
    else return Math.round(base.at + ran);
    return Math.round(base.at);
  }

  function note(t) {
    notedAt = t;
    store.writeJson('clock.json', { t, skew }).catch(() => {});
  }

  /** Notices a changed date. */
  function check() {
    const t = now();
    const diff = t - wall();
    if (!live(t)) {
      if (Math.abs(diff) > JUMP_MS) set(wall());
      if (notedAt) store.remove('clock.json').catch(() => {});
      notedAt = 0;
      skew = 0;
    } else if (Math.abs(diff - skew) > JUMP_MS) {
      console.error('The date or time of this computer was changed while an exam is running. The exam timer is not affected.');
      skew = diff;
      note(t);
    } else if (Math.abs(t - notedAt) >= NOTE_MS) note(t);
  }

  /** Called once the sessions are loaded, before the first request about them is answered. */
  function start(isLive) {
    live = isLive;
    const saved = store.readJson('clock.json', null);
    if (saved && Number.isFinite(saved.t) && Number.isFinite(saved.skew)) {
      notedAt = 1;
      if (live(saved.t)) {
        skew = saved.skew;
        let at = wall() + skew;
        if (at < saved.t - JUMP_MS) {
          at = saved.t;
          skew = at - wall();
          console.error('The date of this computer went back while Exam Room was stopped. The running exam carries on from the last known time: check the time left.');
        }
        set(at);
      }
    }
    check();
    timer = setInterval(check, CHECK_MS);
    timer.unref();
  }

  return { now, start, check, close: () => clearInterval(timer) };
}

module.exports = { createTime };

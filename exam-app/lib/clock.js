'use strict';
// Exam clock. Pure functions: everything is worked out from the saved timestamps, so a restart cannot change the time.

const MIN = 60000;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Length of each phase in ms for one student (sitting may be null: standard time). */
function lengths(session, sitting) {
  const exam = session.exam || {};
  const reading = Math.max(0, Math.round(num(exam.readingMinutes) * MIN));
  const extra = 1 + num(sitting && sitting.extraPercent) / 100;
  const added = num(session.addMinutes) + num(sitting && sitting.addMinutes);
  const writing = Math.max(0, Math.round(num(exam.minutes) * MIN * extra + added * MIN));
  return { reading, writing, total: reading + writing };
}

/** Exam time used so far. It stands still while the session is paused. */
function elapsed(session, now) {
  if (!session.startedAt) return 0;
  return Math.max(0, (session.pausedAt || now) - session.startedAt - num(session.pausedMs));
}

function clock(session, sitting, now) {
  const { reading, writing, total } = lengths(session, sitting);
  const out = (phase, paused, remainingMs, totalMs) => ({
    phase, paused, remainingMs, totalMs, serverNow: now, writingMs: writing, // writingMs lets a device that goes offline in reading time carry on
  });
  if (session.state === 'ended') return out('ended', false, 0, writing);
  if (!session.startedAt) return out('lobby', false, 0, writing);
  const used = elapsed(session, now);
  if (used >= total) return out('ended', false, 0, writing);
  const paused = Boolean(session.pausedAt);
  if (used < reading) return out('reading', paused, reading - used, reading);
  return out('writing', paused, total - used, writing);
}

/** When this student's writing time stopped (epoch ms), or null if it has not. */
function endedAt(session, sitting, now) {
  if (!session.startedAt) return session.state === 'ended' ? session.endedAt || now : null;
  const { total } = lengths(session, sitting);
  if (elapsed(session, session.endedAt || now) >= total) return session.startedAt + num(session.pausedMs) + total;
  return session.state === 'ended' ? session.endedAt || now : null;
}

module.exports = { clock, lengths, elapsed, endedAt };

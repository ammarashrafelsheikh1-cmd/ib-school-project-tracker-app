'use strict';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
const fs = require('fs');
const { PASSWORD, MIN, tempDir, startApp } = require('./helpers');

let playwright = null;
try { playwright = require('playwright'); } catch {
  try { playwright = require(path.join(process.execPath, '../../lib/node_modules/playwright')); } catch { /* not installed */ }
}

const SHOTS = process.env.SHOTS; // set to a folder to keep screenshots
const shot = (page, name) => (SHOTS ? page.screenshot({ path: path.join(SHOTS, name + '.png') }) : null);

// The app itself is given the clock, so five minutes of reading time take no time here.
const clock = { skew: 0, get t() { return Date.now() + this.skew; } };

describe('in a real browser', { skip: playwright ? false : 'Playwright is not installed' }, () => {
  let app;
  let browser;
  const problems = [];

  // Everything the browser complains about, except what the test causes on purpose.
  function watch(page, who, allow = []) {
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const text = `${m.text()} ${m.location().url || ''}`;
      if (!allow.some((re) => re.test(text))) problems.push(`${who}: ${text}`);
    });
    page.on('pageerror', (e) => problems.push(`${who}: ${e.stack || e}`));
    return page;
  }

  before(async () => {
    app = await startApp({ clock });
    browser = await playwright.chromium.launch();
  });
  after(async () => {
    if (browser) await browser.close();
    if (app) await app.close();
  });

  async function newPage(who, allow, options = {}) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
    context.setDefaultTimeout(15000);
    return watch(await context.newPage(), who, allow);
  }

  async function signIn() {
    // The first request asks "am I signed in", and the browser logs its 401.
    const page = await newPage('teacher', [/401.*\/api\/teacher\/me/]);
    await page.goto(app.base + '/teacher');
    await page.getByLabel('Teacher password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('link', { name: 'Sessions' }).waitFor();
    return page;
  }

  async function makeSession(page, examId, title) {
    await page.goto(app.base + '/teacher#sessions');
    await page.locator('#mo-new-exam option[value="' + examId + '"]').waitFor({ state: 'attached' });
    await page.getByLabel('Paper').selectOption(examId);
    await page.getByLabel(/Session name/).fill(title);
    await page.getByRole('button', { name: 'Create session' }).click();
    await page.waitForURL(/#session\//);
    const id = page.url().split('#session/')[1];
    const { session } = await page.evaluate((u) => fetch(u).then((r) => r.json()), '/api/teacher/sessions/' + id);
    await page.getByText(session.code).first().waitFor();
    return { id, code: session.code };
  }

  async function join(page, code, name, number) {
    await page.goto(app.base + '/');
    await page.getByLabel('Exam code').fill(code);
    await page.getByLabel('Full name').fill(name);
    await page.getByLabel('Candidate number').fill(number);
    await page.getByRole('button', { name: 'Join', exact: true }).click();
    await page.getByText('Waiting for your teacher').waitFor();
  }

  const answer = (page) => page.getByRole('textbox', { name: /^Your answer to question/ }).filter({ visible: true });
  const until = async (what, fn, ms = 20000) => {
    const end = Date.now() + ms;
    for (;;) {
      let ok = false;
      try { ok = await fn(); } catch { /* try again */ }
      if (ok) return;
      if (Date.now() > end) assert.fail('timed out waiting for: ' + what);
      await new Promise((r) => setTimeout(r, 150));
    }
  };
  const sitting = (teacher, id, name) => teacher.evaluate(async ([sid, who]) =>
    (await (await fetch(`/api/teacher/sessions/${sid}/all`)).json()).find((s) => s.name === who), [id, name]);
  const closeDirections = async (page) => {
    await page.getByRole('dialog', { name: 'Directions' }).getByRole('button', { name: 'Close' }).click();
  };

  test('two students sit papers, one offline for a while, and the teacher marks', async () => {
    const teacher = await signIn();
    const en = await makeSession(teacher, 'eng-p1-sl', 'Year 12 mock');
    const ar = await makeSession(teacher, 'ara-p1-sl', 'Arabic mock');

    const lena = await newPage('Lena', [/ERR_INTERNET_DISCONNECTED/]);
    const omar = await newPage('Omar', [], { locale: 'ar' });
    await join(lena, en.code, 'Lena Osei', 'A 12');
    await join(omar, ar.code, 'عمر حدّاد', '14');
    await shot(lena, '01-lobby');
    assert.ok(!(await lena.content()).includes('LUMA'), 'the paper is in the lobby page');

    for (const s of [en, ar]) {
      await teacher.goto(app.base + '/teacher#session/' + s.id);
      await teacher.getByRole('button', { name: 'Start exam' }).first().click();
      await teacher.getByRole('dialog').getByRole('button', { name: 'Start exam' }).click();
      await until('session running', () => teacher.evaluate((id) =>
        fetch('/api/teacher/sessions/' + id).then((r) => r.json()).then((d) => d.session.state === 'running'), s.id));
    }

    // Reading time: the paper opens by itself, highlighting works, typing does not.
    await closeDirections(lena);
    await closeDirections(omar);
    await lena.getByText('Reading time', { exact: true }).first().waitFor();
    assert.equal(await answer(lena).isEditable(), false);
    const para = lena.getByText('Body copy:');
    await para.dblclick({ position: { x: 30, y: 12 } });
    await lena.getByRole('button', { name: 'Yellow' }).click();
    await until('a highlight on the page', async () => (await lena.locator('mark').count()) > 0);
    await shot(lena, '02-reading');

    // Arabic paper: the source is on the right of the writing pane.
    const src = await omar.locator('#st-src').boundingBox();
    const pane = await omar.locator('#st-write').boundingBox();
    assert.ok(src.x > pane.x, 'the Arabic source text should be on the right');

    // Reading time ends on the server; the devices follow at their next sync.
    clock.skew += 5 * MIN;
    await until('typing opens', () => answer(lena).isEditable());
    await until('typing opens (Arabic)', () => answer(omar).isEditable());

    const arabic = 'توازن الكاتبة بين العاطفة والمنطق في مقالها.';
    await answer(omar).click();
    await omar.keyboard.type(arabic);
    assert.equal(await answer(omar).evaluate((n) => getComputedStyle(n).direction), 'rtl');
    await shot(omar, '03-arabic');

    await answer(lena).click();
    await lena.keyboard.type('The advertisement sells time.');
    await until('first words on the server', async () =>
      ((await sitting(teacher, en.id, 'Lena Osei')).work.answers.q1 || '') === 'The advertisement sells time.');

    // Offline: she keeps writing and nothing reaches the server.
    await lena.context().setOffline(true);
    await lena.keyboard.type(' Written with no wifi.');
    await lena.getByText('Working offline').first().waitFor();
    assert.equal(await answer(lena).isEditable(), true);
    assert.ok(!(await sitting(teacher, en.id, 'Lena Osei')).work.answers.q1.includes('no wifi'));
    await shot(lena, '04-offline');
    await lena.context().setOffline(false);
    const both = 'The advertisement sells time. Written with no wifi.';
    await until('offline words on the server', async () => (await sitting(teacher, en.id, 'Lena Osei')).work.answers.q1 === both);

    // Reload mid-exam, straight after typing.
    await lena.keyboard.type(' Then a reload.');
    lena.once('dialog', (d) => d.accept());
    await lena.reload();
    await answer(lena).waitFor();
    assert.equal(await answer(lena).inputValue(), both + ' Then a reload.');
    assert.ok((await lena.locator('mark').count()) > 0, 'the highlight is gone after a reload');

    // Pasting text from another page is blocked; copying inside the exam works.
    const other = await lena.context().newPage();
    await other.setContent('<textarea>An essay from somewhere else entirely.</textarea>');
    await other.locator('textarea').focus();
    await other.keyboard.press('ControlOrMeta+a');
    await other.keyboard.press('ControlOrMeta+c');
    await other.close();
    await lena.bringToFront();
    await answer(lena).focus();
    await lena.keyboard.press('ControlOrMeta+End');
    await lena.keyboard.press('ControlOrMeta+v');
    await lena.getByText('You can only paste text you copied inside this exam.').first().waitFor();
    assert.ok(!(await answer(lena).inputValue()).includes('somewhere else'));
    await lena.keyboard.press('ControlOrMeta+a');
    await lena.keyboard.press('ControlOrMeta+c');
    await lena.keyboard.press('ControlOrMeta+End');
    await lena.keyboard.press('ControlOrMeta+v');
    const full = (both + ' Then a reload.').repeat(2);
    assert.equal(await answer(lena).inputValue(), full);

    // Submit.
    await lena.getByRole('button', { name: 'Next', exact: true }).click();
    await lena.getByRole('button', { name: 'Review', exact: true }).click();
    await shot(lena, '05-review');
    await lena.getByRole('button', { name: 'Submit exam' }).click();
    await lena.getByRole('dialog').getByRole('button', { name: 'Submit', exact: true }).click();
    await lena.getByRole('heading', { name: 'Exam submitted' }).waitFor();
    await shot(lena, '06-done');
    assert.ok(!(await lena.evaluate(() => JSON.stringify(localStorage))).includes('sells time'), 'her answer is still on a shared device');

    // Time runs out for the other student.
    clock.skew += 76 * MIN;
    await omar.getByRole('heading', { name: 'Time is up' }).waitFor({ timeout: 20000 });
    const o = await sitting(teacher, ar.id, 'عمر حدّاد');
    assert.equal(o.work.answers.q1, arabic);
    assert.equal(o.status, 'timeup');
    assert.equal(o.late, null);

    // The teacher reads and marks.
    await teacher.goto(app.base + '/teacher#session/' + en.id);
    await teacher.getByRole('button', { name: 'Lena Osei', exact: true }).click();
    await teacher.getByText('Then a reload.').first().waitFor();
    for (const [name, n] of [['Understanding the text', 4], ['Analysing the writer', 4], ['Structure and focus', 4], ['Language', 3]]) {
      await teacher.getByRole('radiogroup', { name }).first().getByRole('radio', { name: String(n), exact: true }).click();
    }
    await teacher.getByLabel('Comment').first().fill('Good on the image. Say more about tone.');
    await teacher.getByLabel('Comment').first().blur();
    await until('the mark is saved', async () => {
      const s = await sitting(teacher, en.id, 'Lena Osei');
      return s.marks.q1 && s.marks.q1.score === 15 && s.marks.q1.comment.startsWith('Good');
    });
    await shot(teacher, '07-marking');
    const s = await sitting(teacher, en.id, 'Lena Osei');
    assert.equal(s.status, 'submitted');
    assert.equal(s.work.answers.q1, full);
    assert.deepEqual(s.work.chosen, ['p1']);
    assert.ok(Object.values(s.work.highlights).flat().length > 0);
    assert.ok(s.events.some((e) => e.type === 'paste_blocked'), 'the blocked paste is not in the log');
    await teacher.goto(app.base + '/teacher#sessions');
    await teacher.goto(app.base + '/teacher#session/' + en.id);
    await teacher.getByText('15 / 20, 75%').waitFor();
    await shot(teacher, '08-monitor');
  });

  test('a student moves to another device; the teacher pauses and adds time', async () => {
    const teacher = await signIn();
    const room = await makeSession(teacher, 'quick-tour', 'Move');
    const one = await newPage('first device', [/401.*\/api\/sit/]);
    await join(one, room.code, 'Lena Osei', '5');
    await teacher.getByRole('button', { name: 'Start exam' }).first().click();
    await teacher.getByRole('dialog').getByRole('button', { name: 'Start exam' }).click();
    await closeDirections(one);
    clock.skew += MIN;
    const next = one.getByRole('button', { name: 'Next', exact: true });
    await until('options open', () => one.getByRole('radio').first().isEnabled());
    await one.getByText('It arrived when nobody was there to receive it').click();
    await next.click();
    await next.click();
    await answer(one).fill('"a stage for one very short play"');
    await until('saved', async () => {
      const w = (await sitting(teacher, room.id, 'Lena Osei')).work;
      return w.answers.q1 === 1 && w.answers.q3;
    });

    await teacher.getByRole('button', { name: 'Pause', exact: true }).click();
    await one.getByRole('heading', { name: 'Paused' }).waitFor();
    await shot(one, '09-paused');
    await teacher.getByRole('button', { name: 'Resume', exact: true }).click();
    await until('paper is back', () => answer(one).isEditable());

    await teacher.getByRole('button', { name: 'Let Lena Osei back in' }).click();
    await teacher.getByRole('dialog').getByRole('button', { name: 'Let back in' }).click();
    await until('released', async () => (await sitting(teacher, room.id, 'Lena Osei')).released);
    const two = await newPage('second device');
    await two.goto(app.base + '/?code=' + room.code);
    await two.getByLabel('Full name').fill('Lena Osei');
    await two.getByLabel('Candidate number').fill('5');
    await two.getByRole('button', { name: 'Join', exact: true }).click();
    await two.getByText('Question 3 of 4').or(two.getByText('Question 1 of 4')).first().waitFor();
    if (await two.getByRole('dialog', { name: 'Directions' }).isVisible()) await closeDirections(two);
    await two.getByRole('button', { name: /^Question \d of 4/ }).click();
    await two.getByRole('button', { name: 'Question 3, answered' }).click();
    assert.equal(await answer(two).inputValue(), '"a stage for one very short play"');
    await until('the first device stops', async () => !(await answer(one).isVisible()));
    await shot(one, '10-moved');
  });

  test('a paper submitted offline is sent when the connection returns', async () => {
    const teacher = await signIn();
    const room = await makeSession(teacher, 'eng-p2', 'Offline submit');
    const page = await newPage('offline submit', [/ERR_INTERNET_DISCONNECTED/]);
    await join(page, room.code, 'Lena Osei', '9');
    await teacher.getByRole('button', { name: 'Start exam' }).first().click();
    await teacher.getByRole('dialog').getByRole('button', { name: 'Start exam' }).click();
    await closeDirections(page);
    clock.skew += 5 * MIN;
    await until('typing opens', () => answer(page).isEditable());
    await page.context().setOffline(true);
    await answer(page).fill('Both writers use doors.');
    await page.getByRole('button', { name: /^Question \d of 4/ }).click();
    await page.getByRole('button', { name: 'Go to review page' }).click();
    await page.getByRole('button', { name: 'Submit exam' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Submit', exact: true }).click();
    await page.getByText('has not reached the exam server yet').waitFor();
    assert.equal((await sitting(teacher, room.id, 'Lena Osei')).status, 'active');
    await page.context().setOffline(false);
    await page.getByRole('heading', { name: 'Exam submitted' }).waitFor({ timeout: 25000 });
    const s = await sitting(teacher, room.id, 'Lena Osei');
    assert.equal(s.status, 'submitted');
    assert.equal(s.work.answers.q1, 'Both writers use doors.');
  });

  test('the single practice file works by double click', async () => {
    const { build } = require('../tools/build-practice.js');
    const file = path.join(tempDir('exam-room-file-'), 'practice.html');
    fs.writeFileSync(file, build().html);
    const page = await newPage('practice file');
    page.on('request', (r) => { if (/^https?:/.test(r.url())) problems.push('practice file: asked for ' + r.url()); });
    await page.goto(pathToFileURL(file).href);
    await shot(page, '11-practice');
    await page.getByRole('button', { name: 'Start Quick tour of the exam screen' }).click();
    await closeDirections(page);
    await page.getByRole('button', { name: 'Start writing now' }).click();
    await page.getByText('It arrived when nobody was there to receive it').click();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.getByText('The bench was moved overnight').click();
    await page.getByRole('button', { name: /^Question \d of 4/ }).click();
    await page.getByRole('button', { name: 'Go to review page' }).click();
    await page.getByRole('button', { name: 'Finish practice' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Finish' }).click();
    await page.getByText('1 of 2').waitFor();
    await shot(page, '12-practice-done');
  });

  test('no console errors on any page', () => {
    assert.deepEqual(problems, []);
  });
});

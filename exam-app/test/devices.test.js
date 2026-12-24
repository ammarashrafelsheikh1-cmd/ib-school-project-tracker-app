'use strict';
// What a school's mix of devices depends on: Back, shared iPads, blocked storage, two tabs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, Teacher, Student } = require('./helpers');

let playwright = null;
try { playwright = require('playwright'); } catch { /* skipped below */ }
const opts = { skip: playwright ? false : 'Playwright is not installed' };

async function running(app, minutes) {
  const t = new Teacher(app.base);
  await t.login();
  const exam = (await t.req('GET', '/exams/quick-tour')).json;
  delete exam.id;
  const made = (await t.req('POST', '/exams', { ...exam, readingMinutes: 0, practice: false, minutes: minutes || 30 })).json;
  const r = (await t.req('POST', '/sessions', { examId: (made.exam || made).id, title: 'T' })).json;
  const s = r.session || r;
  await t.req('POST', `/sessions/${s.id}/action`, { action: 'start' });
  return { t, s };
}
async function join(page, app, s, number) {
  await page.goto(app.base + '/');
  await page.getByLabel('Exam code').fill(s.code);
  await page.getByLabel('Full name').fill('Lena Osei');
  await page.getByLabel('Candidate number').fill(number);
  await page.getByRole('button', { name: 'Join', exact: true }).click();
  await page.getByRole('dialog', { name: 'Directions' }).getByRole('button', { name: 'Close' }).click();
  await toAnswer(page);
}
async function toAnswer(page) {
  await page.getByRole('button', { name: /^Question \d of 4/ }).click();
  await page.getByRole('button', { name: /^Question 3,/ }).click();
}
const answer = (page) => page.locator('textarea.ed-text:visible');
const SECRET = 'The kettle sang quietly';
const stored = (page) => page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(history.state));

test('devices', opts, async (t) => {
  const app = await startApp();
  const browser = await playwright.chromium.launch();
  try {
    const { t: teacher, s } = await running(app);

    await t.test('Back stays in the exam, and a reload keeps it that way', async () => {
      const page = await (await browser.newContext()).newPage();
      page.on('dialog', (d) => d.accept());
      await page.goto(app.base + '/practice');
      await join(page, app, s, '1');
      await answer(page).fill(SECRET);
      for (let i = 0; i < 2; i++) {
        await page.evaluate(() => history.back());
        await page.getByText('You are still in your exam').waitFor();
        await page.waitForTimeout(500);
        assert.equal(await answer(page).inputValue(), SECRET);
        await page.reload();
        await answer(page).waitFor();
      }
    });

    await t.test('after submitting nothing of the student is left for the next one', async () => {
      const page = await (await browser.newContext()).newPage();
      page.on('dialog', (d) => d.accept());
      await join(page, app, s, '2');
      await answer(page).pressSequentially(SECRET);
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('ControlOrMeta+c');
      await page.getByRole('button', { name: /^Question \d of 4/ }).click();
      await page.getByRole('button', { name: 'Go to review page' }).click();
      await page.getByRole('button', { name: 'Submit exam' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Submit', exact: true }).click();
      await page.getByRole('heading', { name: 'Exam submitted' }).waitFor();
      assert.doesNotMatch(await stored(page), /kettle|Lena/);
      await page.getByRole('button', { name: 'Back to the join page' }).click();
      await page.getByRole('heading', { name: 'Join your exam' }).waitFor();
      await page.waitForTimeout(600);
      const look = async (where) => {
        const seen = await page.evaluate(() => document.body.innerText + [...document.querySelectorAll('input,textarea')].map((n) => n.value).join(' '));
        assert.doesNotMatch(seen, /kettle|Lena/, where);
        assert.doesNotMatch(await stored(page), /kettle|Lena/, where);
      };
      await look('join page');
      await page.getByLabel('Full name').focus();
      for (let i = 0; i < 5; i++) await page.keyboard.press('ControlOrMeta+z');
      await look('undo');
      await page.keyboard.press('ControlOrMeta+v');
      await look('clipboard');
      await page.evaluate(() => history.back());
      await page.waitForTimeout(800);
      await look('back');
    });

    for (const how of ['the teacher ends the exam', 'time runs out']) {
      await t.test(`when ${how}, the work reaches the server and nothing is left on the device`, async () => {
        const mine = await running(app);
        const page = await (await browser.newContext()).newPage();
        page.on('dialog', (d) => d.accept());
        await join(page, app, mine.s, '9');
        await answer(page).pressSequentially(SECRET);
        await page.waitForTimeout(1500);
        const id = (await mine.t.req('GET', `/sessions/${mine.s.id}`)).json.students[0].id;
        if (how === 'time runs out') await mine.t.req('PATCH', `/sessions/${mine.s.id}/students/${id}`, { addMinutes: -29.95 });
        else await mine.t.req('POST', `/sessions/${mine.s.id}/action`, { action: 'end' });
        await page.getByRole('button', { name: 'Back to the join page' }).waitFor({ timeout: 20000 });
        assert.match(JSON.stringify((await mine.t.req('GET', `/sessions/${mine.s.id}/students/${id}`)).json), /kettle sang quietly/);
        await page.getByRole('button', { name: 'Back to the join page' }).click();
        await page.getByRole('heading', { name: 'Join your exam' }).waitFor();
        await page.waitForTimeout(600);
        const seen = await page.evaluate(() => document.body.innerText + [...document.querySelectorAll('input,textarea')].map((n) => n.value).join(' '));
        assert.doesNotMatch(seen + await stored(page), /kettle|Lena/);
      });
    }

    await t.test('work the server has not confirmed stays on the device, and the join page says so', async () => {
      const page = await (await browser.newContext()).newPage();
      page.on('dialog', (d) => d.accept());
      await join(page, app, s, '3');
      await answer(page).fill('first');
      await page.waitForTimeout(2500);
      await page.route('**/api/sit/**', (r) => r.abort());
      await answer(page).fill(SECRET);
      await page.getByText('Working offline').first().waitFor();
      await page.evaluate(() => { const o = JSON.parse(localStorage['exam-room:sit']); o.at = Date.now(); localStorage['exam-room:kept'] = JSON.stringify([o]); });
      const other = await page.context().newPage();
      await other.route('**/api/sit/**', (r) => r.abort());
      await other.addInitScript(() => localStorage.removeItem('exam-room:sit'));
      await other.goto(app.base + '/');
      await other.getByText('This device still holds work from an earlier student').waitFor();
      assert.match(await stored(other), /kettle/);
    });

    await t.test('with storage blocked, a reload still brings the student back', async () => {
      const page = await (await browser.newContext()).newPage();
      page.on('dialog', (d) => d.accept());
      await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }));
      await join(page, app, s, '4');
      await answer(page).fill(SECRET);
      await page.waitForTimeout(600);
      await page.reload();
      await answer(page).waitFor();
      assert.equal(await answer(page).inputValue(), SECRET);
    });

    await t.test('two tabs with the same practice: the older one stops and says so', async () => {
      const context = await browser.newContext();
      const one = await context.newPage();
      await one.goto(app.base + '/practice');
      await one.getByRole('button', { name: 'Start Quick tour of the exam screen' }).click();
      await one.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
      const two = await context.newPage();
      await two.goto(app.base + '/practice');
      await two.getByText('Question 1 of 4').waitFor();
      await one.getByRole('heading', { name: 'Your practice is open somewhere else' }).waitFor();
    });

    await t.test('the server tells a device whether late work was kept, so only then is its copy dropped', async () => {
      const st = new Student(app.base);
      await st.join(s.code, 'Sam', '5');
      await st.submit({ q3: 'on time' });
      const late = await st.save({ q3: 'written after' });
      assert.equal(late.status, 409);
      assert.equal(late.json.kept, true);
      assert.equal((await st.save({ q3: 'written after' })).json.kept, true, 'the same copy again');
      assert.equal((await st.req('POST', '/api/sit/sync', { rev: 99, work: 'junk' })).json.kept, false);
      assert.equal((await st.save({ q3: 'an older copy' }, {}, 1)).json.kept !== undefined, true);
    });
  } finally {
    await browser.close();
    await app.close();
  }
});

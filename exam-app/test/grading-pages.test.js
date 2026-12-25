'use strict';
// Marking and grading on an iPad-sized screen: criteria, two teachers at once, boundaries, and self-marking in practice.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { PASSWORD, MIN, startApp, Teacher, Student } = require('./helpers');
const { build } = require('../tools/build-practice.js');

let playwright = null;
try { playwright = require('playwright'); } catch { /* skipped below */ }
const skip = !playwright && 'Playwright is not installed';
const shot = (page, name) => (process.env.SHOTS ? page.screenshot({ path: path.join(process.env.SHOTS, name + '.png'), fullPage: true }) : null);
const NAMES = ['Understanding the text', 'Analysing the writer', 'Structure and focus', 'Language'];

test('two teachers mark one student by criteria and set boundaries', { skip }, async () => {
  const clock = { t: Date.now() };
  const app = await startApp({ clock });
  const browser = await playwright.chromium.launch();
  const problems = [];
  try {
    const api = new Teacher(app.base);
    await api.login();
    const room = (await api.req('POST', '/sessions', { examId: 'ara-p1-sl', title: 'Arabic mock' })).json;
    const s = new Student(app.base);
    await s.join(room.code, 'سارة حدّاد', '14');
    await api.req('POST', `/sessions/${room.id}/action`, { action: 'start' });
    clock.t += 6 * MIN;
    await s.submit({ q1: 'تبدأ الكاتبة بمشهد يومي بسيط. '.repeat(20) }, { chosen: ['p1'] });
    const open = async () => {
      const page = await (await browser.newContext({ ...playwright.devices['iPad Mini'] })).newPage();
      page.setDefaultTimeout(10000);
      page.on('pageerror', (e) => problems.push(String(e)));
      await page.goto(`${app.base}/teacher#session/${room.id}`);
      await page.getByLabel('Teacher password').fill(PASSWORD);
      await page.getByRole('button', { name: 'Sign in' }).tap();
      return page;
    };
    const one = await open();
    await one.getByRole('button', { name: 'Grade boundaries' }).tap();
    await one.getByLabel('Lowest result for grade 7').fill('80');
    await one.getByRole('button', { name: 'Save boundaries' }).tap();
    await one.getByRole('alert').getByText('The lowest percentage for 6').waitFor();
    for (const [g, n] of [['6', '70'], ['5', '60'], ['4', '٥٠'], ['3', '40'], ['2', '20']]) await one.getByLabel(`Lowest result for grade ${g}`).fill(n);
    await one.getByLabel('Name of this scale').fill('Mock 2026');
    await one.getByRole('button', { name: 'Save this scale for other sessions' }).tap();
    await one.getByLabel('Start from a saved scale').waitFor();
    await shot(one, 'boundaries');
    await one.getByRole('button', { name: 'Save boundaries' }).tap();
    await one.getByText('Boundaries saved').waitFor();

    const two = await open();
    for (const p of [one, two]) await p.getByRole('button', { name: 'سارة حدّاد', exact: true }).tap();
    const groups = (p) => p.locator('.mo-question').first().getByRole('radiogroup');
    await groups(one).first().waitFor();
    await groups(two).first().waitFor();
    // Teacher two loses the race: hold back their polling and saving until teacher one has saved.
    await two.context().setOffline(true);
    await groups(two).nth(0).getByRole('radio', { name: '2', exact: true }).tap();
    for (const [i, n] of [5, 4, 3, 2].entries()) await groups(one).nth(i).getByRole('radio', { name: String(n), exact: true }).tap();
    await one.getByLabel('Comment').first().fill('Good opening');
    await one.getByRole('heading', { name: 'سارة حدّاد' }).tap();
    await one.getByText('14 / 20, 70%, grade 6').waitFor();
    await two.context().setOffline(false);
    await two.getByText('Another teacher changed this mark').waitFor({ timeout: 20000 });
    await shot(two, 'conflict');
    assert.equal((await api.req('GET', `/sessions/${room.id}/students/${s.id}`)).json.marks.q1.score, 14, 'nothing overwritten');
    await two.getByRole('button', { name: 'Use theirs' }).tap();
    await two.getByText('14 / 20, 70%, grade 6').waitFor();
    await shot(one, 'marked');
    await one.getByRole('button', { name: 'Back to all students' }).first().tap();
    await one.getByRole('cell', { name: '14 / 20, 70%, grade 6' }).waitFor();
    await shot(one, 'list');

    // A new paper from a template: the marks follow the criteria.
    await one.goto(`${app.base}/teacher#exams`);
    await one.getByRole('button', { name: 'New paper' }).tap();
    await one.getByText('Language A Paper 2', { exact: true }).tap();
    await one.getByRole('button', { name: 'Create' }).tap();
    const marks = one.getByLabel('Marks', { exact: true });
    assert.equal(await marks.first().inputValue(), '30');
    await one.getByLabel('Marks, criterion 1').first().fill('8');
    assert.equal(await marks.first().inputValue(), '28');
    await shot(one, 'editor');
    assert.deepEqual(problems, []);
  } finally {
    await browser.close();
    await app.close();
  }
});

for (const [name, start, lang] of [['English', 'Start Paper 1 practice, standard level', 'en'], ['Arabic', /الورقة الأولى/, 'ar']]) {
  test(`self-marking in the single-file practice page, ${name}`, { skip }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'exam-self-'));
    const browser = await playwright.chromium.launch();
    try {
      const file = path.join(dir, 'practice.html');
      fs.writeFileSync(file, build().html);
      const page = await (await browser.newContext({ ...playwright.devices['iPad Mini'] })).newPage();
      page.setDefaultTimeout(10000);
      const problems = [];
      page.on('pageerror', (e) => problems.push(String(e)));
      await page.goto(pathToFileURL(file).href);
      await page.getByRole('button', { name: start }).first().tap();
      await page.getByRole('dialog').getByRole('button', { name: 'Close' }).tap();
      await page.getByRole('button', { name: 'Start writing now' }).tap();
      await page.locator('textarea:visible').first().fill('One two three');
      await page.locator('button:visible').filter({ hasText: /Question 1 of/ }).tap();
      await page.getByRole('button', { name: 'Go to review page' }).tap();
      await page.getByRole('button', { name: 'Finish practice' }).tap();
      await page.getByRole('dialog').getByRole('button', { name: /^Finish/ }).tap();
      const groups = page.getByRole('radiogroup');
      await groups.first().waitFor();
      assert.equal(await groups.count(), 4);
      await page.getByRole('group', { name: 'Your answer to Question 1' }).getByText('One two three').waitFor();
      for (const [i, n] of [5, 4, 3].entries()) await groups.nth(i).getByRole('radio', { name: String(n), exact: true }).tap();
      await page.getByText('Not finished, out of 20').waitFor();
      await groups.nth(3).getByRole('radio', { name: '2', exact: true }).tap();
      await page.getByText('14 out of 20, 70%').waitFor();
      await page.getByText('Grade boundaries (optional)').tap();
      await page.getByLabel('Grade 6 from %').fill('70');
      await page.getByText('14 out of 20, 70%, grade 6').waitFor();
      await page.getByText(/Your attempts on this device/).tap();
      await page.waitForTimeout(300);
      await page.reload();
      await page.getByText('14 out of 20, 70%, grade 6').waitFor();
      assert.equal(await page.getByText('Your attempts on this device (1)').count(), 1, 'one attempt, not two');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling');
      await shot(page, 'self-' + lang);
      assert.deepEqual(problems, []);
    } finally {
      await browser.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

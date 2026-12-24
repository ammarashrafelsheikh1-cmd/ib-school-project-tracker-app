'use strict';
// A new teacher, from the first start to a student writing, on the screens themselves.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { tempDir } = require('./helpers');
const { createApp } = require('../server.js');

let playwright = null;
try { playwright = require('playwright'); } catch { /* skipped below */ }
const shot = (page, name) => (process.env.SHOTS ? page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') }) : null);

test('first start: choose a password, find an empty console, run an exam', { skip: !playwright && 'Playwright is not installed' }, async () => {
  const app = createApp({ dataDir: tempDir('exam-first-') });
  await new Promise((ok) => app.server.listen(0, '0.0.0.0', ok));
  const browser = await playwright.chromium.launch();
  const problems = [];
  const open = async (options) => {
    const page = await (await browser.newContext(options)).newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => problems.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/status of 40[013]/.test(m.text())) problems.push(m.text()); });
    return page;
  };
  try {
    const base = app.startUrl().split('/setup')[0];
    const early = await open();
    await early.goto(base + '/teacher');
    await early.getByRole('heading', { name: 'Exam Room is not set up yet' }).waitFor();

    const page = await open({ viewport: { width: 1280, height: 800 } });
    await page.goto(app.startUrl());
    await page.getByLabel('Teacher password').fill('purple kettle march');
    await page.getByLabel('The same password again').fill('purple kettle');
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await page.getByText('The two passwords are not the same.').waitFor();
    await page.getByLabel('The same password again').fill('purple kettle march');
    await shot(page, 'first-1');
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await page.getByRole('heading', { name: 'Papers', level: 1 }).waitFor();
    await shot(page, 'first-2');
    await page.getByRole('link', { name: 'Sessions' }).click();
    await page.waitForTimeout(300);
    assert.deepEqual((await page.evaluate(() => Exam.teacher.api('GET', 'sessions').then((r) => (Array.isArray(r) ? r : r.sessions)))), [], 'no sessions to begin with');
    await shot(page, 'first-3');

    // The link in the server window works once only.
    await early.goto(base + '/setup');
    assert.match(early.url(), /\/teacher$/);

    const made = await page.evaluate(async () => {
      const post = (url, body) => Exam.teacher.api('POST', url, body);
      const r = await post('sessions', { examId: 'eng-p1-sl', title: 'First mock' });
      const s = r.session || r;
      await post(`sessions/${s.id}/action`, { action: 'start' });
      return s.code;
    });
    const student = await open({ ...playwright.devices['iPad Mini'] });
    await student.goto(app.joinUrls()[0] + '/');
    await student.getByLabel('Exam code').fill(made);
    await student.getByLabel('Full name').fill('Lena Osei');
    await student.getByLabel('Candidate number').fill('1');
    await student.getByRole('button', { name: 'Join', exact: true }).tap();
    await student.getByRole('dialog', { name: 'Directions' }).waitFor();

    await page.getByRole('button', { name: 'Security' }).click();
    await shot(page, 'first-4');
    await page.getByRole('dialog').getByRole('button', { name: 'Change password' }).click();
    await page.getByLabel('Password you use now').fill('purple kettle march');
    await page.getByLabel('New password, at least 10 characters').fill('seven copper boats');
    await page.getByLabel('New password again').fill('seven copper boats');
    await page.getByRole('dialog').getByRole('button', { name: 'Change password' }).click();
    await page.getByText('Password changed.').waitFor();
    const again = await open({ ...playwright.devices['iPad Mini'] });
    await again.goto(base + '/teacher');
    await again.getByLabel('Teacher password').fill('seven copper boats');
    await again.getByRole('button', { name: 'Sign in' }).tap();
    await again.getByRole('heading', { name: 'Papers', level: 1 }).waitFor();
    assert.deepEqual(problems, []);
  } finally {
    await browser.close();
    await app.close();
  }
});

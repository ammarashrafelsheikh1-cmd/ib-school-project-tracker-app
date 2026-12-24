'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PASSWORD, startApp, call } = require('./helpers');

let playwright = null;
try { playwright = require('playwright'); } catch { /* not installed */ }

test('the Security button: teacher pages on this computer only, and sign out everywhere', { skip: !playwright && 'needs Playwright' }, async () => {
  const app = await startApp();
  const browser = await playwright.chromium.launch();
  try {
    const page = await (await browser.newContext({ viewport: { width: 820, height: 1180 }, hasTouch: true })).newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error' && !/401/.test(m.text() + m.location().url)) errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${app.base}/teacher`);
    await page.getByLabel('Teacher password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).tap();
    const open = () => page.getByRole('button', { name: 'Security' }).tap();
    await open();
    await page.getByLabel('Teacher pages only on this computer').check();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/security.png` });
    await page.getByRole('button', { name: 'Save' }).tap();
    await page.getByText('now open only on this computer').waitFor();
    const outside = await call(app.base, 'GET', '/teacher', { headers: { 'X-Forwarded-For': '10.0.0.9' } });
    assert.equal(outside.status, 403);
    await page.reload();
    await open();
    assert.equal(await page.getByLabel('Teacher pages only on this computer').isChecked(), true);
    await page.getByRole('button', { name: 'Sign out everywhere' }).tap();
    await page.getByLabel('Teacher password').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await app.close();
  }
});

'use strict';
// Tablets: marking with a finger, scrolling with the highlighter on, and the on-screen keyboard.
const { test } = require('node:test');
const assert = require('node:assert');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { build } = require('../tools/build-practice.js');

let playwright = null;
try { playwright = require('playwright'); } catch { /* skipped below */ }

test('an iPad: finger highlighting, scrolling and typing above the keyboard', { skip: !playwright && 'Playwright is not installed' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'exam-touch-'));
  const browser = await playwright.chromium.launch();
  try {
    const file = path.join(dir, 'practice.html');
    fs.writeFileSync(file, build().html);
    const context = await browser.newContext({ ...playwright.devices['iPad Mini'] });
    const page = await context.newPage();
    // A stand-in for the iPad keyboard, which shrinks only the visual viewport.
    await page.addInitScript(() => {
      const fake = Object.assign(new EventTarget(), { kb: 0, scale: 1, offsetTop: 0, offsetLeft: 0 });
      Object.defineProperties(fake, { width: { get: () => innerWidth }, height: { get: () => innerHeight - fake.kb } });
      Object.defineProperty(window, 'visualViewport', { value: fake });
    });
    await page.goto(pathToFileURL(file).href);
    await page.getByRole('button', { name: 'Start Paper 1 practice, higher level' }).tap();
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).tap();
    await page.getByRole('button', { name: 'Start writing now' }).tap();
    assert.equal(await page.getByRole('button', { name: 'Full screen' }).count(), 0, 'no full screen on an iPad');

    await page.getByRole('button', { name: 'Highlight', exact: true }).tap();
    await page.getByRole('button', { name: 'Pink' }).tap();
    const cdp = await context.newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    const swipe = async (x, y, dx, dy) => {
      await touch('touchStart', x, y);
      for (let i = 1; i <= 8; i++) await touch('touchMove', x + (dx * i) / 8, y + (dy * i) / 8);
      await touch('touchEnd');
      await page.waitForTimeout(300);
    };
    const box = await page.getByText('We will be told that this is progress').boundingBox();
    await swipe(box.x + 20, box.y + 14, 140, 1);
    assert.match(await page.locator('.an-mark').first().textContent(), /^We will be told/);
    const top = () => page.locator('.st-scroll:visible').evaluate((e) => e.scrollTop);
    await swipe(box.x + 20, box.y + 14, 0, -120);
    assert.ok(await top() > 30, 'an upward swipe scrolls');
    assert.equal(await page.locator('.an-mark').count(), 1, 'and marks nothing');

    const answer = page.getByRole('textbox', { name: 'Your answer to question 1' });
    await answer.tap();
    await page.evaluate(() => { visualViewport.kb = 360; visualViewport.dispatchEvent(new Event('resize')); });
    await answer.pressSequentially('The writer');
    await page.waitForTimeout(400);
    const room = page.viewportSize().height - 360;
    const at = await answer.boundingBox();
    assert.ok(at.y >= 0 && at.y + at.height <= room, 'the answer sits above the keyboard');
    assert.ok(at.height > 250, 'and has room to write');
  } finally {
    await browser.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

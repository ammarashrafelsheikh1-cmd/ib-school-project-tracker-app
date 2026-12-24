'use strict';
// The teacher demo file: the whole path a visitor can take, at iPad size. engines.test.js opens it in WebKit and Firefox.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { tempDir } = require('./helpers');
const { build } = require('../tools/build-teacher-demo.js');

let playwright = null;
try { playwright = require('playwright'); } catch { /* skipped below */ }

async function visit() {
  const dir = tempDir('exam-demo-');
  fs.writeFileSync(path.join(dir, 'demo.html'), build().html);
  // As on claude.ai: inside a sandboxed frame.
  fs.writeFileSync(path.join(dir, 'frame.html'), '<!DOCTYPE html><style>body{margin:0}iframe{border:0;width:100vw;height:100vh}</style><iframe sandbox="allow-scripts allow-forms" src="demo.html"></iframe>');
  const browser = await playwright.chromium.launch();
  const problems = [];
  try {
    const outer = await (await browser.newContext(playwright.devices['iPad Mini landscape'])).newPage();
    outer.on('pageerror', (e) => problems.push(String(e)));
    outer.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
    await outer.goto('file://' + path.join(dir, 'frame.html'));
    const page = outer.frameLocator('iframe');
    const tap = (role, name) => page.getByRole(role, { name, exact: typeof name === 'string' }).first().tap({ timeout: 8000 });
    const see = (text) => page.getByText(text).filter({ visible: true }).first().waitFor({ timeout: 12000 });
    const shot = (n) => (process.env.SHOTS ? outer.screenshot({ path: path.join(process.env.SHOTS, `demo-${n}.png`) }) : null);

    await see('Short reading task, the bench');
    await tap('link', 'Sessions');
    await tap('link', 'Year 11 English, set B');
    await see('8 students, 6 online, 1 submitted');
    await shot(1);

    // A session the visitor makes: a class joins, the exam starts, time is skipped and they write.
    await tap('link', 'Sessions');
    await page.getByLabel('Paper', { exact: true }).selectOption('eng-p1-hl');
    await tap('button', 'Create session');
    await see(/^6 students/);
    await tap('button', 'Start exam');
    await page.getByRole('dialog').getByRole('button', { name: 'Start exam' }).tap({ timeout: 3000 });
    await see('Reading time left');
    await tap('button', 'Skip 5 minutes');
    await see('Five minutes have passed');
    await tap('button', 'Skip 5 minutes');
    await see('Writing time left');
    await see(/[1-9]\d words/);
    await shot(2);
    await tap('button', 'End exam');
    await page.getByRole('dialog').getByRole('button', { name: /^End/ }).tap({ timeout: 3000 });
    await see('Reopen session');

    // Marking.
    await tap('link', 'All sessions');
    await tap('link', 'Year 12 English, Paper 1 mock');
    await tap('button', 'Daniel Kowalski');
    await see('Humour in this post');
    for (const b of await page.getByRole('radio', { name: '4', exact: true }).all()) await b.check({ force: true });
    await see('16 out of 20');
    await see(/^Saved \d/);
    await shot(3);
    await shot(3);

    await tap('button', 'Print');
    await see('In the real app this prints the answers');
    await tap('button', 'Sign out');
    await see('The demo has no sign-in');
    assert.deepEqual(problems, []);
  } finally { await browser.close(); }
}

test('the teacher demo: watch a class, run a session, mark', { skip: !playwright && 'Playwright is not installed' }, visit);

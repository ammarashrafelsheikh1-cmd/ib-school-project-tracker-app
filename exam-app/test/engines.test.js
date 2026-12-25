'use strict';
// The same walk through the app in the engines behind Safari and Firefox, over WebDriver. Chromium is covered by the other tests.
// An engine that is not installed is skipped. Paths can be given with WEBKIT_DRIVER, WEBKIT_BROWSER, GECKODRIVER and FIREFOX.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { startApp, tempDir, Teacher, PASSWORD } = require('./helpers');
const { build } = require('../tools/build-teacher-demo.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const first = (...list) => list.find((p) => p && fs.existsSync(p));
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

const ENGINES = {
  webkit: {
    driver: first(process.env.WEBKIT_DRIVER, '/usr/bin/WebKitWebDriver'),
    browser: first(process.env.WEBKIT_BROWSER, '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser'),
    caps: (b) => ({ 'webkitgtk:browserOptions': { binary: b, args: ['--automation'] } }),
  },
  firefox: {
    driver: first(process.env.GECKODRIVER, '/usr/bin/geckodriver'),
    browser: first(process.env.FIREFOX, '/usr/bin/firefox'),
    caps: (b) => ({ browserName: 'firefox', 'moz:firefoxOptions': { binary: b, args: ['-headless', '-width', '1100', '-height', '820'] } }),
  },
};
const xvfb = first('/usr/bin/Xvfb');
const CTRL = '\uE009';

for (const [name, engine] of Object.entries(ENGINES)) {
  const skip = !engine.driver || !engine.browser || !xvfb ? `${name} is not installed` : false;
  test(`${name}: practice, Arabic, a joined exam and the teacher page`, { skip, timeout: 150000 }, async (t) => {
    const app = await startApp();
    const display = ':' + (100 + Math.floor(Math.random() * 800));
    const env = { ...process.env, DISPLAY: display, HOME: tempDir('exam-home-'), WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS: '1', LIBGL_ALWAYS_SOFTWARE: '1' };
    const port = await freePort();
    const kids = [spawn(xvfb, [display, '-screen', '0', '1200x900x24'], { stdio: 'ignore' })];
    await sleep(700);
    kids.push(spawn(engine.driver, name === 'webkit' ? [`--port=${port}`] : ['--port', String(port)], { env, stdio: 'ignore' }));
    let S = '';
    const wd = async (method, url, body) => {
      const r = await fetch(`http://127.0.0.1:${port}${url}`, { method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
      const { value } = await r.json();
      if (value && value.error) throw new Error(`${value.error}: ${String(value.message).slice(0, 200)}`);
      return value;
    };
    try {
      for (let i = 0; ; i++) { try { await wd('GET', '/status'); break; } catch (e) { if (i > 40) throw e; await sleep(200); } }
      const session = await wd('POST', '/session', { capabilities: { alwaysMatch: engine.caps(engine.browser) } });
      S = '/session/' + session.sessionId;
      t.diagnostic(`${session.capabilities.browserName} ${session.capabilities.browserVersion}`);
      await wd('POST', S + '/window/rect', { width: 1100, height: 820 }).catch(() => {});

      const js = (script, ...args) => wd('POST', S + '/execute/sync', { script, args });
      const until = async (what, fn) => {
        for (let i = 0; i < 60; i++) { const v = await fn(); if (v) return v; await sleep(150); }
        return assert.fail('timed out waiting for ' + what);
      };
      const el = async (xp) => Object.values(await until(xp, () => js(`const r = document.evaluate(arguments[0], document, null, 7, null);
        for (let i = 0; i < r.snapshotLength; i++) if (r.snapshotItem(i).getClientRects().length) return r.snapshotItem(i); return null;`, xp)))[0];
      const click = async (xp) => wd('POST', `${S}/element/${await el(xp)}/click`, {});
      const type = async (xp, text) => wd('POST', `${S}/element/${await el(xp)}/value`, { text });
      const B = (label) => `//button[normalize-space(.)="${label}"]`;
      const inDialog = (label) => '//div[contains(@class,"dialog")]' + B(label);
      const aria = (label) => `//button[@aria-label="${label}"]`;
      const open = async (path) => {
        await wd('POST', S + '/url', { url: app.base + path });
        await js("window.__e = []; addEventListener('error', (e) => __e.push(e.message)); addEventListener('unhandledrejection', (e) => __e.push(String(e.reason)));");
      };
      const clean = async (where) => assert.deepEqual(await js('return window.__e'), [], where);
      const value = () => js("return [...document.querySelectorAll('textarea.ed-text')].find((t) => t.offsetParent).value");
      const chord = (k) => type('//textarea', CTRL + k + '\uE000');

      await open('/practice');
      await click('//button[starts-with(@aria-label,"Start Paper 1 practice, standard")]');
      await click(inDialog('Close'));
      await click(B('Start writing now'));
      const line = 'The advertisement opens with a command.';
      await type('//textarea', line);
      assert.equal(await value(), line);

      await click(aria('Special characters'));
      await click('//button[contains(@class,"ed-key") and normalize-space(.)="é"]');
      assert.equal(await value(), line + 'é', 'special character');
      await click(aria('Undo'));
      assert.equal(await value(), line, 'undo');
      await click(aria('Redo'));
      assert.equal(await value(), line + 'é', 'redo');
      await click(aria('Undo'));

      await chord('a');
      await click(aria('Copy'));
      await click(aria('Cut'));
      assert.equal(await value(), '', 'cut');
      await click(aria('Paste'));
      await click(aria('Paste'));
      assert.equal(await value(), line + line, 'copy and paste inside the exam');
      const stopped = await js(`const t = [...document.querySelectorAll('textarea.ed-text')].find((n) => n.offsetParent), e = new Event('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(e, 'clipboardData', { value: { getData: () => 'zxqv from another page', files: [] } }); t.dispatchEvent(e); return e.defaultPrevented;`);
      assert.equal(stopped, true, 'paste from outside is blocked');

      await click(B('Highlight'));
      await click('//button[contains(@class,"st-pen blue")]');
      const drag = async (pointerType, n) => {
        const [x0, x1, y] = await js(`const b = [...document.querySelectorAll('.st-src p')].filter((p) => p.offsetParent && p.textContent.length > 40)[arguments[0]].getBoundingClientRect();
          return [b.left + 6, b.left + 126, b.top + 12].map(Math.round);`, n);
        const at = (x, ms) => ({ type: 'pointerMove', duration: ms, x, y });
        await wd('POST', S + '/actions', { actions: [{ type: 'pointer', id: pointerType, parameters: { pointerType },
          actions: [at(x0, 0), { type: 'pointerDown', button: 0 }, at(Math.round((x0 + x1) / 2), 150), at(x1, 150), { type: 'pointerUp', button: 0 }] }] });
        await sleep(400);
      };
      const marks = () => js("return document.querySelectorAll('.an-mark').length");
      await drag('mouse', 0);
      const one = await marks();
      assert.ok(one > 0, 'a mouse drag highlights');
      if (name === 'firefox') { // WebKitGTK's driver has no touch
        await drag('touch', 1);
        assert.ok(await marks() > one, 'a finger drag highlights');
      }
      const before = await marks();

      await js('history.back()');
      await sleep(1000);
      assert.equal(await value(), line + line, 'Back stays on the page');
      await wd('POST', S + '/refresh', {});
      await until('the paper after a reload', () => js("return !!document.querySelector('textarea.ed-text')"));
      assert.equal(await value(), line + line, 'answer kept after a reload');
      assert.equal(await marks(), before, 'highlights kept after a reload');

      await click('//button[starts-with(normalize-space(.),"Question 1 of")]');
      await click(B('Go to review page'));
      await click(B('Finish practice'));
      await click(inDialog('Finish'));
      await click(B('Choose another paper'));
      await click(B('Clear and continue'));
      await click('//button[contains(@aria-label,"الورقة الأولى")]');
      await click(inDialog('Close'));
      await click(B('Start writing now'));
      await type('//textarea', 'تبدأ الكاتبة بمشهد يومي');
      assert.equal(await value(), 'تبدأ الكاتبة بمشهد يومي');
      assert.equal(await js("return document.querySelector('.st-src').getBoundingClientRect().left > document.querySelector('.st-write').getBoundingClientRect().left"), true, 'text on the right');
      await until('the word count', () => js("return /^4 /.test(document.querySelector('.ed-count-n').textContent)"));

      const teacher = new Teacher(app.base);
      await teacher.login();
      const exam = (await teacher.req('GET', '/exams/quick-tour')).json;
      delete exam.id;
      const made = (await teacher.req('POST', '/exams', { ...exam, readingMinutes: 0, practice: false })).json;
      const r = (await teacher.req('POST', '/sessions', { examId: (made.exam || made).id, title: 'Room 4' })).json;
      const room = r.session || r;
      await open('/');
      await type('//input[@id="code"]', room.code);
      await type('//input[@id="name"]', 'Lena Osei');
      await type('//input[@id="number"]', '7');
      await click(B('Join'));
      await until('the lobby', () => js("return document.body.dataset.screen === 'lobby'"));
      await teacher.req('POST', `/sessions/${room.id}/action`, { action: 'start' });
      await click(inDialog('Close'));
      await click('//label[contains(@for,"-1")]');
      await click('//button[starts-with(normalize-space(.),"Question 1 of")]');
      await click('//button[starts-with(@aria-label,"Question 3,")]');
      await type('//textarea[contains(@class,"ed-text")]', 'The kettle sang.');
      await click('//button[starts-with(normalize-space(.),"Question 3 of")]');
      await click(B('Go to review page'));
      await click(B('Submit exam'));
      await click(inDialog('Submit'));
      await until('the last page', () => js("return document.querySelector('h1').textContent === 'Exam submitted'"));
      await clean('student page');
      assert.doesNotMatch(await js('return JSON.stringify(localStorage)'), /kettle|Lena/, 'nothing left on a shared device');
      await click(B('Back to the join page'));
      await sleep(800);
      await el('//input[@id="code"]');
      const got = (await teacher.req('GET', `/sessions/${room.id}/all`)).json.find((s) => s.number === '7');
      assert.equal(got.status, 'submitted');
      assert.equal(got.work.answers.q3, 'The kettle sang.');

      await open('/teacher');
      await type('//input[@type="password"]', PASSWORD);
      await click(B('Sign in'));
      await click('//a[normalize-space(.)="Sessions"]');
      await click('//a[normalize-space(.)="Room 4"]|//button[normalize-space(.)="Room 4"]');
      await el('//*[normalize-space(text())="Lena Osei"]');
      await clean('teacher page');

      // The teacher demo: one file, with the server's code running in the page.
      const demo = http.createServer((q, a) => { a.setHeader('Content-Type', 'text/html; charset=utf-8'); a.end(q.url === '/' ? build().html : ''); });
      await new Promise((ok) => demo.listen(0, '127.0.0.1', ok));
      try {
        await wd('POST', S + '/url', { url: `http://127.0.0.1:${demo.address().port}/` });
        await js("window.__e = []; addEventListener('error', (e) => __e.push(e.message)); addEventListener('unhandledrejection', (e) => __e.push(String(e.reason)));");
        await click('//a[normalize-space(.)="Sessions"]');
        await click('//a[normalize-space(.)="Year 11 English, set B"]');
        await el('//*[normalize-space(text())="Lena Osei"]');
        const words = () => js("return document.querySelector('.mo-live tbody').innerText.match(/\\d+ words/g).join()");
        const start = await words();
        await click(B('Skip 5 minutes'));
        await until('the students to write', async () => (await words()) !== start);
        await clean('teacher demo');
      } finally { demo.closeAllConnections(); demo.close(); }
    } finally {
      if (S) await wd('DELETE', S).catch(() => {});
      for (const k of kids) k.kill();
      await app.close();
    }
  });
}

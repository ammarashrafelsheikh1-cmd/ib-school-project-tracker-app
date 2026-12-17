#!/usr/bin/env node
// Driver for the IB planner page (index.html, a self-saving Claude artifact).
// Serves the unit over HTTP, opens it in headless Chromium and injects a fake
// Claude runtime: `sample` streams canned marking text, `artifact.publish`
// keeps the published page in memory and reloads the view, as the real viewer does.
//   node driver.cjs smoke                 scripted end-to-end check, exit 0 = pass
//   node driver.cjs repl [--no-claude] [--no-artifact] [--port N]   commands on stdin
const { chromium } = require('playwright'); // CommonJS on purpose: ESM import('playwright') fails here
const http = require('http'), fs = require('fs'), path = require('path'), zlib = require('zlib'), readline = require('readline');

const UNIT = path.resolve(__dirname, '../../..');
const SHOTS = process.env.SHOTS || '/tmp/ib-planner-shots';
const args = process.argv.slice(2), mode = args[0] || 'repl';
const flag = (f) => args.includes(f), opt = (f, d) => { const i = args.indexOf(f); return i > 0 ? args[i + 1] : d };
fs.mkdirSync(SHOTS, { recursive: true });

// ---- state kept in Node so it survives page reloads ----
let published = null, publishCount = 0, lastReload = Promise.resolve();
const cfg = { mode: 'ok', code: '', text: '', images: true }; // fake Claude behaviour
const calls = [], errors = [];

// ---- static server: serves the last published page in place of index.html, like the live artifact ----
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p === '/') p = '/index.html';
  if (p === '/index.html' && published) { res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' }); return res.end(published) }
  const f = path.join(UNIT, path.normalize(p));
  if (!f.startsWith(UNIT + path.sep) || f.includes(`${path.sep}.claude${path.sep}`)) { res.writeHead(403); return res.end() }
  fs.readFile(f, (e, b) => { if (e) { res.writeHead(404); return res.end('not found') } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(b) });
});

// ---- the fake runtime, injected before the page's own scripts ----
function fakeRuntime(o) {
  if (!o.claude) return;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const MARK = 'SCORE: 5/7\n## Mark breakdown\n| Part | Marks | Why |\n|---|---|---|\n| (a) | 2/2 | **Correct** method |\n| (b) | 3/5 | Lost A1 for rounding <br> and R1 |\n## Where marks were lost\n- Rounded too early in (b)\n## Full-mark version\n1. u₁ = 3, d = 4\n2. S₂₀ = 20/2 (2×3 + 19×4) = 820\n## What to practise next\n- Keep full accuracy <script>window.__pwned=1</script><img src=x onerror="window.__pwned=2">';
  const SIM = '**QUESTION:**\nFind the sum of the first 15 terms of 5, 9, 13, ... [4]\nMARKSCHEME:\nd = 4 (A1)\nS15 = 15/2 (2×5 + 14×4) (M1)(A1)\n= 495 (A1)\nTOTAL: 4';
  const CHAT = 'Here is the explanation.\n\n- First point\n- Second point';
  async function sample(input, op = {}) {
    const c = await window.__drvCfg(), chat = Array.isArray(input), last = chat ? input[input.length - 1].content : input;
    const imgs = op.images ? (op.images instanceof Blob ? [op.images] : [...op.images]) : [];
    await window.__drvCall({ kind: chat ? 'chat' : 'mark', turns: chat ? input.length : 1, prompt: last, first: chat ? input[0].content : '', images: imgs.map((b) => b.size), modelTier: op.modelTier || 'default', cache: op.cache });
    if (c.mode === 'fail') { await sleep(100); throw { code: c.code || 'upstream_error', message: 'driver fake failure' } }
    if (imgs.length && !c.images) throw { code: 'images_unavailable', message: '' };
    const text = c.text || (/Write one new practice question/.test(last) ? SIM : chat ? CHAT : MARK);
    let acc = '';
    for (const ch of text.match(/[\s\S]{1,40}/g)) {
      await sleep(c.mode === 'slow' ? 300 : 15);
      if (op.signal && op.signal.aborted) throw { code: 'cancelled', message: '', text: acc };
      acc += ch; op.onText && op.onText({ text: acc, delta: ch });
    }
    return { text: acc, truncated: false, modelTierApplied: op.modelTier || 'default' };
  }
  sample.limits = async () => { const c = await window.__drvCfg(); return { maxPromptBytes: 262144, ...(c.images ? { images: { maxCount: 6, maxInputBytes: 20971520, mediaTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] } } : {}), modelTiers: ['default', 'complex', 'quick'] } };
  sample.json = async (i, op) => JSON.parse((await sample(i, op)).text);
  const artifact = o.artifact ? { publish: async (html) => { await window.__drvPublish(html) } } : null;
  Object.defineProperty(window, 'claude', { value: { use: async (n) => { await sleep(30); return n === 'sample' ? sample : n === 'artifact' ? artifact : null } } });
}

let browser, ctx, page, base;
async function newContext(w = 1280, h = 900, rt = { claude: !flag('--no-claude'), artifact: !flag('--no-artifact') }) {
  if (ctx) await ctx.close();
  ctx = await browser.newContext({ viewport: { width: w, height: h } });
  await ctx.exposeFunction('__drvCfg', () => cfg);
  await ctx.exposeFunction('__drvCall', (r) => { calls.push(r) });
  await ctx.exposeBinding('__drvPublish', ({ page: p }, html) => { published = html; publishCount++; lastReload = new Promise((r) => setTimeout(r, 30)).then(() => p.reload()).catch(() => {}) });
  await ctx.addInitScript(fakeRuntime, rt);
  page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)\.com/.test(m.location().url || '')) errors.push('console: ' + m.text()) });
  return page;
}
const go = async (h) => { await page.goto(/^https?:/.test(h) ? h : base + '/index.html' + (h.startsWith('#') ? h : '#' + h)); await page.waitForSelector('#nav a') };
const shot = async (name, full = true) => { const f = path.join(SHOTS, name.replace(/\.png$/, '') + '.png'); await page.screenshot({ path: f, fullPage: full }); return f };

// ---- tiny PNG encoder for test photos (grayscale) ----
function png(w, h, fn) {
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = fn(x, y);
  const chunk = (t, d) => { const l = Buffer.alloc(4), c = Buffer.alloc(4), td = Buffer.concat([Buffer.from(t), d]); l.writeUInt32BE(d.length); c.writeUInt32BE(zlib.crc32(td) >>> 0); return Buffer.concat([l, td, c]) };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const PHOTOS = () => [
  { name: 'page1.png', mimeType: 'image/png', buffer: png(2000, 3200, (x, y) => (y % 40 < 3 ? 0 : 255)) }, // tall: split in two
  { name: 'page2.png', mimeType: 'image/png', buffer: png(600, 400, () => 200) },
];

async function smoke() {
  let n = 0; const fail = [];
  const check = (ok, what) => { n++; console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) fail.push(what) };
  const afterPublish = async (k) => { for (let i = 0; i < 100 && publishCount < k; i++) await page.waitForTimeout(100); await lastReload; await page.waitForSelector('#nav a') };
  await newContext();
  await go('#today');
  check((await page.textContent('#nav')).includes('Mark my work'), 'nav has the Mark my work tab');
  for (const h of ['#subjects', '#core', '#log']) { await go(h); check((await page.textContent('#app')).length > 200, `tab ${h} renders`) }
  await go('#mark');
  await page.waitForSelector('#mkdrop');
  await page.fill('#mkq', 'A sequence has u1 = 3 and d = 4. Find S20. [7]');
  await page.fill('#mka', 'S = 20/2 (6 + 76) = 820');
  await page.setInputFiles('#mkph', PHOTOS());
  await page.waitForSelector('.thumbs figure:nth-child(2)');
  console.log('shot ' + await shot('mark-form'));
  await page.click('#mkgo');
  await page.waitForSelector('#mkres .think');
  check(true, 'thinking state shows while Claude works');
  await page.waitForFunction(() => /5\/7/.test(document.querySelector('#mksc')?.textContent || '') && !document.querySelector('#mkres [data-mkstop]'));
  check(await page.$$eval('#mkfb table', (t) => t.length) === 1, 'markdown table rendered');
  check(await page.evaluate(() => !window.__pwned && !document.querySelector('#mkfb script,#mkfb img')), 'reply HTML is escaped, nothing executes');
  const c1 = calls[0] || {};
  check(c1.kind === 'mark' && c1.images.length === 3 && c1.modelTier === 'complex' && c1.cache === false, `marking call: ${c1.images && c1.images.length} images (tall page split), tier ${c1.modelTier}, cache ${c1.cache}`);
  check(/Math AA HL/.test(c1.prompt || '') && /SCORE:/.test(c1.prompt || ''), 'prompt names the subject and asks for a SCORE line');
  await afterPublish(1);
  check(/5\/7/.test(await page.textContent('#mkres')), 'after the self-publish reload, the result comes back from the page state');
  await page.waitForSelector('.thumbs figure:nth-child(2)', { timeout: 5000 }).catch(() => {});
  check(await page.$$eval('.thumbs figure', (f) => f.length) === 2, 'photos restored from IndexedDB after the reload');
  check(/"marks":\[\{/.test(published || ''), 'published page embeds the marking in its state JSON');
  console.log('shot ' + await shot('mark-result'));
  await page.click('[data-mkp="sim"]');
  await afterPublish(2);
  await page.waitForSelector('[data-mkuse]');
  const c2 = calls[1] || {};
  check(c2.kind === 'chat' && c2.images.length === 3, `follow-up sent as a chat with the photos again (${c2.images && c2.images.length})`);
  check(await page.$$eval('.qa details', (d) => d.length) === 1, 'similar question shows its markscheme folded away');
  await page.click('[data-mkuse]');
  check((await page.inputValue('#mkq')).startsWith('Find the sum') && await page.inputValue('#mkmk') === '4' && await page.inputValue('#mka') === '', '"Answer this one" fills the form with the new question');
  cfg.mode = 'slow'; await page.fill('#mkq', 'Stop test'); await page.fill('#mka', 'x'); await page.click('#mkgo');
  await page.waitForFunction(() => !document.querySelector('#mkthink') && (document.querySelector('#mkfb')?.textContent || '').length > 3);
  await page.click('#mkres [data-mkstop]');
  await page.waitForSelector('#mkres .alert');
  check((await page.textContent('#mkres .alert')).includes('Stopped.') && (await page.textContent('#mkfb')).trim().length > 0, 'Stop aborts the call and keeps the partial text');
  await page.click('[data-mk="dismiss"]');
  cfg.mode = 'fail'; cfg.code = 'rate_limited'; await page.click('#mkgo');
  await page.waitForSelector('#mkres .alert');
  check((await page.textContent('#mkres .alert')).includes('Too many requests'), 'rate_limited error shows a plain message');
  await page.click('[data-mk="dismiss"]'); cfg.mode = 'ok';
  await go('#s-phys'); await page.click('a[href="#mark-phys"]'); await page.waitForSelector('#mksub');
  check(await page.inputValue('#mksub') === 'phys' && await page.evaluate(() => location.hash) === '#mark', 'subject page link opens marking for that subject');
  await newContext(375, 800); await go('#mark'); await page.waitForSelector('#mkform');
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll at 375px');
  console.log('shot ' + await shot('mark-mobile'));
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' });
  console.log('shot ' + await shot('mark-mobile-dark', false));
  await newContext(1000, 800, { claude: false, artifact: false }); await go('#mark');
  await page.fill('#mka', 'x'); await page.click('#mkgo');
  await page.waitForFunction(() => /needs the planner/.test(document.querySelector('#mknote')?.textContent || ''));
  check(true, 'without Claude the page says marking needs Claude');
  check(errors.length === 0, 'no page or console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  console.log(fail.length ? `SMOKE FAIL (${fail.length} of ${n})` : `SMOKE PASS (${n} checks)`);
  return fail.length ? 1 : 0;
}

// ---- REPL: one command per line, from a terminal, tmux or a heredoc ----
const HELP = `nav <#view>            #today #subjects #s-<id> #mark #mark-<id> #core #log
click <sel>  fill <sel> <text>  select <sel> <value>  upload <sel> [testphotos|<file>...]
wait <sel> [ms]  waitjs <expr>  text <sel>  eval <js>
ss [name]              full-page screenshot into ${SHOTS}
size <w> <h>  theme dark|light|auto
reply ok|slow|fail <code>|text <file>|images on|off    fake Claude behaviour
calls [n|full]  published  state  errors  fresh  help  quit
Quote selectors with spaces: click '#mkask button.pri'. In text, \\n is a newline.`;
function tok(s) { const out = []; const re = /'([^']*)'|(\S+)/g; let m; while ((m = re.exec(s))) out.push(m[1] ?? m[2]); return out }
async function run(line) {
  const t = tok(line), c = t[0], a = t.slice(1), rest = () => line.replace(/^\s*\S+\s*/, '');
  switch (c) {
    case 'nav': await go(a[0] || '#today'); return location();
    case 'click': await page.click(a[0]); return 'ok';
    case 'fill': { const m = line.match(/^\s*fill\s+(?:'([^']*)'|(\S+))\s?([\s\S]*)$/); await page.fill(m[1] ?? m[2], m[3].replace(/\\n/g, '\n')); return 'ok' }
    case 'select': await page.selectOption(a[0], a[1]); return 'ok';
    case 'upload': await page.setInputFiles(a[0], a[1] === 'testphotos' ? PHOTOS() : a.slice(1)); return 'ok';
    case 'wait': await page.waitForSelector(a[0], { timeout: +(a[1] || 30000) }); return 'ok';
    case 'waitjs': await page.waitForFunction(rest(), null, { timeout: 60000 }); return 'ok';
    case 'text': return (await page.textContent(a[0]) || '').replace(/\s+/g, ' ').trim();
    case 'eval': return JSON.stringify(await page.evaluate(rest()));
    case 'ss': return await shot(a[0] || 'shot-' + Date.now());
    case 'size': await page.setViewportSize({ width: +a[0], height: +a[1] }); return 'ok';
    case 'theme': await page.evaluate((v) => { if (v === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = v }, a[0]); return 'ok';
    case 'reply': if (a[0] === 'images') cfg.images = a[1] !== 'off'; else if (a[0] === 'text') { cfg.text = fs.readFileSync(a[1], 'utf8'); cfg.mode = 'ok' } else { cfg.mode = a[0]; cfg.code = a[1] || ''; if (a[0] === 'ok') cfg.text = '' } return JSON.stringify(cfg).slice(0, 200);
    case 'calls': { if (a[0] === 'full') return calls.length ? calls[calls.length - 1].prompt : '(none)'; const from = Math.max(0, calls.length - (+a[0] || 5)); return calls.slice(from).map((x, i) => `#${from + i + 1} ${x.kind} tier=${x.modelTier} turns=${x.turns} images=${x.images.length} chars=${x.prompt.length}: ${x.prompt.slice(0, 160).replace(/\n/g, ' / ')}`).join('\n') || '(none)' }
    case 'published': return `count=${publishCount} bytes=${published ? Buffer.byteLength(published) : 0}`;
    case 'state': return JSON.stringify(await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('ibp-state') || 'null'); return s && { savedAt: s.savedAt, tasks: s.tasks.length, log: s.log.length, marks: (s.marks || []).map((m) => `${m.sub} ${m.got}/${m.out} ${m.title}`).slice(0, 5) } }));
    case 'errors': return errors.length ? errors.join('\n') : '(none)';
    case 'fresh': published = null; publishCount = 0; await newContext(); await go('#today'); return 'new context: empty storage, page from disk';
    case 'help': return HELP;
    case 'quit': case 'exit': return null;
    default: return 'unknown command; try help';
  }
}
const location = () => page.evaluate(() => location.hash || '(no hash)');

(async () => {
  await new Promise((r) => server.listen(+opt('--port', 0), '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
  let code = 0;
  try {
    if (mode === 'smoke') code = await smoke();
    else {
      await newContext(); await go('#today');
      console.log(`ready ${base}/index.html (fake Claude ${flag('--no-claude') ? 'off' : 'on'}, fake artifact ${flag('--no-artifact') || flag('--no-claude') ? 'off' : 'on'}); type help`);
      const rl = readline.createInterface({ input: process.stdin, terminal: false });
      for await (const line of rl) {
        if (!line.trim() || line.trim().startsWith('#!')) continue;
        console.log('> ' + line);
        try { const r = await run(line); if (r === null) break; console.log(r) } catch (e) { code = 1; console.log('ERR ' + String(e.message || e).split('\n')[0]) }
      }
    }
  } catch (e) { console.error('DRIVER ERROR', e); code = 1 }
  await browser.close(); server.close(); process.exit(code);
})();

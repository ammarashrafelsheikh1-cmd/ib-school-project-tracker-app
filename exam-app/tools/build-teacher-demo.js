'use strict';
// Writes dist/teacher-demo.html: the teacher console with made-up students, in one file that needs no server.
// It runs the real pages and the real lib/ files. Only what is in demo/ is different, and nothing is saved.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TITLE = 'Exam Room teacher demo';
const SEARCH = 'Demo of a teacher console for on-screen school language exams, with made-up students. Look through papers, create a '
  + 'session, start and pause an exam, watch students write, read their answers and mark them. Nothing is saved.';
const LIB = ['http', 'exams', 'media', 'sessions', 'grading', 'clock'];

const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const safeJs = (s) => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const script = (s) => `<script>\n${safeJs(s)}\n</script>\n`;

function once(text, from, to) {
  if (text.split(from).length !== 2) throw new Error(`Expected exactly one: ${from}`);
  return text.replace(from, () => to);
}

function build() {
  const exams = {};
  for (const f of fs.readdirSync(path.join(ROOT, 'exams')).filter((n) => n.endsWith('.json'))) exams[f] = read('exams', f);
  const files = [...LIB.map((n) => [n, read('lib', `${n}.js`)]), ['grades', read('public', 'js', 'grades.js')]]
    .map(([n, code]) => `${JSON.stringify(n)}: function (module, exports, require, Buffer) {\n${code}\n}`);
  const start = [
    script(`window.DEMO = { exams: ${JSON.stringify(exams).replace(/</g, '\\u003c')}, files: {\n${files.join(',\n')}\n} };`),
    script(read('demo', 'server.js')), script(read('demo', 'answers.js')), script(read('demo', 'class.js')),
  ].join('');

  let html = read('public', 'teacher.html');
  html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g, (_, href) => `<style>\n${read('public', href)}\n</style>`);
  html = html.replace(/<script src="([^"]+)"><\/script>\n/g, (_, src) => {
    let code = read('public', src);
    // The page's own address means nothing to a student here, so the example address is shown instead.
    if (src.endsWith('/teacher-sessions.js')) code = once(code, String.raw`if (!/^(localhost|127\.|\[::1\])/.test(location.hostname)) {`, 'if (false) {');
    return script(code);
  });
  html = once(html, '</head>', `<style>\n${read('demo', 'demo.css')}\n</style>\n</head>`);
  html = once(html, '<title>Exam Room for teachers</title>', `<title>${TITLE}</title>\n<meta name="claude:search" content="${SEARCH}">`);
  html = once(html, '<body class="te-body">', `<body class="te-body">
<div id="demo-strip" class="demo-strip" role="note" hidden>
  <p>Demo with made-up students. Try anything: nothing is saved, and real students cannot join.</p>
  <div><button type="button" id="demo-skip">Skip 5 minutes</button><button type="button" id="demo-again">Start again</button></div>
</div>
${start}`);
  if (/(?:src|href)="\/(?:js|css)\//.test(html)) throw new Error('Something was not put into the file');
  return { html };
}

if (require.main === module) {
  const out = path.join(ROOT, 'dist', 'teacher-demo.html');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const { html } = build();
  fs.writeFileSync(out, html);
  console.log(`Wrote ${out} (${Math.round(Buffer.byteLength(html) / 1024)} KB)`);
}

module.exports = { build };

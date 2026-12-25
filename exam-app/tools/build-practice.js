'use strict';
// Writes dist/practice.html: the practice page with its css, js and every
// practice exam inlined, so it opens by double click with no server.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TITLE = 'Exam Room practice papers';
const SEARCH = 'Practice page for on-screen school exams in English A and Arabic A, with a timer, source texts to '
  + 'highlight and a writing pane. Everything runs on this device and answers are not sent to a teacher.';

const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
// The HTML parser ends a script at "</script" and changes state at "<!--";
// the added backslash means nothing inside a JS string or regex.
const safeJs = (s) => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const safeCss = (s) => s.replace(/<\/(style)/gi, '<\\/$1');

function loadPracticeExams(dir) {
  const order = ['quick-tour'];
  const rank = (id) => (order.includes(id) ? order.indexOf(id) : order.length);
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))
    .filter((e) => e.practice)
    .sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
}

function build({ publicDir = path.join(ROOT, 'public'), examsDir = path.join(ROOT, 'exams') } = {}) {
  const asset = (ref) => {
    const file = path.join(publicDir, ref.split(/[?#]/)[0].replace(/^\.?\//, ''));
    if (!fs.existsSync(file)) throw new Error('practice.html refers to a missing file: ' + ref);
    return fs.readFileSync(file, 'utf8');
  };
  let html = fs.readFileSync(path.join(publicDir, 'practice.html'), 'utf8');

  // Replacement functions, not strings: the code contains "$&" and similar.
  html = html.replace(/<!--(?!\[)[\s\S]*?-->\s*/g, '');
  html = html.replace(/<link\b[^>]*>/gi, (tag) => {
    if (!/\brel=["']?stylesheet/i.test(tag)) return tag;
    const m = /\bhref=["']([^"']+)["']/i.exec(tag);
    return m ? '<style>\n' + safeCss(asset(m[1])) + '\n</style>' : tag;
  });

  const exams = loadPracticeExams(examsDir);
  const json = JSON.stringify(exams).replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const data = '<script type="application/json" id="exam-data">' + json + '</script>\n';
  html = html.replace(/<script\b[^>]*\bid=["']exam-data["'][^>]*>[\s\S]*?<\/script>\s*/i, '');

  // Scripts go at the end of the body, after the data, so "defer" is not needed.
  const code = [];
  html = html.replace(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>\s*<\/script>\s*/gi, (tag, src) => {
    code.push('<script>\n' + safeJs(asset(src)) + '\n</script>\n');
    return '';
  });
  if (!code.length) throw new Error('practice.html has no scripts to inline');
  if (!/<\/body>/i.test(html)) throw new Error('practice.html has no </body>');
  html = html.replace(/<\/body>/i, () => data + code.join('') + '</body>');

  html = html.replace(/<meta\b[^>]*\bname=["']claude:search["'][^>]*>\s*/i, '');
  const head = '<title>' + TITLE + '</title>\n<meta name="claude:search" content="' + attr(SEARCH) + '">';
  html = /<title>[\s\S]*?<\/title>/i.test(html)
    ? html.replace(/<title>[\s\S]*?<\/title>/i, () => head)
    : html.replace(/<head[^>]*>/i, (m) => m + '\n' + head);
  return { html, count: exams.length };
}

if (require.main === module) {
  const out = path.join(ROOT, 'dist', 'practice.html');
  const { html, count } = build();
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  console.log(`Wrote ${out} (${count} papers, ${Math.round(Buffer.byteLength(html) / 1024)} KB)`);
}

module.exports = { build };

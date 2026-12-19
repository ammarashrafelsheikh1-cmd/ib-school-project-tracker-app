// Build question-bank PDFs from plain-text sources.
// Usage: node build.js <srcDir> <outDir> [--rtl] [--no-pdf]
// Source format (blocks start with @):
//   title: ...            (header lines before first block)
//   subject: ...
//   intro: ...            (repeatable; becomes "Key ideas" bullets)
//   @mc                   multiple choice: stem lines, then A. B. C. D. lines, then "= X | explanation"
//   @sa <marks>           short answer: stem lines, then "= markscheme"
//   @st <marks> <title>   structured: context + (a) [n] parts, then "= markscheme"
//   @text <heading>       source text printed before Section A (not a question). Lines: "> " verse line,
//                         "[...]" visual description, otherwise paragraphs.
// Inline: $latex$ (KaTeX), {{chem}} (mhchem), **bold**, *italic*.
const fs = require('fs'), path = require('path');
const katex = require('katex'); require('katex/contrib/mhchem');

const [, , srcDir, outDir, ...flags] = process.argv;
const RTL = flags.includes('--rtl'), NOPDF = flags.includes('--no-pdf'), EXAM = flags.includes('--exam');
// --exam: answer space after every written part (ruled lines scaled by marks) and an answer box for multiple choice.
const nLines = m => Math.min(30, Math.max(3, Math.round(m * 2.5 + 1)));
const ans = m => EXAM ? `<div class="lines">${'<i></i>'.repeat(nLines(m))}</div>` : '';
fs.mkdirSync(outDir, { recursive: true });

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
let mathErrors = [];
function inline(s) {
  const parts = []; let out = '';
  s = s.replace(/\\\$/g, '\u0001');
  s = s.replace(/\{\{((?:[^{}]|\{[^{}]*\})+?)\}\}/g, (m, c) => { parts.push(['\\ce{' + c + '}', false]); return '\u0000' + (parts.length - 1) + '\u0000'; });
  s = s.replace(/\$\$(.+?)\$\$/g, (m, c) => { parts.push([c, true]); return '\u0000' + (parts.length - 1) + '\u0000'; });
  s = s.replace(/\$(.+?)\$/g, (m, c) => { parts.push([c, false]); return '\u0000' + (parts.length - 1) + '\u0000'; });
  out = esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*?)\*/g, '$1<i>$2</i>');
  return out.replace(/\u0000(\d+)\u0000/g, (m, i) => {
    const [tex, disp] = parts[+i];
    try { return katex.renderToString(tex, { displayMode: disp, throwOnError: true, strict: false }); }
    catch (e) { mathErrors.push(tex + ' :: ' + e.message.split('\n')[0]); return '<code>' + esc(tex) + '</code>'; }
  }).replace(/\u0001/g, '$');
}
// Lines starting with "|" form a data table; a "|---|" line after the first row makes it a header row.
function withTables(lines, fn) {
  const out = []; let rows = [];
  const flush = () => {
    if (!rows.length) return;
    const hdr = rows.length > 1 && /^\|[\s:|-]+\|?$/.test(rows[1]);
    const data = rows.filter((r, i) => !(hdr && i === 1)).map(r => r.replace(/^\||\|$/g, '').split('|').map(c => inline(c.trim())));
    out.push('<table class="dt">' + data.map((r, i) => '<tr>' + r.map((c, j) => (hdr ? i === 0 : j === 0) ? `<th>${c}</th>` : `<td>${c}</td>`).join('') + '</tr>').join('') + '</table>');
    rows = [];
  };
  for (const l of lines) { if (/^\s*\|/.test(l)) rows.push(l.trim()); else { flush(); if (l.trim() !== '') out.push(fn(l)); } }
  flush(); return out.join('');
}
const para = lines => withTables(lines, l => l.startsWith('- ') ? '<li>' + inline(l.slice(2)) + '</li>' : '<p>' + inline(l) + '</p>').replace(/(<li>.*?<\/li>)+/g, m => '<ul>' + m + '</ul>');

function parse(txt, file) {
  const lines = txt.replace(/\r/g, '').split('\n');
  const meta = { intro: [] }, blocks = [], texts = []; let cur = null; const errs = [];
  for (const raw of lines) {
    const l = raw.replace(/\s+$/, '');
    const tx = l.match(/^@text\s+(.*)$/);
    if (tx) { cur = { type: 'text', title: tx[1], body: [], ans: [] }; texts.push(cur); continue; }
    const m = l.match(/^@(mc|sa|st)\b\s*(\d+)?\s*(.*)$/);
    if (m) { cur = { type: m[1], marks: m[2] ? +m[2] : (m[1] === 'mc' ? 1 : 0), title: m[3] || '', body: [], ans: [] }; blocks.push(cur); continue; }
    if (!cur) { const h = l.match(/^(title|subject|intro|level|note):\s*(.*)$/); if (h) { h[1] === 'intro' ? meta.intro.push(h[2]) : meta[h[1]] = h[2]; } continue; }
    if (l.startsWith('= ') || l === '=') { cur.inAns = true; cur.ans.push(l.slice(2)); continue; }
    (cur.inAns ? cur.ans : cur.body).push(l);
  }
  blocks.forEach((b, i) => {
    const where = `${file} block ${i + 1} (${b.type})`;
    if (b.type === 'mc') {
      const opts = []; const stem = [];
      for (const l of b.body) { const o = l.match(/^([A-D])[.)]\s+(.*)$/); if (o) opts.push([o[1], o[2]]); else if (opts.length) opts[opts.length - 1][1] += ' ' + l.trim(); else stem.push(l); }
      b.stem = stem; b.opts = opts;
      if (opts.map(o => o[0]).join('') !== 'ABCD') errs.push(where + ': options are ' + opts.map(o => o[0]).join(''));
      const a = (b.ans[0] || '').match(/^([A-D])\s*(\|\s*(.*))?$/s);
      if (!a) errs.push(where + ': bad answer line "' + (b.ans[0] || '') + '"'); else { b.key = a[1]; b.expl = [a[3] || ''].concat(b.ans.slice(1)); }
    } else {
      if (!b.ans.length || !b.ans.join('').trim()) errs.push(where + ': no markscheme');
      if (!b.marks) {
        const s = b.body.join(' ').match(/\[(\d+)\]/g); if (s) b.marks = s.reduce((t, x) => t + +x.slice(1, -1), 0); else errs.push(where + ': no marks');
      }
      if (b.type === 'st') { const s = b.body.join(' ').match(/\[(\d+)\]/g); if (s) { const t = s.reduce((t, x) => t + +x.slice(1, -1), 0); if (t !== b.marks) errs.push(where + `: parts sum ${t} != ${b.marks}`); } }
    }
    if (!b.body.join('').trim()) errs.push(where + ': empty stem');
  });
  texts.forEach((t, i) => { if (!t.body.join('').trim()) errs.push(`${file} text ${i + 1}: empty`); });
  return { meta, blocks, texts, errs };
}

function norm(s) { return s.toLowerCase().replace(/[{}$\\_^()]/g, '').replace(/[^a-z0-9؀-ۿ ]+/g, ' ').replace(/\s+/g, ' ').trim(); }
function sim(a, b) { // word-bigram Jaccard
  const g = s => { const w = s.split(' '); const set = new Set(); for (let i = 0; i < w.length - 1; i++) set.add(w[i] + ' ' + w[i + 1]); return set; };
  const A = g(a), B = g(b); if (A.size < 4 || B.size < 4) return 0; let n = 0; for (const x of A) if (B.has(x)) n++; return n / (A.size + B.size - n);
}

const T = RTL ? { mc: 'القسم أ: أسئلة الاختيار من متعدد', sa: 'القسم ب: أسئلة الإجابة القصيرة', st: 'القسم ج: أسئلة مطوّلة ومتعددة الأجزاء', ans: 'الإجابات ومخطط التصحيح', key: 'مفتاح الإجابات', marks: 'درجة', q: 'السؤال', keyideas: 'أفكار أساسية', total: 'سؤالًا' } :
  { mc: 'Section A: Multiple choice', sa: 'Section B: Short answer', st: 'Section C: Structured and extended response', ans: 'Answers and markscheme', key: 'Answer key', marks: 'marks', q: 'Q', keyideas: 'Key ideas', total: 'questions' };
const PFX = { mc: 'A', sa: 'B', st: 'C' };
const LET = k => RTL ? ({ A: 'أ', B: 'ب', C: 'ج', D: 'د' })[k] || k : k;
const AR = n => RTL ? String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]) : String(n);

function srcText(t) {
  const lines = t.body.filter(l => l.trim() !== '').map(l => {
    if (l.startsWith('> ')) return '<p class="vl">' + inline(l.slice(2)) + '</p>';
    if (/^\[.*\]$/.test(l.trim())) return '<p class="vis">' + inline(l.trim().slice(1, -1)) + '</p>';
    return '<p>' + inline(l) + '</p>';
  }).join('');
  return `<div class="src"><p class="srch">${inline(t.title)}</p>${lines}</div>`;
}
function html(meta, blocks, texts = []) {
  const by = { mc: [], sa: [], st: [] }; blocks.forEach(b => by[b.type].push(b));
  const counts = `${blocks.length} ${T.total}: ${by.mc.length} MC · ${by.sa.length} SA · ${by.st.length} ST · ${blocks.reduce((t, b) => t + b.marks, 0)} ${T.marks}`;
  let q = texts.length ? `<h2>${RTL ? 'النصوص' : 'Source texts'}</h2>` + texts.map(srcText).join('') : '', a = '';
  for (const t of ['mc', 'sa', 'st']) {
    if (!by[t].length) continue;
    q += `<h2>${T[t]}</h2>`; a += `<h3>${T[t]}</h3>`;
    if (t === 'mc') a += `<table class="key"><tr>${by.mc.map((b, i) => `<td><b>${PFX.mc}${AR(i + 1)}</b> ${LET(b.key)}</td>`).join('')}</tr></table>`;
    by[t].forEach((b, i) => {
      const id = PFX[t] + AR(i + 1);
      if (t === 'mc') {
        const short = b.opts.every(o => o[1].length < 34 && !/\$\$/.test(o[1]));
        q += `<div class="q"><div class="qn">${id}</div><div class="qb">${para(b.stem)}<div class="opts ${short ? 'g4' : ''}">${b.opts.map(o => `<div><b>${LET(o[0])}</b> ${inline(o[1])}</div>`).join('')}</div>${EXAM ? `<div class="abox">${RTL ? 'الإجابة' : 'Answer'} <span></span></div>` : ''}</div></div>`;
        a += `<div class="a"><div class="qn">${id}</div><div class="qb"><p><b>${LET(b.key)}</b>${b.expl.join(' ').trim() ? ' — ' + inline(b.expl.join(' ').trim()) : ''}</p></div></div>`;
      } else {
        let partLines = false;
        const body = withTables(b.body, l => {
          const p = l.match(/^\s*(\((?:[a-h]|i{1,3}|iv|v)\)(?:\s*\((?:i{1,3}|iv|v)\))?)\s*(.*?)\s*(\[(\d+)\])?\s*$/);
          if (p) { if (p[4]) partLines = true; return `<div class="part"><span class="pl">${p[1]}</span><span class="pt">${inline(p[2])}</span>${p[3] ? `<span class="mk">[${AR(p[4])}]</span>` : ''}</div>${p[4] ? ans(+p[4]) : ''}`; }
          return l.startsWith('- ') ? '<ul><li>' + inline(l.slice(2)) + '</li></ul>' : '<p>' + inline(l) + '</p>';
        });
        q += `<div class="q"><div class="qn">${id}</div><div class="qb">${b.title ? `<p class="tt">${inline(b.title)}</p>` : ''}${body}<div class="tot">[${AR(b.marks)}]</div>${partLines ? '' : ans(b.marks)}</div></div>`;
        const ab = withTables(b.ans, l => {
          const p = b.type === 'st' && l.match(/^\s*(\((?:[a-h]|i{1,3}|iv|v)\)(?:\s*\((?:i{1,3}|iv|v)\))?)\s*(.*)$/);
          if (p) return `<div class="part"><span class="pl">${p[1]}</span><span class="pt">${inline(p[2])}</span></div>`;
          return l.startsWith('- ') ? '<ul><li>' + inline(l.slice(2)) + '</li></ul>' : '<p>' + inline(l) + '</p>';
        });
        a += `<div class="a"><div class="qn">${id}</div><div class="qb">${b.title ? `<p class="tt">${inline(b.title)}</p>` : ''}${ab}</div></div>`;
      }
    });
  }
  const fontDir = 'file://' + path.join(__dirname, 'node_modules/@fontsource');
  const kcss = 'file://' + path.join(__dirname, 'node_modules/katex/dist/katex.min.css');
  return `<!DOCTYPE html><html lang="${RTL ? 'ar' : 'en'}" dir="${RTL ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${esc(meta.title || '')}</title>
<link rel="stylesheet" href="${kcss}">
<style>
@font-face{font-family:Inter;src:url(${fontDir}/inter/files/inter-latin-400-normal.woff2);font-weight:400}
@font-face{font-family:Inter;src:url(${fontDir}/inter/files/inter-latin-600-normal.woff2);font-weight:600 700}
@font-face{font-family:Serif4;src:url(${fontDir}/source-serif-4/files/source-serif-4-latin-400-normal.woff2);font-weight:400}
@font-face{font-family:Serif4;src:url(${fontDir}/source-serif-4/files/source-serif-4-latin-600-normal.woff2);font-weight:600 700}
@font-face{font-family:Serif4;src:url(${fontDir}/source-serif-4/files/source-serif-4-latin-400-italic.woff2);font-style:italic}
@font-face{font-family:Naskh;src:url(${fontDir}/noto-naskh-arabic/files/noto-naskh-arabic-arabic-400-normal.woff2);font-weight:400}
@font-face{font-family:Naskh;src:url(${fontDir}/noto-naskh-arabic/files/noto-naskh-arabic-arabic-700-normal.woff2);font-weight:600 700}
@page{size:A4;margin:16mm 15mm 18mm}
body{font:10.5pt/1.5 ${RTL ? 'Naskh,' : ''}Serif4,"DejaVu Serif",serif;color:#16161d}
h1{font:700 22pt/1.15 ${RTL ? 'Naskh,' : ''}Inter,sans-serif;margin:0 0 4px;color:#1c2f8f}
.sub{font:600 10pt Inter,${RTL ? 'Naskh,' : ''}sans-serif;color:#555;margin:0 0 10px}
.note{font-size:9.5pt;color:#444;border-${RTL ? 'right' : 'left'}:3px solid #2340d8;padding:2px 10px;margin:8px 0 12px}
h2{font:700 14pt ${RTL ? 'Naskh,' : ''}Inter,sans-serif;color:#1c2f8f;border-bottom:1.5px solid #1c2f8f;padding-bottom:3px;margin:18px 0 8px;break-after:avoid}
h3{font:700 12pt ${RTL ? 'Naskh,' : ''}Inter,sans-serif;color:#1c2f8f;margin:14px 0 6px;break-after:avoid}
.ki{background:#f1f4fd;border-radius:6px;padding:6px 14px;margin:6px 0 10px}.ki p.h{font:600 10pt Inter,${RTL ? 'Naskh,' : ''}sans-serif;margin:4px 0}
.ki ul{margin:2px 0;padding-${RTL ? 'right' : 'left'}:18px}
.q,.a{display:grid;grid-template-columns:34px 1fr;gap:6px;padding:6px 0;border-bottom:.5px solid #dde1ee;break-inside:avoid}
.a{padding:4px 0}
.qn{font:700 10pt Inter,sans-serif;color:#2340d8;padding-top:1px}
.qb p{margin:0 0 4px}.qb ul{margin:2px 0 4px;padding-${RTL ? 'right' : 'left'}:18px}
.tt{font-weight:700}
.opts{display:grid;grid-template-columns:1fr;gap:2px 18px;margin-top:3px}.opts.g4{grid-template-columns:1fr 1fr}
.opts b{font-family:Inter,sans-serif;font-size:9.5pt;margin-${RTL ? 'left' : 'right'}:4px}
.part{display:grid;grid-template-columns:30px 1fr auto;gap:4px;margin:2px 0}.pl{font-weight:600}.mk{font:600 9pt Inter,sans-serif;color:#555;white-space:nowrap}
.tot{text-align:${RTL ? 'left' : 'right'};font:700 9pt Inter,sans-serif;color:#555}
.answers{break-before:page}
.lines{margin:2px 0 8px}.lines i{display:block;height:7.5mm;border-bottom:.6pt solid #b9bfd0}
.abox{display:flex;align-items:center;justify-content:flex-end;gap:6px;font:600 9pt Inter,${RTL ? 'Naskh,' : ''}sans-serif;color:#555;margin-top:4px}.abox span{display:inline-block;width:11mm;height:8mm;border:.8pt solid #556}
${EXAM ? '.q:has(.lines){break-inside:auto}' : ''}
.cand{display:grid;grid-template-columns:repeat(4,auto);gap:4px 10px;align-items:end;font:600 9.5pt Inter,${RTL ? 'Naskh,' : ''}sans-serif;color:#333;margin:6px 0 12px}.cand span{display:block;border-bottom:.8pt solid #556;height:7mm;min-width:30mm}
table.key{border-collapse:collapse;margin:4px 0 10px;width:100%}table.key tr{display:flex;flex-wrap:wrap}table.key td{width:12.5%;border:.5px solid #ccd;padding:2px 5px;font:9.5pt Inter,sans-serif}
.katex{font-size:1.05em}table.dt{border-collapse:collapse;margin:4px 0 6px;font-size:9.5pt}table.dt th,table.dt td{border:.5px solid #99a;padding:2px 8px;text-align:center}table.dt th{background:#eef1fa;font-weight:600}
code{font-size:9pt;color:#b00}
.src{border:.75px solid #b8c0dc;border-radius:4px;padding:8px 14px 6px;margin:8px 0 12px;background:#fcfcfe}
.src p{margin:0 0 5px}.src p.srch{font:700 10pt Inter,${RTL ? 'Naskh,' : ''}sans-serif;color:#1c2f8f;margin-bottom:6px}
.src p.vl{margin:0;padding-${RTL ? 'right' : 'left'}:18px}.src p.vis{font-style:italic;color:#3a3f55;background:#eef1fa;border-radius:3px;padding:4px 8px}
</style></head><body>
<h1>${inline(meta.title || '')}</h1><p class="sub">${inline(meta.subject || '')} · ${counts}</p>
${EXAM ? (RTL ? `<div class="cand">الاسم<span></span>التاريخ<span></span>الوقت المستغرق<span></span>الدرجة<span style="min-width:22mm"></span></div>` : `<div class="cand">Name<span></span>Date<span></span>Time taken<span></span>Score<span style="min-width:22mm"></span></div>`) : ''}
${meta.note ? `<p class="note">${inline(meta.note)}</p>` : ''}
${meta.intro.length ? `<div class="ki"><p class="h">${T.keyideas}</p><ul>${meta.intro.map(x => '<li>' + inline(x) + '</li>').join('')}</ul></div>` : ''}
${q}<div class="answers"><h2>${T.ans}</h2>${a}</div></body></html>`;
}

(async () => {
  const files = fs.readdirSync(srcDir).filter(f => f.endsWith('.txt')).sort();
  let total = 0, allErr = [], stems = [], summary = [];
  const built = [];
  for (const f of files) {
    mathErrors = [];
    const { meta, blocks, texts, errs } = parse(fs.readFileSync(path.join(srcDir, f), 'utf8'), f);
    const h = html(meta, blocks, texts);
    errs.push(...mathErrors.map(e => f + ' math: ' + e));
    allErr.push(...errs);
    const keys = blocks.filter(b => b.type === 'mc').map(b => b.key).join('');
    const dist = 'ABCD'.split('').map(k => k + (keys.split(k).length - 1)).join(' ');
    blocks.forEach((b, i) => stems.push([f, i + 1, norm((b.title || '') + ' ' + (b.stem || b.body).join(' ') + ' ' + (b.opts || []).map(o => o[1]).join(' '))]));
    total += blocks.length;
    summary.push(`${f}: ${blocks.length} (mc ${blocks.filter(b => b.type === 'mc').length}, sa ${blocks.filter(b => b.type === 'sa').length}, st ${blocks.filter(b => b.type === 'st').length}) keys ${dist}`);
    const base = f.replace(/\.txt$/, '');
    fs.writeFileSync(path.join(outDir, base + '.html'), h);
    built.push([base, meta.title]);
  }
  const dups = [];
  for (let i = 0; i < stems.length; i++) for (let j = i + 1; j < stems.length; j++) { const s = sim(stems[i][2], stems[j][2]); if (s > 0.6) dups.push(`${stems[i][0]}#${stems[i][1]} ~ ${stems[j][0]}#${stems[j][1]} (${s.toFixed(2)})`); }
  console.log(summary.join('\n')); console.log('TOTAL', total);
  if (allErr.length) console.log('ERRORS\n' + allErr.join('\n'));
  if (dups.length) console.log('NEAR-DUPLICATES\n' + dups.join('\n'));
  if (NOPDF) return;
  const { chromium } = require('playwright'); const br = await chromium.launch(); const pg = await br.newPage();
  for (const [base] of built) {
    await pg.goto('file://' + path.resolve(outDir, base + '.html')); await pg.evaluate(() => document.fonts.ready);
    await pg.pdf({ path: path.join(outDir, base + '.pdf'), format: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: '<div style="font:8px sans-serif;width:100%;text-align:center;color:#777"><span class="title"></span> · <span class="pageNumber"></span>/<span class="totalPages"></span></div>', margin: { top: '16mm', bottom: '18mm', left: '15mm', right: '15mm' } });
  }
  await br.close(); console.log('PDFs written to', outDir);
})();

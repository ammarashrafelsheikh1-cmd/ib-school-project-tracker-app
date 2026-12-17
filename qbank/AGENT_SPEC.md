# Brief for question-bank agents (read fully before starting)

You are one of 20 agents building original IB Diploma question banks for one student. The student asked for
"around 1000 questions per subject, the best quality possible", excluding past papers. Quality beats quantity:
a wrong answer key or an ambiguous question does more harm than a missing question. Work autonomously; do not ask
questions, do not spawn other agents, do not upload anything, do not build PDFs, and do not edit files outside
your assigned folder (fix agents: only the files listed in your assignment).

## 1. File format (plain UTF-8 text, one file per sub-topic, 25–60 questions per file)

File name: `NN Short topic title.txt`, where NN is a number in your assigned range (e.g. `12 Composite and inverse functions.txt`).

```
title: Composite and inverse functions
subject: IB Mathematics: Analysis and Approaches HL · Original question bank
note: One or two sentences: what the file covers, conventions (e.g. "Questions marked (HL) go beyond SL", "Take g = 9.81 m s⁻²", "No calculator unless stated").
intro: Key idea or formula 1 (becomes a "Key ideas" bullet at the top of the PDF; 3–7 intro lines)
intro: Key idea or formula 2

@mc
Stem line(s). Math in $...$ (KaTeX), e.g. If $f(x)=2x-3$ and $g(x)=x^2$, find $(f\circ g)(-2)$.
A. $-11$
B. $1$
C. $5$
D. $49$
= C | Explanation: $g(-2)=4$, then $f(4)=5$. Say why the tempting distractors are wrong (e.g. $49$ comes from $g(f(-2))$).

@sa 3
Stem. Marks in brackets are optional for @sa (header number is the total).
= Markscheme: $f'(x)=6x^2-2$ [1]; setting $f'(x)=0$ [1]; $x=\pm\dfrac{1}{\sqrt3}$ [1].

@st 8 Short descriptive title
Context paragraph (data, scenario, a table if useful).
(a) Part question. [2]
(b) (i) Part question. [2]
(ii) Part question. [4]
= (a) ... [1] ... [1]
(b) (i) ... (ii) ...
```

Rules the parser enforces (it will report errors):
- `@mc`: exactly four options labelled `A.` `B.` `C.` `D.` (Latin letters even in Arabic files), then one answer line `= X | explanation`.
- `@sa <marks>` and `@st <marks> <title>` need a markscheme starting with `= `. In `@st`, every part ends with `[n]`
  (Western digits) and the parts must add up to the header total.
- Inline formatting: `$...$` inline math, `$$...$$` display math, `{{...}}` chemistry/nuclear notation via mhchem
  (e.g. `{{^{14}_{6}C -> ^{14}_{7}N + e- + \bar{\nu}_e}}`), `**bold**`, `*italic*`. Lines starting `- ` become bullets.
- A literal dollar sign MUST be written `\$` (e.g. `\$12 500`), otherwise it starts a math formula. Business agents: every currency amount.
- Tables: consecutive lines starting with `|`; a `|---|---|` line after the first row makes it a header row.
- `@text <heading>` (optional) prints a source text before the questions: lines starting `> ` are verse lines,
  a whole line in `[...]` is a shaded visual description, other lines are paragraphs. Refer to it as "Text 1" etc.
- No images are possible: describe graphs and diagrams in words, coordinates or tables.
- KaTeX supports \dfrac, \sqrt, \int, \sum, \lim, \vec, \mathbf, \begin{pmatrix}...\end{pmatrix}, \begin{cases}, \text{}, \ln, \log_{a}, \sin^{-1}, \overline{x}, \hat{p}, \mathrm{P}(X=x), \sigma, \mu, \infty, \approx, \leq, \geq, \neq, \pm, \times, \cdot, \degree (or ^\circ). Units: `$9.81\ \text{m s}^{-2}$` or plain text "9.81 m s⁻²".

## 2. Quality rules (all mandatory)

1. Original: invent every context, name, company, place and data set. Never copy or lightly edit IB past-paper,
   textbook or website questions. Invented companies/people only for case studies (no real brands in scenarios).
2. Distinct: no number-swapped clones. Two questions on the same skill must differ in context, structure or reasoning
   (e.g. forward vs reverse problem, a twist, a different representation). The build flags near-duplicates; fix them.
3. Correct: verify EVERY calculation with python3 before writing it (math, fractions, statistics, scipy/sympy if
   installed; check with `python3 -c "import sympy"`). Recompute all numeric options and keys. State units and give
   answers to a sensible number of significant figures (IB default: 3 s.f. for inexact answers).
4. Syllabus: follow the current IB subject guide for your course. Mark content beyond SL with "(HL)" at the start of
   the stem when the subject is SL, or content that is HL-only when the subject is HL ("(AHL)" for Math AA HL
   additional higher level is fine). Do not include content from other courses.
5. Command terms: use IB command terms accurately (state, define, outline, describe, explain, calculate, determine,
   estimate, show that, sketch, deduce, compare, analyse, discuss, evaluate, examine, justify, to what extent, suggest).
6. Mix per file (unless your assignment says otherwise): roughly 40–55% @mc, 25–35% @sa, 15–25% @st. Build difficulty
   from recall to exam-style application; include several harder, multi-step questions in every file.

### Multiple choice
7. Exactly one defensible correct answer. Distractors are plausible near-misses built from real misconceptions or
   specific errors (wrong formula, sign or unit slip, reversed ratio, confusing two related terms). No joke options.
8. Length/form cues: options of similar length and grammatical form. The correct option must NOT usually be the longest:
   aim for it being the longest in no more than about 35–40% of a file's MCs (`check.py` reports this). Never use
   "all of the above", "none of the above", "both A and B" or "I only / I and II" formats.
9. Numeric options: list them in ascending order, and vary the position of the key by hand across the file
   (the balancing script cannot move numeric options).
10. The explanation names the correct content and why the main distractors fail. It must NEVER refer to options by
    letter or position ("A is wrong", "the second option"), because options get shuffled.

### Short answer and structured
11. IB-style markschemes: one [1] per marking point; "Award [1] for ..."; "Accept ..." for valid alternatives; "ECF"
    (error carried forward) where a later part depends on an earlier answer; for discuss/evaluate/[10]-mark parts give
    the key points expected and a brief level guide. Show full worked solutions for calculations.
12. @st items should read like real exam questions: a context, then parts that build (data → calculation → explanation
    → evaluation). Total marks typically 6–15.

## 3. Workflow (repeat for every file)

1. Plan your file list and per-file counts first (sub-topics from the subject guide) so that your total meets the target.
2. If you can use Google Drive tools (ToolSearch "select:mcp__Google_Drive__read_file_content"), read the existing
   bank doc named in your assignment and avoid duplicating its questions. If not available, skip this step.
3. Write the file with the Write tool in your folder. Verify every number with python3 as you go.
4. `python3 /home/user/qbank/tools/balance.py "<file>"`  (evens out MC answer letters by safe swaps)
5. `node /home/user/qbank/tools/build.js <your folder> <your folder>-out --no-pdf`  (lint: fix every error, KaTeX error and NEAR-DUPLICATE it reports)
6. `python3 /home/user/qbank/tools/check.py "<file>"`  (key distribution, length bias, letter references: fix what it flags)
7. `python3 /home/user/qbank/tools/keys.py "<file>"`  (prints each MC's key and option text: read it and confirm every key is right)
8. Re-read the file once as a strict examiner: ambiguous wording, two defensible answers, wrong arithmetic, missing units,
   markscheme marks not matching the header. Fix before moving on.

## 4. Finish

When all files are done and clean, reply with a short report: folder, file list with counts (MC/SA/ST), total,
anything you were unsure about (and how you resolved it), and any questions you deliberately left out for accuracy.

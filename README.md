# ib-school-project-tracker-app

An IB Diploma planner, an original question bank for six subjects, and an on-screen exam app for language papers.

## ib-planner

`ib-planner/index.html` is a single-page planner (published as a Claude artifact) that tracks subjects, components, deadlines and study, and includes a "Mark my work" tab where Claude marks mocks and answers. `ib-planner/.claude/skills/run-ib-planner/` is a Claude Code skill for launching and testing it.

## exam-app

`exam-app/` is a small web server a school runs for on-screen language mocks: students join with a code, read, annotate and write against a timer, and the teacher watches and marks. Start it with `node exam-app/server.js` (Node 22 or later, nothing to install). See `exam-app/README.md`.

## qbank

Original practice questions (no past-paper content), written to the current IB guides.

- `chem/`, `eng/`: Chemistry SL and English A: Language and Literature HL banks.
- `stage/<subject>/`: the Math AA HL, Physics HL, Business Management SL and Arabic A SL banks as published, one file per topic.
- `work/<id>/`: the same files per writing section, plus top-up sections in progress.
- `assign/`: the brief for each section; `AGENT_SPEC.md`: the file format and quality rules; `PROGRESS.md`: the log.
- `tools/`: `build.js` lints a folder and builds PDFs (`node tools/build.js <src> <out> [--rtl] [--no-pdf]`; run `npm install` in `tools/` first), `check.py` and `keys.py` check answer keys, `stop.sh` lists new or changed files.

PDF output (`qbank/out/`) is not stored here; rebuild it with `build.js`.

Google Drive file and folder IDs in this copy are replaced with `DRIVE_ID_REMOVED`, so the planner's Drive links do not open from here. The live planner keeps the real links.

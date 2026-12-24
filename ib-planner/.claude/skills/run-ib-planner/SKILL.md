---
name: run-ib-planner
description: Run, drive, test and screenshot the IB planner page (index.html, a self-saving Claude artifact with Claude marking of answers and mocks). Use when asked to start or open the planner, check a change to it, run its smoke test, take a screenshot of a view, or try the "Mark my work" flow without a real Claude runtime.
---

# Run the IB planner

The planner is one self-contained page, `index.html`, published as a private Claude artifact. Inside Claude it saves itself through `claude.use('artifact')` (each save republishes the whole page and every open view reloads) and marks work through `claude.use('sample')`. Neither exists in this container, so drive it with `.claude/skills/run-ib-planner/driver.cjs`: it serves the page, opens it in headless Chromium and injects a fake runtime. That runtime has a fake Claude that streams canned marking text, and an in-memory artifact store that reloads the page on publish, as the real viewer does.

All paths below are relative to `/home/user/ib-planner/`.

## Prerequisites

Nothing to install here: Node 22 and Playwright with Chromium are preinstalled, and `require('playwright')` resolves from `/opt/node-tools/node_modules`. There is no `package.json` and no build step. tmux (preinstalled) is only needed for the interactive form.

## Run (agent path)

Smoke check. Run it after every change to `index.html`:

```bash
node .claude/skills/run-ib-planner/driver.cjs smoke
```

It runs 72 checks in about 35 s and ends with `SMOKE PASS (72 checks)` and exit 0. The first part covers:

- every tab renders;
- a marking with two test photos (the tall one is split, so 3 images are sent) streams a 5/7 result;
- Claude's reply is escaped (the fake reply carries a `<script>` and an `<img onerror>` probe);
- the self-publish reload restores the result from page state and the photos from IndexedDB;
- the follow-up chat re-sends the photos, and "Answer this one" refills the form;
- Stop and a `rate_limited` error each show their message;
- the `#mark-<subject>` link opens marking for that subject;
- there's no sideways scroll at 375 px;
- the page without Claude shows its "needs Claude" note;
- there are no console errors.

The second part (`faults()` in the driver) has one check for each fault found in the page before: HTML in saved, typed and Claude text, broken or oversized saved data, every migration step, midnight, forgotten stopwatches, the plan and its editor, typing while the page redraws, undo, backup, publishing, the guide, control sizes and timers. It fixes the clock with `page.clock` and brings its own saved data (`STATE()`), so the student's data can change without breaking it. Add a check there for each new fault.

Screenshots go to `/tmp/ib-planner-shots/` (`mark-form.png`, `mark-result.png`, `mark-mobile.png`, `mark-mobile-dark.png`). Set `SHOTS=<dir>` to change that.

Scripted session: pipe commands in, one per line. The script stops at end of input, with exit 1 if any command errored.

```bash
node .claude/skills/run-ib-planner/driver.cjs repl <<'EOF'
nav #mark
fill #mkq A sequence has u1 = 3 and d = 4. Find S20. [7]
fill #mka S = 20/2 (6 + 76) = 820
upload #mkph testphotos
click #mkgo
waitjs /5\/7/.test(document.querySelector('#mksc')?.textContent || '')
calls
ss marked
reply fail rate_limited
click #mkgo
wait '#mkres .alert'
text '#mkres .alert'
published
errors
EOF
```

Interactive, under tmux:

```bash
tmux new-session -d -s ibp -x 200 -y 50 'node .claude/skills/run-ib-planner/driver.cjs repl'
timeout 30 bash -c 'until tmux capture-pane -t ibp -p | grep -q "^ready"; do sleep 0.2; done'
tmux send-keys -t ibp 'nav #mark-chem' Enter
tmux send-keys -t ibp 'ss chem-mark' Enter
timeout 30 bash -c 'until tmux capture-pane -t ibp -p | grep -q "chem-mark.png"; do sleep 0.2; done'
tmux capture-pane -t ibp -p | grep -v '^$' | tail -5
tmux send-keys -t ibp 'quit' Enter
```

`capture-pane` prints the whole 50-row pane, so filter out the blank rows before `tail`.

| command | what it does |
|---|---|
| `nav <#view>` | `#today`, `#subjects`, `#s-<id>`, `#mark`, `#mark-<id>`, `#core`, `#log`. Subject ids: `math phys chem bm eng ara` |
| `click / fill / select / upload <sel> ...` | Playwright actions. `upload <sel> testphotos` attaches a 2000×3200 and a 600×400 PNG |
| `wait <sel> [ms]`, `waitjs <expr>` | wait for an element, or for a JS expression to be true |
| `text <sel>`, `eval <js>` | read text, or evaluate in the page (prints JSON) |
| `ss [name]` | full-page screenshot to `/tmp/ib-planner-shots/<name>.png` |
| `size <w> <h>`, `theme dark\|light\|auto` | viewport and colour scheme |
| `reply ok\|slow\|fail <code>\|text <file>\|images on\|off` | what the fake Claude does next: canned text, 300 ms per chunk, reject with an error code, stream a file, or hide image support |
| `calls [n\|full]` | prompts the page sent to Claude (kind, tier, images, start of prompt); `full` prints the last prompt whole |
| `published`, `state` | publish count and size; planner state summary from localStorage (`null` until the page has saved once) |
| `errors`, `fresh`, `help`, `quit` | page errors so far; new context with empty storage and the page from disk; list commands; exit |

Quote selectors that contain spaces: `click '#mkask button.pri'`. In `fill` text, `\n` becomes a newline.

The flags are `--no-claude` (no `window.claude` at all: the page as it behaves outside Claude), `--no-artifact` (fake Claude, but saves only reach localStorage and nothing reloads) and `--port N`.

## Run (human path)

```bash
python3 -m http.server 8765 --bind 127.0.0.1   # then open http://127.0.0.1:8765/index.html; Ctrl-C stops it
```

Outside Claude the page saves to the browser's localStorage, and the marking tab says it needs Claude. That's expected.

## Test

The smoke check above is the test suite. To check that the main script parses without running it:

```bash
node -e "const s=require('fs').readFileSync('index.html','utf8');new Function(s.match(/<script id=\"main\">([\s\S]*?)<\/script>/)[1]);console.log('main script parses')"
```

## Publishing

The live copy is the artifact with slug `771cdbf9-b41d-47b0-80fb-bdb91c3f9b38` ("IB planner"). It is published with the claude-artifacts tools (`publish_files` with this `index.html` and the live `base_version`), not from the shell. The marking code sends images through `sample`, so the artifact must declare `sample: {images: true}` next to `artifact: {}`. Declare first, then publish the code. `read_declaration` shows what is stored.

## Gotchas

- **The page rebuilds itself from parts when it saves.** `buildDoc()` assembles the published document from the `<script id="hd">` text copy of `<head>`, `#css`, the `#state` JSON, `#main` and the `BODY` constant. Change `<head>` (the title, or the `claude:search` meta) in both the real head and the `hd` copy. Put any new markup outside `#app` into `BODY`. Otherwise the next save quietly reverts it.
- **Every save reloads the page in the real viewer.** In-memory UI is lost on reload, so the marking feature persists its own pieces:

  | What | Where it's kept |
  |---|---|
  | Results | `S.marks` in page state |
  | Photos | IndexedDB `ibp-mk` |
  | Open result | sessionStorage `ibp-mk-open` |
  | Current view | sessionStorage `ibp-hash` |
  | Draft form | localStorage `ibp-mk-draft` |

  The driver's fake artifact reproduces the reload, so test this way and not with `--no-artifact`.
- **After the first publish, the driver serves the published copy of `index.html`, not the file on disk.** Run `fresh`, or restart the driver, after editing the file.
- **Saved state wins by `savedAt`.** The localStorage state (`ibp-state`) beats the state embedded in the page when its `savedAt` is newer. Use `fresh` for a clean start. Older saved states have no `marks` array; the loader adds one.
- **Publishing is delayed on purpose.** It happens about 1.5 s after the last save. It's also held while a text field has focus, a dialog is open or a marking call is running (`mkBusy`), because the reload would lose the text or cut the stream. Leaving the field starts it again. `published` can therefore read 0 right after an action; use `waitjs`.
- **`render()` compares, it does not replace.** It builds the HTML of the open tab and `morph()` changes only the nodes that differ, so focus, typed text and open sections stay. A form control follows the saved data only when its default value changed. `render(true)` redraws the whole tab: use it when a form has to take new values (the marking form does).
- **All saved data goes through `clean()`** when it is loaded, restored or taken from another tab. It checks the type of everything and drops nothing it does not know. When you add a field to the state, add it there too if it is an id, date, number, colour or link, because the views put those into HTML. If `clean()` had to change something, the old text is kept in localStorage `ibp-rescue`.
- **Plan changes have a start day.** `planFromToday()` puts the old sessions and free days into `S.plan.old` with an `until` date, so earlier days keep their subjects. `planFor(day)` picks the right one.
- **Other keys on the device:** `ibp-forms` (unsent form text), `ibp-undo`, `ibp-guide` in sessionStorage; `ibp-before` (planner before a restore) and `ibp-rescue` in localStorage.
- **`TODAY` can change** while the page is open (`newDay()`), so do not copy it into a constant.
- **New state must be declared above `render()`.** The script ends with a call to `render()`. Any `let` that a view reads must be declared above `function render()`, or loading straight into that view throws a temporal dead zone error. The marking block sits just above `render()` for this reason.
- **The result panel shows a placeholder first.** Before the first streamed text it shows "Reading your work… N s", so `#mkfb` is never empty. To act on real text (Stop, for example), wait until `#mkthink` is gone.
- **`#mark-<id>` is rewritten to `#mark`** with `history.replaceState`, after the subject is copied into the draft. `nav #mark-chem` ends on `#mark` with Chemistry selected.
- **Tall pages are split before sending.** A photo over 2.6 MP and taller than 1.15 times its width is sent as two overlapping halves when slots allow. Two test photos therefore become 3 images in `calls`.
- **Claude's text is untrusted.** `md()` escapes it before adding any markup. Keep it that way, and keep the probe in the fake reply.

## Troubleshooting

- **`ERR_MODULE_NOT_FOUND` for `playwright` from an `.mjs` or `--input-type=module` script:** ESM resolution here doesn't find the preinstalled package, but `require` does. Keep drivers in CommonJS (`driver.cjs`).

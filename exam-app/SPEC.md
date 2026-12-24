# Exam Room: technical contract

A school-run, on-screen exam app for IB language papers (English A, Arabic A, language B), in the spirit of the
SAT's Bluebook: join with a code, read a source text beside a writing pane, highlight and annotate, timer,
review page, autosave that survives lost wifi. It is for mocks and class tests and is not affiliated with the IB or
the College Board. Do not copy Bluebook's artwork, wording or branding.

## Ground rules

- Node 22, zero npm dependencies. CommonJS on the server. No build step for the served app.
- Browser code: classic scripts (no modules, no bundler). Each file is an IIFE that adds to `window.Exam`.
  Must work over plain `http://` on a LAN: no `crypto.randomUUID`, service workers or clipboard API on required paths.
- No external hosts: no CDN, web fonts or analytics. Latin UI: system-ui stack. Reading text: Charter, "Iowan Old Style",
  Georgia, serif. Arabic: "Noto Naskh Arabic", "Geeza Pro", "Traditional Arabic", "Segoe UI", serif.
- UI chrome is English. Exam content may be RTL: use `dir`/`lang` on content and CSS logical properties.
- All exam, student and teacher text is untrusted: `textContent` or `Exam.util.esc`. Never raw innerHTML.
- No alert/confirm/prompt: use `Exam.util.dialog`. Everything keyboard operable, visible focus, 44px targets in the student UI.
- Never lose student writing. When in doubt keep it and flag it for the teacher.
- Plain wording in UI: sentence case, no emoji, no hype, no em dashes.

## Files and owners (edit only your own files)

| Agent | Files |
|---|---|
| 1 core server | `server.js`, `lib/http.js`, `lib/store.js`, `package.json` |
| 2 auth/exams/media | `lib/auth.js`, `lib/exams.js`, `lib/media.js` |
| 3 sessions/sitting | `lib/sessions.js`, `lib/clock.js` |
| 4 student shell | `public/index.html`, `public/practice.html`, `public/js/student.js`, `public/css/student.css` |
| 5 passage/annotation | `public/js/markup.js`, `public/js/annotate.js`, `public/css/annotate.css` |
| 6 writing/tools | `public/js/editor.js`, `public/js/tools.js`, `public/css/tools.css` |
| 7 transport/guard/util | `public/js/util.js`, `public/js/transport.js`, `public/js/guard.js`, `public/css/base.css` |
| 8 teacher shell, exam editor | `public/teacher.html`, `public/js/teacher.js`, `public/js/teacher-exams.js`, `public/css/teacher.css` |
| 9 teacher monitor/marking | `public/js/teacher-sessions.js`, `public/css/monitor.css` |
| 10 content, build, tests, docs | `exams/*.json`, `tools/build-practice.js`, `test/*`, `README.md` |

Other agents are writing the other files at the same time. If a file you depend on is not there yet, code to this contract
and test with a small stub in your scratch folder. Do not commit, push, or edit this spec.
If the contract is wrong or missing something, make the smallest choice and say so in your final report.

## Data model

Exam (`exams/<id>.json` are read-only starter papers; teacher-made ones live in `data/exams/<id>.json`):

```
{ id, title, subject, lang:"en"|"ar"|"fr"|"es"|..., dir:"ltr"|"rtl",
  readingMinutes: 5, minutes: 75,
  choose: 1 | null,          // answer exactly this many of parts; null = answer all
  instructions: "markup",
  practice: true|false,      // true = listed on the public practice page
  parts: [ { id:"p1", title:"Text 1", source:"markup or ''", dir?:, lang?:,
     questions:[ { id:"q1", type:"essay"|"short"|"mc", prompt:"markup", marks:20,
                   options?:["..."], answer?:0, wordGuide?:"" } ] } ] }
```
Part ids are unique in an exam; question ids are unique across the whole exam. `answer` (mc key) must be stripped before anything goes
to a student sitting a session. In practice mode it may be sent.

Markup (rendered by `Exam.markup.render`): one paragraph per line; blank lines ignored; `**bold**`, `*italic*`, `## heading`,
`- ` bullet, `> ` verse line (consecutive lines keep line breaks), a whole line in `[...]` = visual description box,
`![alt text](/media/abc.png)` alone on a line = image (only `/media/<name>` or `data:image/(png|jpeg|webp|gif);base64,` sources).

Session (room): `data/sessions/<id>/session.json`
```
{ id, code:"K7M4QX", title, exam:<full snapshot>, state:"lobby"|"running"|"paused"|"ended",
  createdAt, startedAt, pausedAt, pausedMs, addMinutes, endedAt }
```
Codes: 6 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, unique among sessions that have not ended.

Sitting (one student): `data/sessions/<id>/s-<sitId>.json`, and history appended to `h-<sitId>.jsonl`.
```
{ id, sessionId, name, number, tokenHash, joinedAt, lastSeen, extraPercent:0, addMinutes:0, released:false,
  status:"active"|"submitted"|"timeup", submittedAt, rev, work, events:[{t,type,detail}], late:{at,byMs}|null,
  marks:{ [qid]:{score,comment} }, lastSaved }
```
Work (owned by the client, opaque to the server except size and shape checks):
```
{ answers:{ [qid]: string | number|null }, chosen:[partId], flags:{ [qid]:true }, eliminated:{ [qid]:[optIndex] },
  highlights:{ [key]: [ {id,s,e,style:"yellow"|"blue"|"pink"|"underline",note:""} ] },   // key = partId+":source" or qid+":prompt"
  notes:"", current:partId }
```
`chosen` matters only when `exam.choose` is set; then only questions in chosen parts count as submitted.
Unchosen answers are still kept and shown to the teacher labelled "not chosen".

Clock (`lib/clock.js` exports pure `clock(session, sitting, now)`; `transport.js` reimplements it for local mode):
elapsed = (pausedAt || now) - startedAt - pausedMs. reading = readingMinutes·60000.
writing = minutes·60000·(1+extraPercent/100) + (session.addMinutes + sitting.addMinutes)·60000.
phase: `lobby` (not started) → `reading` → `writing` → `ended` (time over, or session.state "ended"); plus `paused:true` while paused.
Returns `{ phase, paused, remainingMs, totalMs, serverNow }`, remainingMs is for the current phase.

## HTTP API (JSON in/out; errors `{error:"message", code:"machine_code"}` with a proper status)

Student (header `X-Sit-Token` after joining):
- `POST /api/join {code,name,number}` → `{token, sitId, view}`. Same number already in the session → 409 `code:"already_joined"`,
  unless the teacher released it: then the sitting resumes, the token rotates and `released` resets. Ended session → 410 `session_ended`. Wrong code → 404 `bad_code`.
  Rate-limit wrong codes per IP leniently (a whole class shares one IP): 60 wrong a minute.
- `GET /api/sit` → `view` = `{ session:{title,state,code}, student:{name,number,extraPercent}, exam|null, clock, status, rev, work }`.
  `exam` is null in the lobby (a student must not get the paper before the start) and has `answer` stripped.
- `POST /api/sit/sync {rev, work, events:[...], lastEditAt}` → `{ clock, status, savedRev, state, examReady }`.
  Work omitted = heartbeat. A `rev` at or below the stored rev changes nothing and still returns 200. Phase reading: `answers` changes are ignored by the server, annotations kept.
  After the writing phase ended: status becomes "timeup"; accept work until the deadline + 60 s silently; later than that still save it, once per
  higher rev, set `late`, and keep the previous version in history. After "submitted": 409 `submitted`. Rotated token → 401 `moved`.
- `POST /api/sit/submit {rev, work, events}` → `{status:"submitted", submittedAt}`; idempotent. Not allowed in lobby or reading.
- `GET /api/practice` → list `[{id,title,subject,lang,dir,minutes,readingMinutes,choose,partCount}]`; `GET /api/practice/:id` → full exam.

Teacher (cookie session, HttpOnly, SameSite=Strict; state-changing requests also need header `X-Requested-With: exam-room`):
- `POST /api/teacher/login {password}`, `POST /api/teacher/logout`, `GET /api/teacher/me` → `{ok:true, joinUrls:["http://192.168.1.5:8080"]}`
- `GET/POST /api/teacher/exams`, `GET/PUT/DELETE /api/teacher/exams/:id`, `POST /api/teacher/exams/:id/duplicate`. List items as in practice plus `practice`, `builtin`. Built-ins cannot be changed or deleted (403), only duplicated. Validation errors → 400 with `fields:[{path,message}]`.
- `POST /api/teacher/media` (raw image body, png/jpeg/webp/gif sniffed by magic bytes, ≤ 5 MB) → `{url:"/media/<random>.png"}`. `GET /media/:name` is public, random 128-bit names, `nosniff`.
- `GET /api/teacher/sessions` → `[{id,code,title,examTitle,state,createdAt,startedAt,count,submitted}]`; `POST {examId,title}` → session
- `GET /api/teacher/sessions/:id` → `{ session, clock, students:[row] }`, row = `{ id,name,number,status,online(lastSeen<20s),lastSeen,lastSaved,extraPercent,addMinutes,released,current,words:{[qid]:n},chosen,flagCount(events that matter),clock,late,marksTotal|null }`. `session.exam` included here.
- `POST /api/teacher/sessions/:id/action {action:"start"|"pause"|"resume"|"add"|"end"|"reopen", minutes?}`; `DELETE /api/teacher/sessions/:id`
- `GET /api/teacher/sessions/:id/students/:sid` → full sitting (no tokenHash); `PATCH` same `{extraPercent?, addMinutes?, released?, status?:"active", marks?, name?, number?}` (status "active" reopens a submitted sitting)
- `GET .../students/:sid/history` → `[{t,rev,words,answers}]`; `DELETE .../students/:sid`
- `GET /api/teacher/sessions/:id/all` → all full sittings, for printing; `GET /api/teacher/sessions/:id/export.csv` (UTF-8 BOM; guard cells starting with = + - @ against formula injection)

Pages: `/` student, `/practice` → `practice.html`, `/teacher` → `teacher.html`, `/js/*`, `/css/*` static with `Cache-Control: no-cache`.

## Server modules

- `lib/http.js`: `createRouter()` with `route(method, "/path/:param", handler)`; handler `async (ctx) => value` (value is sent as JSON; or ctx.send/ctx.sent);
  ctx = `{req,res,params,query,ip,json(limit=2MB),raw(limit),setCookie(name,val,opts),cookies,status(n)}`; `class HttpError(status, code, message, extra)`;
  `serveStatic(dir)`; security headers (CSP `default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'self'`, nosniff, no-referrer).
- `lib/store.js`: `createStore(dataDir)` → `{ readJson(rel,def), writeJson(rel,obj) (atomic: tmp+fsync+rename, serialised per file), append(rel,line), remove(rel), list(relDir) , dir }`. Rejects path escapes.
- `lib/auth.js`: `register(router, {store, config})`, `requireTeacher(ctx)` (throws HttpError 401; also enforces X-Requested-With on non-GET). Password: `TEACHER_PASSWORD` env, else generated on first run, printed once, stored as scrypt hash in `data/auth.json`; `node server.js --reset-password` makes a new one. Login limited to 10 failures/5 min/IP. Teacher sessions survive a restart.
- `lib/exams.js`: `register(router,{store,auth,builtinDir})`, exports `validateExam(obj)` → `{exam, errors}`; returns `{ getExam(id), listExams() }` from register.
- `lib/media.js`: `register(router,{store,auth})`.
- `lib/sessions.js`: `register(router,{store,auth,exams, now=Date.now})`. Loads everything into memory at start, writes through. Must handle 100 students syncing every 5 s. History snapshot at most every 60 s per student when answers changed. Restart mid-exam must resume with correct time.
- `server.js`: `createApp({dataDir, builtinDir, publicDir, teacherPassword, now})` → `{server, close}` exported for tests; run directly it listens on `PORT` (8080) and `HOST` (0.0.0.0), data in `DATA_DIR` (./data), and prints the LAN URLs, `/teacher` and the password when newly generated.

## Browser modules (script order: util, markup, annotate, editor, tools, guard, transport, student)

- `Exam.util`: `esc(s)`, `el(tag, attrs, ...children)` (attrs: class, text, dataset, on<event>, style object, others via setAttribute), `$(sel,root)`, `uid()`, `countWords(s)` (Unicode, works for Arabic; ignores diacritics and tatweel), `fmtTime(ms)` ("1:14:05", "4:59"), `debounce`,
  `dialog({title, body:string|Node, actions:[{label,value,primary,danger}], dismissable=true})` → Promise(value|null), focus-trapped; `toast(msg,{kind})`; `store.get/set/del` (localStorage JSON, falls back to memory when blocked, `set` returns false on failure).
- `Exam.markup.render(text, {lang,dir})` → DocumentFragment. `Exam.markup.plain(text)`.
- `Exam.annotate.attach(root, {get:()=>list, set:(list)=>void, enabled:()=>bool, onEvent})` → `{refresh(), destroy(), clear()}`. Offsets s/e are character offsets into root.textContent. Selecting text opens a small toolbar
  (yellow, blue, pink, underline, add note); clicking a highlight lets you recolour, edit its note or remove it. New highlights over old ones replace the overlapped stretch; notes are not silently lost. Works with mouse, touch and keyboard selection, RTL and across paragraphs. Works while reading time blocks typing.
- `Exam.editor.create({lang,dir,type:"essay"|"short",value,onInput(value),readOnly,label,wordGuide,maxChars=60000})` → `{el, setReadOnly(b), getValue(), setValue(v), focus()}`. Plain `<textarea>` with spellcheck/autocorrect/autocomplete/autocapitalize off and grammar extensions disabled; toolbar: undo, redo, cut, copy, paste (inside the exam only), special-characters palette for the language, live word count which can be hidden. Paste is blocked unless the text was copied inside the exam (compare normalised text with the internal clipboard); blocked paste → `document.dispatchEvent(new CustomEvent("exam:event",{detail:{type:"paste_blocked",detail:"212 characters"}}))` and a toast. Same for drag-and-drop.
- `Exam.tools`: `lineReader(container)` → `{toggle(),on}` a movable, resizable reading window that dims the rest (pointer and arrow keys); `splitter(handle, left, right, {onChange})` (pointer + arrow keys, buttons for text only/both/writing only, RTL safe); `textSize({get,set})` steps 85–200% through CSS var `--read-scale`; `notes(textarea opts)` planning-notes panel that is movable; `theme` (light, cream, dark via `data-look` on `<html>`), `help()` dialog listing tools and shortcuts.
- `Exam.guard.create({onEvent, enabled})` → `{start(), stop(), requestFullscreen()}`: logs `left_window` (with seconds away on return, as `returned`), `fullscreen_exit`, `offline`, `online`, `devtools_key`/`print_blocked` best-effort key blocks; beforeunload warning; context menu off in exam. It records, it does not punish. Emits via onEvent({t,type,detail}). Also relays `exam:event`.
- `Exam.transport.server()` and `Exam.transport.local(exams?)` share one interface:
  `join({code,name,number}|{examId,extraPercent,name})` → view; `resume()` → view|null; `start({getWork,getRev,onState(state),onError})` starts syncing (every 5 s, and 1 s after an edit), `touch()` after each edit (bumps rev, writes to localStorage at once), `event(e)`, `submit()` → {status}, `clock()` → live clock from the last server reply plus `performance.now()` (never the device wall clock, except across a reload), `stop()`, `clearDevice()`.
  `onState({clock,status,connection:"online"|"offline",savedRev,pending,examReady,state})`. State `examReady` turning true → transport refetches the view and calls `onState` with `view`.
  Local copy key `exam-room:sit`. On resume use whichever of local/server has the higher rev. Offline: keep going, keep trying (back-off to 10 s), never block typing. Offline submit: hold the submission, show it as pending, send when back. After a confirmed submit delete the local copy (shared devices). `local` runs the same clock on the device, for practice, with `pause()/resumeClock()/finishReading()` extras.
  Error `moved` → onError({code:"moved"}); the student can still download a copy of local work.
- `Exam.student` boots from `<body data-mode="exam|practice">`. In practice.html an optional `<script type="application/json" id="exam-data">[exams]</script>` replaces the API (standalone file).

## Student flow

Join (code, name, candidate number; practice shows a list of papers and an extra-time choice) → lobby (waiting, rules, enter full screen; device check: storage works, screen size, connection) → reading time (typing off, highlighting on, visible banner) → exam → review page → submit → done page (saved time, word counts; practice: download/copy answers and mc score, and start over).

Exam screen: top bar: paper title and directions on the left, large timer in the middle (hide/show; always shown in the last 5 minutes; one polite warning at 5 minutes; aria-live only at milestones), tools on the right (highlights help, line reader, notes, text size, look, help). Middle: source text left, question + writing right (for RTL exams, source on the right); no source → a single centred column. Narrow screens (<760px): tabs Text/Write. Bottom bar: candidate name left, "Question 2 of 4" navigator in the middle (popover grid showing current, answered, flagged), Back/Next right; save state ("Saved 12:04", "Working offline, saved on this device").
`choose` papers: each part has a "Choose this question" button; at the limit, choosing another asks to switch; writing in an unchosen part with room left chooses it automatically; review warns when nothing or too few are chosen.
At time over: inputs lock, last sync is forced, then the done page. When paused by the teacher: cover the paper with a "Paused" screen.

## Look (shared custom properties, defined in base.css)

White work surface, near-black ink `--ink:#16181d`, one deep teal `--brand:#0b5c5e` for actions, warm `--flag:#b3261e` for flags and last five minutes, neutral `--line`, `--muted`, `--panel`. Highlights yellow/blue/pink distinguishable from each other. Dark and cream looks redefine the same variables. Radius 6px, thin rules, no gradients, no card grids, no decorative borders. Base.css: reset, variables, buttons (`.btn`, `.btn.primary`, `.btn.danger`, `.btn.quiet`), form fields (`.field`), dialog, toast, `.sr-only`. Other css files style only their own classes, prefixed `st-`, `an-`, `ed-`, `tl-`, `te-`, `mo-`.

## Teacher UI

`Exam.teacher` (teacher.js) handles login, tabs and hash routing (`#exams`, `#exam/<id>`, `#sessions`, `#session/<id>`), `api(method,url,body)` helper (adds the header, throws Error with code/fields, sends to login on 401). Views register as `Exam.teacher.view(name, {render(root, arg), leave()})`. teacher-exams.js registers `exams`, `exam`; teacher-sessions.js registers `sessions`, `session`.
Script order: util, markup, teacher, teacher-exams, teacher-sessions; teacher.js boots on DOMContentLoaded.
Session view: big code + join address (projector-friendly full-screen "Show code" view), start/pause/resume/add 5 minutes/end with confirmations, polling every 3 s without losing focus or typed input, one row per student (online, words, current text, last saved, activity count, extra time select 0/10/25/50/100%, "Let back in"), student detail with answers, highlights count, activity log, version history, marks + comment per question, print one/all (each student on a new page), CSV.

## Marks and grades

- `public/js/grades.js` holds every sum and is used by the server (`require`) and the pages (`Exam.grades`): `paper(exam, chosen, marks)` → `{total,max,percent,ready,unmarked,noMax,missingParts}`, `grade(scale, result)`, `criteriaTotal`, `checkScale`, `weighted`.
- A question may have `criteria:[{id,name,max,about?}]` (max 10) that add up to `marks`; not sent to students in a session. `Exam.criteria` has templates, mark buttons and the paper editor.
- Stored mark: `{score, comment, criteria?:{[id]:n}, auto?:true}`. With criteria, `score` is their sum, null until all are given. `PATCH .../students/:sid {marks:{[qid]:{score|criteria, comment, auto?, from?}}, by?}`: `from` is the mark the teacher was looking at; if the stored one differs, 409 `mark_changed` with `mark` and nothing is changed.
- Rows and full sittings carry `result` (from `paper`, plus `grade`). Session has `scale:{name,basis:"percent"|"marks",bands:[{label,from}]}` or none.
- `POST /api/teacher/sessions/:id/scale {scale|null, by?}`, `GET .../marking-history` (append-only `marking.jsonl`: mark and boundary changes), `GET/POST /api/teacher/scales`, `DELETE /api/teacher/scales/:id`.
- `Exam.selfmark` (practice finish page) keeps `exam-room:selfmark`, `exam-room:attempts` and `exam-room:bounds` on the device.

## Server protection

- `lib/access.js`, `check(ctx, parts)` before every route: unknown `Host` → 421 `unknown_host`; a change from another site → 403 `other_site`;
  teacher pages from another device while `teacherLocalOnly` → 403 `teacher_local_only`. `here(ctx)`: made on this computer, judged by the socket.
- `GET/PUT /api/teacher/access` `{teacherLocalOnly}` (stored in `data/access.json`; changed only from the server computer).
  `createApp({teacherLocalOnly, publicUrl, allowedHosts})`; env `TEACHER_LOCAL_ONLY`, `PUBLIC_URL`, `ALLOWED_HOSTS`. `app.access.teacherLocalOnly()`.
- `POST /api/teacher/logout-all`. 429 `too_many_requests` (burst 120, then 8 a second per sit token), `too_many_joins` (300 per address and session).
- `lib/lock.js`: one server per data folder (`data/.lock`); `createApp` throws `DATA_IN_USE`. `lib/time.js`: exam time independent of the computer's date.
- CSP has no `unsafe-inline`: no inline scripts, no `style="..."` in HTML or `setAttribute("style")`; setting `node.style.x` is fine.

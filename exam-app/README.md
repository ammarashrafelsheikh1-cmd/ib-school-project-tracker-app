# Exam Room

An on-screen exam app for language papers that a school runs on its own computer. Students join with a code, read a
text beside a writing pane, highlight and make notes, and write against a timer. The teacher starts the exam, watches
progress, and marks the answers afterwards.

It is meant for mocks and class tests. It is not an official exam system: real IB exams run on the IB's own
arrangements. It is not made by, approved by or connected with the IB or the College Board. The starter papers are
original practice material with invented texts.

## Start it

You need one computer (Windows, Mac or Linux) that stays on during the exam. Tablets only join; they cannot run it.

1. Unpack the whole folder somewhere you will find it again.
2. Double-click `Start Exam Room` (the `.bat` file on Windows, the `.command` file on a Mac, the `.sh` file on Linux). A
   ready-made package brings its own copy of Node.js. Without one, install [Node.js](https://nodejs.org) version 22 or later
   first; the file says so if it is missing.
3. The first time, a page opens where you choose the teacher password. After that the teacher page opens by itself.

Keep the Exam Room window open: closing it stops the exam for everybody. Windows may ask about the firewall; allow access, or
students cannot connect. Windows and Mac also warn about files from the internet. On Windows choose More info, then Run anyway. On a
Mac, open it once, then allow it in System Settings, Privacy and Security.

The `data` folder holds your papers, exams and marks. When you move to a newer version, copy that folder into the new one.

From a terminal, `node server.js` does the same and prints the addresses.

Students open the other address the window shows, for example `http://192.168.1.5:8080`, on the same school network. If their
devices cannot reach it, the usual causes are the computer's firewall blocking port 8080 or a guest wifi that keeps
devices apart.

The password can be changed under Security on the teacher page. If it is lost, close the Exam Room window, delete `auth.json`
in the `data` folder and start again; papers and exams are kept. `TEACHER_PASSWORD` fixes the password from outside, and
`node server.js --reset-password` prints a new one. `PORT`, `HOST` and `DATA_DIR` can be set in the same way as `TEACHER_PASSWORD`.

## Run a session

1. In Sessions, make a session and pick a paper. Changing the paper later does not change a session already made.
2. Show the code on the projector. Students open the address and type the code, their name and their candidate number.
3. Wait until everyone is in the list. Set extra time (10, 25, 50 or 100%) for students who have it.
4. Press Start exam. Reading time comes first: students can highlight and make notes but cannot type answers.
5. While they write, the list shows who is online, word counts and when each answer was last saved. You can pause, add
   minutes, or end the session for everyone.
6. When time is up the papers lock by themselves. Students can also submit early.
7. Open a student to read the answers, give marks and comments, and see earlier versions. You can print one student or
   the whole class, or download a CSV file for a spreadsheet.

If a student has to change device, press "Let back in" beside their name. They join again with the same candidate number
and carry on from the last saved work. The old device is signed out.

The activity log records things such as leaving the window or trying to paste text from elsewhere. Treat it as a reason
to ask, not as proof: a notification or a dead battery looks much the same.

Try a full run with two devices before the first real mock. The practice page at `/practice` lets students learn the
tools on their own, without a code. Nothing they write there reaches the teacher.

## Marks and grades

Each question has one mark, or a list of criteria that add up to it. In a paper, choose a ready-made set under Marking
criteria (four of 5 for Paper 1, or 10, 10, 5 and 5 for Paper 2) and change any line. The descriptions are our own short
wording, so check them against your subject guide. A session keeps the criteria its paper had when the session was made.
Marks save as you go. If another teacher has changed the same mark meanwhile, you see both and choose which to keep.

To get grades, press Grade boundaries in a session and type your school's own boundaries, as whole percentages or as marks.
The app does not come with any. It shows how many students would get each grade before you save, and a scale can be kept for
other sessions. A percentage is rounded to the nearest whole number, halves up, and that number is compared with the
boundaries. There is no percentage or grade until every question that counts has a mark, including blank answers. A student
who chose fewer questions than the paper asks for gets no percentage or grade.

Students are not shown marks or grades by the app. Print their page if you want to hand results back.

On the practice page, students can mark their own work after they finish. Those marks stay on their device.

## Write papers

In Papers, make a new paper or duplicate a starter paper and change the copy. Starter papers cannot be edited. A paper
has one or more parts, each with an optional source text and its questions, which can be essay, short answer or multiple
choice. Set whether students answer every part or choose a number of them.

Texts use a few marks:

```
## A heading
**bold** and *italic*
- a bullet point
> a line of verse
[A description of a picture, on a line of its own]
```

Each line is a paragraph. Images can be uploaded in the editor. For Arabic, choose the language and right-to-left
direction, and the text moves to the right side of the screen. Make sure you have the right to use any text you copy in.

Leave "practice" off for a paper you plan to use as a test. Practice papers are public to anyone who can open the site,
and that includes the answers to multiple-choice questions.

The starter papers were written as ordinary JSON files in `exams`, one file per paper.

## Where the data is

Everything is in the `data` folder: your papers, uploaded images, sessions, and every student's answers and marks.
There is no database and nothing is sent to an outside service.

- To back it up, stop the server and copy the `data` folder. Do this after each exam.
- To move to another computer, copy the whole `exam-app` folder, including `data`.
- To delete one session or one student's work, delete it in the teacher pages. To delete everything, stop the server and
  delete the `data` folder. Remember any backups and CSV files you made.

## If the wifi drops

Students keep writing. Their work is saved on the device after each edit and sent when the connection returns, and the
timer carries on. The screen says that it is working offline. A submission made offline waits and is sent later, so the
student must keep the page open until it says the work was received.

Work that arrives more than a minute after the deadline is still saved, and marked late for you to judge. The earlier
version is kept beside it.

If the server computer restarts, start the server again. Students' pages reconnect, and the clock counts the time that
passed, so pause the session and add minutes if the class lost time.

On a shared device, work the server never confirmed stays in that browser for up to 14 days so it can still be sent.
Work saved only on a device is lost if that device is reset or its browser data is cleared before it reconnects.

## Devices

It runs in the browser on iPads, Android tablets, Chromebooks, Windows and Mac computers, and phones. Nothing is
installed. Use a browser from 2022 or later; on an iPad that means iPadOS 15 or later. A phone works but is too small for
a long essay.

On an iPad or Android tablet, open the student address, then choose Add to Home Screen from the share or browser menu.
Opened from that icon, the exam fills the screen without the browser's bars. The app does not offer its own full-screen
button on iPads, because Safari interrupts students who type in full screen.

To hold an iPad on the exam, turn on Guided Access in Settings, Accessibility, then triple-click the top button (or home
button) once the student has joined. If the school manages its iPads, IT staff can use Single App Mode for the whole
class. Turning off predictive text, auto-correction, dictation and Apple Intelligence writing tools is also done in the
iPad settings or by IT staff: a web page can ask for the first two to be off but cannot force it.

A keyboard makes a long paper much easier on a tablet. Students who will write in Arabic need the Arabic keyboard added
in the device settings before the exam.

When a student has submitted and the server has confirmed it, their work, name and settings are removed from the device, so
the next student finds nothing. Practice answers stay until someone chooses another paper. If exam work could not be sent,
it stays on the device and the join page says so. Safari may delete stored data after about seven days without a visit, so
bring such a device back to the school wifi the same day.

The log also notes another app beside the exam on a tablet, and a long passage arriving in one step. Dictation and
handwriting with a pencil cause the second one too. Look Up and Translate in the iPad's text menu can only be turned off by
IT staff.

The app has been tested in the engines behind Chrome, Edge, Safari and Firefox on a computer, and with simulated touch
tablets. It has not been tested on a physical iPad or Android tablet, so go through [DEVICE-CHECK.md](DEVICE-CHECK.md) on one
of each kind you will use. It takes five minutes.

## What it cannot do

A web page cannot lock a computer. This app can ask for full screen, block pasting from outside and record when a
student leaves the window, but it cannot stop them using another program, another device or a phone. You still need
someone in the room.

For a locked-down exam, open the student address in Safe Exam Browser or as a Chromebook kiosk app. Your IT staff would
set that up. It has not been tested with this app, so try it well before the exam.

It also does not check spelling, detect AI writing or copied work, or mark essays.

## Privacy and use outside the school network

Answers, names and marks are personal data. Decide how long to keep them and who has the teacher password, and follow
your school's rules.

The app uses plain HTTP, which means other people on the same network could in principle read the traffic. Use a trusted
school network. Do not put it on the public internet as it is: if students must reach it from outside, have IT staff put
it behind a web server that provides HTTPS, and choose a strong teacher password.

On a shared wifi, open the teacher page on the server computer, press Security and turn on "Teacher pages only on this
computer". Students still join from their own devices. If you give the server a full name such as `exams.school.example`,
set `PUBLIC_URL` or `ALLOWED_HOSTS`, or it will refuse that name. [SECURITY.md](SECURITY.md) says what is protected, what is
not, and what the school has to do itself.

## Single-file practice page

`node tools/build-practice.js` writes `dist/practice.html`, one file with all the practice papers inside. It opens with a
double click and needs no server, so it can be handed out for use at home. It includes the multiple-choice answers.

`node tools/build-teacher-demo.js` writes `dist/teacher-demo.html`, the teacher console with made-up students, also one file. It runs
the same pages and server code inside the browser. Nothing in it is saved, and real students cannot join it.

## Run the tests

```
node --test "test/*.test.js"
```

`api.test.js` checks the server. `e2e.test.js` drives a real browser and needs
[Playwright](https://playwright.dev). It is skipped if Playwright is not installed. `engines.test.js` walks through the
app in WebKit and Firefox over WebDriver, and skips an engine that is missing. Give paths with `WEBKIT_DRIVER`,
`WEBKIT_BROWSER`, `GECKODRIVER` and `FIREFOX`.

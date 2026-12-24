# Security notes

What Exam Room protects, how, and what it leaves to the school. "Tested" means there is an automated test in `test/`.
No outside security review has been done, and nobody should read this page as a promise that the app is secure.

## What is protected (tested)

**Student writing**
- Work is only reported as saved once it is on disk. On a full disk the student's page is told the save failed, keeps its
  own copy and tries again. Joining, letting a student back in and the teacher's sign-in also recover from a full disk.
- Each file is replaced in one step. One damaged student file is set aside and does not hide the rest of the session.
- Two servers cannot use one data folder. The second one refuses to start.
- Changing the date or time of the server computer during an exam does not change the time left. Time asleep does count.

**The paper, answer keys, marks and other students' work**
- A student device gets nothing from the paper before the start, and guesses about it are answered like nonsense. The name of
  the session is shown while waiting, so do not put the topic in it.
- Answer keys and marks are left out of everything a student in a session receives.
- A student's sign-in reaches only their own work. Nothing a device sends can choose another student or session.

**The teacher pages**
- The password is stored as a salted scrypt hash and compared in constant time. Ten wrong passwords in five minutes block
  more guesses from that address. A browser that has signed in before has its own count, so a class sharing the address
  cannot lock its teacher out. A teacher on a new device can still be blocked that way for five minutes.
- A sign-in ends after 12 idle hours or 7 days. Security, Sign out everywhere ends all of them. A new password does too.
- "Teacher pages only on this computer" (see below).

**Other web sites**
- Requests that change something are refused when they come from another site, and so are web addresses the server does not
  know. Another site can neither act as the teacher nor read a page here.
- Pages may only load scripts and styles from this server, cannot be put in a frame, and student data is never cached.
- Uploaded pictures are recognised by their bytes. Only PNG, JPEG, WebP and GIF are served, with names the server makes up.

**Keeping the server up**
- Limits on requests and joins for each device or address, on the size of requests, on unfinished requests, and on how much
  history one student can create. A student device that goes past a limit keeps its work and tries again.
- Running out of connections did not stop the server in a test with a low limit.

## Settings on the server computer

| Setting | Use |
|---|---|
| `TEACHER_LOCAL_ONLY=1` | Teacher pages open only on the server computer. `0` fixes it off. Left out, the teacher chooses under Security. |
| `PUBLIC_URL=https://exams.school.example` | The address students use, when a web server with HTTPS stands in front. |
| `ALLOWED_HOSTS=name1,name2` | Other full names this server may be opened by. Number addresses, `localhost`, short names and `.local` always work. |

With "Teacher pages only on this computer" the check uses the connection itself, never what a header claims. A web server on
the same computer that passes requests on without adding an `X-Forwarded-For` or `Via` header would defeat it.

## What is not protected

- **Plain HTTP.** Without HTTPS, people on the same wifi may be able to read or change the traffic: papers after the start,
  answers, a student's sign-in, and the teacher password unless the teacher pages are limited to the server computer.
- **Who is sitting there.** Anyone with the code can join with any name and free candidate number. Check the list.
- **The device.** A web page cannot stop other programs, other devices or phones. The activity log can be faked.
- **Practice papers** are public, with their answers.
- **The data folder** is not encrypted. Anyone who can use the server computer's account can read it.
- **Guessing from many devices at once** is not limited as a whole, so the password has to be a strong one.
- **A determined flood** from many devices on the network can still slow the server down.
- Behind a web server on another computer, all students share one address, and the limits are shared too.

## What the school must do

1. Use a trusted network, or put HTTPS in front. On shared wifi, turn on "Teacher pages only on this computer".
2. Choose a long teacher password and keep it from students.
3. Lock the server computer, keep it updated, and turn on its disk encryption.
4. Copy the `data` folder after each exam, and delete old sessions when they are no longer needed.
5. Keep someone in the room.

## Not checked yet

- HTTPS in front of the app has not been tried with a real web server. The teacher cookie is not marked "Secure" there.
- Windows and macOS: the lock on the data folder, sleep, and a changed clock were tested on Linux only.
- The strict page rules (Content-Security-Policy) were checked in Chromium, not yet in Safari or on a real iPad.
- When a class shares one address, 60 wrong codes a minute slow further wrong codes, and 300 joins to one session stop more.
- There are no automatic backups, no warning in the teacher page when the disk is full, and no overview of old data.

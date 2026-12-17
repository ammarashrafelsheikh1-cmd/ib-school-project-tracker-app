PACE PLAN (user, Dec 16): use the whole weekly allowance so it runs out at 12:55 Cairo Thu 17 Dec (10:55 UTC), 5 min before the weekly reset (11:00 UTC). The 80% weekly guard is lifted.
- Today 13:50-14:21 UTC: normal end-of-window run (weekly about 75% -> about 81%).
- One more end-of-window run tonight (next resetsAt - 30 min, STOP at resetsAt + 1 min), but stop agents early if seven_day reaches 87%. No other runs before the Thursday run.
- Thursday 03:00-10:55 UTC (the 5 am Cairo run): paced. Target line: weekly(t) = W0 + (100 - W0) * (t - 03:00) / 7h55m, W0 = reading at 03:00. Check every 20-30 min (chain send_later). If reading is 2+ points above target, stop agents (TaskStop). If below, resume 1-3 agents with SendMessage (one agent burns about 1.5 weekly points per hour). From 10:15 UTC let agents run freely. At 10:55 UTC stop all agents.
- Final STOP at 11:01 UTC Thu (after the weekly reset): lint/build/upload, log, backup. Schedule nothing after it; ask the user what next.
Estimates: a full 5-hour window = about 8 weekly points. Readings are whole percents and lag a few minutes.

# End-of-window cycle (user request, Dec 11): use the last 30 min of every 5-hour usage window, pause after it resets.

START wake (window reset - 30 min):
0. Weekly guard (my default, user may lift it): if seven_day utilization is 80% or more, do not start agents; tell the user and skip to scheduling the next pair.
1. If /home/user/qbank is missing, restore from the newest Drive backup "IB question bank working files (backup ...).tar.gz" (first one: DRIVE_ID_REMOVED; 2026-12-12 03h: DRIVE_ID_REMOVED; 2026-12-16 14h: DRIVE_ID_REMOVED; newest 2026-12-16 19h: DRIVE_ID_REMOVED) into /home/user, then npm install in qbank/tools.
2. Read qbank/PROGRESS.md. Resume agents with SendMessage (cheap) if their IDs still work, otherwise spawn fresh ones from assign/<id>.txt + assign/RESTART.txt.
   Agent IDs: m1 DONE, m3 DONE, m5 DONE, p1 DONE, p2 DONE, p4 DONE, p3 a6e21b0f313b05d0b, b1 DONE, b2 DONE, m2 DONE (target met), p5 DONE, a4 DONE, b3 DONE, b4 DONE, a1 DONE, a2 DONE, a3 DONE, m4 DONE. All 18 writers have now been started. Top-up writers t1 (math 50-53), t2 (bus 40-47), t3 (ara 40-45, DONE 165 q), t4 (eng 17-19, stage into eng/) are NOT started yet: spawn them fresh (Agent, prompt = contents of assign/tN.txt) when a writer finishes or when pacing allows more agents. They bring each subject to about 1000 (user: "make everything").
   Replace any agent that finishes its assignment with one that hasn't run. Using the whole remainder of the window is fine (it would be wasted at reset).
STOP wake (window reset + 1 min):
1. TaskStop every running agent.
2. Lint new files (node tools/build.js work/<id> work/<id>-out --no-pdf), stage them per subject in stage/<subj>, build PDFs into out/<subj>, upload only new/changed PDFs to the Drive folders in assign/drive-folders.txt (for a changed file, update the existing Drive file instead of making a duplicate).
3. Log in PROGRESS.md, refresh the Drive backup tar.
4. Read the new five-hour resetsAt (list_events kinds rate_limit_event on this session) and schedule the next START at resetsAt-30 min and STOP at resetsAt+1 min with send_later.
5. Short report to the user.
The Thursday 17 Dec 5 am Cairo run (work until usage runs out) is separate and still stands.
STOP helper: bash /home/user/qbank/tools/stop.sh lints all work dirs and lists NEW/MOD files vs stage (writes the list to the scratchpad changed.txt).
